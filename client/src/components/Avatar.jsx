import { assetUrl } from '../api.js';

const TINTS = ['#BDE6FF', '#FFD9C2', '#D7F5E0', '#E4D9FF', '#FFF0B8', '#FFD1E0'];

function tintFor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

// Round avatar: the profile photo if there is one, else the first letter.
// Pass `user` (from the API) for the easy way: photo and name come with it.
// `ring`: 'unseen' = sky blue story ring, 'seen' = grey story ring, falsy = none.
export default function Avatar({ user, username = '?', src = '', size = 40, ring = false, frame = 'none' }) {
  if (user) {
    username = user.displayName || user.username || '?';
    src = user.avatarUrl;
  }
  const circle = src ? (
    <img className="avatar avatar-photo" src={assetUrl(src)} alt="" style={{ width: size, height: size }} draggable="false" />
  ) : (
    <div className="avatar" style={{ width: size, height: size, background: tintFor(username), fontSize: size * 0.4 }} aria-hidden="true">
      {username.charAt(0).toUpperCase()}
    </div>
  );
  const inner = ring ? (
    <div className={`avatar-ring ${ring === 'seen' ? 'seen' : ''}`} style={{ width: size + 10, height: size + 10 }}>
      <div className="avatar-ring-gap">{circle}</div>
    </div>
  ) : (
    circle
  );
  if (!frame || frame === 'none') return inner;
  const outer = size + (ring ? 10 : 0) + 8;
  return (
    <div className={`avatar-frame frame-${frame}`} style={{ width: outer, height: outer }} data-frame={frame}>
      {inner}
      {frame === 'crown' && (
        <svg className="frame-crown" viewBox="0 0 24 16" width={Math.max(14, size * 0.38)} aria-hidden="true">
          <path d="M2 14 L1 3 L7 8 L12 1 L17 8 L23 3 L22 14 Z" fill="#F5C542" stroke="#9A6B00" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}
