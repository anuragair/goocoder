import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: Number,
  organizationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  account: { type: String, required: true },
}, { timestamps: true });

export default mongoose.model('Installation', schema);
