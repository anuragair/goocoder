import { useEffect, useState } from 'react';
import { Check, KeyRound } from 'lucide-react';
import Header from '../components/layout/Header.jsx';
import Button from '../components/ui/Button.jsx';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const endpoint = '/v1/providers';
const field = 'mt-2 block w-full rounded-lg border border-surface-600 bg-surface-950 px-3 py-2 text-slate-100';

export default function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState(null);
  const [editing, setEditing] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function load() {
    setSettings((await api.get(endpoint)).data);
  }
  useEffect(() => { load().catch(() => setMessage('Could not load your provider settings.')); }, []);

  async function change(operation, success) {
    setBusy(true);
    setMessage('');
    try {
      await operation();
      setEditing('');
      await load();
      setMessage(success);
    } catch (error) {
      setMessage(error.response?.data?.message || 'Unable to save settings. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function save(event, id) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    form.reset();
    change(() => api.put(endpoint + '/' + id, body), 'Key saved and selected. The next generation will use it.');
  }

  return (
    <div>
      <Header title="Settings" />
      <div className="max-w-4xl p-5 md:p-9 space-y-5 text-sm">
        <h2 className="text-2xl font-semibold">AI providers</h2>
        <p className="text-slate-400 leading-6 break-words">
          Keys belong to {user.email} across workspaces. Chat and documentation send selected source excerpts
          to your active provider and use your billing account. Repository indexing uses the server configuration.
        </p>
        {settings && !settings.configured && <p role="alert">The server needs a key encryption secret before you can save credentials.</p>}
        {message && <p role="status" className="text-indigo-200">{message}</p>}
        {settings?.providers.map(({ id, label, model, saved }) => (
          <section key={id} className="p-5 rounded-xl border border-surface-700 bg-surface-900">
            <div className="flex items-center flex-wrap gap-3">
              <KeyRound size={18} className="text-indigo-300" />
              <div className="mr-auto">
                <h3 className="font-semibold">{label}</h3>
                <p className="mt-1 text-xs text-slate-400">{saved ? model : 'No key saved'}</p>
              </div>
              {settings.active === id ? (
                <span className="flex gap-1 items-center text-emerald-300"><Check size={16} /> Active</span>
              ) : saved && <Button disabled={busy} size="sm" onClick={() =>
                change(() => api.post(endpoint + '/' + id + '/activate'), label + ' selected.')}>Use</Button>}
              <Button size="sm" variant="secondary" disabled={busy || !settings.configured}
                aria-label={(saved ? 'Replace ' : 'Add ') + label + ' key'}
                onClick={() => setEditing(editing === id ? '' : id)}>
                {editing === id ? 'Cancel' : saved ? 'Replace key' : 'Add key'}
              </Button>
              {saved && <button disabled={busy} className="text-red-300" onClick={() => {
                if (window.confirm('Remove your ' + label + ' key?')) {
                  change(() => api.delete(endpoint + '/' + id), label + ' key removed.');
                }
              }}>Remove</button>}
            </div>
            {editing === id && (
              <form className="mt-5 space-y-4" onSubmit={event => save(event, id)}>
                <label className="block">Model ID<input className={field} name="model" defaultValue={model} required /></label>
                <label className="block">API key<input className={field} type="password" name="key" autoComplete="off" required minLength={12} maxLength={1024} /></label>
                <Button type="submit" disabled={busy}>Save and use</Button>
              </form>
            )}
          </section>
        ))}
        {settings && !settings.active && <p className="text-slate-400">Using the server default. The hosted app returns source excerpts until you select a provider.</p>}
      </div>
    </div>
  );
}
