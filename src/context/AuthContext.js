import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { apiGet, apiPost } from '../api/client';
import { getAuthToken, setAuthSession, clearAuthSession } from '../utils/authStorage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // State for pre-timeout warning modal (user can still stay signed in)
  const [showWarningModal, setShowWarningModal] = useState(false);
  const [warningRemaining, setWarningRemaining] = useState(60);

  // State for expired-session modal (triggered by backend 401 or another tab logging out)
  const [sessionExpiredModal, setSessionExpiredModal] = useState({
    open: false,
    message: 'Your session has expired. Please log in again.',
  });

  const showWarningRef = useRef(false);
  const resetTimersRef = useRef(null);

  useEffect(() => {
    showWarningRef.current = showWarningModal;
  }, [showWarningModal]);

  useEffect(() => {
    let isMounted = true;
    async function restoreSession() {
      const token = getAuthToken();
      if (!token) {
        if (isMounted) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      try {
        const res = await apiGet('/auth/me');
        const currentUser = res?.data || res?.user || res;

        if (isMounted) {
          if (currentUser && (currentUser.name || currentUser.email || currentUser.first_name || currentUser.last_name)) {
            const userName = `${currentUser.first_name || ''} ${currentUser.last_name || ''}`.trim() || currentUser.name || currentUser.email || 'User';
            const initials = userName.split(' ').filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase();
            const formattedUser = {
              ...currentUser,
              name: userName,
              avatar: currentUser.avatar || initials || 'U',
            };
            const userActivityKey = `crm_last_user_activity_${currentUser.id}`;
            const storedActivity = localStorage.getItem(userActivityKey);
            const nowTime = Date.now();
            if (!storedActivity || (nowTime - parseInt(storedActivity, 10)) >= 60 * 60 * 1000) {
              localStorage.setItem(userActivityKey, String(nowTime));
            }
            setUser(formattedUser);
            setAuthSession(token, formattedUser);
          } else {
            clearAuthSession();
            setUser(null);
          }
        }
      } catch (err) {
        console.warn('Session restore error / authentication failed:', err.message);
        if (isMounted) {
          clearAuthSession();
          setUser(null);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    restoreSession();
    return () => { isMounted = false; };
  }, []);

  // Listen for 401 session-expired events dispatched by client.js
  useEffect(() => {
    const handleSessionExpiredEvent = (event) => {
      if (typeof window !== 'undefined' && window.location.pathname.startsWith('/login')) {
        return;
      }
      // Prevent client.js from hard-redirecting immediately so the popup shows cleanly
      event.preventDefault();
      setShowWarningModal(false);
      setUser(null);
      setSessionExpiredModal({
        open: true,
        message: event?.detail?.message || 'Your session has expired due to inactivity. Please log in again.',
      });
    };

    window.addEventListener('crm:session-expired', handleSessionExpiredEvent);
    return () => window.removeEventListener('crm:session-expired', handleSessionExpiredEvent);
  }, []);

  async function login(credentials) {
    setLoading(true);
    try {
      const res = await apiPost('/auth/login', credentials);
      const resData = res?.data || res;
      const authUser = resData?.user || res?.user;
      const token = resData?.token || res?.token;

      if (!authUser || !token) {
        throw new Error(res?.message || 'Invalid authentication response from backend server.');
      }

      const userName = `${authUser.first_name || ''} ${authUser.last_name || ''}`.trim() || authUser.name || authUser.email || 'User';
      const initials = userName.split(' ').filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase();
      const formattedUser = {
        ...authUser,
        name: userName,
        avatar: authUser.avatar || initials || 'U',
      };

      const userActivityKey = `crm_last_user_activity_${formattedUser.id}`;
      localStorage.setItem(userActivityKey, String(Date.now()));

      setSessionExpiredModal({ open: false, message: '' });
      setShowWarningModal(false);
      setUser(formattedUser);
      setAuthSession(token, formattedUser);
      return { user: formattedUser, token };
    } catch (err) {
      clearAuthSession();
      setUser(null);
      throw err;
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    try {
      if (user && user.id) {
        localStorage.removeItem(`crm_last_user_activity_${user.id}`);
      }
      await apiPost('/auth/logout', {}).catch(() => null);
    } finally {
      setShowWarningModal(false);
      setSessionExpiredModal({ open: false, message: '' });
      clearAuthSession();
      setUser(null);
    }
  }

  // Per-User Idle Session Timeout & Warning Monitor
  useEffect(() => {
    if (!user || !user.id) return;

    const userId = user.id;
    const userActivityKey = `crm_last_user_activity_${userId}`;
    const IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes
    const WARNING_THRESHOLD_MS = 59 * 60 * 1000; // 59 minutes (shows modal 60s before timeout)
    const PING_INTERVAL_MS = 45 * 1000; // 45 seconds

    let warningTimer = null;
    let timeoutTimer = null;
    let countdownInterval = null;
    let lastPingTime = Date.now();
    let lastThrottleTime = 0;
    let isTimingOut = false;

    const storedAct = localStorage.getItem(userActivityKey);
    const nowMs = Date.now();
    if (!storedAct || (nowMs - parseInt(storedAct, 10)) >= IDLE_TIMEOUT_MS) {
      localStorage.setItem(userActivityKey, String(nowMs));
    }

    const performIdleTimeout = async () => {
      if (isTimingOut) return;
      isTimingOut = true;
      try {
        await apiPost('/auth/idle-timeout', {}, { isUserActivity: false }).catch(() => null);
      } finally {
        clearAuthSession();
        localStorage.removeItem(userActivityKey);
        setShowWarningModal(false);
        setUser(null);
        setSessionExpiredModal({
          open: true,
          message: 'You have been logged out due to inactivity. Please log in again.',
        });
      }
    };

    const startWarningState = (remainingMs) => {
      const initialSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
      setShowWarningModal(true);
      setWarningRemaining(initialSeconds);

      if (countdownInterval) clearInterval(countdownInterval);
      let count = initialSeconds;
      countdownInterval = setInterval(() => {
        count -= 1;
        if (count >= 0) {
          setWarningRemaining(count);
        } else {
          clearInterval(countdownInterval);
        }
      }, 1000);
    };

    const clearWarningState = () => {
      setShowWarningModal(false);
      if (countdownInterval) clearInterval(countdownInterval);
    };

    const resetTimers = () => {
      clearWarningState();
      if (warningTimer) clearTimeout(warningTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);

      const now = Date.now();
      const lastActivity = parseInt(localStorage.getItem(userActivityKey) || String(now), 10);
      const elapsed = now - lastActivity;
      const remainingWarningMs = Math.max(0, WARNING_THRESHOLD_MS - elapsed);
      const remainingTimeoutMs = Math.max(0, IDLE_TIMEOUT_MS - elapsed);

      if (remainingTimeoutMs <= 0) {
        performIdleTimeout();
        return;
      }

      if (remainingWarningMs <= 0) {
        startWarningState(remainingTimeoutMs);
      } else {
        warningTimer = setTimeout(() => {
          const latestLast = parseInt(localStorage.getItem(userActivityKey) || String(Date.now()), 10);
          const left = Math.max(1000, IDLE_TIMEOUT_MS - (Date.now() - latestLast));
          startWarningState(left);
        }, remainingWarningMs);
      }

      timeoutTimer = setTimeout(() => {
        performIdleTimeout();
      }, remainingTimeoutMs);
    };

    resetTimersRef.current = resetTimers;

    const handleUserInteraction = () => {
      // While the warning modal is visible, require clicking "Stay signed in" or "Log out"
      if (showWarningRef.current) return;

      const now = Date.now();
      if (now - lastThrottleTime < 1000) return;
      lastThrottleTime = now;

      localStorage.setItem(userActivityKey, String(now));
      resetTimers();

      if (now - lastPingTime > PING_INTERVAL_MS) {
        lastPingTime = now;
        apiPost('/auth/ping', {}, { isUserActivity: true }).catch((err) => {
          if (err?.status === 401) {
            performIdleTimeout();
          }
        });
      }
    };

    const handleStorageEvent = (e) => {
      // Another tab cleared the auth token (logged out or timed out)
      if (e.key === 'token' && !e.newValue) {
        clearWarningState();
        if (warningTimer) clearTimeout(warningTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        setUser(null);
        setSessionExpiredModal({
          open: true,
          message: 'Your session ended in another tab. Please log in again.',
        });
        return;
      }

      if (e.key === userActivityKey && e.newValue) {
        resetTimers();
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resetTimers();
      }
    };

    const events = ['mousedown', 'click', 'keydown', 'touchstart', 'scroll', 'pointerdown'];
    events.forEach((evt) => window.addEventListener(evt, handleUserInteraction, { passive: true }));
    window.addEventListener('storage', handleStorageEvent);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    resetTimers();

    return () => {
      resetTimersRef.current = null;
      if (warningTimer) clearTimeout(warningTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (countdownInterval) clearInterval(countdownInterval);
      events.forEach((evt) => window.removeEventListener(evt, handleUserInteraction));
      window.removeEventListener('storage', handleStorageEvent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.id]);

  const handleStaySignedIn = async () => {
    if (!user || !user.id) return;
    const userActivityKey = `crm_last_user_activity_${user.id}`;
    const now = Date.now();
    localStorage.setItem(userActivityKey, String(now));
    setShowWarningModal(false);
    if (resetTimersRef.current) {
      resetTimersRef.current();
    }

    try {
      await apiPost('/auth/ping', {}, { isUserActivity: true });
    } catch (err) {
      if (err?.status === 401) {
        clearAuthSession();
        localStorage.removeItem(userActivityKey);
        setUser(null);
        setSessionExpiredModal({
          open: true,
          message: 'Your session has already expired. Please log in again.',
        });
      }
    }
  };

  const handleConfirmSessionExpired = () => {
    setSessionExpiredModal({ open: false, message: '' });
    if (typeof window !== 'undefined') {
      window.location.assign('/login?reason=idle_timeout');
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        userRole: user?.role || (user ? 'User' : null),
        loading,
        login,
        logout,
        isAuthenticated: !!user,
      }}
    >
      {children}

      {/* Pre-Timeout Warning Modal */}
      {showWarningModal && ReactDOM.createPortal(
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            zIndex: 999999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '420px',
              background: '#ffffff',
              borderRadius: '20px',
              padding: '28px 24px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              border: '1px solid #e2e8f0',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '16px',
                background: '#fef3c7',
                color: '#d97706',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px',
              }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>

            <h3 style={{ fontSize: '20px', fontWeight: '800', color: '#0f172a', margin: '0 0 8px 0' }}>
              Session Timeout Warning
            </h3>
            <p style={{ fontSize: '14px', color: '#64748b', margin: '0 0 20px 0', lineHeight: '1.5' }}>
              Your session will expire soon due to inactivity. You will be logged out in{' '}
              <strong style={{ color: '#ef4444', fontWeight: '700' }}>{warningRemaining} seconds</strong>.
            </p>

            <div style={{ display: 'flex', gap: '12px' }}>
              <button
                type="button"
                onClick={logout}
                style={{
                  flex: 1,
                  height: '44px',
                  borderRadius: '12px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  fontWeight: '600',
                  fontSize: '14px',
                  cursor: 'pointer',
                }}
              >
                Log out
              </button>
              <button
                type="button"
                onClick={handleStaySignedIn}
                style={{
                  flex: 1,
                  height: '44px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                  color: '#ffffff',
                  fontWeight: '700',
                  fontSize: '14px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(99, 102, 241, 0.35)',
                }}
              >
                Stay signed in
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Session Expired Modal (prevents silent redirects on 401 or multi-tab logout) */}
      {sessionExpiredModal.open && ReactDOM.createPortal(
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.78)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            zIndex: 9999999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '420px',
              background: '#ffffff',
              borderRadius: '20px',
              padding: '28px 24px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              border: '1px solid #e2e8f0',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: '16px',
                background: '#fee2e2',
                color: '#dc2626',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '16px',
              }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>

            <h3 style={{ fontSize: '20px', fontWeight: '800', color: '#0f172a', margin: '0 0 8px 0' }}>
              Session Expired
            </h3>
            <p style={{ fontSize: '14px', color: '#64748b', margin: '0 0 22px 0', lineHeight: '1.5' }}>
              {sessionExpiredModal.message}
            </p>

            <button
              type="button"
              onClick={handleConfirmSessionExpired}
              style={{
                width: '100%',
                height: '44px',
                borderRadius: '12px',
                border: 'none',
                background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
                color: '#ffffff',
                fontWeight: '700',
                fontSize: '14px',
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(99, 102, 241, 0.35)',
              }}
            >
              Log in again
            </button>
          </div>
        </div>,
        document.body
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export default AuthContext;