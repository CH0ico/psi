import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  accent?: 'emerald' | 'sky' | 'amber' | 'red';
}

const accentStyles: Record<string, string> = {
  emerald: 'from-emerald-500/20 to-emerald-500/0 border-emerald-500/30',
  sky: 'from-sky-500/20 to-sky-500/0 border-sky-500/30',
  amber: 'from-amber-500/20 to-amber-500/0 border-amber-500/30',
  red: 'from-red-500/20 to-red-500/0 border-red-500/30',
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
        'relative overflow-hidden rounded-xl bg-surface-alt border p-6',
        'hover:border-opacity-50 transition-all duration-300',
        'hover:scale-[1.02]',
        accentStyles[accent],
      )}
    >
      <div
        className={cn(
          'absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl rounded-bl-full opacity-20',
          accentStyles[accent],
        )}
      />
      <div className="relative z-10">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-content-muted tracking-tight">{title}</p>
          <Icon className={cn('h-5 w-5', iconStyles[accent])} />
        </div>
        <p className={cn('mt-3 text-3xl font-bold tracking-tight text-content')}>{value}</p>
      </div>
    </div>
  );
}
