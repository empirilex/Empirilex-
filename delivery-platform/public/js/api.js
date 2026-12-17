// Thin fetch wrapper with token handling.
const KEY = 'shipdesk.token';
export const auth = {
  get token() { return localStorage.getItem(KEY); },
  set(t) { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); },
};

export class ApiError extends Error {
  constructor(status, body) { super(body?.error || `Request failed (${status})`); this.status = status; this.body = body; }
}

export async function api(path, { method = 'GET', body, raw } = {}) {
  const headers = {};
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (raw) return res;
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : null;
  if (res.status === 401 && auth.token && !path.startsWith('/auth/')) {
    auth.set(null);
    location.hash = '#/login';
    location.reload();
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

/** URL for a file/PDF that will open in a new tab (token passed as query param). */
export const fileUrl = (path, params = {}) => {
  const q = new URLSearchParams({ ...params, access_token: auth.token || '' });
  return `/api${path}?${q}`;
};
