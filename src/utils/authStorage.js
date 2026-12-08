const TOKEN_KEY = 'token';
const USER_KEY = 'user';
const LAST_ACTIVITY_KEY = 'crm_last_activity_at';

const isValidTokenString = (value) => {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return Boolean(
    trimmed &&
    trimmed !== 'logged-out' &&
    trimmed !== 'null' &&
    trimmed !== 'undefined'
  );
};

export const touchLastActivity = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
  } catch (err) {
    // Ignore storage quota / privacy mode errors
  }
};

export const getLastActivity = () => {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(LAST_ACTIVITY_KEY);
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

export const getAuthToken = () => {
  if (typeof window === 'undefined') return null;
  const token = localStorage.getItem(TOKEN_KEY);
  return isValidTokenString(token) ? token.trim() : null;
};

export const setAuthSession = (token, user) => {
  if (typeof window === 'undefined') return;
  if (isValidTokenString(token)) {
    localStorage.setItem(TOKEN_KEY, token.trim());
    touchLastActivity();
  }
  if (user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }
};

export const getStoredUser = () => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    return null;
  }
};

export const clearAuthSession = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(LAST_ACTIVITY_KEY);
};