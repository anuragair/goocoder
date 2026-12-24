import { useAuth } from '../context/AuthContext.jsx';
import { useState, useEffect } from 'react';
import Header from '../components/layout/Header.jsx';
import Button from '../components/ui/Button.jsx';
import Badge from '../components/ui/Badge.jsx';
import Modal from '../components/ui/Modal.jsx';
import Input from '../components/ui/Input.jsx';
import LoadingSpinner from '../components/ui/LoadingSpinner.jsx';
import {
  Plus,
  GitFork,
  Link2,
  Github,
  RefreshCw,
  Trash2,
  ExternalLink,
  Code2,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import api from '../lib/api.js';
import { timeAgo } from '../lib/utils.js';

const statusConfig = {
  pending: { color: 'warning', icon: Clock, label: 'Pending' },
  in_progress: { color: 'accent', icon: Loader2, label: 'Ingesting' },
  completed: { color: 'success', icon: CheckCircle2, label: 'Ready' },
  failed: { color: 'error', icon: AlertCircle, label: 'Failed' },
};

export default function ReposPage() {
  const { user, canManage } = useAuth();
  const [repos, setRepos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(() => canManage && !!sessionStorage.getItem('connectRepo'));
  const [repoUrl, setRepoUrl] = useState(() => sessionStorage.getItem('connectRepo') || '');
  const [integration, setIntegration] = useState(null);
  const [installation, setInstallation] = useState('');
  const [available, setAvailable] = useState([]);
  const [selected, setSelected] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const github = '/integrations/github';

  async function loadInstallations() {
    const response = await api.get(github);
    setIntegration(response.data);
  }

  useEffect(() => {
    sessionStorage.removeItem('connectRepo');
    fetchRepos();
    if (!canManage) return;
    const params = new URLSearchParams(window.location.search);
    async function initialize() {
      if (params.has('code') || params.has('installation_id')) {
        window.history.replaceState(null, '', '/repos');
        await api.post(github + '/callback', {
          code: params.get('code'), state: params.get('state'),
          installationId: Number(params.get('installation_id')),
        });
        setShowModal(true);
      }
      await loadInstallations();
    }
    initialize().catch(err => setError(err.response?.data?.message || 'Could not verify GitHub installation.'));
  }, [canManage]);

  useEffect(() => {
    if (!repos.some(repo => ['pending', 'in_progress'].includes(repo.ingestionStatus))) return;
    const timer = setTimeout(fetchRepos, 5000);
    return () => clearTimeout(timer);
  }, [repos]);

  useEffect(() => {
    if (!installation) return;
    const controller = new AbortController();
    api.get(github + '/' + installation + '/repositories', { signal: controller.signal })
      .then(response => setAvailable(response.data))
      .catch(err => {
        if (!controller.signal.aborted) setError(err.response?.data?.message || 'Could not load repositories.');
      });
    return () => controller.abort();
  }, [installation]);

  async function install() {
    try {
      const response = await api.post(github + '/start');
      window.location.assign(response.data.url);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to start GitHub authorization.');
    }
  }

  async function unlink() {
    if (!window.confirm('Disconnect this installation and remove its indexed repositories from the workspace?')) return;
    try {
      await api.delete(github + '/' + installation);
      setInstallation('');
      setAvailable([]);
      setSelected('');
      await loadInstallations();
      await fetchRepos();
    } catch {
      setError('Could not disconnect installation.');
    }
  }

  const fetchRepos = async () => {
    try {
      const res = await api.get('/repos');
      setRepos(res.data.data.repos);
    } catch (err) {
      setError('Unable to load repositories. Refresh and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleConnect = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      await api.post('/repos', installation
        ? { installationId: Number(installation), githubId: Number(selected) }
        : { repoUrl });
      setShowModal(false);
      setRepoUrl('');
      setSelected('');
      fetchRepos();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to connect repository.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSync = async (repoId) => {
    try {
      await api.post(`/repos/${repoId}/sync`);
      fetchRepos();
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to sync. Try again.');
    }
  };

  const handleDelete = async (repoId) => {
    if (!window.confirm('Delete this repository and all its indexed data?')) return;
    try {
      await api.delete(`/repos/${repoId}`);
      setRepos((prev) => prev.filter((r) => r._id !== repoId));
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to disconnect. Try again.');
    }
  };

  return (
    <div className="min-h-screen">
      <Header title="Repositories" subtitle="Connect and manage your GitHub repositories" />

      <div className="p-4 md:p-8 max-w-7xl">
        {error && !showModal && <p role="alert" className="text-red-300 mb-4">{error}</p>}
        {/* Action bar */}
        <div className="flex items-center flex-wrap gap-3 justify-between mb-6">
          <p className="text-sm text-slate-400">
            {repos.length} {repos.length === 1 ? 'repository' : 'repositories'} connected
          </p>
          {canManage && <Button icon={Plus} onClick={() => setShowModal(true)}>
            Connect Repository
          </Button>}
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <LoadingSpinner size="lg" />
          </div>
        ) : repos.length === 0 ? (
          /* Empty state */
          <div className="glass-card p-5 md:p-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-surface-800 flex items-center justify-center mx-auto mb-5">
              <GitFork className="w-8 h-8 text-surface-500" />
            </div>
            <h3 className="text-lg font-semibold text-white mb-2">
              No repositories connected
            </h3>
            <p className="text-sm text-slate-400 mb-6 max-w-md mx-auto">
              {canManage ? 'Connect your first GitHub repository.' : 'Ask your workspace owner for repository access.'}
            </p>
            {canManage && <Button icon={Plus} onClick={() => setShowModal(true)}>
              Connect your first repo
            </Button>}
          </div>
        ) : (
          /* Repo cards grid */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 stagger-children">
            {repos.map((repo) => {
              const status = statusConfig[repo.ingestionStatus] || statusConfig.pending;
              return (
                <div key={repo._id} className="glass-card p-5 group">
                  {/* Header */}
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-surface-800 flex items-center justify-center shrink-0">
                        <GitFork className="w-5 h-5 text-brand-400" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-white truncate">
                          {repo.name}
                        </h3>
                        <p className="text-xs text-slate-500 truncate">
                          {repo.fullName}
                        </p>
                      </div>
                    </div>
                    <Badge color={status.color} dot>
                      {status.label}
                    </Badge>
                  </div>

                  {/* Progress bar (if ingesting) */}
                  {repo.ingestionStatus === 'in_progress' && (
                    <div className="mb-4">
                      <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                        <span>Ingesting files...</span>
                        <span>
                          {repo.ingestionProgress?.processedFiles || 0}/
                          {repo.ingestionProgress?.totalFiles || '?'}
                        </span>
                      </div>
                      <div className="h-1.5 bg-surface-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-brand-500 to-accent-500 rounded-full transition-all duration-500 shimmer"
                          style={{
                            width: `${
                              repo.ingestionProgress?.totalFiles
                                ? (repo.ingestionProgress.processedFiles / repo.ingestionProgress.totalFiles) * 100
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {repo.active && (
                    <details className="mb-4 text-xs text-slate-300">
                      <summary className="cursor-pointer">
                        {repo.active.branch} · <code>{repo.active.commit.slice(0, 9)}</code> · {repo.active.files} files
                      </summary>
                      <p className="my-2">{repo.active.reused} reused · {repo.active.skipped} skipped</p>
                      {Object.entries(repo.ingestionProgress?.exclusions || {}).map(([reason, count]) =>
                        <p key={reason}>{reason} · {count}</p>)}
                      {repo.history.map(snapshot => (
                        <a key={snapshot._id} className="block py-1 text-indigo-300 hover:underline"
                          target="_blank" rel="noreferrer" href={repo.url + '/commit/' + snapshot.commit}>
                          {snapshot.commit.slice(0, 9)} · {new Date(snapshot.publishedAt).toLocaleString()}
                        </a>
                      ))}
                    </details>
                  )}
                  {repo.ingestionProgress?.errors?.length > 0 &&
                    <p className="text-amber-300 mb-3 text-xs">{repo.ingestionProgress.errors[0]}</p>}
                  {/* Stats row */}
                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mb-4">
                    <span className="flex items-center gap-1">
                      <Code2 className="w-3.5 h-3.5" />
                      {repo.active?.chunks || 0} chunks
                    </span>
                    {repo.lastSyncedAt && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {timeAgo(repo.lastSyncedAt)}
                      </span>
                    )}
                  </div>

                  {repo.active && user.role !== 'viewer' && (
                    <a href={'/documentation?repo=' + repo._id} className="block text-sm text-indigo-300 mb-4 hover:underline">Open documentation →</a>
                  )}
                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-surface-700/50">
                    {canManage && <Button
                      variant="ghost"
                      size="sm"
                      icon={RefreshCw}
                      onClick={() => handleSync(repo._id)}
                    >
                      Sync
                    </Button>}
                    <a
                      href={repo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-400 hover:text-white rounded-lg hover:bg-surface-800 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      GitHub
                    </a>
                    {canManage && <button
                      aria-label={"Disconnect " + repo.fullName}
                      onClick={() => handleDelete(repo._id)}
                      className="ml-auto p-1.5 rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-80 group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Connect Repository Modal */}
      <Modal
        isOpen={showModal}
        onClose={() => { setShowModal(false); setError(''); }}
        title="Connect Repository"
      >
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleConnect} className="space-y-4">
          {user.role === 'owner' && integration?.configured && (
            <Button type="button" variant="secondary" icon={Github} onClick={install}
              disabled={!integration?.configured}>Install GitHub App</Button>
          )}
          {integration && !integration.configured && (
            <p className="text-sm text-slate-400">Use a public GitHub repository and sync manually for new commits. The hosted version accepts up to 150 eligible files, 1.5 MB and 600 code chunks.</p>
          )}
          <select aria-label="Repository source" value={installation}
            className="w-full rounded-xl bg-surface-800 p-3 text-sm"
            onChange={event => {
              setInstallation(event.target.value);
              setSelected('');
              setAvailable([]);
              setError('');
            }}>
            <option value="">Public GitHub URL</option>
            {integration?.installations.map(item =>
              <option key={item._id} value={item._id}>GitHub App · {item.account}</option>)}
          </select>
          {installation ? (
            <>
              <select required aria-label="GitHub repository" value={selected}
                className="w-full rounded-xl bg-surface-800 p-3 text-sm"
                onChange={event => setSelected(event.target.value)}>
                <option value="">Select an authorized repository</option>
                {available.map(repo =>
                  <option key={repo.id} value={repo.id}>{repo.name}{repo.private ? ' · Private' : ''}</option>)}
              </select>
              {user.role === 'owner' && (
                <button type="button" className="text-red-300 text-sm" onClick={unlink}>Disconnect installation</button>
              )}
            </>
          ) : (
            <Input id="repo-url" label="Public repository URL" placeholder="https://github.com/owner/repo"
              value={repoUrl} onChange={event => setRepoUrl(event.target.value)} icon={Link2} required />
          )}
          <div className="flex justify-end gap-3 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowModal(false)}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={submitting}>
              Connect & Ingest
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
