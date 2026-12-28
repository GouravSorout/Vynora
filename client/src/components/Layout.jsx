import { NavLink, Outlet, useMatch, useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import Avatar from './Avatar.jsx';
import { useAuth } from '../auth.jsx';
import { useUnread } from '../unread.jsx';

export default function Layout() {
  const { user } = useAuth();
  const { count } = useUnread();
  const { pathname } = useLocation();
  // The chat screen has its own input bar, so the tab bar steps aside there.
  const chatMatch = useMatch('/messages/:username');
  const onReels = pathname.startsWith('/reels') && pathname !== '/reels/new';
  const inChat = chatMatch && !['private', 'settings'].includes(chatMatch.params.username);
  const onMine = pathname === `/u/${user.username}`;

  return (
    <div className="app">
      <Outlet />
      {!inChat && (
        <nav className={`tabbar ${onReels ? 'dark' : ''}`} aria-label="Main">
          <NavLink to="/" end aria-label="Home" className="tab">
            <Icon name="home" />
          </NavLink>
          <NavLink to="/explore" aria-label="Explore" className="tab">
            <Icon name="search" />
          </NavLink>
          <NavLink to="/reels" aria-label="Reels" className="tab">
            <Icon name="reels" />
          </NavLink>
          <NavLink to="/create" aria-label="Create post" className="tab tab-create">
            <Icon name="plus" size={24} />
          </NavLink>
          <NavLink to="/messages" aria-label={count ? `Messages, ${count} unread` : 'Messages'} className="tab tab-msg">
            <Icon name="send" />
            {count > 0 && <span className="tab-badge">{count > 9 ? '9+' : count}</span>}
          </NavLink>
          <NavLink to={`/u/${user.username}`} aria-label="Profile" className="tab">
            <Avatar username={user.username} src={user.avatarUrl} size={onMine ? 30 : 28} ring={onMine ? 'unseen' : false} />
          </NavLink>
        </nav>
      )}
    </div>
  );
}
