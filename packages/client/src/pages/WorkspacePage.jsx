import { useEffect, useState } from 'react';
import { Building2, Copy, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import api from '../lib/api.js';

const field = 'rounded-lg bg-surface-900 border border-surface-600 px-3 py-2 text-sm min-w-0 max-w-full';
const action = 'rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500 disabled:opacity-50 cursor-pointer';
const panel = 'rounded-2xl bg-surface-900 border border-surface-700 p-5 space-y-4';

function RolePicker({ value, onChange }) {
  return (
    <select aria-label="Workspace role" className={field} value={value} onChange={onChange} name="role">
      <option value="viewer">Viewer</option>
      <option value="member">Member</option>
      <option value="admin">Admin</option>
    </select>
  );
}

function Member({ member, repos, run, busy }) {
  const [role, setRole] = useState(member.role);
  const [repositories, setRepositories] = useState(
    member.repositories.filter(id => repos.some(repo => repo._id === id))
  );
  const path = '/workspaces/members/' + member._id;
  function toggle(id) {
    setRepositories(current => current.includes(id)
      ? current.filter(value => value !== id) : [...current, id]);
  }
  function remove() {
    if (window.confirm('Remove this member from the workspace?')) {
      run(() => api.delete(path), 'Member removed.');
    }
  }
  return (
    <section className="border-t border-surface-700 pt-4 space-y-3">
      <div className="flex items-center flex-wrap gap-3">
        <strong className="mr-auto break-all">{member.user?.email || 'Unavailable account'}</strong>
        <RolePicker value={role} onChange={event => setRole(event.target.value)} />
        <button disabled={busy} className={action} onClick={() => run(
          () => api.patch(path, { role, repositories }), 'Access saved. The member must sign in again.'
        )}>Save access</button>
        <button disabled={busy} className="text-red-300" onClick={remove}>Remove</button>
      </div>
      {role !== 'admin' && (
        <fieldset className="flex gap-3 flex-wrap">
          <legend className="text-slate-400 mb-2">Repository access</legend>
          {!repos.length && 'Connect a repository to grant access.'}
          {repos.map(repo => (
            <label key={repo._id} className="flex items-center gap-2">
              <input type="checkbox" checked={repositories.includes(repo._id)} onChange={() => toggle(repo._id)} />
              {repo.fullName}
            </label>
          ))}
        </fieldset>
      )}
    </section>
  );
}

export default function WorkspacePage() {
  const { user, workspaces, workspaceAction, logout } = useAuth();
  const [team, setTeam] = useState(null);
  const [repos, setRepos] = useState([]);
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const owner = user.role === 'owner';

  async function refresh() {
    const [teamResult, repoResult] = await Promise.all([api.get('/workspaces/team'), api.get('/repos')]);
    setTeam(teamResult.data.data);
    setRepos(repoResult.data.data.repos);
  }

  useEffect(() => {
    if (owner) refresh().catch(() => setNotice('Could not load workspace access. Refresh to retry.'));
  }, [owner]);

  async function run(operation, message, reload = true) {
    setBusy(true);
    setNotice('');
    try {
      await operation();
      if (reload) await refresh();
      setNotice(message);
    } catch (error) {
      setNotice(error.response?.data?.message || 'Unable to complete this request. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event, path) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    if (path === '/invites') {
      run(async () => {
        const response = await api.post('/workspaces/invites', body);
        setCode({ value: response.data.data.code, email: body.email });
        form.reset();
      }, 'Invitation created.');
    } else {
      run(() => workspaceAction(path, body), '', false);
    }
  }

  return (
    <main className="max-w-5xl mx-auto p-4 md:p-9 space-y-6 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Workspaces</h1>
        <button className="text-slate-300 hover:text-white" onClick={logout}>Sign out</button>
      </div>
      <section className={panel}>
        <label className="flex flex-wrap items-center gap-3">
          <Building2 size={18} /> Active workspace
          <select className={field} disabled={busy} value={user.organizationId._id}
            onChange={event => run(() => workspaceAction('/switch', { workspaceId: event.target.value }), '', false)}>
            {workspaces.map(org => <option key={org._id} value={org._id}>{org.name} · {org.role}</option>)}
          </select>
        </label>
        <p className="text-slate-400 break-all">{user.email} · {user.role}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <form className="flex gap-2" onSubmit={event => submit(event, '')}>
            <input className={field + ' flex-1'} name="name" aria-label="New workspace name" placeholder="New workspace name" maxLength={100} required />
            <button disabled={busy} className={action}>Create</button>
          </form>
          <form className="flex gap-2" onSubmit={event => submit(event, '/join')}>
            <input className={field + ' flex-1'} name="code" aria-label="Invitation code" placeholder="Invitation code" required />
            <button disabled={busy} className={action}>Join</button>
          </form>
        </div>
      </section>
      {notice && <p className="text-indigo-200" role="status">{notice}</p>}
      {owner && (
        <section className={panel}>
          <h2 className="flex items-center gap-2 text-lg font-semibold"><UserPlus size={18} /> Invite a teammate</h2>
          <p className="text-slate-400">Admins manage all repositories. Members can ask questions about assigned repositories. Viewers can see assigned repositories.</p>
          <form className="flex flex-wrap gap-3" onSubmit={event => submit(event, '/invites')}>
            <input type="email" className={field + ' flex-auto'} name="email" placeholder="Teammate email" aria-label="Teammate email" required />
            <RolePicker />
            <button className={action} disabled={busy}>Create invitation</button>
          </form>
          {code && (
            <div className="space-y-2">
              <p>Share this single-use code privately with {code.email}. It expires in 24 hours.</p>
              <div className="flex gap-2">
                <input className={field + ' flex-1'} aria-label="New invitation code" readOnly value={code.value} onFocus={event => event.target.select()} />
                <button className={action} aria-label="Copy invitation code" onClick={() => navigator.clipboard.writeText(code.value)
                  .then(() => setNotice('Copied.')).catch(() => setNotice('Select and copy the code manually.'))}><Copy size={16} /></button>
              </div>
            </div>
          )}
          {team?.invites.map(invite => (
            <div key={invite.id} className="flex flex-wrap gap-3 justify-between text-slate-300">
              <span className="break-all">{invite.email} · {invite.role} · Pending</span>
              <button disabled={busy} onClick={() => run(async () => {
                await api.delete('/workspaces/invites/' + invite.id);
                if (code && code.email.toLowerCase() === invite.email) setCode('');
              }, 'Invitation cancelled.')}>Cancel invitation</button>
            </div>
          ))}
        </section>
      )}
      {team && (
        <section className={panel}>
          <h2 className="text-lg font-semibold">Team access</h2>
          <p className="break-all">{user.name} · Owner</p>
          {team.members.map(member => <Member key={member._id} {...{ member, repos, run, busy }} />)}
          <details className="text-slate-400">
            <summary>Recent access changes</summary>
            {team.activity.map(event => <p key={event._id} className="mt-2 break-all">{new Date(event.at).toLocaleString()} · {event.action} · {event.target}</p>)}
          </details>
        </section>
      )}
    </main>
  );
}
