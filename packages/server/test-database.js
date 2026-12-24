import mongoose from 'mongoose';

export async function testDatabase(t) {
  if (process.env.TEST_SQL === 'true') {
    const { createClient } = await import('@libsql/client');
    const { useSQL } = await import('./src/config/sql.js');
    const db = await useSQL(createClient({ url: 'file::memory:' }));
    t.after(() => db.close());
    return;
  }
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const mongo = await MongoMemoryServer.create();
  t.after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
  });
  await mongoose.connect(mongo.getUri());
}
