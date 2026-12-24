import Handover from '../models/Handover.js';
import { Types } from 'mongoose';
import Repository from '../models/Repository.js';
import CodeChunk from '../models/CodeChunk.js';
import QueryLog from '../models/QueryLog.js';

export async function schedule(filter, delivery) {
  const runId = new Types.ObjectId();
  const update = {
    $inc: { generation: 1 },
    $set: { runId, ingestionStatus: 'pending', ingestionProgress: {}, attempts: 0, nextAttempt: new Date() },
    $unset: { lease: 1, leaseUntil: 1 },
  };
  if (delivery) {
    filter = { ...filter, 'receipts.key': { $ne: delivery } };
    update.$push = { receipts: { $each: [{ key: delivery, runId }], $slice: -200 } };
  }
  const updated = await Repository.findOneAndUpdate(filter, update, { new: true });
  if (updated || !delivery) return updated;
  const existing = await Repository.findOne({ ...filter, 'receipts.key': delivery }).select('+receipts');
  const receipt = existing?.receipts.find(item => item.key === delivery);
  return receipt && { id: existing.id, runId: receipt.runId };
}

export async function disconnect(filter) {
  const repo = await Repository.findOneAndDelete(filter);
  if (!repo) return false;
  await Promise.all([
    Handover.deleteMany({ repoId: repo._id }),
    CodeChunk.deleteMany({ repositoryId: repo._id }),
    QueryLog.deleteMany({ organizationId: repo.organizationId, repositoryIds: repo._id }),
  ]);
  return true;
}
