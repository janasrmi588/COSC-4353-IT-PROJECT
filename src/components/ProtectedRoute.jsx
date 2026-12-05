import { Navigate } from "react-router-dom";
import { getStoredUser } from "../data/useNotifications";

function ProtectedRoute({ children, allowedRole }) {
  const user = getStoredUser();

  // Not logged in
  if (!user) {
    return <Navigate to="/" replace />;
  }

  // Logged in, but wrong role
  if (allowedRole && user.role !== allowedRole) {
    if (user.role === "administrator") {
      return <Navigate to="/admin/dashboard" replace />;
    }

    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

export default ProtectedRoute;
