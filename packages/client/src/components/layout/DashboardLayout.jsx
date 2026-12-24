import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar.jsx';

export default function DashboardLayout() {
  return (
    <div className="min-h-screen bg-surface-950">
      <Sidebar />
      {/* Main content — shifts based on sidebar (collapsed = 72px, expanded = 260px) */}
      <main className="ml-[72px] md:ml-[260px] print:!ml-0 transition-all duration-300">
        <Outlet />
      </main>
    </div>
  );
}
