import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '../auth.jsx';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { lockConfig, checkPin, recordFail, clearFails, lockoutLeft, removeLock, biometricUnlock } from '../lib/appLock.js';

// Wraps the whole app. When an app lock is set, the app starts locked and locks again after being in the background.
export default function AppLock({ children }) {
  const { user, logout } = useAuth();
  const [locked, setLocked] = useState(() => lockConfig().enabled);
  const hiddenAt = useRef(0);

  const lockIfNeeded = useCallback(() => {
    const c = lockConfig();
    if (c.enabled && (Date.now() - hiddenAt.current) / 1000 >= c.timeout) setLocked(true);
  }, []);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) hiddenAt.current = Date.now();
      else lockIfNeeded();
    };
    document.addEventListener('visibilitychange', onVis);
    let appListener;
    if (Capacitor.isNativePlatform()) {
      import('@capacitor/app').then(({ App }) => {
        App.addListener('appStateChange', ({ isActive }) => {
          if (!isActive) hiddenAt.current = Date.now();
          else lockIfNeeded();
        }).then((l) => { appListener = l; });
      });
    }
    window.addEventListener('vynora:lock-now', () => setLocked(lockConfig().enabled));
    return () => { document.removeEventListener('visibilitychange', onVis); appListener?.remove(); };
  }, [lockIfNeeded]);

  // someone logged out or the lock was removed in settings
  useEffect(() => { if (!user) setLocked(false); }, [user]);
  useEffect(() => {
    const off = () => setLocked(false);
    window.addEventListener('vynora:lock-removed', off);
    return () => window.removeEventListener('vynora:lock-removed', off);
  }, []);

  if (!user || !locked) return children;
  return <LockScreen onUnlock={() => setLocked(false)} onForgot={() => { removeLock(); clearFails(); logout(); }} />;
}

function LockScreen({ onUnlock, onForgot }) {
  const cfg = lockConfig();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [wait, setWait] = useState(lockoutLeft());
  const [busy, setBusy] = useState(false);
  const tried = useRef(false);

  const tryBiometric = useCallback(async () => {
    if (await biometricUnlock()) { clearFails(); onUnlock(); }
  }, [onUnlock]);

  useEffect(() => {
    if (cfg.biometric && !tried.current) { tried.current = true; tryBiometric(); }
  }, [cfg.biometric, tryBiometric]);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setInterval(() => setWait(lockoutLeft()), 500);
    return () => clearInterval(t);
  }, [wait]);

  async function submit(value) {
    if (busy || lockoutLeft() > 0) return;
    setBusy(true);
    if (await checkPin(value)) {
      clearFails();
      onUnlock();
      return;
    }
    const n = recordFail();
    setPin('');
    setBusy(false);
    setWait(lockoutLeft());
    setError(lockoutLeft() > 0 ? 'Too many wrong PINs.' : `Wrong PIN. ${Math.max(0, 5 - n)} tries before a short lock.`);
  }

  const press = (d) => {
    if (wait > 0) return;
    const next = (pin + d).slice(0, 6);
    setPin(next);
    setError('');
  };

  return (
    <div className="applock" role="dialog" aria-label="Vynora is locked">
      <Logo size={64} />
      <h1>Vynora is locked</h1>
      <div className="applock-dots" aria-label={`${pin.length} digits entered`}>
        {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}
      </div>
      <p className="applock-msg" role="alert">{wait > 0 ? `Try again in ${wait}s` : error}</p>
      <div className="applock-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)} aria-label={d}>{d}</button>)}
        {cfg.biometric ? <button onClick={tryBiometric} aria-label="Use fingerprint or face"><Icon name="lock" size={24} /></button> : <span />}
        <button onClick={() => press('0')} aria-label="0">0</button>
        <button onClick={() => setPin(pin.slice(0, -1))} aria-label="Delete digit">⌫</button>
      </div>
      <button className="btn btn-primary applock-go" disabled={pin.length < 4 || wait > 0 || busy} onClick={() => submit(pin)}>Unlock</button>
      <button className="link-btn" onClick={() => window.confirm('This removes the app lock and logs you out of this device. Continue?') && onForgot()}>Forgot PIN? Log out</button>
    </div>
  );
}
