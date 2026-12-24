import { fixtures, workflows, unknowns } from './pilot.js';
import { generate, lexicalRank, fuse, manifest, validateDraft } from '../src/services/grounding.js';
import Embedding from '../src/services/embedding.service.js';
import { digest } from '../src/services/access.js';

process.env.LOCAL_INDEX = 'true';
const live = process.argv.includes('--live');
const { EVAL_PROVIDER: provider, EVAL_MODEL: model, EVAL_API_KEY: key } = process.env;
if (live && (!['openai', 'gemini', 'anthropic'].includes(provider) || !model || !key)) {
  throw new Error('Live evaluation requires EVAL_PROVIDER, EVAL_MODEL and EVAL_API_KEY.');
}
const config = manifest(live ? { provider, model } : null);
if (Embedding.local !== true) throw new Error('Run the offline benchmark in development mode.');
const commit = digest(JSON.stringify([fixtures, workflows, unknowns]));
const chunks = fixtures.map(([, filePath, content], index) => ({
  _id: index, repositoryId: 'synthetic', filePath, content, commit, metadata: { linesStart: 1, linesEnd: 1 },
}));
const examples = [
  ...fixtures.map(([category, , , question], id) => [category, question, [id]]),
  ...workflows.map(([question, ...ids]) => ['workflow', question, ids]),
  ...unknowns.map(question => ['unknown', question, []]),
];
const embeddings = await Embedding.embedBatch(chunks.map(item => item.filePath + '\n' + item.content));
const norm = vector => Math.hypot(...vector);
const totals = {};
const failures = [];
let references = 0;
let supported = 0;
let claims = 0;
for (const [category, question, expected] of examples) {
  const scores = totals[category] ??= { count: 0, lexical: 0, vector: 0, hybrid: 0, abstained: 0 };
  scores.count++;
  const query = await Embedding.embedQuery(question);
  const vector = embeddings.map((values, index) => ({
    ...chunks[index],
    score: values.reduce((sum, value, i) => sum + value * query[i], 0) / (norm(values) * norm(query)),
  })).filter(row => row.score > 0).sort((a, b) => b.score - a.score).slice(0, 30);
  const lexical = lexicalRank(question, chunks);
  const hybrid = fuse(lexical, vector);
  const draft = await generate(question, hybrid, async () => {}, config, undefined, live ? key : undefined);
  if (live) console.log(JSON.stringify({ category, question, expected, draft }));
  if (validateDraft(draft, hybrid)) references++;
  if (!draft.claims.length) scores.abstained++;
  for (const claim of draft.claims) {
    claims++;
    if (!live && hybrid.some(item => expected.includes(item._id) && claim.evidenceIds.includes(item.id) &&
        item.content.includes(claim.text))) supported++;
  }
  if (!expected.length) {
    if (draft.claims.length) failures.push(question);
    continue;
  }
  for (const [name, ranking] of Object.entries({ lexical, vector, hybrid })) {
    const recall = expected.filter(id => ranking.slice(0, 10).some(item => item._id === id)).length / expected.length;
    scores[name] += recall;
    if (name === 'hybrid' && recall < 1) failures.push(question);
  }
}
const answerable = examples.length - unknowns.length;
const recall = Object.values(totals).reduce((sum, row) => sum + row.hybrid, 0) / answerable;
const abstention = totals.unknown.abstained / unknowns.length;
console.table(Object.fromEntries(Object.entries(totals).map(([label, row]) => [label, {
  count: row.count, lexical: row.lexical / row.count, vector: row.vector / row.count,
  hybrid: row.hybrid / row.count, abstained: row.abstained,
}])));
console.log({ dataset: 'pilot-v1', commit, config, recall, abstention, references, claims,
  ...(!live && { supported, exactExtractPrecision: supported / claims }), failures });
console.log('Release requires separate human claim review and live model evaluation.');
if (recall < 0.85 || abstention < 0.85 || references !== examples.length) process.exitCode = 1;
