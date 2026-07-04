import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  RefreshCw,
  Circle,
  CheckCircle2,
  XCircle,
  Clock,
  Loader2,
  Eye,
  Trash2,
  FileText,
  FileJson,
  X,
} from 'lucide-react';
import { useTaskStore } from '@/stores/taskStore';
import StatusBadge from '@/components/StatusBadge';
import { TimelineSkeleton } from '@/components/LoadingSkeleton';
import Empty from '@/components/Empty';
import { cn } from '@/lib/utils';
import type { TaskStage, TaskStatus, FilePreview } from '@/types';

const STAGE_LABELS: Record<string, string> = {
  normalize: '数据规范化',
  plan: '协议选型',
  execute: '任务执行',
  report: '报告生成',
};

const STAGE_ORDER = ['normalize', 'plan', 'execute', 'report'];

function formatDuration(ms?: number) {
  if (ms == null || ms === 0) return '--';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

export default function TaskDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentTask, taskLoading, error } = useTaskStore();
  const fetchTaskDetail = useTaskStore((s) => s.fetchTaskDetail);
  const fetchTaskLog = useTaskStore((s) => s.fetchTaskLog);
  const fetchFilePreview = useTaskStore((s) => s.fetchFilePreview);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const [log, setLog] = useState<string | null>(null);
  const [logLoading, setLogLoading] = useState(false);
  const [previewFile, setPreviewFile] = useState<FilePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadTask = useCallback(() => {
    if (id) fetchTaskDetail(id);
  }, [id, fetchTaskDetail]);

  useEffect(() => {
    loadTask();
  }, [loadTask]);

  // Auto-poll when task is running
  useEffect(() => {
    if (!currentTask) return;
    const isActive =
      currentTask.status === 'pending' ||
      currentTask.status === 'normalizing' ||
      currentTask.status === 'planning' ||
      currentTask.status === 'running';
    if (!isActive) return;

    const interval = setInterval(loadTask, 3000);
    return () => clearInterval(interval);
  }, [currentTask, loadTask]);

  const loadLog = async () => {
    if (!id) return;
    setLogLoading(true);
    try {
      const logText = await fetchTaskLog(id);
      setLog(logText);
    } catch {
      setLog('无法加载日志');
    } finally {
      setLogLoading(false);
    }
  };

  useEffect(() => {
    if (id) loadLog();
  }, [id]);

  const handlePreview = async (filename: string) => {
    if (!id) return;
    setPreviewLoading(true);
    try {
      const data = await fetchFilePreview(id, filename);
      setPreviewFile(data);
    } catch (err) {
      console.error('Preview failed:', err);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    setDeleting(true);
    try {
      await deleteTask(id);
      navigate('/');
    } catch (err) {
      console.error('Delete failed:', err);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  if (taskLoading && !currentTask) {
    return (
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="h-8 w-48 bg-slate-800 rounded-lg animate-pulse" />
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
          <TimelineSkeleton steps={4} />
        </div>
      </div>
    );
  }

  if (error && !currentTask) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="rounded-xl bg-red-900/20 border border-red-800 p-6">
          <p className="text-red-400 text-sm font-medium">加载失败: {error}</p>
          <button
            onClick={loadTask}
            className="mt-3 flex items-center gap-2 px-4 py-2 rounded-lg bg-red-900/30 border border-red-800 text-red-400 text-sm hover:bg-red-900/50 transition-colors"
          >
            <RefreshCw className="h-4 w-4" />
            重试
          </button>
        </div>
      </div>
    );
  }

  if (!currentTask) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-8">
          <Empty message="任务不存在" />
        </div>
      </div>
    );
  }

  const { taskId, status, engine, duration, leftSize, rightSize, intersectionSize } = currentTask;
  const stages: TaskStage[] = currentTask.stages || [];

  const getStageStatus = (stageName: string): TaskStatus => {
    const found = stages.find((s) => s.name === stageName);
    if (!found) return 'pending';
    return found.status as TaskStatus;
  };

  const getStageDuration = (stageName: string): number | undefined => {
    const found = stages.find((s) => s.name === stageName);
    return found?.duration;
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Back button */}
      <button
        onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-300 transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        返回
      </button>

      {/* Task Header */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-100 tracking-tight">
              {taskId}
            </h1>
            <div className="flex items-center gap-3 mt-2">
              <StatusBadge status={status} />
              {engine && (
                <span className="text-sm text-slate-500 font-mono">{engine}</span>
              )}
              {duration != null && (
                <span className="flex items-center gap-1 text-sm text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  {formatDuration(duration)}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={loadTask}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200 transition-all text-sm"
            >
              <RefreshCw className="h-4 w-4" />
              刷新
            </button>
            <button
              onClick={() => setConfirmDelete(true)}
              className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-500 hover:text-red-400 hover:border-red-800 transition-all text-sm"
            >
              <Trash2 className="h-4 w-4" />
              删除
            </button>
          </div>
        </div>

        {/* Data sizes */}
        {(leftSize != null || rightSize != null) && (
          <div className="grid grid-cols-3 gap-4 mt-6 pt-4 border-t border-slate-800">
            <div>
              <p className="text-xs text-slate-500">左方数据</p>
              <p className="text-sm font-mono text-slate-300">{leftSize ?? '--'} 条</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">右方数据</p>
              <p className="text-sm font-mono text-slate-300">{rightSize ?? '--'} 条</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">交集大小</p>
              <p className="text-sm font-mono text-emerald-400">
                {intersectionSize != null ? `${intersectionSize} 条` : '--'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Execution Timeline */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
        <h2 className="text-sm font-semibold text-slate-300 mb-6 tracking-tight">
          执行时间线
        </h2>
        {stages.length === 0 ? (
          <Empty message="暂无阶段信息" />
        ) : (
          <div className="relative pl-8">
            {/* Vertical line */}
            <div className="absolute left-[0.4375rem] top-2 bottom-2 w-px bg-slate-800" />

            <div className="space-y-4">
              {STAGE_ORDER.map((stageName) => {
                const stageStatus = getStageStatus(stageName);
                const stageDuration = getStageDuration(stageName);
                const label = STAGE_LABELS[stageName] || stageName;

                return (
                  <div key={stageName} className="relative pb-1">
                    {/* Dot */}
                    <div
                      className={cn(
                        'absolute -left-[1.625rem] top-1 w-3 h-3 rounded-full border-2 flex items-center justify-center',
                        stageStatus === 'completed'
                          ? 'border-emerald-400 bg-emerald-400/20'
                          : stageStatus === 'running'
                            ? 'border-sky-400 bg-sky-400/20'
                            : stageStatus === 'failed'
                              ? 'border-red-400 bg-red-400/20'
                              : 'border-slate-700 bg-slate-900',
                      )}
                    >
                      {stageStatus === 'completed' && (
                        <CheckCircle2 className="h-2 w-2 text-emerald-400" />
                      )}
                      {stageStatus === 'failed' && (
                        <XCircle className="h-2 w-2 text-red-400" />
                      )}
                      {stageStatus === 'running' && (
                        <Loader2 className="h-2 w-2 text-sky-400 animate-spin" />
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={cn(
                          'text-sm font-medium',
                          stageStatus === 'completed'
                            ? 'text-slate-200'
                            : stageStatus === 'running'
                              ? 'text-sky-400'
                              : stageStatus === 'failed'
                                ? 'text-red-400'
                                : 'text-slate-600',
                        )}
                      >
                        {label}
                      </span>
                      {stageDuration != null && (
                        <span className="text-xs text-slate-600 font-mono">
                          {formatDuration(stageDuration)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Error Info */}
      {currentTask.error && (
        <div className="rounded-xl bg-red-900/20 border border-red-800 p-6">
          <h2 className="text-sm font-semibold text-red-400 mb-3 tracking-tight">
            错误信息
          </h2>
          <pre className="text-sm font-mono text-red-300 whitespace-pre-wrap break-all">
            {currentTask.error}
          </pre>
        </div>
      )}

      {/* Log Output */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-300 tracking-tight">
            执行日志
          </h2>
          <button
            onClick={loadLog}
            disabled={logLoading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200 text-xs transition-all"
          >
            <RefreshCw className={cn('h-3 w-3', logLoading && 'animate-spin')} />
            刷新日志
          </button>
        </div>
        {logLoading && log === null ? (
          <div className="animate-pulse space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-4 bg-slate-800 rounded w-full" />
            ))}
          </div>
        ) : log ? (
          <pre className="text-xs font-mono text-slate-400 bg-slate-950 rounded-lg p-4 overflow-x-auto max-h-96 overflow-y-auto whitespace-pre-wrap leading-relaxed">
            {log}
          </pre>
        ) : (
          <p className="text-sm text-slate-600">暂无日志</p>
        )}
      </div>

      {/* Output Files */}
      {currentTask.outputFiles && currentTask.outputFiles.length > 0 && (
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
          <h2 className="text-sm font-semibold text-slate-300 mb-4 tracking-tight">
            产物文件
          </h2>
          <div className="space-y-2">
            {currentTask.outputFiles.map((file) => {
              const isJson = file.name.endsWith('.json');
              return (
                <div
                  key={file.path}
                  className="flex items-center justify-between px-4 py-3 rounded-lg bg-slate-800/50 border border-slate-700 hover:border-slate-600 transition-all group"
                >
                  <div className="flex items-center gap-3">
                    {isJson ? (
                      <FileJson className="h-4 w-4 text-amber-500" />
                    ) : (
                      <FileText className="h-4 w-4 text-sky-500" />
                    )}
                    <span className="text-sm font-mono text-slate-300">
                      {file.name}
                    </span>
                    {file.size != null && (
                      <span className="text-xs text-slate-600">
                        {(file.size / 1024).toFixed(1)} KB
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handlePreview(file.name)}
                      disabled={previewLoading}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded text-xs text-slate-400 hover:text-emerald-400 hover:bg-emerald-400/10 transition-all"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      预览
                    </button>
                    <a
                      href={`/api/tasks/${taskId}/files/${file.name}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded text-xs text-slate-400 hover:text-sky-400 hover:bg-sky-400/10 transition-all"
                    >
                      <Download className="h-3.5 w-3.5" />
                      下载
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="rounded-xl bg-slate-900 border border-slate-800 w-full max-w-4xl max-h-[85vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                {previewFile.contentType === 'json' ? (
                  <FileJson className="h-5 w-5 text-amber-500" />
                ) : (
                  <FileText className="h-5 w-5 text-sky-500" />
                )}
                <h3 className="text-sm font-semibold text-slate-200">
                  {previewFile.filename}
                </h3>
                <span className="text-xs text-slate-600">
                  {(previewFile.size / 1024).toFixed(1)} KB
                </span>
              </div>
              <button
                onClick={() => setPreviewFile(null)}
                className="text-slate-500 hover:text-slate-300 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-6">
              {previewFile.contentType === 'json' ? (
                <pre className="text-xs font-mono text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {JSON.stringify(previewFile.content, null, 2)}
                </pre>
              ) : (
                <pre className="text-xs font-mono text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {previewFile.raw}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-6 w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-200">确认删除</h3>
              <button
                onClick={() => setConfirmDelete(false)}
                className="text-slate-500 hover:text-slate-300 transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-sm text-slate-400 mb-2">
              确定要删除此任务吗？
            </p>
            <p className="text-xs text-red-400/70 mb-6">此操作不可撤销，任务数据和产物将被永久删除。</p>
            <div className="flex justify-end gap-3">
              <button
                onClick={() => setConfirmDelete(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-200 text-sm transition-all"
              >
                取消
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm font-medium transition-all disabled:opacity-50"
              >
                {deleting ? '删除中...' : '确认删除'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
