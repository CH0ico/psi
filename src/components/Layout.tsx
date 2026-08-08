import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useState } from 'react';
import {
  LayoutDashboard,
  PlusCircle,
  FileText,
  Settings,
  Terminal,
  ChevronRight,
  Menu,
  X,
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
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-screen bg-surface text-content">
      {mobileOpen && (
        <button
          aria-label="关闭导航"
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}
      {/* Sidebar */}
      <aside className={cn(
        'fixed left-0 top-0 z-40 h-screen w-64 flex flex-col bg-surface border-r border-line transition-transform duration-200',
        mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      )}>
        {/* Logo */}
        <div className="flex items-center gap-3 px-5 h-16 border-b border-line shrink-0">
          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40">
            <Terminal className="h-4 w-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-sm font-bold tracking-tight text-content">
              Adaptive PSI
            </h1>
            <p className="text-[10px] text-content-muted tracking-wider uppercase">
              Engineering Console
            </p>
          </div>
          <button aria-label="关闭导航" className="ml-auto p-1 text-content-muted lg:hidden" onClick={() => setMobileOpen(false)}>
            <X className="h-4 w-4" />
          </button>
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
                    ? 'bg-surface-hover text-emerald-400'
                    : 'text-content-secondary hover:text-content hover:bg-surface-hover',
                )}
                onClick={() => setMobileOpen(false)}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
                {isActive && <ChevronRight className="h-3 w-3 ml-auto text-emerald-400/60" />}
              </NavLink>
            );
          })}
        </nav>

        {/* System status */}
        <div className="px-3 py-4 border-t border-line shrink-0">
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-surface-alt border border-line">
            <div className="flex-shrink-0 w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-content-secondary truncate">
                System Online
              </p>
              <p className="text-[10px] text-content-muted">
                Port 3001
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="lg:ml-64 flex-1 flex flex-col min-h-screen min-w-0 overflow-auto">
        {/* Top Breadcrumb */}
        <header className="sticky top-0 z-20 bg-surface/90 backdrop-blur-sm border-b border-line px-4 sm:px-8 h-14 flex items-center shrink-0">
          <button aria-label="打开导航" className="mr-3 p-1.5 rounded-md text-content-secondary hover:bg-surface-hover lg:hidden" onClick={() => setMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <nav className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-content-muted">{breadcrumb.parent}</span>
            <ChevronRight className="h-3 w-3 text-content-muted" />
            <span className="text-content font-medium truncate">{breadcrumb.current}</span>
          </nav>
        </header>

        {/* Page Content */}
        <div className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
