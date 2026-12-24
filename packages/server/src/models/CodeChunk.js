import mongoose from 'mongoose';

const codeChunkSchema = new mongoose.Schema(
  {
    repositoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repository',
      required: true,
      index: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    snapshotId: mongoose.Schema.Types.ObjectId,
    commit: String,
    blobSha: String,
    contentHash: String,
    filePath: {
      type: String,
      required: true,
    },
    language: {
      type: String,
      default: 'unknown',
      index: true,
    },
    chunkType: {
      type: String,
      enum: ['function', 'class', 'method', 'interface', 'file', 'infra', 'comment', 'config'],
      default: 'file',
    },
    name: {
      type: String, // Function/class name
      default: null,
    },
    content: {
      type: String,
      required: true,
    },
    summary: {
      type: String, // AI-generated summary
      default: null,
    },
    metadata: {
      parentClass: { type: String, default: null },
      imports: [String],
      linesStart: Number,
      linesEnd: Number,
      signature: String,
    },
    // Vector embedding — stored as array of floats
    // Will use BinData in production via Atlas Vector Search
    embedding: {
      type: [Number],
      default: [],
      select: false, // Don't return embeddings in normal queries
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for efficient vector search pre-filtering
codeChunkSchema.index({ organizationId: 1, repositoryId: 1 });
codeChunkSchema.index({ repositoryId: 1, filePath: 1 });

codeChunkSchema.index({ snapshotId: 1, filePath: 1, blobSha: 1 });
const CodeChunk = mongoose.model('CodeChunk', codeChunkSchema);
export default CodeChunk;
