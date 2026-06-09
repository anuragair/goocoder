import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import env from '../config/env.js';

class EmbeddingService {
  static BATCH_SIZE = 100;
  static client = null;
  static openaiClient = null;

  static getDimensions() {
    const provider = env.AI_PROVIDER || 'gemini';
    if (provider === 'openai') {
      const model = env.EMBEDDING_MODEL || 'text-embedding-3-small';
      if (model === 'text-embedding-3-small') return 1536;
      if (model === 'text-embedding-3-large') return 3072;
      return 1536;
    } else {
      const model = env.EMBEDDING_MODEL || 'gemini-embedding-001';
      // gemini-embedding-001 is 768 dimensions
      return 768;
    }
  }

  static getClient() {
    const provider = env.AI_PROVIDER || 'gemini';
    if (provider === 'openai') {
      if (!this.openaiClient) {
        if (!env.OPENAI_API_KEY) {
          throw new Error('OPENAI_API_KEY is not configured.');
        }
        this.openaiClient = new OpenAI({ apiKey: env.OPENAI_API_KEY });
      }
      return this.openaiClient;
    } else {
      if (!this.client) {
        if (!env.GEMINI_API_KEY) {
          throw new Error('GEMINI_API_KEY is not configured.');
        }
        this.client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
      }
      return this.client;
    }
  }

  /**
   * Generate embedding for a single text
   * @param {string} text - Text to embed
   * @param {'RETRIEVAL_DOCUMENT'|'RETRIEVAL_QUERY'} taskType
   */
  static async embedText(text, taskType = 'RETRIEVAL_DOCUMENT') {
    const provider = env.AI_PROVIDER || 'gemini';
    const ai = this.getClient();

    if (provider === 'openai') {
      const model = env.EMBEDDING_MODEL || 'text-embedding-3-small';
      const result = await ai.embeddings.create({
        model,
        input: text,
      });
      return result.data[0].embedding;
    } else {
      const model = env.EMBEDDING_MODEL || 'gemini-embedding-001';
      const result = await ai.models.embedContent({
        model,
        contents: text,
        config: { taskType },
      });
      return result.embedding.values;
    }
  }

  /**
   * Generate embeddings for multiple texts in batches
   * Uses RETRIEVAL_DOCUMENT task type for indexing
   */
  static async embedBatch(texts) {
    const provider = env.AI_PROVIDER || 'gemini';
    const ai = this.getClient();
    const allEmbeddings = [];
    const dimensions = this.getDimensions();

    if (provider === 'openai') {
      const model = env.EMBEDDING_MODEL || 'text-embedding-3-small';
      for (let i = 0; i < texts.length; i += this.BATCH_SIZE) {
        const batch = texts.slice(i, i + this.BATCH_SIZE);
        try {
          const result = await ai.embeddings.create({
            model,
            input: batch,
          });
          const embeddings = result.data.map((d) => d.embedding);
          allEmbeddings.push(...embeddings);
        } catch (error) {
          console.error(`OpenAI batch embedding failed for batch starting at index ${i}:`, error.message);
          // Fallback individually
          const fallbackResults = await Promise.all(
            batch.map(async (text) => {
              try {
                const res = await ai.embeddings.create({
                  model,
                  input: text,
                });
                return res.data[0].embedding;
              } catch (err) {
                console.error(`Individual fallback embedding failed:`, err.message);
                return new Array(dimensions).fill(0);
              }
            })
          );
          allEmbeddings.push(...fallbackResults);
        }

        if (i + this.BATCH_SIZE < texts.length) {
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }
      return allEmbeddings;
    }

    // Gemini provider
    for (let i = 0; i < texts.length; i += this.BATCH_SIZE) {
      const batch = texts.slice(i, i + this.BATCH_SIZE);

      const results = await Promise.all(
        batch.map(async (text) => {
          try {
            const model = env.EMBEDDING_MODEL || 'gemini-embedding-001';
            const result = await ai.models.embedContent({
              model,
              contents: text,
              config: { taskType: 'RETRIEVAL_DOCUMENT' },
            });
            return result.embedding.values;
          } catch (error) {
            console.error(`Embedding failed for text (${text.slice(0, 50)}...):`, error.message);
            return new Array(dimensions).fill(0);
          }
        })
      );

      allEmbeddings.push(...results);

      if (i + this.BATCH_SIZE < texts.length) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }

    return allEmbeddings;
  }

  /**
   * Embed a user query for search
   * Uses RETRIEVAL_QUERY task type for better search alignment
   */
  static async embedQuery(query) {
    return this.embedText(query, 'RETRIEVAL_QUERY');
  }
}

export default EmbeddingService;
