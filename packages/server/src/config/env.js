import dotenv from 'dotenv';
dotenv.config({ path: '../../.env' });

const env = {
  hosted: process.env.VERCEL === '1' && Boolean(process.env.TURSO_DATABASE_URL),
  PORT: process.env.PORT || 5000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/repobrain',
  AI_PROVIDER: process.env.AI_PROVIDER || 'gemini',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
  LLM_MODEL: process.env.LLM_MODEL || '',
  EMBEDDING_MODEL: process.env.EMBEDDING_MODEL || '',
  REDIS_URL: process.env.REDIS_URL || '',
};

if (!['gemini', 'openai'].includes(env.AI_PROVIDER)) {
  throw new Error(`Unsupported AI_PROVIDER: ${env.AI_PROVIDER}`);
}

// Validate critical vars in production
if (env.NODE_ENV === 'production' && !env.hosted) {
  const required = ['MONGODB_URI', 'REDIS_URL'];
  for (const key of required) {
    if (!process.env[key]) {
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
