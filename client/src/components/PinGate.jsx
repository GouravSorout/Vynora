import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, privateLock } from '../api.js';
import Icon from './Icon.jsx';

// Asks for the Private Column PIN. The server checks it (and limits wrong guesses);
// on success we keep a 10-minute unlock token in memory only.
export default function PinGate({ onUnlocked, hasPin = true }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => ref.current?.focus(), []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/messages/lock/unlock', { pin });
      privateLock.set(r.token);
      onUnlocked?.();
    } catch (err) {
      setError(err.message);
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  if (!hasPin) {
    return (
      <div className="pin-gate">
        <Icon name="lock" size={40} />
        <h2>No PIN yet</h2>
        <p className="muted">Create a PIN in chat settings to use the Private Column.</p>
        <Link className="btn btn-primary" to="/messages/settings">Open chat settings</Link>
      </div>
    );
  }
  return (
    <form className="pin-gate" onSubmit={submit}>
      <Icon name="lock" size={40} />
      <h2>Private Column</h2>
      <p className="muted">Enter your PIN to open private chats.</p>
      <input
        ref={ref}
        className="pin-input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        aria-label="Private Column PIN"
        maxLength={6}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        placeholder="••••"
      />
      {error && <p className="error small" role="alert">{error}</p>}
      <button className="btn btn-primary" disabled={busy || pin.length < 4}>Unlock</button>
    </form>
  );
}
