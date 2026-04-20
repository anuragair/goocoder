import { Bell, Search } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';

export default function Header({ title, subtitle }) {
  const { user } = useAuth();

  return (
    <header className="h-16 flex items-center justify-between px-8 border-b border-surface-800/50">
      {/* Page Title */}
      <div>
        <h1 className="text-xl font-bold text-white">{title}</h1>
        {subtitle && (
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-3">
        {/* Search */}
        <div className="relative hidden md:block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder="Search anything..."
            className="
              w-64 pl-10 pr-4 py-2 rounded-xl
              bg-surface-800 border border-surface-700
              text-sm text-slate-300 placeholder:text-slate-500
              focus:outline-none focus:border-brand-500/40 focus:ring-1 focus:ring-brand-500/20
              transition-all duration-200
            "
          />
          <kbd className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-600 bg-surface-700 px-1.5 py-0.5 rounded border border-surface-600">
            ⌘K
          </kbd>
        </div>

        {/* Notifications */}
        <button className="relative p-2 rounded-xl text-slate-400 hover:text-white hover:bg-surface-800 transition-colors cursor-pointer">
          <Bell className="w-5 h-5" />
          <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-brand-500 rounded-full" />
        </button>

        {/* Plan badge */}
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-brand-600/10 border border-brand-500/20">
          <span className="w-1.5 h-1.5 rounded-full bg-brand-400" />
          <span className="text-xs font-medium text-brand-400 capitalize">
            {user?.organizationId?.plan || 'startup'} plan
          </span>
        </div>
      </div>
    </header>
  );
}
