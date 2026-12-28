import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';

// Simple page header. Pass `back` for a back arrow, `right` for a node on the right.
export default function TopBar({ title, back = false, right = null, logo = false }) {
  const navigate = useNavigate();
  return (
    <header className="topbar">
      <div className="topbar-left">
        {back && (
          <button className="icon-btn" aria-label="Go back" onClick={() => navigate(-1)}>
            <Icon name="back" />
          </button>
        )}
        {logo ? (
          <Link to="/" className="logo" aria-label="Vynora home">
            <Logo size={30} wordmark />
          </Link>
        ) : (
          <h1 className="topbar-title">{title}</h1>
        )}
      </div>
      <div className="topbar-right">{right}</div>
    </header>
  );
}
