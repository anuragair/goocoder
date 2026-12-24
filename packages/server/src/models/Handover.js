import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
  organizationId: { type: ObjectId, required: true },
  repoId: { type: ObjectId, required: true },
  author: { type: ObjectId, required: true },
  membershipId: ObjectId,
  snapshotId: { type: ObjectId, required: true },
  commit: String,
  fullName: String,
  title: String,
  manifest: mongoose.Schema.Types.Mixed,
  generationKey: String,
  status: { type: String, enum: ['queued', 'generating', 'draft', 'failed'], default: 'queued' },
  progress: { type: Number, default: 0 },
  lease: { type: String, select: false },
  leaseUntil: Date,
  failure: String,
  elapsedMs: Number,
  sections: [{
    key: String, heading: String, tokens: Number, attempts: Number,
    claims: [{ text: String, evidenceIds: [String] }],
    questions: [String],
    evidence: [{ id: String, filePath: String, content: String, commit: String, start: Number, end: Number }],
    review: { actor: ObjectId, at: Date },
    note: String, clientText: String,
  }],
}, { timestamps: true });
schema.index({ organizationId: 1, repoId: 1, createdAt: -1 });
schema.index({ status: 1, leaseUntil: 1 });
schema.index({ organizationId: 1, author: 1, generationKey: 1 }, { unique: true });
export default mongoose.model('Handover', schema);
