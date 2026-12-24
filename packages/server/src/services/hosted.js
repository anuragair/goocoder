import { waitUntil } from '@vercel/functions';
import { processDraft } from './documentation.js';
import Ingestion from './ingestion.service.js';
import Repository from '../models/Repository.js';
import env from '../config/env.js';

// Only schedule work scoped to the authorized request. Database leases prevent
// concurrent invocations from publishing over a later sync or draft.
export function runIndex(repo) {
  if (!env.hosted || !repo) return;
  const expired = repo.ingestionStatus === 'in_progress' && repo.leaseUntil < new Date();
  if (!expired && repo.ingestionStatus !== 'pending') return;
  waitUntil((async () => {
    if (expired) {
      await Repository.updateOne({ _id: repo._id, generation: repo.generation,
        ingestionStatus: 'in_progress', leaseUntil: { $lt: new Date() } },
      { $set: { ingestionStatus: 'pending' }, $unset: { lease: 1 } });
    }
    await Ingestion.ingestRepository(repo._id, repo.generation);
  })().catch(error => console.error('Index failed', error.cause?.code || error.cause?.status || error.name)));
}

export function runDraft(draft) {
  if (!env.hosted || !(draft.status === 'queued' ||
      (draft.status === 'generating' && draft.leaseUntil < new Date()))) return;
  waitUntil(processDraft(draft._id).catch(error => console.error('Draft failed', error.name)));
}
