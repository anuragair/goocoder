import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';

export default function Header({ title, subtitle }) {
  const { user } = useAuth();

  return (
    <header className="h-16 flex items-center justify-between px-4 md:px-8 border-b border-surface-800/50">
      {/* Page Title */}
      <div>
        <h1 className="text-xl font-bold text-white">{title}</h1>
        {subtitle && (
          <p className="hidden sm:block text-xs text-slate-400 mt-0.5">{subtitle}</p>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-3">
        <Link to="/workspaces" className="hidden sm:block text-sm text-indigo-300 truncate max-w-48">
          {user.organizationId.name} · {user.role}
        </Link>
      </div>
    </header>
  );
}
