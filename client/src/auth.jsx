import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api, privateLock, getToken, setToken } from './api.js';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!getToken());

  const logout = useCallback(() => {
    setToken(null);
    privateLock.clear();
    setUser(null);
  }, []);

  // Restore the session on page load
  useEffect(() => {
    if (!getToken()) return;
    api
      .get('/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const refreshUser = useCallback(async () => {
    const r = await api.get('/auth/me');
    setUser(r.user);
    return r.user;
  }, []);

  // api.js fires this when the server says the token is no longer valid
  useEffect(() => {
    window.addEventListener('vynora:logout', logout);
    return () => window.removeEventListener('vynora:logout', logout);
  }, [logout]);

  const authenticate = async (mode, fields) => {
    const r = await api.post(`/auth/${mode}`, fields);
    setToken(r.token);
    setUser(r.user);
  };

  const value = {
    user,
    loading,
    setUser,
    refreshUser,
    logout,
    login: (fields) => authenticate('login', fields),
    register: (fields) => authenticate('register', fields),
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
