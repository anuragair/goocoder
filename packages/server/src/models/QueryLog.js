import mongoose from 'mongoose';

const queryLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    query: {
      type: String,
      required: true,
    },
    response: {
      type: String,
      default: '',
    },
    sources: [
      {
        chunkId: mongoose.Schema.Types.ObjectId,
        commit: String, repositoryId: mongoose.Schema.Types.ObjectId, linesStart: Number, linesEnd: Number,
        filePath: String,
        name: String,
        score: Number,
        snippet: String,
      },
    ],
    repositoryIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Repository',
      },
    ],
    latencyMs: {
      type: Number,
      default: 0,
    },
    feedback: {
      type: String,
      enum: ['helpful', 'not_helpful', null],
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const QueryLog = mongoose.model('QueryLog', queryLogSchema);
export default QueryLog;
