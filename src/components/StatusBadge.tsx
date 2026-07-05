import { cn } from '@/lib/utils';
import type { TaskStatus } from '@/types';

const statusConfig: Record<TaskStatus, { label: string; className: string }> = {
  pending: { label: '待处理', className: 'bg-surface-hover text-content-secondary border-line-subtle' },
  normalizing: { label: '规范化中', className: 'bg-sky-900/30 text-sky-400 border-sky-800' },
  planning: { label: '选型中', className: 'bg-amber-900/30 text-amber-400 border-amber-800' },
  running: { label: '运行中', className: 'bg-sky-900/40 text-sky-300 border-sky-700' },
  completed: { label: '已完成', className: 'bg-emerald-900/30 text-emerald-400 border-emerald-800' },
  failed: { label: '失败', className: 'bg-red-900/30 text-red-400 border-red-800' },
};

interface StatusBadgeProps {
  status: TaskStatus;
  className?: string;
}

export default function StatusBadge({ status, className }: StatusBadgeProps) {
  const config = statusConfig[status] || statusConfig.pending;
  return (
    <span
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border',
        config.className,
        className,
      )}
    >
      <span
        className={cn('mr-1.5 h-1.5 w-1.5 rounded-full', {
          'bg-surface-alt': status === 'pending',
          'bg-sky-400 animate-pulse': status === 'normalizing' || status === 'running',
          'bg-amber-400 animate-pulse': status === 'planning',
          'bg-emerald-400': status === 'completed',
          'bg-red-400': status === 'failed',
        })}
      />
      {config.label}
    </span>
  );
}
