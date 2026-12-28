// A username as it should appear everywhere. `user` is any object with { username } (or a chat { displayName }).
export default function UserName({ user, name }) {
  return (
    <span className="uname">
      <span className="uname-text">{name ?? (user?.displayName || user?.username)}</span>
    </span>
  );
}
