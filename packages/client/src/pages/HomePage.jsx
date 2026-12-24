import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Brain, CheckCircle2, GitBranch, Github, Loader2, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';

async function github(path) {
  const response = await fetch('https://api.github.com/repos/' + path, {
    credentials: 'omit', signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404) throw Error('Check the repository name and make sure it is public.');
  if (!response.ok) throw Error('GitHub could not load this repository. Check the URL or try again later.');
  return response.json();
}

export default function HomePage() {
  const { isAuthenticated } = useAuth();
  const [url, setUrl] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function inspect(event) {
    event.preventDefault();
    setError('');
    setReport(null);
    const match = /^(?:https:\/\/(?:www\.)?github\.com\/)?([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim());
    if (!match || /\/\.+$/.test(match[1])) return setError('Enter the public GitHub URL or owner/repository.');
    setBusy(true);
    try {
      const name = match[1];
      const commit = await github(name + '/commits/HEAD');
      const tree = await github(name + '/git/trees/' + commit.commit.tree.sha + '?recursive=1');
      if (tree.truncated) throw Error('This repository is too large for a complete inventory.');
      const files = tree.tree.filter(entry => entry.type === 'blob' && entry.mode !== '120000');
      const groups = [
        ['Setup guides', /^(?:readme|contributing|install|getting.started)(?:\..*)?$/i],
        ['Dependencies', /^(?:package\.json|go\.mod|pyproject\.toml|requirements.*\.txt|cargo\.toml|pom\.xml|gemfile)$/i],
        ['Delivery configuration', /^(?:dockerfile.*|(?:docker-)?compose.*\.ya?ml|vercel\.json|netlify\.toml|\.gitlab-ci\.yml)$/i],
        ['Tests', /(?:(?:^|[._-])(?:spec|test)\.|^test_)/i],
      ].map(([label, pattern], index) => ({
        label, paths: files.filter(({ path }) => pattern.test(path.split('/').at(-1)) ||
          (index === 2 && /^\.github\/workflows\/.*\.ya?ml$/.test(path)) ||
          (index === 3 && /(^|\/)(__tests__|tests?)\//i.test(path))).map(file => file.path),
      }));
      setReport({ name, sha: commit.sha, groups, count: files.length });
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  const next = isAuthenticated ? '/repos' : '/signup';
  return <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,#1c2045,transparent_65%)]">
    <nav className="flex items-center max-w-6xl mx-auto px-5 py-7 gap-5 text-sm">
      <div className="flex items-center gap-2 mr-auto font-bold text-xl tracking-tight"><Brain className="text-indigo-400"/>RepoBrain</div>
      {!isAuthenticated && <Link to="/login">Sign in</Link>}
      <Link className="rounded-xl px-4 py-2 bg-white text-slate-900 font-medium" to={isAuthenticated ? '/dashboard' : next}>{isAuthenticated ? 'Workspace' : 'Sign up'}</Link>
    </nav>
    <main className="max-w-5xl mx-auto px-5 pb-16">
      <div className="text-center pt-12 md:pt-20">
        <p className="text-sm font-mono tracking-wider text-cyan-300">GITHUB HANDOVERS</p>
        <h1 className="mt-6 text-4xl md:text-6xl font-bold tracking-tight text-white leading-[1.1]">What does the next<br/><span className="gradient-text">developer need?</span></h1>
        <p className="mx-auto max-w-xl mt-6 text-base md:text-lg text-slate-300 leading-relaxed">Check a public repository for setup guides, dependencies, tests and deployment files. Then turn the code into a handover your client can review.</p>
      </div>
      <section className="mx-auto max-w-2xl mt-9">
        <form onSubmit={inspect} className="flex flex-col sm:flex-row rounded-2xl border border-indigo-400/40 p-2 bg-surface-900 shadow-xl gap-2">
          <label className="flex gap-3 px-3 py-3 flex-1 min-w-0 items-center"><Github size={20} />
            <input value={url} onChange={e=>setUrl(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm" aria-label="Public GitHub repository" required placeholder="https://github.com/owner/repo" disabled={busy}/>
          </label>
          <button disabled={busy} className="flex items-center justify-center gap-2 bg-indigo-500 hover:bg-indigo-600 font-medium text-white cursor-pointer rounded-xl px-5 py-3 text-sm">{busy ? <Loader2 className="animate-spin" size={16}/> : <Search size={16}/>}Inspect repo</button>
        </form>
        <p className="mt-3 text-center text-xs text-slate-400">No account needed. Your browser checks file names directly with GitHub.</p>
        {error && <p role="alert" className="mt-5 text-center text-rose-300">{error}</p>}
        {report && <div className="mt-6 rounded-xl border border-surface-600 bg-surface-900 p-5 break-words" aria-live="polite">
          <h2 className="font-semibold text-xl">{report.name}</h2>
          <p className="font-mono text-xs my-3 text-cyan-300">{report.sha.slice(0,10)} · {report.count} files</p>
          {report.groups.map(group => <details className="border-t border-surface-700 py-3 text-sm" key={group.label}>
            <summary className="cursor-pointer">{group.label}<span className="ml-2 text-slate-400">{group.paths.length} matches</span></summary>
            {!group.paths.length && <p className="mt-2 text-slate-400">No conventional filenames found. Check the repository manually.</p>}
            {group.paths.slice(0,12).map(path => <a key={path} className="block mt-2 underline text-indigo-300 break-all" target="_blank" rel="noreferrer" href={'https://github.com/' + report.name + '/blob/' + report.sha + '/' + path.split('/').map(encodeURIComponent).join('/')}>{path}</a>)}
            {group.paths.length > 12 && <p>Showing the first 12 matches.</p>}
          </details>)}
          <Link className="inline-flex mt-4 items-center text-indigo-300 gap-2" to={next} onClick={()=>sessionStorage.setItem('connectRepo','https://github.com/'+report.name)}>Start a handover <ArrowRight size={16}/></Link>
        </div>}
      </section>
      <div className="grid sm:grid-cols-3 gap-7 mt-16 border-t border-white/10 pt-8">
        {[[GitBranch,'Trace the code','Search an indexed commit and open the exact lines behind each result.'],
          [BookOpen,'Write the guide','Use source extracts or add your own OpenAI, Gemini or Anthropic key for AI drafts.'],
          [CheckCircle2,'Verify delivery','Record a clean setup, confirm transfers and export the accepted revision.']].map(([Icon,title,body])=>
          <div key={title}><Icon size={21} className="text-indigo-300"/><h2 className="my-3 font-semibold">{title}</h2><p className="text-sm text-slate-400 leading-6">{body}</p></div>)}
      </div>
    </main>
  </div>;
}
