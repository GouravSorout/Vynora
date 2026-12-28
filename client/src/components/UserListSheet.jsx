import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import Sheet from './Sheet.jsx';
import Avatar from './Avatar.jsx';
import UserName from './UserName.jsx';

// A sheet listing people (followers, following, likers, story viewers).
// `path` is the API path returning { users }, or pass `users` directly.
// `followable` adds a Follow / Following button to each row.
export default function UserListSheet({ title, path, users: given, followable = false, onClose, onFollowChange }) {
  const [users, setUsers] = useState(given || null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (given) return;
    api
      .get(path)
      .then((r) => setUsers(r.users || r.viewers))
      .catch((e) => setError(e.message));
  }, [path, given]);

  async function toggle(u) {
    try {
      const r = await api.post(`/users/${u.username}/follow`);
      setUsers((list) => list.map((x) => (x.id === u.id ? { ...x, isFollowing: r.following } : x)));
      onFollowChange?.(u, r.following);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      {error && <p className="error small pad-x">{error}</p>}
      {users === null && !error && <p className="muted pad">Loading…</p>}
      {users?.length === 0 && <p className="muted center pad">Nobody here yet.</p>}
      <ul className="list">
        {users?.map((u) => (
          <li key={u.id} className="row sheet-row">
            <Link to={`/u/${u.username}`} className="row-link" onClick={onClose}>
              <Avatar user={u} size={44} />
              <span className="row-main">
                <strong><UserName user={u} /></strong>
                <span className="muted small">{u.fullName}</span>
              </span>
            </Link>
            {followable && !u.isMe && (
              <button className={`btn btn-small ${u.isFollowing ? 'btn-soft' : 'btn-primary'}`} onClick={() => toggle(u)}>
                {u.isFollowing ? 'Following' : 'Follow'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
