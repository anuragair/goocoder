import mongoose from 'mongoose';
import env from './env.js';

let isConnected = false;

const connectDB = async () => {
  if (isConnected) return;

  let uri = env.MONGODB_URI;

  // If using default localhost URI, check if it's reachable first
  if (uri === 'mongodb://localhost:27017/repobrain') {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 2000,
      });
      isConnected = true;
      console.log('✅ MongoDB connected: localhost');
      return;
    } catch {
      console.warn('⚠️  Local MongoDB not available — starting in-memory MongoDB...');
      // Fall through to in-memory
    }
  }

  // If no URI or localhost failed, try MongoMemoryServer
  if (!uri || uri === 'mongodb://localhost:27017/repobrain') {
    try {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      const mongod = await MongoMemoryServer.create();
      uri = mongod.getUri();
      console.log('✅ In-memory MongoDB started');

      // Clean shutdown
      process.on('SIGINT', async () => {
        await mongoose.disconnect();
        await mongod.stop();
        process.exit(0);
      });
    } catch (err) {
      console.error('❌ Cannot start database:', err.message);
      console.error('   Install mongodb-memory-server or set MONGODB_URI in .env');
      process.exit(1);
    }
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
    process.exit(1);
  }
};

mongoose.connection.on('disconnected', () => {
  isConnected = false;
  console.warn('⚠️  MongoDB disconnected');
});

export default connectDB;
