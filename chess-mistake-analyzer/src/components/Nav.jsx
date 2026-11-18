import { Link, NavLink } from "react-router-dom";
import { loadSession } from "../lib/store";

export default function Nav() {
  const hasResults = Boolean(loadSession()?.games?.length);
  const linkClass = ({ isActive }) =>
    `hover:text-text-primary ${isActive ? "text-text-primary" : ""}`;

  return (
    <nav className="flex items-center justify-between px-6 md:px-16 h-[72px] max-w-[1440px] mx-auto w-full">
      <Link to="/" className="font-semibold text-xl text-text-primary">
        ChessLens
      </Link>
      <div className="flex items-center gap-5 md:gap-8 text-sm font-medium text-text-secondary">
        {hasResults && (
          <NavLink to="/dashboard" className={linkClass}>
            Dashboard
          </NavLink>
        )}
        {hasResults && (
          <NavLink to="/practice" className={linkClass}>
            Practice
          </NavLink>
        )}
        <NavLink to="/openings" className={linkClass}>
          Openings
        </NavLink>
        <NavLink to="/login" className={linkClass}>
          Sign in
        </NavLink>
      </div>
    </nav>
  );
}
