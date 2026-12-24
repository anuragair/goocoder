import DeliveriesPage from './pages/DeliveriesPage.jsx';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext.jsx';
import DashboardLayout from './components/layout/DashboardLayout.jsx';
import HomePage from './pages/HomePage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import SignupPage from './pages/SignupPage.jsx';
import DocumentationPage from './pages/DocumentationPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import ReposPage from './pages/ReposPage.jsx';
import WorkspacePage from './pages/WorkspacePage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import LoadingSpinner from './components/ui/LoadingSpinner.jsx';

function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function PublicRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-950 flex items-center justify-center">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={sessionStorage.getItem('connectRepo') ? '/repos' : '/dashboard'} replace />;
  }

  return children;
}

export default function App() {
  const { user, canManage } = useAuth();
  const workspace = <Navigate to="/workspaces" replace />;
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<HomePage />} />
      <Route path="/demo" element={<Navigate to="/" replace />} />
      <Route
        path="/login"
        element={
          <PublicRoute>
            <LoginPage />
          </PublicRoute>
        }
      />
      <Route
        path="/signup"
        element={
          <PublicRoute>
            <SignupPage />
          </PublicRoute>
        }
      />

      {/* Protected routes — inside dashboard layout */}
      <Route
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={canManage ? <DashboardPage /> : workspace} />
        <Route path="/chat" element={user?.role === "viewer" ? workspace : <ChatPage />} />
        <Route path="/deliveries" element={<DeliveriesPage key={user?.organizationId._id} />} />
        <Route path="/documentation" element={user?.role === "viewer" ? workspace : <DocumentationPage />} />
        <Route path="/repos" element={<ReposPage />} />
        <Route path="/workspaces" element={<WorkspacePage key={user?.organizationId._id} />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      {/* Catch-all redirect */}
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );
}
