import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Download, TrendingUp, Clock, Hash } from 'lucide-react';
import { useTaskStore } from '@/stores/taskStore';
import StatusBadge from '@/components/StatusBadge';
import Empty from '@/components/Empty';
import { TableSkeleton } from '@/components/LoadingSkeleton';
import { cn } from '@/lib/utils';
import type { TaskSummary } from '@/types';

function formatDuration(ms?: number) {
  if (ms == null || ms === 0) return '--';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

export default function Reports() {
  const { tasks, tasksLoading } = useTaskStore();
  const fetchTasks = useTaskStore((s) => s.fetchTasks);
  const navigate = useNavigate();

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const completedTasks = useMemo(
    () =>
      [...tasks]
        .filter((t) => t.status === 'completed' || t.status === 'failed')
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        ),
    [tasks],
  );

  // Comparison data
  const avgDuration = useMemo(() => {
    const withDuration = tasks.filter((t) => t.duration != null);
    if (withDuration.length === 0) return 0;
    return Math.round(
      withDuration.reduce((s, t) => s + (t.duration || 0), 0) / withDuration.length,
    );
  }, [tasks]);

  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Summary stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-5">
          <div className="flex items-center gap-2 text-slate-500 text-sm mb-2">
            <Hash className="h-4 w-4" />
            完成任务
          </div>
          <p className="text-2xl font-bold text-emerald-400 tracking-tight">
            {completedCount}
          </p>
        </div>
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-5">
          <div className="flex items-center gap-2 text-slate-500 text-sm mb-2">
            <Clock className="h-4 w-4" />
            平均耗时
          </div>
          <p className="text-2xl font-bold text-sky-400 tracking-tight">
            {formatDuration(avgDuration)}
          </p>
        </div>
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-5">
          <div className="flex items-center gap-2 text-slate-500 text-sm mb-2">
            <TrendingUp className="h-4 w-4" />
            总任务数
          </div>
          <p className="text-2xl font-bold text-amber-400 tracking-tight">
            {tasks.length}
          </p>
        </div>
      </div>

      {/* Task History */}
      <div>
        <h2 className="text-lg font-semibold text-slate-200 mb-4 tracking-tight">
          历史任务
        </h2>

        {tasksLoading && tasks.length === 0 ? (
          <TableSkeleton rows={6} />
        ) : completedTasks.length === 0 ? (
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-8">
            <Empty
              message="暂无历史任务记录"
              icon={<FileText className="h-12 w-12 text-slate-600" />}
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-800">
            <table className="w-full">
              <thead>
                <tr className="bg-slate-900/50">
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    任务 ID
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    状态
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    协议
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    输入规模
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    耗时
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                    时间
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {completedTasks.map((task: TaskSummary) => (
                  <tr
                    key={task.taskId}
                    className="bg-slate-900 hover:bg-slate-800/50 transition-colors cursor-pointer"
                    onClick={() => navigate(`/tasks/${task.taskId}`)}
                  >
                    <td className="px-6 py-4">
                      <span className="text-sm font-mono text-slate-300">
                        {task.taskId.length > 16
                          ? task.taskId.slice(0, 16) + '...'
                          : task.taskId}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={task.status} />
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm text-slate-400">
                        {task.engine || '--'}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm font-mono text-slate-500">
                        {task.leftSize != null && task.rightSize != null
                          ? `${task.leftSize} / ${task.rightSize}`
                          : '--'}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm font-mono text-slate-400">
                        {formatDuration(task.duration)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm text-slate-500">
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
                          navigate(`/tasks/${task.taskId}`);
                        }}
                        className={cn(
                          'text-sm font-medium px-3 py-1.5 rounded-lg',
                          'text-slate-400 hover:text-emerald-400 hover:bg-slate-800 transition-all',
                        )}
                      >
                        查看详情
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Quick Comparison */}
      {completedTasks.length >= 2 && (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
          <h2 className="text-sm font-semibold text-slate-300 mb-4 tracking-tight">
            运行对比
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800">
                  <th className="py-2.5 text-left text-xs text-slate-500 font-medium">
                    任务
                  </th>
                  <th className="py-2.5 text-left text-xs text-slate-500 font-medium">
                    协议
                  </th>
                  <th className="py-2.5 text-left text-xs text-slate-500 font-medium">
                    输入规模
                  </th>
                  <th className="py-2.5 text-right text-xs text-slate-500 font-medium">
                    耗时
                  </th>
                </tr>
              </thead>
              <tbody>
                {completedTasks.slice(0, 5).map((task) => (
                  <tr
                    key={task.taskId}
                    className="border-b border-slate-800/50 cursor-pointer hover:bg-slate-800/30 transition-colors"
                    onClick={() => navigate(`/tasks/${task.taskId}`)}
                  >
                    <td className="py-2.5 font-mono text-slate-400 text-xs">
                      {task.taskId.slice(0, 12)}...
                    </td>
                    <td className="py-2.5 text-slate-500">{task.engine || '--'}</td>
                    <td className="py-2.5 font-mono text-slate-500 text-xs">
                      {task.leftSize != null ? task.leftSize : '--'} /{' '}
                      {task.rightSize != null ? task.rightSize : '--'}
                    </td>
                    <td className="py-2.5 font-mono text-slate-400 text-xs text-right">
                      {formatDuration(task.duration)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
