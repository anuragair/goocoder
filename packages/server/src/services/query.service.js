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

      // Fallback: if vector search index isn't configured yet,
      // do a basic text search as a degraded fallback
      if (error.message.includes('vector_index') || error.codeName === 'InvalidPipelineOperator') {
        console.warn('⚠️  Vector search index not configured. Using text fallback.');
        return this.textFallbackSearch(organizationId, repositoryIds);
      }

      throw error;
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
   * Generate answer using Gemini LLM
   */
  static async generateAnswer(query, context) {
    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

    const prompt = `${this.SYSTEM_PROMPT}

--- CODEBASE CONTEXT ---
${context}
--- END CONTEXT ---

USER QUESTION: ${query}

Provide a helpful, well-structured answer based ONLY on the context above.`;

    try {
      const result = await ai.models.generateContent({
        model: this.LLM_MODEL,
        contents: prompt,
      });

      return result.text;
    } catch (error) {
      console.error('LLM generation failed:', error.message);
      return 'I encountered an error while generating a response. Please try again.';
    }
  }
}

export default QueryService;
