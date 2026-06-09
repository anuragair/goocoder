import dotenv from 'dotenv';
dotenv.config({ path: '../../.env' });

const env = {
  PORT: process.env.PORT || 5000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/repobrain',
  JWT_SECRET: process.env.JWT_SECRET || 'dev-secret-change-in-production',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  AI_PROVIDER: process.env.AI_PROVIDER || 'gemini',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
  LLM_MODEL: process.env.LLM_MODEL || '',
  EMBEDDING_MODEL: process.env.EMBEDDING_MODEL || '',
  GITHUB_PAT: process.env.GITHUB_PAT || '',
  REDIS_URL: process.env.REDIS_URL || '',
};

// Validate critical vars in production
if (env.NODE_ENV === 'production') {
  const required = ['MONGODB_URI', 'JWT_SECRET'];
  for (const key of required) {
    if (!env[key]) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
  }

  if (env.AI_PROVIDER === 'openai') {
    if (!env.OPENAI_API_KEY) {
      throw new Error('Missing required environment variable: OPENAI_API_KEY (required when AI_PROVIDER is openai)');
    }
  } else {
    if (!env.GEMINI_API_KEY) {
      throw new Error('Missing required environment variable: GEMINI_API_KEY (required when AI_PROVIDER is gemini)');
    }
  }
}

export default env;
