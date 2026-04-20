import { GoogleGenAI } from '@google/genai';
import env from '../config/env.js';

class EmbeddingService {
  static EMBEDDING_MODEL = 'gemini-embedding-001';
  static DIMENSIONS = 3072;
  static BATCH_SIZE = 100;
  static client = null;

  static getClient() {
    if (!this.client) {
      if (!env.GEMINI_API_KEY) {
        throw new Error('GEMINI_API_KEY is not configured.');
      }
      this.client = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    }
    return this.client;
  }

  /**
   * Generate embedding for a single text
   * @param {string} text - Text to embed
   * @param {'RETRIEVAL_DOCUMENT'|'RETRIEVAL_QUERY'} taskType
   */
  static async embedText(text, taskType = 'RETRIEVAL_DOCUMENT') {
    const ai = this.getClient();

    const result = await ai.models.embedContent({
      model: this.EMBEDDING_MODEL,
      contents: text,
      config: { taskType },
    });

    return result.embedding.values;
  }

  /**
   * Generate embeddings for multiple texts in batches
   * Uses RETRIEVAL_DOCUMENT task type for indexing
   */
  static async embedBatch(texts) {
    const ai = this.getClient();
    const allEmbeddings = [];

    // Process in batches
    for (let i = 0; i < texts.length; i += this.BATCH_SIZE) {
      const batch = texts.slice(i, i + this.BATCH_SIZE);

      const results = await Promise.all(
        batch.map(async (text) => {
          try {
            const result = await ai.models.embedContent({
              model: this.EMBEDDING_MODEL,
              contents: text,
              config: { taskType: 'RETRIEVAL_DOCUMENT' },
            });
            return result.embedding.values;
          } catch (error) {
            console.error(`Embedding failed for text (${text.slice(0, 50)}...):`, error.message);
            // Return zero vector on failure (will have low similarity)
            return new Array(this.DIMENSIONS).fill(0);
          }
        })
      );

      allEmbeddings.push(...results);

      // Rate limiting: brief pause between batches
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
