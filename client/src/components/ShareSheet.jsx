import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Sheet from './Sheet.jsx';
import Avatar from './Avatar.jsx';
import UserName from './UserName.jsx';
import Icon from './Icon.jsx';

// Share a post or reel: system share sheet (phones), copy link, or send it to someone in Vynora chat.
export default function ShareSheet({ title = 'Share', path, text = '', onClose }) {
  const url = `${window.location.origin}${path}`;
  const [people, setPeople] = useState(null);
  const [sent, setSent] = useState({});
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/messages/conversations').then((r) => setPeople(r.conversations.map((c) => c.user))).catch(() => setPeople([]));
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copied.');
    } catch {
      setNote(url);
    }
  }
  async function system() {
    try { await navigator.share({ title: 'Vynora', text, url }); } catch { /* cancelled */ }
  }
  async function sendTo(u) {
    setError('');
    try {
      await api.post(`/messages/${u.key}`, { text: `${text ? text + ' ' : ''}${url}` });
      setSent((s) => ({ ...s, [u.id]: true }));
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <div className="action-list">
        {navigator.share && <button onClick={system}><Icon name="share" size={20} /> Share to other apps…</button>}
        <button onClick={copy}><Icon name="copy" size={20} /> Copy link</button>
      </div>
      {note && <p className="notice ok pad-x" role="status">{note}</p>}
      {error && <p className="error small pad-x" role="alert">{error}</p>}
      <h3 className="share-h">Send in chat</h3>
      {people?.length === 0 && <p className="muted small pad-x">Start a chat with someone to send it directly.</p>}
      <ul className="list">
        {people?.map((u) => (
          <li key={u.id} className="row sheet-row">
            <Avatar user={u} size={40} />
            <span className="row-main"><strong><UserName user={u} /></strong></span>
            <button className="btn btn-small btn-primary" disabled={sent[u.id]} onClick={() => sendTo(u)} aria-label={`Send to ${u.displayName || u.username}`}>
              {sent[u.id] ? 'Sent' : 'Send'}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
