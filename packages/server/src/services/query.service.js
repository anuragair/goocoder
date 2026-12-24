import { personalProvider } from './providers.js';
import { manifest, generate, lexicalRank, fuse } from './grounding.js';
import CodeChunk from '../models/CodeChunk.js';
import Repository from '../models/Repository.js';
import { profile } from './ingestion.service.js';
import { fail } from './access.js';
import QueryLog from '../models/QueryLog.js';
import EmbeddingService from './embedding.service.js';


class QueryService {
  static TOP_K = 30;
  static NUM_CANDIDATES = 150;

  static async retrieve(query, organizationId, snapshotIds, cache) {
    if (process.env.VERCEL === '1' && process.env.TURSO_DATABASE_URL) {
      // One scoped corpus per draft, never shared across requests or tenants.
      const corpus = cache || {};
      corpus.rows ??= await CodeChunk.find({ organizationId, snapshotId: { $in: snapshotIds } })
        .select('+embedding').lean();
      const ranked = this.scoreChunks(await EmbeddingService.embedQuery(query), corpus.rows);
      return fuse(lexicalRank(query, corpus.rows), ranked.filter(item => item.score > 0));
    }
    const filter = { organizationId, snapshotId: { $in: snapshotIds } };
    async function keywords() {
      if (process.env.ATLAS_VECTOR_INDEX === 'true') {
        return CodeChunk.aggregate([
          { $search: { index: 'source_index', compound: {
            filter: [{ in: { path: 'snapshotId', value: snapshotIds } }],
            must: [{ text: { path: ['content', 'filePath'], query } }],
          } } },
          { $match: filter }, { $limit: 30 }, { $unset: 'embedding' },
        ]);
      }
      return lexicalRank(query, await CodeChunk.find(filter).lean());
    }
    const [lexical, vectors] = await Promise.all([
      keywords(),
      EmbeddingService.embedQuery(query).then(vector => this.vectorSearch(vector, organizationId, snapshotIds)),
    ]);
    return fuse(lexical, vectors.filter(item => item.score > 0));
  }

  static async ask({ query, userId, organizationId, repositoryIds = [], checkAccess = async () => {} }) {
    const startTime = Date.now();

    const scope = { organizationId, 'active.profile': profile() };
    if (repositoryIds.length) scope._id = { $in: repositoryIds };
    const ready = await Repository.find(scope).select('active fullName');
    if (!ready.length) fail(409, 'Sync a repository with the current embedding model first.');
    const snapshotIds = ready.map(repo => repo.active._id);
    repositoryIds = ready.map(repo => repo._id);
    const evidence = await this.retrieve(query, organizationId, snapshotIds);
    await checkAccess();
    const personal = await personalProvider(userId);
    const config = manifest(personal);
    const result = await generate(query, evidence, checkAccess, config, undefined, personal?.key);
    const response = [
      ...(config.provider === 'local' && result.claims.length ? ['Local source excerpts'] : []),
      ...result.claims.map(claim => claim.text + ' [' + claim.evidenceIds.join(', ') + ']'),
      ...result.questions.map(question => 'Needs verification: ' + question),
    ].join('\n\n');
    const sources = evidence.filter(item => result.evidence.some(source => source.id === item.id));
    const latencyMs = Date.now() - startTime;

    // 5. Log the query
    const names = new Map(ready.map(repo => [repo.id, repo.fullName]));
    const sourceSummary = sources.map((s) => ({
      url: 'https://github.com/' + names.get(String(s.repositoryId)) + '/blob/' + s.commit + '/' +
        s.filePath.split('/').map(encodeURIComponent).join('/') + '#L' + s.metadata.linesStart + '-L' + s.metadata.linesEnd,
      chunkId: s._id, commit: s.commit, repositoryId: s.repositoryId,
      linesStart: s.metadata?.linesStart, linesEnd: s.metadata?.linesEnd,
      filePath: s.filePath,
      name: s.name,
      evidenceId: s.id,
      snippet: s.content?.slice(0, 200),
    }));

    await QueryLog.create({
      userId,
      organizationId,
      query,
      response,
      sources: sourceSummary,
      repositoryIds,
      latencyMs,
    });

    return {
      query,
      response,
      sources: sourceSummary,
      latencyMs,
    };
  }

  /**
   * MongoDB Atlas Vector Search
   */
  static async vectorSearch(queryEmbedding, organizationId, snapshotIds = []) {
    if (!snapshotIds.length) return [];
    if (process.env.ATLAS_VECTOR_INDEX !== 'true') {
      return this.localVectorSearch(queryEmbedding, organizationId, snapshotIds);
    }
    const filter = { organizationId, snapshotId: { $in: snapshotIds } };
    // Atlas Vector Search aggregation pipeline
    const results = await CodeChunk.aggregate([
      {
        $vectorSearch: {
          index: 'vector_index', // Name of the Atlas Vector Search index
          path: 'embedding',
          queryVector: queryEmbedding,
          numCandidates: this.NUM_CANDIDATES,
          limit: this.TOP_K,
          filter: filter,
        },
      },
      {
        $project: {
          _id: 1, commit: 1, repositoryId: 1,
          filePath: 1,
          language: 1,
          chunkType: 1,
          name: 1,
          content: 1,
          summary: 1,
          metadata: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ]);

    return results;
  }

  static async localVectorSearch(queryEmbedding, organizationId, snapshotIds) {
    const filter = { organizationId, snapshotId: { $in: snapshotIds } };
    // Load chunks from database (include embedding)
    const chunks = await CodeChunk.find(filter)
      .select('commit repositoryId filePath language chunkType name content summary metadata +embedding')
      .lean();

    return this.scoreChunks(queryEmbedding, chunks);
  }

  static scoreChunks(queryEmbedding, chunks) {
    if (chunks.length === 0) {
      return [];
    }

    // Local Cosine Similarity helper
    const cosineSimilarity = (vecA, vecB) => {
      if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) return 0;
      let dotProduct = 0;
      let normA = 0;
      let normB = 0;
      for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
      }
      if (normA === 0 || normB === 0) return 0;
      return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
    };

    // Score and rank chunks
    const scoredChunks = chunks
      .map((chunk) => {
        const score = cosineSimilarity(queryEmbedding, chunk.embedding);
        const { embedding, ...metadata } = chunk;
        return {
          ...metadata,
          score,
        };
      });

    // Sort descending
    scoredChunks.sort((a, b) => b.score - a.score);

    // Return top-K
    return scoredChunks.slice(0, this.TOP_K);
  }

  static async generateAnswer(query, context) {
    const result = await generate(query, [
      { id: 'E1', content: context, filePath: 'sample', metadata: { linesStart: 1, linesEnd: 1 } },
    ], async () => {});
    return result.claims.map(claim => claim.text).concat(result.questions).join('\n');
  }
}

export default QueryService;
