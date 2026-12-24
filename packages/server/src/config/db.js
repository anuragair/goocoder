import mongoose from 'mongoose';
import env from './env.js';

let isConnected = false;
let mongod = null;

const connectDB = async () => {
  if (isConnected) return;

  let uri = env.MONGODB_URI;

  if (env.NODE_ENV === 'test' && !process.env.MONGODB_URI) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongod = await MongoMemoryServer.create();
    uri = mongod.getUri();
  }

  try {
    const conn = await mongoose.connect(uri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });

    isConnected = true;
    console.log(`✅ MongoDB connected: ${conn.connection.host}`);
  } catch (error) {
    console.error('❌ MongoDB connection error:', error.message);
    throw error;
  }
};

export const closeDB = async () => {
  await mongoose.disconnect();
  isConnected = false;
  if (mongod) {
    await mongod.stop();
    mongod = null;
  }
};

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  console.warn('⚠️  MongoDB disconnected');
});

export default connectDB;
