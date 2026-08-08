import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  accent?: 'emerald' | 'sky' | 'amber' | 'red';
}

const accentStyles: Record<string, string> = {
  emerald: 'border-emerald-500/30 bg-emerald-500/[0.04]',
  sky: 'border-sky-500/30 bg-sky-500/[0.04]',
  amber: 'border-amber-500/30 bg-amber-500/[0.04]',
  red: 'border-red-500/30 bg-red-500/[0.04]',
};

const iconStyles: Record<string, string> = {
  emerald: 'text-emerald-400',
  sky: 'text-sky-400',
  amber: 'text-amber-400',
  red: 'text-red-400',
};

export default function StatCard({ title, value, icon: Icon, accent = 'emerald' }: StatCardProps) {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-theme bg-surface-alt border p-5 sm:p-6',
        'transition-colors duration-200',
        accentStyles[accent],
      )}
    >
      <div className="relative z-10">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-content-muted tracking-tight">{title}</p>
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-surface-deep border border-line-subtle">
            <Icon className={cn('h-4 w-4', iconStyles[accent])} />
          </span>
        </div>
        <p className="mt-4 text-3xl font-semibold tracking-tight text-content">{value}</p>
        <div className={cn('absolute bottom-0 left-0 h-0.5 w-12', iconStyles[accent].replace('text-', 'bg-'))} />
      </div>
    </div>
  );
}
