import mongoose from 'mongoose';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { fail } from './access.js';

export const providers = {
  openai: { label: 'OpenAI', model: 'gpt-4o-mini' },
  gemini: { label: 'Google Gemini', model: 'gemini-3.1-flash-lite' },
  anthropic: { label: 'Anthropic', model: 'claude-sonnet-5-5' },
};

const credential = new mongoose.Schema({
  iv: String, ciphertext: String, tag: String, model: String,
}, { _id: false });
const schema = new mongoose.Schema({
  _id: mongoose.Schema.Types.ObjectId,
  active: String,
  openai: credential, gemini: credential, anthropic: credential,
});
const Preferences = mongoose.model('ProviderPreferences', schema);

function encryptionKey() {
  const key = process.env.PROVIDER_ENCRYPTION_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(key)) fail(503, 'Provider key storage needs server configuration.');
  return Buffer.from(key, 'hex');
}

function validate(provider) {
  if (typeof provider !== 'string' || !Object.hasOwn(providers, provider)) fail(400, 'Unknown provider.');
}

export async function settings(userId) {
  const record = await Preferences.findById(userId);
  return {
    active: record?.active || null,
    configured: /^[a-f0-9]{64}$/i.test(process.env.PROVIDER_ENCRYPTION_KEY || ''),
    providers: Object.entries(providers).map(([id, { label, model }]) => ({
      id, label, model: record?.[id]?.model || model, saved: Boolean(record?.[id]),
    })),
  };
}

export async function saveProvider(userId, provider, body) {
  validate(provider);
  const key = typeof body.key === 'string' && body.key.trim();
  const model = body.model || providers[provider].model;
  if (!key || !/^[!-~]{12,1024}$/.test(key) || typeof model !== 'string' || !/^[\w.-]{1,100}$/.test(model)) {
    fail(400, 'Enter a valid API key and model ID.');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(userId + '/' + provider));
  const ciphertext = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  const value = { iv: iv.toString('base64'), ciphertext: ciphertext.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), model };
  await Preferences.updateOne({ _id: userId }, { $set: { [provider]: value, active: provider } }, { upsert: true });
}

export async function activate(userId, provider) {
  validate(provider);
  const result = await Preferences.updateOne({ _id: userId, [provider]: { $exists: true } }, { active: provider });
  if (!result.matchedCount) fail(404, 'Save a key before selecting this provider.');
}

export async function removeProvider(userId, provider) {
  validate(provider);
  await Preferences.updateOne({ _id: userId }, [
    { $set: { active: { $cond: [{ $eq: ['$active', provider] }, null, '$active'] } } },
    { $unset: provider },
  ]);
}

export async function personalProvider(userId) {
  const record = await Preferences.findById(userId);
  if (!record?.active) return null;
  const provider = record.active;
  const value = record[provider];
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(value.iv, 'base64'));
  cipher.setAAD(Buffer.from(userId + '/' + provider));
  cipher.setAuthTag(Buffer.from(value.tag, 'base64'));
  const key = Buffer.concat([cipher.update(Buffer.from(value.ciphertext, 'base64')), cipher.final()]);
  return { provider, model: value.model, key: key.toString('utf8') };
}
