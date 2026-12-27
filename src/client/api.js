// Public build-time API origin only. Never put API credentials in VITE_*.
export function resolveApiUrl(route, { origin = '', native = false } = {}) {
  if (typeof route !== 'string' || !/^\/api\/(?!\/)[^\\\s]*$/.test(route)) throw new Error('Invalid API route');
  if (!origin) {
    if (native) throw new Error('Native API endpoint not configured. Rebuild with VITE_API_ORIGIN set to the HTTPS backend origin.');
    return route;
  }
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('VITE_API_ORIGIN must be an HTTPS origin, without a path or credentials.');
  }
  return url.origin + route;
}
export function apiUrl(route) {
  return resolveApiUrl(route, {
    origin: import.meta.env?.VITE_API_ORIGIN || '',
    native: typeof window !== 'undefined' && (window.location.protocol === 'file:' || window.Capacitor?.isNativePlatform?.() === true)
  });
}
export async function apiRequest(route, { method = 'GET', body, token, signal } = {}) {
  const response = await fetch(apiUrl(route), {
    method,
    headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
    redirect: 'error'
  });
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('API returned a non-JSON response. Check backend configuration.');
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'API request failed');
  return data;
}
