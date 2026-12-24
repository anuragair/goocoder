import mongoose from 'mongoose';

const snapshot = new mongoose.Schema({
  commit: String, profile: String, branch: String, publishedAt: Date,
  chunks: Number, files: Number, reused: Number, skipped: Number,
});

const repositorySchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    installationId: Number,
    githubId: Number,
    generation: { type: Number, default: 1 },
    lease: { type: String, select: false },
    runId: { type: mongoose.Schema.Types.ObjectId, default: () => new mongoose.Types.ObjectId() },
    leaseUntil: Date,
    attempts: Number,
    nextAttempt: Date,
    receipts: {
      type: [{ key: String, runId: mongoose.Schema.Types.ObjectId }],
      select: false,
    },
    active: snapshot,
    history: [snapshot],
    name: {
      type: String,
      required: true,
      trim: true,
    },
    fullName: {
      type: String, // e.g. "owner/repo"
      required: true,
    },
    owner: {
      type: String,
      required: true,
    },
    description: {
      type: String,
      default: '',
    },
    defaultBranch: {
      type: String,
      default: 'main',
    },
    languages: [String],
    url: {
      type: String,
      required: true,
    },
    ingestionStatus: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'failed'],
      default: 'pending',
    },
    ingestionProgress: {
      totalFiles: { type: Number, default: 0 },
      processedFiles: { type: Number, default: 0 },
      totalChunks: { type: Number, default: 0 },
      errors: [String],
      skipped: Number, reused: Number, commit: String,
      exclusions: { type: Map, of: Number },
    },
    lastSyncedAt: {
      type: Date,
      default: null,
    },
    fileCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for org + repo name uniqueness
repositorySchema.index({ organizationId: 1, fullName: 1 }, { unique: true });

repositorySchema.index({ organizationId: 1, githubId: 1 }, {
  unique: true, partialFilterExpression: { githubId: { $type: 'number' } },
});
repositorySchema.index({ ingestionStatus: 1, nextAttempt: 1 });

const Repository = mongoose.model('Repository', repositorySchema);
export default Repository;
