import { GoogleGenAI } from '@google/genai';
import CodeChunk from '../models/CodeChunk.js';
import QueryLog from '../models/QueryLog.js';
import EmbeddingService from './embedding.service.js';
import env from '../config/env.js';

class QueryService {
  static LLM_MODEL = 'gemini-2.5-flash-preview-04-17';
  static TOP_K = 10;
  static NUM_CANDIDATES = 150;

  static SYSTEM_PROMPT = `You are RepoBrain, an expert AI code assistant built to help developers understand codebases.

RULES:
1. Answer questions about the codebase using ONLY the provided context chunks below.
2. Always cite the file paths of the code you reference using \`backtick\` formatting.
3. If the context doesn't contain enough information to answer, say "I don't have enough context to answer that. Try connecting more repositories or rephrasing your question."
4. Format your responses with Markdown — use code blocks, headers, and lists for clarity.
5. When explaining code flow, describe it step-by-step.
6. Be concise but thorough. Engineers value precision.
7. If you see infrastructure files (Docker, K8s, Nginx), explain how they relate to the code architecture.`;

  /**
   * Full RAG pipeline: embed query → vector search → LLM generation
   */
  static async ask({ query, userId, organizationId, repositoryIds = [] }) {
    const startTime = Date.now();

    // 1. Embed the user's query
    const queryEmbedding = await EmbeddingService.embedQuery(query);

    // 2. Vector search in MongoDB
    const sources = await this.vectorSearch(queryEmbedding, organizationId, repositoryIds);

    // 3. Build context from top-K results
    const context = this.buildContext(sources);

    // 4. Generate answer with Gemini
    const response = await this.generateAnswer(query, context);

    const latencyMs = Date.now() - startTime;

    // 5. Log the query
    const sourceSummary = sources.map((s) => ({
      chunkId: s._id,
      filePath: s.filePath,
      name: s.name,
      score: s.score,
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
  static async vectorSearch(queryEmbedding, organizationId, repositoryIds = []) {
    // Build pre-filter
    const filter = {
      organizationId: organizationId,
    };

    if (repositoryIds.length > 0) {
      filter.repositoryId = { $in: repositoryIds };
    }

    try {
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
            _id: 1,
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
    } catch (error) {
      console.error('Vector search failed:', error.message);

      // Fallback: if vector search index isn't configured yet, or is only allowed in Atlas (local Mongo),
      // do a local vector similarity search as a high-quality fallback
      if (
        error.message.includes('vector_index') ||
        error.message.toLowerCase().includes('atlas') ||
        error.codeName === 'InvalidPipelineOperator'
      ) {
        console.warn('⚠️  Vector search index not configured or not on MongoDB Atlas. Using local vector similarity fallback.');
        return this.localVectorSearch(queryEmbedding, organizationId, repositoryIds);
      }

      throw error;
    }
  }

  /**
   * Fallback in-memory vector search when Atlas Vector Search isn't available
   */
  static async localVectorSearch(queryEmbedding, organizationId, repositoryIds = []) {
    try {
      const filter = { organizationId };
      if (repositoryIds.length > 0) {
        filter.repositoryId = { $in: repositoryIds };
      }

      // Load chunks from database (include embedding)
      const chunks = await CodeChunk.find(filter)
        .select('filePath language chunkType name content summary metadata +embedding')
        .lean();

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
          // Delete embedding before returning
          delete chunk.embedding;
          return {
            ...chunk,
            score,
          };
        });

      // Sort descending
      scoredChunks.sort((a, b) => b.score - a.score);

      // Return top-K
      return scoredChunks.slice(0, this.TOP_K);
    } catch (err) {
      console.error('Local vector search fallback failed:', err.message);
      // Degrade to original simple text find
      return this.textFallbackSearch(organizationId, repositoryIds);
    }
  }

  /**
   * Fallback text search when vector index isn't available
   */
  static async textFallbackSearch(organizationId, repositoryIds) {
    const filter = { organizationId };
    if (repositoryIds.length > 0) {
      filter.repositoryId = { $in: repositoryIds };
    }

    return CodeChunk.find(filter)
      .select('filePath language chunkType name content summary metadata')
      .limit(this.TOP_K)
      .lean();
  }

  /**
   * Build an LLM context window from retrieved chunks
   */
  static buildContext(sources) {
    if (sources.length === 0) {
      return 'No relevant code chunks found in the indexed repositories.';
    }

    return sources
      .map((source, i) => {
        const header = `--- Source ${i + 1}: ${source.filePath} ${source.name ? `(${source.name})` : ''} ---`;
        const meta = [
          `Language: ${source.language}`,
          `Type: ${source.chunkType}`,
          source.score ? `Relevance: ${(source.score * 100).toFixed(1)}%` : '',
        ]
          .filter(Boolean)
          .join(' | ');

        return `${header}\n${meta}\n\n${source.content}`;
      })
      .join('\n\n');
  }

  /**
   * Generate answer using Gemini or OpenAI LLM
   */
  static async generateAnswer(query, context) {
    const provider = env.AI_PROVIDER || 'gemini';

    try {
      if (provider === 'openai') {
        const { default: OpenAI } = await import('openai');
        if (!env.OPENAI_API_KEY) {
          throw new Error('OPENAI_API_KEY is not configured.');
        }
        const openai = new OpenAI({ apiKey: env.OPENAI_API_KEY });
        const model = env.LLM_MODEL || 'gpt-4o-mini';

        const result = await openai.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: this.SYSTEM_PROMPT },
            {
              role: 'user',
              content: `--- CODEBASE CONTEXT ---\n${context}\n--- END CONTEXT ---\n\nUSER QUESTION: ${query}\n\nProvide a helpful, well-structured answer based ONLY on the context above.`,
            },
          ],
        });

        return result.choices[0].message.content;
      } else {
        const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
        const model = env.LLM_MODEL || this.LLM_MODEL;

        const prompt = `${this.SYSTEM_PROMPT}

--- CODEBASE CONTEXT ---
${context}
--- END CONTEXT ---

USER QUESTION: ${query}

Provide a helpful, well-structured answer based ONLY on the context above.`;

        const result = await ai.models.generateContent({
          model,
          contents: prompt,
        });

        return result.text;
      }
    } catch (error) {
      console.error(`${provider.toUpperCase()} LLM generation failed:`, error.message);
      return `I encountered an error while generating a response from ${provider}. Please check the server configuration and try again.`;
    }
  }
}

export default QueryService;
