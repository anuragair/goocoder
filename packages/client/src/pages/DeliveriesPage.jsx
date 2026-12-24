import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PackageCheck, RefreshCw } from 'lucide-react';
import Button from '../components/ui/Button.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import api from '../lib/api.js';

const endpoint = '/v1/deliveries';
const field = 'block mt-2 w-full rounded-lg bg-surface-950 border border-surface-600 p-3 print:hidden';
const panel = 'rounded-xl bg-surface-900 border border-surface-700 p-5 space-y-4 print:bg-white print:text-black';
const date = value => new Date(value).toLocaleString();
const message = err => err.response?.data?.message || 'Unable to complete request. Refresh to retry.';

export function Publish({ draft }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (!window.confirm('Share this frozen copy with the assigned client and developer? Check all six client sections for confidential information first.')) return;
    setBusy(true);
    try {
      const { data } = await api.post(endpoint, { ...values, draftId: draft._id,
        transfers: values.transfers.split('\n').map(t => t.trim()).filter(Boolean) },
      { headers: { 'If-Match': String(draft.__v) } });
      navigate('/deliveries#' + data.id);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return <details className={panel + ' print:hidden'}>
    <summary className="cursor-pointer font-semibold">Prepare client delivery</summary>
    <p>Only approved client text is shared. Remove secrets and private code. Withdraw an existing delivery before replacing it.</p>
    {draft.sections.every(s => s.clientText && s.review?.at) ?
      <form onSubmit={submit} className="space-y-4">
        {draft.sections.map(s => <div key={s.key}><strong>{s.heading}</strong><p className="whitespace-pre-wrap break-words">{s.clientText}</p></div>)}
        <p>Invite both recipients in <Link className="underline" to="/workspaces">Workspaces</Link> before sharing.</p>
        <label className="block">Client email · viewer<input className={field} name="clientEmail" type="email" required /></label>
        <label className="block">Developer email · member, admin or owner<input className={field} name="developerEmail" type="email" defaultValue={user.email} required /></label>
        <label className="block">Support contact<input className={field} name="support" defaultValue={user.email} required maxLength={150} /></label>
        <label className="block">Required account transfers · one provider per line<textarea className={field} name="transfers" placeholder="Domain registrar" /></label>
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <Button disabled={busy}>Share in portal</Button>
      </form> : <p className="text-amber-200">Add client text and mark all six sections reviewed. Reopen earlier reviews to add missing text.</p>}
  </details>;
}

function Delivery({ item, refresh }) {
  const { canManage } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = item.status === 'pending';
  const open = pending && !item.stale && !item.paused;
  const last = item.checks.at(-1);
  const remaining = item.transfers.filter(t => !t.confirmed?.at).length;
  const ready = last && last.outcome !== 'blocked' && !remaining;

  function act(action, extra = {}) {
    return async event => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.currentTarget));
      if (action === 'accept' && !window.confirm('Accept this exact revision and close the delivery permanently?')) return;
      if (action === 'withdraw' && !window.confirm('Withdraw this delivery and remove recipient access?')) return;
      setBusy(true);
      setError('');
      try {
        await api.post(endpoint + '/' + item.id + '/' + action, {
          ...body, ...extra, minutes: Number(body.minutes), exceptions: !!body.exceptions,
        }, { headers: { 'If-Match': String(item.version) } });
        await refresh();
      } catch (err) {
        setError(message(err));
      } finally {
        setBusy(false);
      }
    };
  }
  async function download() {
    try {
      const { data } = await api.get(endpoint + '/' + item.id + '/export', { responseType: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data);
      a.download = 'handover-' + item.id + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch { setError('Download unavailable. Refresh your access.'); }
  }
  return <div className="space-y-5 break-words">
    <header className={panel}>
      <div className="flex gap-3 items-center flex-wrap">
        <h2 className="text-xl font-semibold">{item.title}</h2>
        <span className="rounded-full bg-indigo-500/15 text-indigo-200 px-3 py-1 capitalize print:text-black">{item.status}</span>
      </div>
      <p className="font-mono text-xs break-all">Revision {item.revision} · {item.commit}</p>
      <p>Shared by {item.publisher} on {date(item.createdAt)} · Support {item.support}</p>
      <p>Client · {item.client} &nbsp; Developer · {item.developer}</p>
      {pending && item.paused && <p>Decisions are paused for this workspace.</p>}
      {item.stale && <p className="text-amber-300">Superseded revision. Ask the publisher for an updated copy.</p>}
      {open && <p className="text-indigo-200">Setup · {last?.outcome || 'awaiting developer'} &nbsp; Transfers remaining · {remaining}</p>}
      {item.decision?.at && <p>{item.decision.actor} · {date(item.decision.at)} {item.decision.reason} {item.decision.exceptions && '· Exceptions acknowledged'}</p>}
      {item.status === 'accepted' && <div className="flex gap-3 flex-wrap print:hidden"><Button onClick={download}>Download accepted JSON</Button>
        <Button variant="secondary" onClick={() => window.print()}>Print / Save PDF</Button></div>}
    </header>
    <div className={panel}>
      {item.sections.map(s => <article key={s._id} className="border-b last:border-0 border-surface-700 pb-4 space-y-2">
        <h3 className="font-semibold text-base">{s.heading}</h3>
        <p className="whitespace-pre-wrap leading-6">{s.text}</p>
        <p className="text-xs text-slate-400">Approved by {s.approved.actor} · {date(s.approved.at)}</p>
      </article>)}
    </div>
    <section className={panel}>
      <h3 className="font-semibold text-lg">Clean setup verification</h3>
      {!last && <p>Waiting for {item.developer} to verify a fresh checkout.</p>}
      {item.checks.map(c => <div key={c._id}><strong>{c.outcome} · {c.minutes} min</strong> · {c.actor} · {date(c.at)}
        <p className="whitespace-pre-wrap">{c.details}</p></div>)}
      {open && item.canVerify && <form onSubmit={act('verify')} className="space-y-3 print:hidden">
        <label className="block">Setup outcome<select className={field} name="outcome" required defaultValue="">
          <option value="" disabled>Select result</option><option value="passed">Passed</option>
          <option value="blocked">Critical blocker</option><option value="exception">Passed with exception</option>
        </select></label>
        <label className="block">Elapsed minutes<input type="number" name="minutes" min="1" max="10080" required className={field} /></label>
        <label className="block">Prerequisites, missing steps, findings and resolutions · visible to client<textarea name="details" required maxLength={2000} className={field} /></label>
        <Button disabled={busy}>Record setup result</Button>
      </form>}
    </section>
    <section className={panel}>
      <h3 className="font-semibold text-lg">Account transfers</h3>
      {!item.transfers.length && <p>No transfers required.</p>}
      {item.transfers.map(t => <div key={t._id}><strong>{t.provider}</strong> · {t.confirmed?.at ?
        t.confirmed.actor + ' confirmed ' + date(t.confirmed.at) + ' · ' + t.reference : 'Awaiting client'}
        {open && item.canDecide && !t.confirmed?.at && <form className="space-y-3 mt-2 print:hidden" onSubmit={act('confirm', { transferId: t._id })}>
          <label>Evidence ticket ID · never paste credentials<input className={field} name="reference" required maxLength={80} /></label>
          <Button disabled={busy}>Confirm transfer</Button>
        </form>}
      </div>)}
    </section>
    {open && item.canDecide && <section className={panel + ' print:hidden'}>
      <h3 className="text-lg font-semibold">Client decision</h3>
      {ready ? <form className="space-y-4" onSubmit={act('accept', { confirmed: true })}>
        {last.outcome === 'exception' && <label className="block"><input name="exceptions" type="checkbox" required /> I acknowledge the latest setup exceptions</label>}
        <label className="block"><input type="checkbox" required /> I reviewed all six sections and the verification history</label>
        <Button disabled={busy}>Accept delivery</Button>
      </form> : <p>Resolve setup blockers and complete all transfers to unlock acceptance.</p>}
      <form className="space-y-3" onSubmit={act('return')}>
        <label>Requested changes<textarea className={field} name="reason" required maxLength={2000} /></label>
        <Button disabled={busy} variant="secondary">Return for changes</Button>
      </form>
    </section>}
    {pending && canManage && <form className="print:hidden" onSubmit={act('withdraw')}><Button disabled={busy} variant="danger">Withdraw delivery</Button></form>}
    {error && <p role="alert" className="sticky bottom-4 bg-surface-800 p-3 rounded-lg text-red-300">{error}</p>}
  </div>;
}

export default function DeliveriesPage() {
  const { canManage } = useAuth();
  const [pilot, setPilot] = useState(null);
  const [items, setItems] = useState(null);
  const [selected, setSelected] = useState(window.location.hash.slice(1));
  const [error, setError] = useState('');
  async function refresh() {
    try {
      const [list, metrics] = await Promise.all([api.get(endpoint), canManage && api.get(endpoint + '/pilot')]);
      setItems(list.data);
      setPilot(metrics?.data);
      setError('');
    } catch (err) { setPilot(null); setItems(null); setError(message(err)); }
  }
  useEffect(() => { refresh(); }, []);
  const item = items?.find(entry => entry.id === selected) || items?.[0];
  return <main className="max-w-4xl mx-auto p-5 md:p-10 space-y-6 text-sm print:text-black">
    <div className="flex items-center gap-3 flex-wrap print:hidden">
      <PackageCheck size={24} /><h1 className="text-2xl font-semibold mr-auto">Deliveries</h1>
      <Button variant="secondary" icon={RefreshCw} onClick={refresh}>Refresh</Button>
    </div>
    {error && <p role="alert">{error}</p>}
    {pilot && <aside className={panel + ' print:hidden'}>
      <h2 className="font-semibold">Workspace pilot · {pilot.enabled ? 'Active' : 'Paused'}</h2>
      <dl className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {Object.entries({ Drafts: pilot.drafts, 'Draft tokens': pilot.tokens, Pending: pilot.pending,
          Accepted: pilot.accepted, 'Mean time to accept': pilot.averageMinutes == null ? '—' : pilot.averageMinutes + ' min' })
          .map(([label, value]) => <div key={label}><dt className="text-xs text-slate-400">{label}</dt>
            <dd className="mt-1 text-lg font-semibold">{value.toLocaleString()}</dd></div>)}
      </dl>
      {pilot.alerts.map(alert => <p role="alert" key={alert} className="text-amber-200">{alert}</p>)}
    </aside>}
    {items?.length === 0 && <div className={panel}>No deliveries yet. Shared handovers appear here when assigned in this workspace.</div>}
    {item && <>
      <select aria-label="Choose delivery" className={field} value={item.id} onChange={e => setSelected(e.target.value)}>
        {items.map(d => <option key={d.id} value={d.id}>{d.title} · {d.client} · {d.status} · {date(d.createdAt)}</option>)}
      </select>
      <Delivery key={item.id + '-' + item.version} item={item} refresh={refresh} />
    </>}
  </main>;
}
