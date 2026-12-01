import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";

/** Wrap a page: signed-out visitors are sent to /login and come back here afterwards. */
export default function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-text-secondary" role="status">
        Loading...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}
