// Limited document store for the serverless target. Mongoose retains schema
// validation, casting and hooks. SQL owns uniqueness and compare-and-swap.
import { deflateSync, inflateSync } from 'node:zlib';
import mongoose from 'mongoose';
import { find, updateOne, aggregate } from 'mingo';

const { serialize, deserialize } = mongoose.mongo.BSON;
const options = { scriptEnabled: false, useStrictMode: true };
const schema = [
  `CREATE TABLE IF NOT EXISTS documents (
    kind TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0,
    tenant TEXT, snapshot TEXT, lookup TEXT, secondary TEXT, expires INTEGER,
    payload BLOB NOT NULL, PRIMARY KEY(kind,id), UNIQUE(kind,lookup), UNIQUE(kind,secondary)
  )`,
  'CREATE INDEX IF NOT EXISTS tenant_lookup ON documents(kind,tenant,snapshot)',
  'CREATE INDEX IF NOT EXISTS expiry ON documents(expires) WHERE expires IS NOT NULL',
];
function key(kind, d) {
  switch (kind) {
    case 'users': return d.email;
    case 'sessions': return d.digest;
    case 'repositories': return d.organizationId + '/' + d.fullName.toLowerCase();
    case 'handovers': return [d.organizationId,d.author,d.generationKey].join('/');
    case 'deliveries': return d.status === 'pending' ? [d.draft,d.revision,d.client.membership].join('/') : null;
    default: return null;
  }
}

// BSON begins with a positive length. Use a negative sentinel for compressed rows.
function pack(kind, d) {
  const bytes = serialize(d);
  return kind === 'codechunks' ? Buffer.concat([Buffer.alloc(4, 255), deflateSync(bytes)]) : bytes;
}
function unpack(value) {
  const bytes = Buffer.from(value);
  return deserialize(bytes.readInt32LE() === -1 ? inflateSync(bytes.subarray(4)) : bytes);
}
function fields(kind, d) {
  return [d.organizationId?.toString() ?? null, d.snapshotId?.toString() ?? null, key(kind,d),
    kind === 'repositories' && d.githubId ? d.organizationId + '/' + d.githubId : null,
    d.expiresAt?.getTime() ?? null, pack(kind, d)];
}

function normalize(error) {
  if (/UNIQUE constraint/.test(error.message)) {
    throw Object.assign(new Error('Duplicate entry'), { code: 11000, keyValue: { Record: true } });
  }
  throw error;
}

class Collection {
  constructor(db, kind) {
    this.db = db;
    this.kind = kind;
  }

  async read(filter) {
    let sql = 'SELECT version, payload FROM documents WHERE kind=?';
    const args = [this.kind];
    function narrow(column, value) {
      if (value == null) return;
      const list = value.$in || [value];
      if (!list.every(id => typeof id === 'string' || typeof id === 'number' || id instanceof mongoose.Types.ObjectId)) return;
      sql += ' AND ' + column + ' IN (' + list.map(() => '?').join(',') + ')';
      args.push(...list.map(String));
    }
    narrow('id', filter._id);
    narrow('tenant', filter.organizationId);
    narrow('snapshot', filter.snapshotId);
    if (this.kind === 'users') narrow('lookup', filter.email);
    if (this.kind === 'sessions') narrow('lookup', filter.digest);
    const { rows } = await this.db.execute({ sql, args });
    const versions = new Map();
    const docs = rows.map(row => {
      const doc = unpack(row.payload);
      versions.set(String(doc._id), row.version);
      return doc;
    });
    return { docs, versions };
  }

  find(filter = {}, opts = {}) {
    let rows;
    let position = 0;
    return {
      async next() {
        rows ??= await this.toArray();
        return rows[position++] || null;
      },
      async close() { rows = []; },
      toArray: async () => {
        const { docs } = await this.read(filter);
        let cursor = find(docs, filter, opts.projection, options);
        if (opts.sort) cursor = cursor.sort(opts.sort);
        if (opts.limit) cursor = cursor.limit(opts.limit);
        return cursor.all();
      },
    };
  }
  async findOne(filter, opts) {
    return (await this.find(filter, { ...opts, limit: 1 }).toArray())[0] ?? null;
  }
  async countDocuments(filter) { return (await this.find(filter).toArray()).length; }
  async distinct(field, filter) {
    const docs = await this.find(filter).toArray();
    return [...new Map(docs.map(d => [String(d[field]), d[field]])).values()];
  }
  aggregate(stages) {
    return { toArray: async () => {
      const { docs } = await this.read(stages[0]?.$match || {});
      return aggregate(docs, stages, options);
    }};
  }

