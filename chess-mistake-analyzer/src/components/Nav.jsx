import { Link, NavLink } from "react-router-dom";
import { logout, useAuth } from "../lib/auth";
import { loadSession } from "../lib/store";
import { BOARD_THEMES, toggleBoardTheme, toggleTheme, useBoardTheme, useTheme } from "../lib/theme";

const pill = ({ isActive }) =>
  `px-3 sm:px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold border transition-colors ${
    isActive
      ? "bg-surface text-text-primary border-border shadow-sm"
      : "border-transparent text-text-secondary hover:text-text-primary"
  }`;

export default function Nav() {
  const { user } = useAuth();
  const hasResults = Boolean(loadSession()?.games?.length);
  const theme = useTheme();
  const boardTheme = useBoardTheme();
  const next = BOARD_THEMES[boardTheme === "slate" ? "sage" : "slate"];

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-md transition-colors duration-200">
      <div className="max-w-[90rem] mx-auto px-4 sm:px-6 md:px-16 py-2.5 min-h-16 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Link to="/" className="flex items-center gap-2.5 group">
          <span className="w-9 h-9 rounded-xl bg-accent text-white flex items-center justify-center shadow-[0_2px_0_var(--btn-shadow)] transition-transform duration-200 group-hover:scale-105">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 21H5a2 2 0 0 1-2-2v-1a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v1a2 2 0 0 1-2 2Z" />
              <path d="M7 15c0-4 2-6 4-7l-2-3 4-1 3 3c2 2 2 5 1 8" />
              <circle cx="11.5" cy="7.5" r="0.8" fill="currentColor" />
            </svg>
          </span>
          <span className="font-extrabold tracking-tight text-lg leading-none">
            Chess<span className="text-accent">Lens</span>
          </span>
        </Link>

        <nav aria-label="Primary" className="order-3 md:order-none w-full md:w-auto flex justify-center">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-surface-elevated border border-border">
            {hasResults && (
              <NavLink to="/dashboard" className={pill}>
                Dashboard
              </NavLink>
            )}
            {hasResults && (
              <NavLink to="/practice" className={pill}>
                Practice
              </NavLink>
            )}
            <NavLink to="/theory-lab" className={pill}>
              Theory Lab
            </NavLink>
            <NavLink to="/openings" className={pill}>
              Openings
            </NavLink>
            <NavLink to="/match" className={pill}>
              Match
            </NavLink>
          </div>
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleBoardTheme}
            title={`Switch to the ${next.name} board`}
            aria-label={`Board colours: ${BOARD_THEMES[boardTheme].name}. Switch to ${next.name}.`}
            className="btn-secondary-3d px-2.5 py-1.5 rounded-xl text-xs"
          >
            <span className="grid grid-cols-2 w-4 h-4 rounded-[4px] overflow-hidden" aria-hidden="true">
              <span style={{ background: BOARD_THEMES[boardTheme].light }} />
              <span style={{ background: BOARD_THEMES[boardTheme].dark }} />
              <span style={{ background: BOARD_THEMES[boardTheme].dark }} />
              <span style={{ background: BOARD_THEMES[boardTheme].light }} />
            </span>
            <span className="hidden sm:inline">{BOARD_THEMES[boardTheme].name}</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="btn-secondary-3d px-2.5 py-1.5 rounded-xl text-xs"
          >
            {theme === "dark" ? (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
            <span className="hidden sm:inline">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => logout()}
              title={user.email || ""}
              className="px-3 py-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
            >
              Sign out
            </button>
          ) : (
            <NavLink to="/login" className="px-3 py-1.5 text-sm font-medium text-text-secondary hover:text-text-primary">
              Sign in
            </NavLink>
          )}
        </div>
      </div>
    </header>
  );
}
