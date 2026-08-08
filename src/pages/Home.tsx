import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Layers,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ArrowRight,
  Trash2,
  X,
  Plus,
} from 'lucide-react';
import { useTaskStore } from '@/stores/taskStore';
import StatCard from '@/components/StatCard';
import StatusBadge from '@/components/StatusBadge';
import { CardSkeleton, TableSkeleton } from '@/components/LoadingSkeleton';
import Empty from '@/components/Empty';
import type { TaskSummary } from '@/types';
import { cn } from '@/lib/utils';

export default function Home() {
  const { tasks, tasksLoading } = useTaskStore();
  const fetchTasks = useTaskStore((s) => s.fetchTasks);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const deleteAllTasks = useTaskStore((s) => s.deleteAllTasks);
  const navigate = useNavigate();
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'completed' | 'failed'>('all');

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const stats = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const failed = tasks.filter((t) => t.status === 'failed').length;
    const successRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const avgDuration =
      tasks.filter((t) => t.duration != null).length > 0
        ? Math.round(
            tasks
              .filter((t) => t.duration != null)
              .reduce((sum, t) => sum + (t.duration || 0), 0) /
              tasks.filter((t) => t.duration != null).length,
          )
        : 0;
    return { total, completed, failed, successRate, avgDuration };
  }, [tasks]);

  const recentTasks = useMemo(() => {
    return [...tasks]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .filter((task) => statusFilter === 'all' || task.status === statusFilter)
      .slice(0, 10);
  }, [tasks, statusFilter]);

  const formatDuration = (ms?: number) => {
    if (ms == null || ms === 0) return '--';
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${(ms / 60000).toFixed(1)}m`;
  };

  const handleDelete = async (taskId: string) => {
    setDeleting(true);
    try {
      await deleteTask(taskId);
    } catch (err) {
      console.error('Delete failed:', err);
    } finally {
      setDeleting(false);
      setConfirmDeleteId(null);
    }
  };

  const handleClearAll = async () => {
    setDeleting(true);
    try {
      await deleteAllTasks();
    } catch (err) {
      console.error('Clear all failed:', err);
    } finally {
      setDeleting(false);
      setConfirmClearAll(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-accent">Workspace / Overview</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-content">任务总览</h1>
          <p className="mt-1 text-sm text-content-secondary">查看协议执行、结果和最近活动。</p>
        </div>
        <button onClick={() => navigate('/tasks/new')} className="inline-flex items-center gap-2 rounded-lg bg-accent px-3.5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-accent-hover">
          <Plus className="h-4 w-4" />
          创建任务
        </button>
      </div>
      {/* Stats Grid */}
      {tasksLoading && tasks.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="任务总数"
            value={stats.total}
            icon={Layers}
            accent="sky"
          />
          <StatCard
            title="成功率"
            value={`${stats.successRate}%`}
            icon={CheckCircle2}
            accent="emerald"
          />
          <StatCard
            title="平均耗时"
            value={formatDuration(stats.avgDuration)}
            icon={Clock}
            accent="amber"
          />
          <StatCard
            title="失败任务"
            value={stats.failed}
            icon={AlertTriangle}
            accent="red"
          />
        </div>
      )}

      {/* Recent Tasks */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-lg font-semibold text-content tracking-tight">最近任务</h2>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 rounded-lg border border-line bg-surface-alt p-1" aria-label="任务状态筛选">
                {([['all', '全部'], ['running', '运行中'], ['completed', '已完成'], ['failed', '失败']] as const).map(([value, label]) => (
                  <button key={value} onClick={() => setStatusFilter(value)} className={cn('rounded-md px-2.5 py-1 text-xs transition-colors', statusFilter === value ? 'bg-surface-hover text-content' : 'text-content-muted hover:text-content')}>
                    {label}
                  </button>
                ))}
              </div>
              {tasks.length > 0 && (
                <button
                  onClick={() => setConfirmClearAll(true)}
                  className="flex items-center gap-1 text-sm text-red-500/70 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空全部
                </button>
              )}
              <button
                onClick={() => navigate('/reports')}
                className="flex items-center gap-1 text-sm text-content-muted hover:text-emerald-400 transition-colors"
              >
                查看全部
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </div>

        {tasksLoading && tasks.length === 0 ? (
          <TableSkeleton rows={5} />
        ) : recentTasks.length === 0 ? (
          <div className="rounded-theme bg-surface-alt border border-line p-8">
            <Empty message={statusFilter === 'all' ? '暂无任务记录，去创建一个吧' : '没有匹配当前筛选的任务'} />
            {statusFilter === 'all' && <button onClick={() => navigate('/tasks/new')} className="mx-auto mt-4 flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-accent-hover"><Plus className="h-4 w-4" />创建第一个任务</button>}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full">
              <thead>
                <tr className="bg-surface-alt/50">
                  <th className="px-6 py-3 text-left text-xs font-medium text-content-muted uppercase tracking-wider">
                    任务 ID
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-content-muted uppercase tracking-wider">
                    状态
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-content-muted uppercase tracking-wider">
                    协议
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-content-muted uppercase tracking-wider">
                    耗时
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-content-muted uppercase tracking-wider">
                    创建时间
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-content-muted uppercase tracking-wider">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {recentTasks.map((task: TaskSummary) => (
                  <tr
                    key={task.taskId}
                    className="bg-surface-alt hover:bg-surface-hover transition-colors cursor-pointer"
                    onClick={() => navigate(`/tasks/${task.taskId}`)}
                  >
                    <td className="px-6 py-4">
                      <span className="text-sm font-mono text-content">
                        {task.taskId.length > 12
                          ? task.taskId.slice(0, 12) + '...'
                          : task.taskId}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={task.status} />
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm text-content-secondary">
                        {task.engine || '--'}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm font-mono text-content-secondary">
                        {formatDuration(task.duration)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm text-content-muted">
                        {new Date(task.createdAt).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(task.taskId);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-sm text-content-muted hover:text-red-400 hover:bg-red-400/10 transition-all"
                        title="删除任务"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-xl bg-surface-alt border border-line p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-content">确认删除</h3>
              <button
                onClick={() => setConfirmDeleteId(null)}
                className="text-content-muted hover:text-content transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-content-secondary mb-2">
              确定要删除任务 <span className="font-mono text-content">{confirmDeleteId}</span> 吗？
            </p>
            <p className="text-xs text-red-400/70 mb-6">此操作不可撤销，任务数据和产物将被永久删除。</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 rounded-lg bg-surface-hover border border-line-subtle text-content-secondary hover:text-content text-sm transition-all"
              >
                取消
              </button>
              <button
                onClick={() => handleDelete(confirmDeleteId)}
                disabled={deleting}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-medium transition-all disabled:opacity-50"
              >
                {deleting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirmation Modal */}
      {confirmClearAll && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-xl bg-surface-alt border border-line p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-content">清空全部任务</h3>
              <button
                onClick={() => setConfirmClearAll(false)}
                className="text-content-muted hover:text-content transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-content-secondary mb-2">
              确定要删除全部 <span className="font-mono text-red-400">{tasks.length}</span> 条任务记录吗？
            </p>
            <p className="text-xs text-red-400/70 mb-6">此操作不可撤销，所有任务数据和产物将被永久删除。</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setConfirmClearAll(false)}
                className="px-4 py-2 rounded-lg bg-surface-hover border border-line-subtle text-content-secondary hover:text-content text-sm transition-all"
              >
                取消
              </button>
              <button
                onClick={handleClearAll}
                disabled={deleting}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-medium transition-all disabled:opacity-50"
              >
                {deleting ? '删除中...' : '确认清空'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
