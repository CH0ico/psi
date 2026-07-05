import { cn } from '@/lib/utils';
import { Inbox } from 'lucide-react';

interface EmptyProps {
  message?: string;
  icon?: React.ReactNode;
  className?: string;
}

export default function Empty({ message = '暂无数据', icon, className }: EmptyProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center py-16 text-content-muted',
        className,
      )}
    >
      <div className="mb-4">
        {icon || <Inbox className="h-12 w-12 text-content-muted" />}
      </div>
      <p className="text-sm font-medium tracking-tight">{message}</p>
    </div>
  );
}
