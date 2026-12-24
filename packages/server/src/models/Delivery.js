import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;
const party = { user: ObjectId, membership: ObjectId, name: String };
const stamp = { actor: String, at: Date };
const schema = new mongoose.Schema({
  organizationId: ObjectId, repoId: ObjectId, snapshotId: ObjectId, draft: ObjectId,
  revision: Number, commit: String, title: String, support: String,
  client: party, developer: party, publisher: party,
  sections: [{ heading: String, text: String, approved: stamp }],
  transfers: [{ provider: String, reference: String, confirmed: stamp }],
  checks: [{ ...stamp, outcome: String, minutes: Number, details: String }],
  status: { type: String, enum: ['pending', 'returned', 'accepted', 'withdrawn'], default: 'pending' },
  decision: { ...stamp, reason: String, exceptions: Boolean },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ organizationId: 1, 'client.membership': 1, createdAt: -1 });
schema.index({ draft: 1, revision: 1, 'client.membership': 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
export default mongoose.model('Delivery', schema);
