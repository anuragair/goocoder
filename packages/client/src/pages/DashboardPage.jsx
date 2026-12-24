import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import Header from '../components/layout/Header.jsx';
import Badge from '../components/ui/Badge.jsx';
import {
  GitFork,
  Code2,
  MessageSquareCode,
  Users,
  TrendingUp,
  ArrowUpRight,
  Brain,
  Sparkles,
} from 'lucide-react';
import api from '../lib/api.js';
import { timeAgo, formatNumber } from '../lib/utils.js';

export default function DashboardPage() {
  const [failed, setFailed] = useState(false);
  const [stats, setStats] = useState(null);
  const [recentQueries, setRecentQueries] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    try {
      const res = await api.get('/admin/stats');
      setStats(res.data.data.stats);
      setRecentQueries(res.data.data.recentQueries || []);
    } catch (err) {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  if (failed) return <p role="alert" className="p-8">Unable to load your workspace. <button className="underline" onClick={() => location.reload()}>Retry</button></p>;
  if (loading) return <p role="status" className="p-8">Loading workspace…</p>;
  const statCards = [
    {
      label: 'Repositories',
      value: formatNumber(stats?.totalRepos || 0),
      icon: GitFork,
      color: 'from-brand-500 to-purple-500',
      href: '/repos',
    },
    {
      label: 'Code Chunks',
      value: formatNumber(stats?.totalChunks || 0),
      icon: Code2,
      color: 'from-accent-500 to-cyan-400',
    },
    {
      label: 'Queries This Week',
      value: formatNumber(stats?.weeklyQueries || 0),
      icon: MessageSquareCode,
      color: 'from-emerald-500 to-green-400',
    },
    {
      label: 'Team Members',
      value: formatNumber(stats?.teamMembers || 0),
      icon: Users,
      color: 'from-amber-500 to-orange-400',
    },
  ];

  return (
    <div className="min-h-screen">
      <Header title="Dashboard" subtitle="Overview of your RepoBrain workspace" />

      <div className="p-8 max-w-7xl">
        {/* Welcome banner */}
        <div className="glass-card p-6 mb-8 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-64 h-64 bg-brand-600/10 rounded-full blur-[80px]" />
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-white mb-2 flex items-center gap-2">
                <Sparkles className="w-6 h-6 text-brand-400" />
                Welcome to RepoBrain
              </h2>
              <p className="text-slate-400 text-sm max-w-lg">
                Connect your repositories to unlock AI-powered codebase intelligence. 
                Your team can then query anything in natural language.
              </p>
            </div>
            <Link
              to="/repos"
              className="hidden md:inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-sm font-medium transition-all duration-200 shadow-lg shadow-brand-600/25 hover:shadow-brand-500/40"
            >
              Connect a repo
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8 stagger-children">
          {statCards.map((card, i) => (
            <div
              key={i}
              className="glass-card p-5 group"
            >
              <div className="flex items-center justify-between mb-4">
                <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${card.color} flex items-center justify-center opacity-80 group-hover:opacity-100 transition-opacity`}>
                  <card.icon className="w-5 h-5 text-white" />
                </div>
                {card.href && (
                  <Link to={card.href}>
                    <ArrowUpRight className="w-4 h-4 text-slate-600 group-hover:text-brand-400 transition-colors" />
                  </Link>
                )}
              </div>
              <p className="text-3xl font-bold text-white mb-1">{card.value}</p>
              <p className="text-xs text-slate-500 font-medium">{card.label}</p>
            </div>
          ))}
        </div>

        {/* Two-column layout */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Recent queries */}
          <div className="lg:col-span-2 glass-card p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider">
                Recent Queries
              </h3>
              <Badge color="brand">{stats?.totalQueries || 0} total</Badge>
            </div>

            {recentQueries.length === 0 ? (
              <div className="text-center py-12">
                <Brain className="w-12 h-12 text-surface-600 mx-auto mb-3" />
                <p className="text-slate-500 text-sm">
                  No queries yet. Connect a repo and start asking questions!
                </p>
                <Link
                  to="/chat"
                  className="inline-flex items-center gap-1.5 mt-4 text-brand-400 hover:text-brand-300 text-sm font-medium transition-colors"
                >
                  Go to chat <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {recentQueries.map((q, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-3 p-3 rounded-xl hover:bg-surface-800/50 transition-colors"
                  >
                    <div className="w-8 h-8 rounded-full bg-brand-600/15 flex items-center justify-center shrink-0 mt-0.5">
                      <MessageSquareCode className="w-4 h-4 text-brand-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-slate-200 truncate">{q.query}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {q.userId?.name || 'User'} • {timeAgo(q.createdAt)}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-600 shrink-0">
                      {q.latencyMs}ms
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick actions */}
          <div className="glass-card p-6">
            <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-5">
              Quick Actions
            </h3>
            <div className="space-y-3">
              {[
                { to: '/chat', icon: MessageSquareCode, label: 'Ask a question', desc: 'Query your codebase' },
                { to: '/repos', icon: GitFork, label: 'Add a repository', desc: 'Connect GitHub repos' },
                { to: '/settings', icon: TrendingUp, label: 'AI providers', desc: 'Manage your own API keys' },
              ].map((action, i) => (
                <Link
                  key={i}
                  to={action.to}
                  className="flex items-center gap-3 p-3 rounded-xl hover:bg-surface-800/50 transition-all duration-200 group"
                >
                  <div className="w-10 h-10 rounded-xl bg-surface-800 group-hover:bg-brand-600/15 flex items-center justify-center transition-colors">
                    <action.icon className="w-5 h-5 text-slate-500 group-hover:text-brand-400 transition-colors" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-200">{action.label}</p>
                    <p className="text-xs text-slate-500">{action.desc}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
