import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import Avatar from './Avatar.jsx';
import Icon from './Icon.jsx';

// The row of story circles at the top of the feed.
export default function StoryTray({ reloadKey = 0 }) {
  const { user } = useAuth();
  const [items, setItems] = useState(null);

  useEffect(() => {
    api
      .get('/stories/tray')
      .then((r) => setItems(r.stories))
      .catch(() => setItems([]));
  }, [reloadKey]);

  if (items === null) return null;
  const mine = items.find((i) => i.isMe);
  const others = items.filter((i) => !i.isMe);

  return (
    <section className="tray" aria-label="Stories">
      <div className="tray-item">
        {mine ? (
          <Link to={`/stories/${user.username}`} aria-label="View your story">
            <Avatar username={user.username} src={user.avatarUrl} size={60} ring={mine.hasUnseen ? 'unseen' : 'seen'} />
          </Link>
        ) : (
          <Link to="/create?mode=story" aria-label="Add to your story" className="tray-add">
            <Avatar username={user.username} src={user.avatarUrl} size={70} />
            <span className="tray-plus">
              <Icon name="plus" size={14} />
            </span>
          </Link>
        )}
        <span className="tray-name">Your story</span>
      </div>

      {others.map((i) => (
        <div className="tray-item" key={i.user.id}>
          <Link to={`/stories/${i.user.username}`} aria-label={`View ${i.user.username}'s story`}>
            <Avatar username={i.user.username} src={i.user.avatarUrl} size={60} ring={i.hasUnseen ? 'unseen' : 'seen'} />
          </Link>
          <span className="tray-name">{i.user.username}</span>
        </div>
      ))}
    </section>
  );
}