  insert(d) {
    return { sql: 'INSERT INTO documents(kind,id,tenant,snapshot,lookup,secondary,expires,payload) VALUES(?,?,?,?,?,?,?,?)',
      args: [this.kind, String(d._id), ...fields(this.kind, d)] };
  }
  async insertOne(doc) {
    await this.db.execute(this.insert(doc)).catch(normalize);
    return { acknowledged: true, insertedId: doc._id };
  }
  async insertMany(docs) {
    await this.db.batch(docs.map(d => this.insert(d)), 'write').catch(normalize);
    return { acknowledged: true, insertedCount: docs.length, insertedIds: docs.map(d => d._id) };
  }

  async mutate(filter, change, opts = {}, operation = 'update') {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { docs, versions } = await this.read(filter);
      let matches = find(docs, filter, undefined, options);
      if (opts.sort) matches = matches.sort(opts.sort);
      const doc = matches.limit(1).all()[0];
      if (!doc && !opts.upsert) return { matchedCount: 0, modifiedCount: 0, value: null, deletedCount: 0 };
      const original = doc && deserialize(serialize(doc));
      const next = doc || { _id: new mongoose.Types.ObjectId() };
      if (!doc) {
        for (const [name, value] of Object.entries(filter)) {
          if (name.startsWith('$') || name.includes('.') || Object.keys(value ?? {}).some(k => k.startsWith('$'))) throw Error('Unsupported upsert condition');
          next[name] = value;
        }
      }
      const id = String(next._id);
      const fence = [this.kind, id, versions.get(id)];
      if (operation === 'delete') {
        const result = await this.db.execute({ sql: 'DELETE FROM documents WHERE kind=? AND id=? AND version=?', args: fence });
        if (!result.rowsAffected) continue;
        return { deletedCount: 1, value: original };
      }
      let result = next;
      if (operation === 'replace') result = { ...change, _id: next._id };
      else if (Array.isArray(change)) result = aggregate([next], change, options)[0];
      else {
        const { $setOnInsert, ...modifier } = change;
        if (!doc) Object.assign(next, $setOnInsert);
        if (Object.keys(modifier).length) {
          const written = updateOne([next], doc ? filter : {}, modifier);
          if (!written.matchedCount) throw Error('Update did not match');
        }
      }
      if (doc) {
        const write = await this.db.execute({
          sql: 'UPDATE documents SET tenant=?,snapshot=?,lookup=?,secondary=?,expires=?,payload=?,version=version+1 WHERE kind=? AND id=? AND version=?',
          args: [...fields(this.kind, result), ...fence],
        }).catch(normalize);
        if (!write.rowsAffected) continue;
      } else {
        try { await this.insertOne(result); }
        catch (err) { if (err.code === 11000 && attempt < 4) continue; throw err; }
      }
      return { acknowledged: true, matchedCount: doc ? 1 : 0, modifiedCount: 1,
        upsertedId: doc ? null : result._id, value: opts.returnDocument === 'after' ? result : original };
    }
    throw Object.assign(Error('Concurrent edit. Try again.'), { statusCode: 409 });
  }
  updateOne(q, change, opts) { return this.mutate(q, change, opts); }
  replaceOne(q, change, opts) { return this.mutate(q, change, opts, 'replace'); }
  deleteOne(q) { return this.mutate(q, null, {}, 'delete'); }
  async findOneAndUpdate(q, change, opts) { return (await this.mutate(q, change, opts)).value; }
  async findOneAndDelete(q) { return (await this.deleteOne(q)).value; }
  async deleteMany(q) {
    const { docs, versions } = await this.read(q);
    const deletes = find(docs, q, undefined, options).all().map(d => ({
      sql: 'DELETE FROM documents WHERE kind=? AND id=? AND version=?',
      args: [this.kind, String(d._id), versions.get(String(d._id))],
    }));
    const rows = deletes.length ? await this.db.batch(deletes, 'write') : [];
    return { deletedCount: rows.reduce((n, r) => n + r.rowsAffected, 0) };
  }
}

export async function useSQL(db) {
  await db.batch(schema, 'write');
  await db.execute({ sql: 'DELETE FROM documents WHERE expires < ?', args: [Date.now()] });
  const connection = mongoose.connection;
  connection.db = { collection: name => new Collection(db, name) };
  for (const collection of Object.values(connection.collections)) collection.onOpen();
  return db;
}
