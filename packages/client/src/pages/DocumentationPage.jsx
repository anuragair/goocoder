import { Publish } from './DeliveriesPage.jsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, ExternalLink, Printer, Sparkles } from 'lucide-react';
import Button from '../components/ui/Button.jsx';
import api from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';

const endpoint = '/v1/handovers';
const selectStyle = 'min-w-0 max-w-full rounded-lg bg-surface-800 px-3 py-2 border border-surface-600';
const errorText = error => error.response?.data?.message || 'Request failed. Refresh to retry.';

function Section({ section, draft, editable, onChange }) {
  const [clientText, setClientText] = useState(section.clientText || '');
  const [note, setNote] = useState(section.note || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(reviewed) {
    setBusy(true);
    try {
      const result = await api.patch(endpoint + '/' + draft._id + '/sections/' + section.key,
        { note, reviewed, clientText }, { headers: { 'If-Match': String(draft.__v) } });
      onChange(result.data);
      setError('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="border-t border-surface-700 py-6 space-y-4 break-inside-avoid">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-semibold">{section.heading}</h3>
        {section.review?.at && <span className="text-emerald-400 flex items-center gap-1 text-xs">
          <CheckCircle2 size={15} /> Reviewed {new Date(section.review.at).toLocaleDateString()}
        </span>}
      </div>
      {section.claims.map(claim => (
        <p key={claim._id} className="leading-6 break-words">{claim.text}{' '}
          {claim.evidenceIds.map(id => (
            <a key={id} href={'#' + section.key + id} className="text-indigo-300 underline mr-1">[{id}]</a>
          ))}
        </p>
      ))}
      {section.questions.map((question, index) => (
        <p className="text-amber-200 print:text-black" key={index}>Verify · {question}</p>
      ))}
      {section.evidence.map(item => {
        const path = item.filePath.split('/').map(encodeURIComponent).join('/');
        const url = 'https://github.com/' + draft.fullName + '/blob/' + item.commit + '/' + path +
          '#L' + item.start + '-L' + item.end;
        return (
          <details key={item.id} id={section.key + item.id} className="rounded-lg bg-surface-800 p-3 text-xs print:bg-white">
            <summary className="cursor-pointer break-all text-indigo-200 print:text-black">
              [{item.id}] {item.filePath} · lines {item.start}–{item.end}
            </summary>
            <pre className="my-3 whitespace-pre-wrap break-all leading-5">{item.content}</pre>
            <a className="inline-flex gap-1 text-indigo-300" href={url} target="_blank" rel="noreferrer">
              Open on GitHub <ExternalLink size={13} />
            </a>
          </details>
        );
      })}
      {section.note && <p className="break-words">Reviewer note · {section.note}</p>}
      {editable && (
        <div className="space-y-3 print:hidden">
          <label className="block">Client text · only this text goes into the delivery
            <textarea className="w-full mt-2 bg-surface-900 rounded-lg border border-surface-700 p-3" rows={4}
              placeholder="Write the verified instructions without private code or credentials" value={clientText}
              onChange={event => setClientText(event.target.value)} maxLength={5000} readOnly={!!section.review?.at} />
          </label>
          <textarea readOnly={!!section.review?.at} className="w-full bg-surface-900 rounded-lg border border-surface-700 p-3"
            aria-label={section.heading + ' reviewer note'} placeholder="Add a correction or verification outcome"
            value={note} onChange={event => setNote(event.target.value)} maxLength={1500} />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={busy} size="sm" onClick={() => save(false)}>
              {section.review?.at ? 'Reopen review' : 'Save note'}
            </Button>
            {!section.review?.at && <Button disabled={busy} size="sm" onClick={() => save(true)}>Mark reviewed</Button>}
          </div>
          {error && <p role="alert" className="text-red-300">{error}</p>}
        </div>
      )}
    </article>
  );
}

function DraftWorkspace({ repo }) {
  const { canManage } = useAuth();
  const [list, setList] = useState([]);
  const [config, setConfig] = useState(null);
  const [id, setId] = useState('');
  const [record, setRecord] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const draft = record?.draft;
  const running = id && (!draft || ['queued', 'generating'].includes(draft.status));

  useEffect(() => {
    api.get(endpoint, { params: { repoId: repo._id } }).then(({ data }) => {
      setConfig(data.manifest);
      setList(data.drafts);
      setId(data.drafts[0]?._id || '');
    }).catch(err => setError(errorText(err)));
  }, [repo._id]);

  useEffect(() => {
    if (!id) return;
    let timer;
    const controller = new AbortController();
    async function poll() {
      try {
        const { data } = await api.get(endpoint + '/' + id, { signal: controller.signal });
        setRecord(data);
        if (['queued', 'generating'].includes(data.draft.status)) timer = setTimeout(poll, 5000);
      } catch (err) {
        if (!controller.signal.aborted) setError(errorText(err));
      }
    }
    poll();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id]);

  async function create() {
    setError('');
    setBusy(true);
    try {
      const { data } = await api.post(endpoint, { repoId: repo._id, snapshotId: repo.active._id },
        { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      setList([{ _id: data.id, commit: repo.active.commit, createdAt: new Date() }, ...list]);
      setRecord(null);
      setId(data.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="rounded-xl bg-surface-900 border border-surface-700 p-5 space-y-4 print:hidden">
        <div className="flex items-center flex-wrap justify-between gap-4">
          <div>
            <p className="font-mono text-sm">{repo.active.branch} · {repo.active.commit.slice(0, 10)}</p>
            <p className="mt-2 text-slate-400">{repo.active.files} indexed files · {repo.active.skipped} skipped</p>
          </div>
          <Button icon={Sparkles} onClick={create} disabled={!config || busy || running}>Generate draft</Button>
        </div>
        {config && <p className="text-slate-300">
          {config.provider === 'local' ? 'Source extracts only. Add a provider key to generate AI summaries.' :
            'Selected excerpts will be sent to ' + config.provider + ' · ' + config.model + '.'}
          {' '}<Link to="/settings" className="underline text-indigo-300">Provider settings</Link>
        </p>}
        {list.length > 0 && (
          <select className={selectStyle} aria-label="Draft history" value={id} onChange={event => {
            setRecord(null); setId(event.target.value); setError('');
          }}>
            {list.map(entry => <option key={entry._id} value={entry._id}>
              {entry.commit.slice(0, 8)} · {new Date(entry.createdAt).toLocaleString()}
            </option>)}
          </select>
        )}
      </div>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {running && !error && <p role="status">Preparing sections · {draft?.progress || 0} of 6</p>}
      {draft?.status === 'failed' && <p role="alert" className="text-amber-300">{draft.failure}</p>}
      {draft?.status === 'draft' && (
        <section className="min-w-0">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <h2 className="text-xl font-semibold">{draft.title}</h2>
            <button className="flex gap-2 items-center print:hidden" onClick={() => window.print()}>
              <Printer size={16} /> Print / Save PDF
            </button>
          </div>
          <p className="my-3 break-all">{draft.fullName} · {draft.commit}</p>
          {record.stale && <p className="text-amber-300">An older revision. Generate a new draft for the current code.</p>}
          <p className="text-slate-400 mb-5">
            {draft.manifest.model} · {draft.sections.filter(s => s.review?.at).length}/6 reviewed ·
            {' '}{draft.sections.reduce((sum, s) => sum + s.tokens, 0)} reported generation tokens
          </p>
          {canManage && !record.stale && <Publish draft={draft} />}
          {draft.sections.map(section => <Section key={section._id} section={section} draft={draft}
            editable={canManage && !record.stale} onChange={setRecord} />)}
        </section>
      )}
    </>
  );
}

export default function DocumentationPage() {
  const [repos, setRepos] = useState(null);
  const [selected, setSelected] = useState(() => new URLSearchParams(location.search).get('repo') || '');
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/repos').then(({ data }) => setRepos(data.data.repos.filter(repo => repo.active)))
      .catch(err => setError(errorText(err)));
  }, []);
  const repo = repos?.find(item => item._id === selected) || repos?.[0];
  return (
    <div className="mx-auto max-w-4xl p-5 md:p-10 space-y-6 text-sm print:text-black">
      <h1 className="flex gap-3 items-center text-2xl font-semibold"><BookOpen /> Documentation</h1>
      {error && <p role="alert">{error}</p>}
      {repos?.length === 0 && <p>Choose an indexed project to begin. <Link className="underline text-indigo-300" to="/repos">View repositories</Link></p>}
      {repo && <>
        <select aria-label="Repository" value={repo._id} className={selectStyle + ' print:hidden'}
          onChange={event => setSelected(event.target.value)}>
          {repos.map(item => <option key={item._id} value={item._id}>{item.fullName}</option>)}
        </select>
        <DraftWorkspace key={repo._id} repo={repo} />
      </>}
    </div>
  );
}
