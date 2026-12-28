import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, assetUrl, timeAgo } from '../api.js';
import { useAuth } from '../auth.jsx';
import Avatar from './Avatar.jsx';
import Icon from './Icon.jsx';
import ShareSheet from './ShareSheet.jsx';
import UserListSheet from './UserListSheet.jsx';
import UserName from './UserName.jsx';

const REACTIONS = ['🔥', '💎', '👑', '🚀', '✨', '🥂'];

export default function PostCard({ post: initial, onDeleted, onSavedChange }) {
  const [share, setShare] = useState(false);
  const { user: me } = useAuth();
  const [post, setPost] = useState(initial);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState(null); // null = not loaded yet
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [burst, setBurst] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [likers, setLikers] = useState(false);
  const [picker, setPicker] = useState(false);
  const lastTap = useRef(0);

  async function setLike(wantLiked) {
    if (post.liked === wantLiked) return;
    // optimistic update, then sync with the server's answer
    setPost((p) => ({ ...p, liked: wantLiked, likeCount: p.likeCount + (wantLiked ? 1 : -1) }));
    try {
      const r = await api.post(`/posts/${post.id}/like`);
      setPost((p) => ({ ...p, liked: r.liked, likeCount: r.likeCount }));
    } catch (e) {
      setPost((p) => ({ ...p, liked: !wantLiked, likeCount: p.likeCount + (wantLiked ? -1 : 1) }));
      setError(e.message);
    }
  }

  // double-tap the photo to like (single taps do nothing)
  function onImageTap() {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      setBurst(true);
      setTimeout(() => setBurst(false), 700);
      setLike(true);
    } else lastTap.current = now;
  }

  // Premium reactions (the server checks membership; the picker only shows for members)
  async function react(emoji) {
    setPicker(false);
    try {
      const r = await api.post(`/posts/${post.id}/react`, { emoji });
      setPost((p) => ({ ...p, reactions: r.reactions, myReaction: r.myReaction }));
    } catch (e) {
      setError(e.message);
    }
  }

  async function toggleSave() {
    const want = !post.saved;
    setPost((p) => ({ ...p, saved: want }));
    try {
      const r = await api.post(`/posts/${post.id}/save`);
      setPost((p) => ({ ...p, saved: r.saved }));
      onSavedChange?.(post.id, r.saved);
    } catch (e) {
      setPost((p) => ({ ...p, saved: !want }));
      setError(e.message);
    }
  }

  async function toggleComments() {
    const next = !showComments;
    setShowComments(next);
    if (next && comments === null) {
      try {
        const r = await api.get(`/posts/${post.id}/comments`);
        setComments(r.comments);
      } catch (e) {
        setError(e.message);
      }
    }
  }

  async function addComment(e) {
    e.preventDefault();
    const value = text.trim();
    if (!value) return;
    try {
      const r = await api.post(`/posts/${post.id}/comments`, { text: value });
      setComments((c) => [...(c || []), { ...r.comment, avatarUrl: me.avatarUrl }]);
      setPost((p) => ({ ...p, commentCount: p.commentCount + 1 }));
      setText('');
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteComment(c) {
    try {
      await api.del(`/posts/${post.id}/comments/${c.id}`);
      setComments((list) => list.filter((x) => x.id !== c.id));
      setPost((p) => ({ ...p, commentCount: Math.max(0, p.commentCount - 1) }));
    } catch (e) {
      setError(e.message);
    }
  }

  async function saveCaption(e) {
    e.preventDefault();
    try {
      const r = await api.put(`/posts/${post.id}`, { caption: draft });
      setPost(r.post);
      setEditing(false);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this post?')) return;
    try {
      await api.del(`/posts/${post.id}`);
      onDeleted?.(post.id);
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <article className="post">
      <div className="post-head">
        <Link to={`/u/${post.author.username}`} className="post-author">
          <Avatar user={post.author} size={36} />
          <span className="post-names">
            <strong><UserName user={post.author} /></strong>
            {post.location && <span className="muted small">{post.location}</span>}
          </span>
        </Link>
        {post.isMine && (
          <div className="post-tools">
            <button
              className="icon-btn"
              aria-label="Edit caption"
              onClick={() => {
                setDraft(post.caption);
                setEditing(true);
              }}
            >
              <Icon name="edit" size={21} />
            </button>
            <button className="icon-btn" aria-label="Delete post" onClick={remove}>
              <Icon name="trash" size={22} />
            </button>
          </div>
        )}
      </div>

      <div className={`post-media ${post.bg ? `pbg pbg-${post.bg}` : ''}`} onClick={onImageTap}>
        <img className="post-image" src={assetUrl(post.imageUrl)} alt={post.caption || `Photo by ${post.author.username}`} loading="lazy" draggable="false" />
        {burst && (
          <span className="heart-burst" aria-hidden="true">
            <Icon name="heart" size={96} filled />
          </span>
        )}
      </div>

      <div className="post-actions">
        <button
          className={`icon-btn ${post.liked ? 'liked' : ''}`}
          aria-label={post.liked ? 'Unlike' : 'Like'}
          aria-pressed={post.liked}
          onClick={() => setLike(!post.liked)}
        >
          <Icon name="heart" filled={post.liked} />
        </button>
        <button className="icon-btn" aria-label="Comments" aria-expanded={showComments} onClick={toggleComments}>
          <Icon name="comment" />
        </button>
        <button className="icon-btn" aria-label="Share post" onClick={() => setShare(true)}>
          <Icon name="share" />
        </button>
        <Link className="icon-btn" aria-label={`Message ${post.author.username}`} to={`/messages/${post.author.username}`}>
          <Icon name="send" />
        </Link>
        {(
          <span className="react-wrap">
            <button className={`icon-btn ${post.myReaction ? 'reacted' : ''}`} aria-label="More reactions" aria-expanded={picker} onClick={() => setPicker(!picker)}>
              <span className="react-icon">{post.myReaction || '✨'}</span>
            </button>
            {picker && (
              <div className="react-picker" role="menu">
                {REACTIONS.map((e) => (
                  <button key={e} role="menuitem" aria-label={`React ${e}`} className={post.myReaction === e ? 'on' : ''} onClick={() => react(e)}>{e}</button>
                ))}
              </div>
            )}
          </span>
        )}
        <button
          className={`icon-btn push-right ${post.saved ? 'saved' : ''}`}
          aria-label={post.saved ? 'Remove from saved' : 'Save'}
          aria-pressed={post.saved}
          onClick={toggleSave}
        >
          <Icon name="bookmark" filled={post.saved} />
        </button>
      </div>

      <div className="post-body">
        <button className="likes link-btn" onClick={() => post.likeCount > 0 && setLikers(true)} aria-label="Show who liked this">
          {post.likeCount} {post.likeCount === 1 ? 'like' : 'likes'}
        </button>

        {Object.keys(post.reactions || {}).length > 0 && (
          <div className="reactions" aria-label="Reactions">
            {Object.entries(post.reactions).map(([e, n]) => (
              <span key={e} className={post.myReaction === e ? 'mine' : ''}>{e} {n}</span>
            ))}
          </div>
        )}

        {editing ? (
          <form className="caption-edit" onSubmit={saveCaption}>
            <textarea aria-label="Caption" rows={3} maxLength={500} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <div className="btn-row">
              <button className="btn btn-primary btn-small">Save</button>
              <button type="button" className="btn btn-soft btn-small" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          post.caption && (
            <p className="caption">
              <strong><UserName user={post.author} badgeSize={13} /></strong> {post.caption}
            </p>
          )
        )}

        <button className="link-btn" onClick={toggleComments}>
          {showComments
            ? 'Hide comments'
            : post.commentCount > 0
              ? `View all ${post.commentCount} comments`
              : 'Add a comment'}
        </button>

        {showComments && (
          <div className="comments">
            {comments === null && <p className="muted small">Loading…</p>}
            {comments?.map((c) => (
              <div key={c.id} className="comment">
                <Avatar user={c} size={26} />
                <p>
                  <Link to={`/u/${c.username}`}>
                    <strong><UserName user={c} badgeSize={13} /></strong>
                  </Link>{' '}
                  {c.text}
                </p>
                {(c.userId === me.id || post.isMine) && (
                  <button className="icon-btn small-x" aria-label={`Delete comment by ${c.username}`} onClick={() => deleteComment(c)}>
                    <Icon name="close" size={16} />
                  </button>
                )}
              </div>
            ))}
            <form className="comment-form" onSubmit={addComment}>
              <input
                aria-label="Write a comment"
                placeholder="Add a comment…"
                value={text}
                maxLength={300}
                onChange={(e) => setText(e.target.value)}
              />
              <button type="submit" className="link-btn strong" disabled={!text.trim()}>
                Post
              </button>
            </form>
          </div>
        )}
        {error && <p className="error small">{error}</p>}
        <div className="muted tiny">{timeAgo(post.createdAt)}</div>
      </div>

      {likers && <UserListSheet title="Likes" path={`/posts/${post.id}/likes`} onClose={() => setLikers(false)} />}
    {share && <ShareSheet title="Share post" path={`/post/${post.id}`} text={`${post.author.username} on Vynora`} onClose={() => setShare(false)} />}
    </article>
  );
}
