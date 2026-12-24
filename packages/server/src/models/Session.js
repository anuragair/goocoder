import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  githubState: String,
  githubUntil: Date,
  digest: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
  membershipId: mongoose.Schema.Types.ObjectId,
  expiresAt: { type: Date, required: true, expires: 0 },
});

export default mongoose.model('Session', schema);
