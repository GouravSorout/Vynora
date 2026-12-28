// The Vynora logo: a bold "V" with a little sun, on a sky blue gradient tile.
// `wordmark` adds the name next to it.
let n = 0;
export default function Logo({ size = 32, wordmark = false, light = false }) {
  const id = `vg${(n = (n + 1) % 1e6)}`; // unique gradient id per instance
  return (
    <span className="logo-lockup">
      <svg width={size} height={size} viewBox="0 0 512 512" role="img" aria-label="Vynora logo">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6FD3FF" />
            <stop offset=".55" stopColor="#1F9BE6" />
            <stop offset="1" stopColor="#0660A8" />
          </linearGradient>
        </defs>
        <rect width="512" height="512" rx="120" fill={`url(#${id})`} />
        <path d="M146 178 L256 372 L338 226" fill="none" stroke="#fff" strokeWidth="60" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="376" cy="146" r="33" fill="#FFE9A0" />
      </svg>
      {wordmark && <span className={`logo-word ${light ? 'light' : ''}`}>Vynora</span>}
    </span>
  );
}
