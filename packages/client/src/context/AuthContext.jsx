import { createContext, useContext, useState, useEffect } from 'react';
import api from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const user = profile?.user;

  function update(data) {
    if (data) api.defaults.headers.common['X-Workspace'] = data.organization._id;
    else delete api.defaults.headers.common['X-Workspace'];
    setProfile(data);
    return data?.user;
  }

  useEffect(() => {
    localStorage.removeItem('repobrain_token');
    localStorage.removeItem('repobrain_user');
    const controller = new AbortController();
    api.get('/auth/me', { signal: controller.signal })
      .then(res => update(res.data.data))
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  async function authenticate(path, body) {
    const res = await api.post(path, body);
    return update(res.data.data);
  }

  async function logout() {
    try {
      await api.post('/auth/logout');
      update(null);
    } catch {
      window.alert('Could not sign out. Reload and try again.');
    }
  }

  const value = {
    user, loading, logout, isAuthenticated: Boolean(user),
    workspaces: profile?.workspaces || [],
    canManage: ['owner', 'admin'].includes(user?.role),
    login: (email, password) => authenticate('/auth/login', { email, password }),
    register: (name, email, password, orgName) =>
      authenticate('/auth/register', { name, email, password, orgName }),
    workspaceAction: (action, body) => authenticate('/workspaces' + action, body),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export default AuthContext;
