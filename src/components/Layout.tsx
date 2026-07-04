import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  PlusCircle,
  FileText,
  Settings,
  Terminal,
  ChevronRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const navItems = [
  { to: '/', icon: LayoutDashboard, label: '总览' },
  { to: '/tasks/new', icon: PlusCircle, label: '创建任务' },
  { to: '/reports', icon: FileText, label: '报告中心' },
  { to: '/settings', icon: Settings, label: '设置' },
];

const breadcrumbMap: Record<string, { parent: string; current: string }> = {
  '/': { parent: '控制台', current: '总览' },
  '/tasks/new': { parent: '任务管理', current: '创建任务' },
  '/reports': { parent: '分析中心', current: '报告中心' },
  '/settings': { parent: '系统管理', current: '设置' },
};

function getBreadcrumb(pathname: string) {
  if (pathname.startsWith('/tasks/') && pathname !== '/tasks/new') {
    return { parent: '任务管理', current: '任务详情' };
  }
  return breadcrumbMap[pathname] || { parent: '控制台', current: '' };
}

export default function Layout() {
  const location = useLocation();
  const breadcrumb = getBreadcrumb(location.pathname);

  return (
    <div className="flex h-screen bg-slate-950 text-slate-200">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 z-40 h-screen w-64 flex flex-col bg-slate-950 border-r border-slate-800">
        {/* Logo */}
        <div className="flex items-center gap-3 px-6 h-16 border-b border-slate-800 shrink-0">
          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40">
            <Terminal className="h-4 w-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-slate-100">
              Adaptive PSI
            </h1>
            <p className="text-[10px] text-slate-500 tracking-wider uppercase">
              Engineering Console
            </p>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map(({ to, icon: Icon, label }) => {
            const isActive =
              to === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(to) && to !== '/';
            return (
              <NavLink
                key={to}
                to={to}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
                  isActive
                    ? 'bg-slate-800 text-emerald-400'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50',
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
                {isActive && <ChevronRight className="h-3 w-3 ml-auto text-emerald-400/60" />}
              </NavLink>
            );
          })}
        </nav>

        {/* System status */}
        <div className="px-3 py-4 border-t border-slate-800 shrink-0">
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-slate-900 border border-slate-800">
            <div className="flex-shrink-0 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-400 truncate">
                System Online
              </p>
              <p className="text-[10px] text-slate-600">
                Port 3001
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="ml-64 flex-1 flex flex-col min-h-screen overflow-auto">
        {/* Top Breadcrumb */}
        <header className="sticky top-0 z-30 bg-slate-950/80 backdrop-blur-sm border-b border-slate-800 px-8 h-14 flex items-center shrink-0">
          <nav className="flex items-center gap-2 text-sm">
            <span className="text-slate-500">{breadcrumb.parent}</span>
            <ChevronRight className="h-3 w-3 text-slate-600" />
            <span className="text-slate-300 font-medium">{breadcrumb.current}</span>
          </nav>
        </header>

        {/* Page Content */}
        <div className="flex-1 p-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
