import { getAuthToken, clearAuthSession, touchLastActivity } from '../utils/authStorage';

const BASE_URL = process.env.REACT_APP_API_BASE_URL || 'http://localhost:5000';

let isHandlingUnauthorized = false;

const isPublicOrAuthEndpoint = (endpoint) => {
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return (
    path.startsWith('/api/public/') ||
    path.startsWith('/auth/login') ||
    path.startsWith('/api/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/api/auth/register') ||
    path.startsWith('/auth/forgot-password') ||
    path.startsWith('/api/auth/forgot-password') ||
    path.startsWith('/auth/reset-password') ||
    path.startsWith('/api/auth/reset-password')
  );
};

/**
 * Universal API Client connecting frontend directly to backend Express server
 */
const apiFetch = async (endpoint, options = {}) => {
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const isPublic = isPublicOrAuthEndpoint(cleanEndpoint);
  const token = getAuthToken();

  const headers = {
    ...(options.headers || {}),
  };

  const isFormData = options.body instanceof FormData;
  if (!isFormData && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }

  // Send X-User-Activity by default on authenticated requests unless explicitly disabled
  // (e.g. background polling can pass { isUserActivity: false })
  const shouldMarkActivity =
    !isPublic &&
    Boolean(token) &&
    options.isUserActivity !== false;

  if (shouldMarkActivity || options.headers?.['X-User-Activity'] || options.headers?.['x-user-activity']) {
    headers['X-User-Activity'] = '1';
    touchLastActivity();
  }

  if (token && !isPublic && !headers['Authorization'] && !headers['authorization']) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const url = `${BASE_URL}${cleanEndpoint}`;

  const config = {
    ...options,
    headers,
  };
  delete config.isUserActivity;

  if (config.body && typeof config.body === 'object' && !(config.body instanceof FormData)) {
    config.body = JSON.stringify(config.body);
  }

  try {
    const res = await fetch(url, config);

    const contentType = res.headers.get('content-type');
    let data;
    if (contentType && contentType.includes('application/json')) {
      data = await res.json();
    } else {
      const text = await res.text();
      const preMatch = text.match(/<pre>(.*?)<\/pre>/i);
      const bodyMatch = text.match(/<body>(.*?)<\/body>/i);
      let cleanMsg = preMatch ? preMatch[1] : (bodyMatch ? bodyMatch[1] : text);
      cleanMsg = String(cleanMsg || '').replace(/<[^>]+>/g, '').trim();
      data = { message: cleanMsg || `Server error (${res.status})` };
    }

    if (res.status === 401 && !isPublic) {
      if (!isHandlingUnauthorized) {
        isHandlingUnauthorized = true;
        clearAuthSession();

        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
          const expiredEvent = new CustomEvent('crm:session-expired', {
            cancelable: true,
            detail: {
              reason: 'idle_timeout',
              message: data?.message || 'Your session has expired. Please log in again.',
            },
          });

          // If a React Session Out modal calls event.preventDefault(), let the modal handle navigation.
          // Otherwise, fall back to redirecting to /login so the user is never stuck.
          const shouldAutoRedirect = window.dispatchEvent(expiredEvent);
          if (shouldAutoRedirect) {
            window.location.assign('/login?reason=idle_timeout');
          }
        }

        setTimeout(() => {
          isHandlingUnauthorized = false;
        }, 1500);
      }
    }

    if (!res.ok) {
      const errorMessage = data?.message || data?.error || `HTTP error! status: ${res.status}`;
      const err = new Error(errorMessage);
      err.status = res.status;
      err.isAuthRedirect = res.status === 401 && !isPublic;
      err.data = data;
      throw err;
    }

    return data;
  } catch (err) {
    console.error(`API Request Error [${options.method || 'GET'} ${url}]:`, err);
    throw err;
  }
};

const apiGet = (endpoint, options = {}) => apiFetch(endpoint, { ...options, method: 'GET' });
const apiPost = (endpoint, body, options = {}) => apiFetch(endpoint, { ...options, method: 'POST', body });
const apiPut = (endpoint, body, options = {}) => apiFetch(endpoint, { ...options, method: 'PUT', body });
const apiPatch = (endpoint, body, options = {}) => apiFetch(endpoint, { ...options, method: 'PATCH', body });
const apiDelete = (endpoint, options = {}) => apiFetch(endpoint, { ...options, method: 'DELETE' });

export { apiFetch, apiGet, apiPost, apiPut, apiPatch, apiDelete };
const apiClient = { get: apiGet, post: apiPost, put: apiPut, patch: apiPatch, delete: apiDelete };
export default apiClient;