import mongoose from 'mongoose';

const repositorySchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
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

const Repository = mongoose.model('Repository', repositorySchema);
export default Repository;
