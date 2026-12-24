import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  withCredentials: true,
  headers: { 'X-RepoBrain': 'browser' },
});

api.interceptors.response.use(
  response => response,
  error => {
    const url = error.config?.url;
    if (error.response?.status === 401 && !['/auth/me', '/auth/login'].includes(url)) {
      window.location.replace('/login');
    }
    return Promise.reject(error);
  }
);

export default api;
