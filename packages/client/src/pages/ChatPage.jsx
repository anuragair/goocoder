import { useState, useRef, useEffect } from 'react';
import Header from '../components/layout/Header.jsx';
import Button from '../components/ui/Button.jsx';
import Badge from '../components/ui/Badge.jsx';
import { useChat } from '../hooks/useChat.js';
import {
  Send,
  Brain,
  FileCode2,
  RotateCcw,
  Copy,
  Check,
  Sparkles,
  Code2,
  Zap,
  GitFork,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import api from '../lib/api.js';

const suggestedQueries = [
  { icon: Code2, text: 'How does authentication work?', category: 'Architecture' },
  { icon: FileCode2, text: 'Explain the database schema', category: 'Data' },
  { icon: Zap, text: 'Where is the API rate limiting configured?', category: 'Config' },
  { icon: Sparkles, text: 'What CI/CD pipeline is used?', category: 'DevOps' },
];

function PipelineProgress() {
  const [currentStep, setCurrentStep] = useState(0);

  useEffect(() => {
    const timers = [
      setTimeout(() => setCurrentStep(1), 1800),
      setTimeout(() => setCurrentStep(2), 3500),
      setTimeout(() => setCurrentStep(3), 6000),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div className="space-y-3.5 text-xs text-slate-400">
      <p className="font-semibold text-slate-300 flex items-center gap-2 mb-3">
        <Loader2 className="w-4 h-4 animate-spin text-brand-400" />
        Executing codebase RAG pipeline...
      </p>
      <div className="space-y-2 pl-4 border-l-2 border-surface-700/50">
        {/* Step 1 */}
        <div className="flex items-center gap-2.5">
          {currentStep > 0 ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <div className="w-2 h-2 rounded-full bg-brand-500 animate-ping shrink-0" style={{ animationDuration: '1.2s' }} />
          )}
          <span className={`transition-colors duration-200 ${currentStep > 0 ? 'text-slate-500 line-through' : 'text-slate-200 font-medium'}`}>
            Generating query vector embedding
          </span>
        </div>
        {/* Step 2 */}
        <div className="flex items-center gap-2.5">
          {currentStep > 1 ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : currentStep === 1 ? (
            <div className="w-2 h-2 rounded-full bg-brand-500 animate-ping shrink-0" style={{ animationDuration: '1.2s' }} />
          ) : (
            <div className="w-2 h-2 rounded-full bg-surface-600 shrink-0" />
          )}
          <span className={`transition-colors duration-200 ${currentStep > 1 ? 'text-slate-500 line-through' : currentStep === 1 ? 'text-slate-200 font-medium' : 'text-slate-500'}`}>
            Retrieving relevant code chunks from DB
          </span>
        </div>
        {/* Step 3 */}
        <div className="flex items-center gap-2.5">
          {currentStep > 2 ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : currentStep === 2 ? (
            <div className="w-2 h-2 rounded-full bg-brand-500 animate-ping shrink-0" style={{ animationDuration: '1.2s' }} />
          ) : (
            <div className="w-2 h-2 rounded-full bg-surface-600 shrink-0" />
          )}
          <span className={`transition-colors duration-200 ${currentStep > 2 ? 'text-slate-500 line-through' : currentStep === 2 ? 'text-slate-200 font-medium' : 'text-slate-500'}`}>
            Ranking chunks using local vector similarity fallback
          </span>
        </div>
        {/* Step 4 */}
        <div className="flex items-center gap-2.5">
          {currentStep === 3 ? (
            <div className="w-2 h-2 rounded-full bg-brand-500 animate-ping shrink-0" style={{ animationDuration: '1.2s' }} />
          ) : (
            <div className="w-2 h-2 rounded-full bg-surface-600 shrink-0" />
          )}
          <span className={`transition-colors duration-200 ${currentStep === 3 ? 'text-slate-200 font-medium' : 'text-slate-500'}`}>
            Synthesizing contextual explanation with LLM generator
          </span>
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [repos, setRepos] = useState([]);
  const [selectedRepo, setSelectedRepo] = useState('all');
  const { messages, isLoading, sendMessage, clearMessages } = useChat();
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);

  // Fetch repositories on mount
  useEffect(() => {
    const fetchRepos = async () => {
      try {
        const res = await api.get('/repos');
        setRepos(res.data.data.repos || []);
      } catch (err) {
        console.error('Failed to load repositories:', err);
      }
    };
    fetchRepos();
  }, []);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    sendMessage(input, selectedRepo === 'all' ? [] : [selectedRepo]);
    setInput('');
  };

  const handleSuggestion = (text) => {
    sendMessage(text, selectedRepo === 'all' ? [] : [selectedRepo]);
  };

  const copyToClipboard = async (text, id) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="h-screen flex flex-col">
      <Header title="Ask RepoBrain" subtitle="Query your codebase in natural language" />

      <div className="flex-1 flex flex-col overflow-hidden bg-surface-950">
        {/* Messages area */}
        <div className="flex-1 overflow-y-auto px-8 py-6">
          {messages.length === 0 ? (
            /* Empty state */
            <div className="h-full flex flex-col items-center justify-center max-w-2xl mx-auto">
              {/* Hero icon */}
              <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-brand-500 to-accent-500 flex items-center justify-center mb-6 animate-pulse-glow">
                <Brain className="w-10 h-10 text-white" />
              </div>
              <h2 className="text-2xl font-bold text-white mb-2 text-center">
                What would you like to know?
              </h2>
              <p className="text-sm text-slate-400 text-center mb-10 max-w-md">
                Ask anything about your connected repositories. RepoBrain will search through
                code, docs, and infrastructure to find the answer.
              </p>

              {/* Suggested queries */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-xl">
                {suggestedQueries.map((sq, i) => (
                  <button
                    key={i}
                    onClick={() => handleSuggestion(sq.text)}
                    className="
                      glass-card p-4 text-left group cursor-pointer
                      hover:border-brand-500/30 transition-all duration-200
                    "
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <sq.icon className="w-4 h-4 text-brand-400" />
                      <Badge color="neutral">{sq.category}</Badge>
                    </div>
                    <p className="text-sm text-slate-300 group-hover:text-white transition-colors">
                      {sq.text}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Messages */
            <div className="max-w-3xl mx-auto space-y-6 stagger-children">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 animate-fade-in ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 flex items-center justify-center shrink-0 mt-1">
                      <Brain className="w-4 h-4 text-white" />
                    </div>
                  )}

                  <div
                    className={`
                      max-w-[80%] rounded-2xl px-5 py-3.5
                      ${msg.role === 'user'
                        ? 'bg-brand-600 text-white rounded-br-md'
                        : msg.isError
                        ? 'bg-red-500/10 border border-red-500/20 text-red-300 rounded-bl-md'
                        : 'glass rounded-bl-md'
                      }
                    `}
                  >
                    {msg.role === 'assistant' ? (
                      <div className="prose prose-invert prose-sm max-w-none">
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <p className="text-sm leading-relaxed">{msg.content}</p>
                    )}

                    {/* Source cards */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-surface-600/50 space-y-2">
                        <p className="text-xs text-slate-500 font-medium">Sources:</p>
                        {msg.sources.map((src, i) => (
                          <div
                            key={i}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg bg-surface-800/50 border border-surface-700/50"
                          >
                            <FileCode2 className="w-3.5 h-3.5 text-brand-400 shrink-0" />
                            <span className="text-xs text-slate-300 truncate">
                              {src.filePath}
                            </span>
                            {src.score && (
                              <Badge color="accent" className="ml-auto text-[10px]">
                                {(src.score * 100).toFixed(0)}%
                              </Badge>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Actions */}
                    {msg.role === 'assistant' && !msg.isError && (
                      <div className="flex items-center gap-2 mt-3">
                        <button
                          onClick={() => copyToClipboard(msg.content, msg.id)}
                          className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-500 hover:text-slate-300 hover:bg-surface-700 transition-colors cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedId === msg.id ? 'Copied' : 'Copy'}
                        </button>
                        {msg.latencyMs > 0 && (
                          <span className="text-[10px] text-slate-600">
                            {msg.latencyMs}ms
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="w-8 h-8 rounded-xl bg-surface-700 flex items-center justify-center shrink-0 mt-1">
                      <span className="text-xs font-bold text-slate-300">You</span>
                    </div>
                  )}
                </div>
              ))}

              {/* Typing indicator & Pipeline Stages */}
              {isLoading && (
                <div className="flex gap-3 animate-fade-in">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-accent-500 flex items-center justify-center shrink-0">
                    <Brain className="w-4 h-4 text-white" />
                  </div>
                  <div className="glass rounded-2xl rounded-bl-md px-5 py-4 min-w-[280px]">
                    <PipelineProgress />
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Input bar */}
        <div className="border-t border-surface-800/50 px-8 py-4 bg-surface-900/40">
          <div className="max-w-3xl mx-auto">
            {/* Repository Select Pills */}
            <div className="flex items-center gap-2 mb-3 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-surface-700 scrollbar-track-transparent">
              <span className="text-xs text-slate-500 shrink-0 mr-1.5 flex items-center gap-1">
                <GitFork className="w-3 h-3 text-slate-500" /> Target:
              </span>
              <button
                type="button"
                onClick={() => setSelectedRepo('all')}
                className={`
                  px-3 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer shrink-0
                  ${selectedRepo === 'all'
                    ? 'bg-brand-500/10 border-brand-500/40 text-brand-400 font-semibold'
                    : 'bg-surface-800 border-surface-700 text-slate-400 hover:text-white hover:border-surface-600'
                  }
                `}
              >
                All Repositories
              </button>
              {repos.map((repo) => (
                <button
                  key={repo._id}
                  type="button"
                  onClick={() => setSelectedRepo(repo._id)}
                  disabled={repo.ingestionStatus !== 'completed'}
                  className={`
                    px-3 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer shrink-0 flex items-center gap-1.5
                    ${selectedRepo === repo._id
                      ? 'bg-brand-500/10 border-brand-500/40 text-brand-400 font-semibold'
                      : repo.ingestionStatus !== 'completed'
                      ? 'bg-surface-900 border-surface-800 text-slate-600 cursor-not-allowed opacity-50'
                      : 'bg-surface-800 border-surface-700 text-slate-400 hover:text-white hover:border-surface-600'
                    }
                  `}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${repo.ingestionStatus === 'completed' ? 'bg-emerald-500' : 'bg-yellow-500'}`} />
                  {repo.name}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-3">
              {messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon={RotateCcw}
                  onClick={clearMessages}
                  title="Clear chat"
                />
              )}
              <div className="flex-1 relative">
                <input
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    selectedRepo === 'all'
                      ? "Ask anything about all connected repositories..."
                      : `Ask anything about ${repos.find(r => r._id === selectedRepo)?.name || 'repository'}...`
                  }
                  disabled={isLoading}
                  className="
                    w-full px-5 py-3 pr-14 rounded-2xl
                    bg-surface-800 border border-surface-700
                    text-sm text-slate-200 placeholder:text-slate-500
                    focus:outline-none focus:border-brand-500/40 focus:ring-2 focus:ring-brand-500/15
                    transition-all duration-200
                    disabled:opacity-50
                  "
                />
                <button
                  type="submit"
                  disabled={!input.trim() || isLoading}
                  className="
                    absolute right-2 top-1/2 -translate-y-1/2
                    w-9 h-9 rounded-xl
                    bg-brand-600 hover:bg-brand-500 disabled:bg-surface-700
                    flex items-center justify-center
                    text-white disabled:text-slate-500
                    transition-all duration-200
                    cursor-pointer disabled:cursor-not-allowed
                  "
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
            <p className="text-[10px] text-slate-600 text-center mt-2">
              RepoBrain searches your connected repositories to provide contextual answers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
