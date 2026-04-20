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
  Key,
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
  const [repos, setRepos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [repoUrl, setRepoUrl] = useState('');
  const [githubToken, setGithubToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchRepos();
  }, []);

  const fetchRepos = async () => {
    try {
      const res = await api.get('/repos');
      setRepos(res.data.data.repos);
    } catch (err) {
      console.error('Failed to fetch repos:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleConnect = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      await api.post('/repos', { repoUrl, githubToken: githubToken || undefined });
      setShowModal(false);
      setRepoUrl('');
      setGithubToken('');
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
      console.error('Sync failed:', err);
    }
  };

  const handleDelete = async (repoId) => {
    if (!window.confirm('Delete this repository and all its indexed data?')) return;
    try {
      await api.delete(`/repos/${repoId}`);
      setRepos((prev) => prev.filter((r) => r._id !== repoId));
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  return (
    <div className="min-h-screen">
      <Header title="Repositories" subtitle="Connect and manage your GitHub repositories" />

      <div className="p-8 max-w-7xl">
        {/* Action bar */}
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm text-slate-400">
            {repos.length} {repos.length === 1 ? 'repository' : 'repositories'} connected
          </p>
          <Button icon={Plus} onClick={() => setShowModal(true)}>
            Connect Repository
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <LoadingSpinner size="lg" />
          </div>
        ) : repos.length === 0 ? (
          /* Empty state */
          <div className="glass-card p-16 text-center">
            <div className="w-16 h-16 rounded-2xl bg-surface-800 flex items-center justify-center mx-auto mb-5">
              <GitFork className="w-8 h-8 text-surface-500" />
            </div>
            <h3 className="text-lg font-semibold text-white mb-2">
              No repositories connected
            </h3>
            <p className="text-sm text-slate-400 mb-6 max-w-md mx-auto">
              Connect your first GitHub repository to start building your AI knowledge base.
            </p>
            <Button icon={Plus} onClick={() => setShowModal(true)}>
              Connect your first repo
            </Button>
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

                  {/* Stats row */}
                  <div className="flex items-center gap-4 text-xs text-slate-500 mb-4">
                    <span className="flex items-center gap-1">
                      <Code2 className="w-3.5 h-3.5" />
                      {repo.ingestionProgress?.totalChunks || 0} chunks
                    </span>
                    {repo.lastSyncedAt && (
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {timeAgo(repo.lastSyncedAt)}
                      </span>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-3 border-t border-surface-700/50">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={RefreshCw}
                      onClick={() => handleSync(repo._id)}
                    >
                      Sync
                    </Button>
                    <a
                      href={repo.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-400 hover:text-white rounded-lg hover:bg-surface-800 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      GitHub
                    </a>
                    <button
                      onClick={() => handleDelete(repo._id)}
                      className="ml-auto p-1.5 rounded-lg text-slate-600 hover:text-red-400 hover:bg-red-500/10 transition-colors opacity-0 group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
          <Input
            id="repo-url"
            label="GitHub Repository URL"
            placeholder="https://github.com/owner/repo"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            icon={Link2}
            required
          />
          <Input
            id="github-token"
            label="GitHub Token (optional for private repos)"
            type="password"
            placeholder="ghp_xxxxxxxxxxxx"
            value={githubToken}
            onChange={(e) => setGithubToken(e.target.value)}
            icon={Key}
          />
          <p className="text-xs text-slate-500">
            For public repos, no token is needed. For private repos, use a
            fine-grained Personal Access Token with repository read access.
          </p>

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
