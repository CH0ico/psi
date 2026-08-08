import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronRight,
  ChevronLeft,
  Upload,
  FileText,
  Play,
  Check,
  Database,
  Cpu,
  Network,
  GitMerge,
  Loader2,
} from 'lucide-react';
import { useTaskStore } from '@/stores/taskStore';
import { cn } from '@/lib/utils';
import type { CreateTaskRequest, RecommendationResponse } from '@/types';

const STEPS = [
  { id: 1, label: '数据输入', icon: Database },
  { id: 2, label: '协议配置', icon: Cpu },
  { id: 3, label: '确认提交', icon: Play },
];

const ENGINES = [
  { id: 'auto', label: 'Auto', desc: '自动选择最优协议', accent: 'emerald' },
  { id: 'balanced-volepsi', label: 'VOLE-PSI', desc: '适用平衡数据集', accent: 'sky' },
  { id: 'unbalanced-apsi', label: 'APSI', desc: '适用不平衡数据集', accent: 'amber' },
  { id: 'local', label: 'Local', desc: '本地测试模拟', accent: 'slate' },
  { id: 'ecdh', label: 'ECDH', desc: '椭圆曲线 Diffie-Hellman', accent: 'violet' },
  { id: 'kkrt', label: 'KKRT', desc: '基于 OT 的高效 PSI', accent: 'rose' },
  { id: 'rr22', label: 'RR22', desc: '最新 RR22 协议', accent: 'teal' },
];

const OPERATIONS = [
  { id: 'intersect', label: 'Intersect (求交)', desc: 'Standard PSI, output A ∩ B', accent: 'blue' },
  { id: 'union', label: 'Union (并集)', desc: 'Full set union A ∪ B via unique element exchange', accent: 'green' },
  { id: 'union-count', label: 'Union Count (并集大小)', desc: 'Only compute |A ∪ B| via inclusion-exclusion (zero extra communication)', accent: 'amber' },
  { id: 'match', label: 'Match (匹配)', desc: 'Membership testing (extreme asymmetric PSI, auto-routes to APSI)', accent: 'red' },
] as const;

const engineAccentStyles: Record<string, string> = {
  emerald: 'border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-400/60',
  sky: 'border-sky-500/40 bg-sky-500/5 hover:border-sky-400/60',
  amber: 'border-amber-500/40 bg-amber-500/5 hover:border-amber-400/60',
  slate: 'border-line-subtle bg-surface-hover/30 hover:border-line-subtle/80',
  violet: 'border-violet-500/40 bg-violet-500/5 hover:border-violet-400/60',
  rose: 'border-rose-500/40 bg-rose-500/5 hover:border-rose-400/60',
  teal: 'border-teal-500/40 bg-teal-500/5 hover:border-teal-400/60',
};

const operationAccentStyles: Record<string, string> = {
  blue: 'border-blue-500/40 bg-blue-500/5 hover:border-blue-400/60',
  green: 'border-emerald-500/40 bg-emerald-500/5 hover:border-emerald-400/60',
  amber: 'border-amber-500/40 bg-amber-500/5 hover:border-amber-400/60',
  red: 'border-red-500/40 bg-red-500/5 hover:border-red-400/60',
};

export default function TaskCreate() {
  const navigate = useNavigate();
  const createTask = useTaskStore((s) => s.createTask);
  const recommendProtocol = useTaskStore((s) => s.recommendProtocol);
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [recommendLoading, setRecommendLoading] = useState(false);
  const [recommendation, setRecommendation] = useState<RecommendationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Data input
  const [leftFile, setLeftFile] = useState('');
  const [rightFile, setRightFile] = useState('');
  const [keyColumnInput, setKeyColumnInput] = useState('');
  const [availableColumns, setAvailableColumns] = useState<string[]>([]);
  const [checkedColumns, setCheckedColumns] = useState<Set<string>>(new Set());
  const [columnsLoading, setColumnsLoading] = useState(false);
  const [columnsError, setColumnsError] = useState<string | null>(null);
  const [labelColumn, setLabelColumn] = useState('');

  const keyColumns = [...checkedColumns];

  // Step 2: Protocol config
  const [operation, setOperation] = useState<string>('intersect');
  const [engine, setEngine] = useState<string>('auto');
  const [matchAutoEngine, setMatchAutoEngine] = useState(false);
  const [peerCount, setPeerCount] = useState('');
  const [role, setRole] = useState<'sender' | 'receiver'>('receiver');
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState('12345');
  const [autoPeer, setAutoPeer] = useState(true);

  const handleDetectColumns = async (filePath: string) => {
    if (!filePath.trim()) return;
    setColumnsLoading(true);
    setColumnsError(null);
    try {
      const res = await fetch(`/api/files/columns?path=${encodeURIComponent(filePath.trim())}`);
      const data = await res.json();
      if (data.success && data.columns && data.columns.length > 0) {
        const cols = data.columns as string[];
        setAvailableColumns(cols);
        setCheckedColumns((prev) => {
          const next = new Set(cols);
          // Preserve manually added columns not in the detected list
          for (const col of prev) {
            if (!next.has(col)) next.add(col);
          }
          return next;
        });
      } else {
        setColumnsError(data.error || 'No columns detected');
        setAvailableColumns([]);
      }
    } catch (err) {
      setColumnsError((err as Error).message || 'Failed to detect columns');
      setAvailableColumns([]);
    } finally {
      setColumnsLoading(false);
    }
  };

  const useExampleData = () => {
    const exampleLeft = 'examples/left.csv';
    const exampleRight = 'examples/right.csv';
    setLeftFile(exampleLeft);
    setRightFile(exampleRight);
    setCheckedColumns(new Set(['id']));
    setColumnsError(null);
    void handleDetectColumns(exampleLeft);
  };

  // Auto-select APSI engine for Match operation
  useEffect(() => {
    if (operation === 'match') {
      if (!matchAutoEngine) {
        setEngine('unbalanced-apsi');
        setMatchAutoEngine(true);
      }
    } else {
      setMatchAutoEngine(false);
    }
  }, [operation, matchAutoEngine]);

  const canNext = () => {
    if (step === 1) return leftFile && rightFile && checkedColumns.size > 0;
    if (step === 2) return true;
    return false;
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const req: CreateTaskRequest = {
        leftFile,
        rightFile,
        keyColumns: [...checkedColumns],
        operation: operation as CreateTaskRequest['operation'],
        engine: engine as CreateTaskRequest['engine'],
        role,
        autoPeer,
      };
      if (!autoPeer) {
        req.host = host;
        req.port = port ? parseInt(port) : undefined;
      }
      if (labelColumn) req.labelColumn = labelColumn;
      if (peerCount) req.peerCount = parseInt(peerCount);

      const res = await createTask(req);
      navigate(`/tasks/${res.taskId}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const applyRecommendedEngine = (engineName: string) => {
    const engineMap: Record<string, string> = {
      volepsi: 'balanced-volepsi',
      apsi: 'unbalanced-apsi',
      ecdh: 'ecdh',
      kkrt: 'kkrt',
      rr22: 'rr22',
      local: 'local',
    };
    setEngine(engineMap[engineName] || engineName);
  };

  const handleRecommend = async () => {
    setRecommendLoading(true);
    setError(null);
    try {
      const result = await recommendProtocol({
        leftFile,
        rightFile,
        operation: operation as CreateTaskRequest['operation'],
      });
      setRecommendation(result);
      if (result.recommended?.engine) {
        applyRecommendedEngine(result.recommended.engine);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRecommendLoading(false);
    }
  };

  const renderStep1 = () => (
    <div className="space-y-6">
      {/* Data Files */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="text-sm font-medium text-content-secondary flex items-center gap-2">
            <FileText className="h-4 w-4 text-sky-400" />
            左方数据文件路径
          </label>
          <input
            type="text"
            value={leftFile}
            onChange={(e) => setLeftFile(e.target.value)}
            onBlur={(e) => {
              if (e.target.value.trim()) handleDetectColumns(e.target.value);
            }}
            placeholder="e.g. examples/left.csv"
            className="w-full px-4 py-2.5 rounded-lg bg-surface-deep border border-line-subtle text-content placeholder-content-muted text-sm focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium text-content-secondary flex items-center gap-2">
            <FileText className="h-4 w-4 text-amber-400" />
            右方数据文件路径
          </label>
          <input
            type="text"
            value={rightFile}
            onChange={(e) => setRightFile(e.target.value)}
            onBlur={(e) => {
              if (e.target.value.trim()) handleDetectColumns(e.target.value);
            }}
            placeholder="e.g. examples/right.csv"
            className="w-full px-4 py-2.5 rounded-lg bg-surface-deep border border-line-subtle text-content placeholder-content-muted text-sm focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
          />
        </div>
      </div>

      {/* Example Data Button */}
      <button
        type="button"
        onClick={useExampleData}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-surface-hover border border-line-subtle text-sm text-content-secondary hover:text-emerald-400 hover:border-emerald-800 transition-all"
      >
        <Upload className="h-4 w-4" />
        使用示例数据 (examples/left.csv, examples/right.csv)
      </button>

      {/* Key Columns */}
              <div className="space-y-3">
                <label className="block text-sm font-medium text-content-secondary">
                  Key Columns
                </label>

                {/* Column detection result: checkbox list */}
                {columnsLoading && (
                  <div className="flex items-center gap-2 text-sm text-content-muted py-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Detecting columns...
                  </div>
                )}

                {!columnsLoading && availableColumns.length > 0 && (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto p-2 rounded-lg bg-surface-deep border border-line-subtle">
                    {availableColumns.map((col) => (
                      <label
                        key={col}
                        className={cn(
                          'flex items-center gap-2.5 px-3 py-2 rounded-md cursor-pointer transition-colors',
                          checkedColumns.has(col)
                            ? 'bg-accent-subtle text-accent'
                            : 'hover:bg-surface-hover text-content'
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={checkedColumns.has(col)}
                          onChange={() => {
                            const next = new Set(checkedColumns);
                            if (next.has(col)) next.delete(col);
                            else next.add(col);
                            setCheckedColumns(next);
                          }}
                          className="h-4 w-4 rounded border-line-subtle text-accent focus:ring-accent/30"
                        />
                        <span className="text-sm font-mono">{col}</span>
                      </label>
                    ))}
                  </div>
                )}

                {/* Detection error */}
                {!columnsLoading && columnsError && (
                  <p className="text-xs text-danger">{columnsError}</p>
                )}

                {/* Selected column tags */}
                {checkedColumns.size > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {[...checkedColumns].map((col) => (
                      <span
                        key={col}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded bg-accent-subtle text-accent border border-accent/20"
                      >
                        {col}
                        <button
                          type="button"
                          onClick={() => {
                            const next = new Set(checkedColumns);
                            next.delete(col);
                            setCheckedColumns(next);
                          }}
                          className="hover:text-accent-hover transition-colors leading-none"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Manual fallback input (always visible, for adding columns not in the detected list) */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={keyColumnInput}
                    onChange={(e) => setKeyColumnInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const col = keyColumnInput.trim();
                        if (col && !checkedColumns.has(col)) {
                          setCheckedColumns((prev) => new Set(prev).add(col));
                        }
                        setKeyColumnInput('');
                      }
                    }}
                    placeholder="Or type column name manually..."
                    className="flex-1 px-3 py-1.5 rounded-lg bg-surface-deep border border-line-subtle text-content placeholder-content-muted text-xs focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const col = keyColumnInput.trim();
                      if (col && !checkedColumns.has(col)) {
                        setCheckedColumns((prev) => new Set(prev).add(col));
                      }
                      setKeyColumnInput('');
                    }}
                    disabled={!keyColumnInput.trim()}
                    className="px-3 py-1.5 text-xs font-medium text-accent bg-accent-subtle rounded-lg hover:bg-accent/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Add
                  </button>
                </div>

                <p className="text-xs text-content-muted">
                  {availableColumns.length > 0
                    ? 'Check columns above or type additional column names. Key columns determine which values are compared.'
                    : 'Enter file paths above to auto-detect columns, or type column names manually.'}
                </p>
              </div>

      {/* Label Column (Optional) */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-content-secondary">
          标签列 (可选, 用于 APSI labeled-PSI)
        </label>
        <input
          type="text"
          value={labelColumn}
          onChange={(e) => setLabelColumn(e.target.value)}
          placeholder="e.g. label"
          className="w-full px-4 py-2.5 rounded-lg bg-surface-alt border border-line-subtle text-content placeholder-content-muted text-sm focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
        />
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="space-y-6">
      {/* Operation Type Selection */}
      <div className="space-y-3">
        <label className="text-sm font-medium text-content-secondary flex items-center gap-2">
          <GitMerge className="h-4 w-4 text-sky-400" />
          操作类型
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {OPERATIONS.map((op) => {
            const isSelected = operation === op.id;
            const aStyle = operationAccentStyles[op.accent];
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => setOperation(op.id)}
                className={cn(
                  'p-4 rounded-xl border text-left transition-all duration-200',
                  isSelected
                    ? `${aStyle} ring-1 ring-offset-1 ring-offset-surface`
                    : 'border-line-subtle/50 bg-surface-alt/50 hover:bg-surface-hover/30',
                )}
              >
                <div
                  className={cn(
                    'text-sm font-semibold',
                    isSelected ? 'text-content' : 'text-content-secondary',
                  )}
                >
                  {op.label}
                </div>
                <div className="text-xs text-content-muted mt-1">{op.desc}</div>
              </button>
            );
          })}
        </div>
        {operation === 'match' && (
          <p className="text-xs text-amber-400/80">
            ⚠ Match 操作将自动使用 APSI 协议处理极端非对称场景，引擎选择已锁定。
          </p>
        )}
      </div>

      {/* Engine Selection */}
      <div className="space-y-3">
        <label className="text-sm font-medium text-content-secondary flex items-center gap-2">
          <Cpu className="h-4 w-4 text-emerald-400" />
          引擎选择
          {operation === 'match' && (
            <span className="text-xs text-amber-400/80 ml-1">(已自动选择 APSI)</span>
          )}
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ENGINES.filter((eng) => eng.id === 'auto').map((eng) => {
            const isSelected = engine === eng.id;
            const aStyle = engineAccentStyles[eng.accent];
            const isDisabled = operation === 'match';
            return (
              <button
                key={eng.id}
                type="button"
                onClick={() => !isDisabled && setEngine(eng.id)}
                disabled={isDisabled}
                className={cn(
                  'p-4 rounded-xl border text-left transition-all duration-200 sm:col-span-2',
                  isDisabled && 'opacity-50 cursor-not-allowed',
                  isSelected
                    ? `${aStyle} ring-1 ring-offset-1 ring-offset-surface`
                    : 'border-line-subtle/50 bg-surface-alt/50 hover:bg-surface-hover/30',
                )}
              >
                <div
                  className={cn(
                    'text-sm font-semibold',
                    isSelected ? 'text-content' : 'text-content-secondary',
                  )}
                >
                  {eng.label}
                </div>
                <div className="text-xs text-content-muted mt-1">{eng.desc}</div>
              </button>
            );
          })}
        </div>
        <details className="group rounded-xl border border-line bg-surface-alt/40">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-content-secondary hover:text-content">
            <span className="flex items-center justify-between">其他协议 <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" /></span>
          </summary>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-line p-3">
            {ENGINES.filter((eng) => eng.id !== 'auto').map((eng) => {
              const isSelected = engine === eng.id;
              const aStyle = engineAccentStyles[eng.accent];
              const isDisabled = operation === 'match';
              return (
                <button key={eng.id} type="button" onClick={() => !isDisabled && setEngine(eng.id)} disabled={isDisabled} className={cn('p-4 rounded-xl border text-left transition-all duration-200', isDisabled && 'opacity-50 cursor-not-allowed', isSelected ? `${aStyle} ring-1 ring-offset-1 ring-offset-surface` : 'border-line-subtle/50 bg-surface-alt/50 hover:bg-surface-hover/30')}>
                  <div className={cn('text-sm font-semibold', isSelected ? 'text-content' : 'text-content-secondary')}>{eng.label}</div>
                  <div className="text-xs text-content-muted mt-1">{eng.desc}</div>
                </button>
              );
            })}
          </div>
        </details>
      </div>

      <div className="rounded-xl border border-line bg-surface-alt/70 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-content">智能推荐</p>
            <p className="text-xs text-content-muted mt-1">
              根据左右文件规模、非对称比例和操作类型推荐协议。
            </p>
          </div>
          <button
            type="button"
            onClick={handleRecommend}
            disabled={recommendLoading || !leftFile || !rightFile}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {recommendLoading ? '推荐中...' : '智能推荐'}
          </button>
        </div>
        {recommendation?.recommended && (
          <div className="mt-4 rounded-lg bg-surface border border-line p-3">
            <div className="flex items-center gap-3">
              <span className="text-sm font-mono text-emerald-400">
                {recommendation.recommended.engine}
              </span>
              <span className="text-xs text-content-muted">
                score {recommendation.recommended.score} · {recommendation.leftCount} / {recommendation.rightCount}
              </span>
            </div>
            <p className="text-xs text-content-secondary mt-2">
              {recommendation.recommended.reason}
            </p>
          </div>
        )}
      </div>

      {/* Role */}
      <div className="space-y-3">
        <label className="text-sm font-medium text-content-secondary flex items-center gap-2">
          <Network className="h-4 w-4 text-sky-400" />
          角色与配对模式
        </label>
        <div className="flex gap-3">
          {(['sender', 'receiver'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className={cn(
                'flex-1 px-4 py-3 rounded-xl border text-sm font-medium transition-all duration-200',
                role === r
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-line-subtle bg-surface-alt text-content-muted hover:border-line-subtle/80',
              )}
            >
              {r === 'sender' ? 'Sender (发送方)' : 'Receiver (接收方)'}
            </button>
          ))}
        </div>

        {/* Auto-pair toggle */}
        {engine !== 'local' && (
          <button
            type="button"
            onClick={() => setAutoPeer(!autoPeer)}
            className={cn(
              'w-full flex items-center justify-between px-4 py-3 rounded-xl border transition-all duration-200',
              autoPeer
                ? 'border-emerald-500/30 bg-emerald-500/5'
                : 'border-line-subtle bg-surface-alt',
            )}
          >
            <div className="flex items-center gap-3">
              <div
                className={cn(
                  'relative w-10 h-5 rounded-full transition-colors duration-200',
                  autoPeer ? 'bg-emerald-500' : 'bg-surface-alt',
                )}
              >
                <div
                  className={cn(
                    'absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200',
                    autoPeer ? 'translate-x-5' : 'translate-x-0.5',
                  )}
                />
              </div>
              <div className="text-left">
                <span className="text-sm font-medium text-content">
                  本地自动配对
                </span>
                <p className="text-xs text-content-muted mt-0.5">
                  {autoPeer
                    ? '自动启动对端进程完成两方握手'
                    : '需手动在另一终端启动对端'}
                </p>
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Peer Count */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-content-secondary">
          对方集合大小 (Peer Count)
        </label>
        <input
          type="number"
          value={peerCount}
          onChange={(e) => setPeerCount(e.target.value)}
          placeholder="可选, 用于路由决策"
          className="w-full px-4 py-2.5 rounded-lg bg-surface-alt border border-line-subtle text-content placeholder-content-muted text-sm focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
        />
      </div>

      {/* Host & Port (hidden when auto-pair is on) */}
      {!autoPeer && (
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-content-secondary">
              主机地址
            </label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="127.0.0.1"
              className="w-full px-4 py-2.5 rounded-lg bg-surface-alt border border-line-subtle text-content placeholder-content-muted text-sm focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-content-secondary">端口</label>
            <input
              type="text"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              placeholder="12345"
              className="w-full px-4 py-2.5 rounded-lg bg-surface-alt border border-line-subtle text-content placeholder-content-muted text-sm focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors"
            />
          </div>
        </div>
      )}
    </div>
  );

  const renderStep3 = () => (
    <div className="space-y-6">
      <div className="rounded-xl bg-surface-alt border border-line overflow-hidden">
        <div className="px-6 py-4 border-b border-line">
          <h3 className="text-sm font-semibold text-content">任务配置预览</h3>
        </div>
        <div className="px-6 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <ConfigItem label="左方数据" value={leftFile} />
            <ConfigItem label="右方数据" value={rightFile} />
            <ConfigItem label="关键列" value={keyColumns.join(', ')} />
            <ConfigItem label="标签列" value={labelColumn || '(未设置)'} />
            <ConfigItem
              label="操作类型"
              value={OPERATIONS.find((o) => o.id === operation)?.label || operation}
            />
            <ConfigItem
              label="引擎"
              value={ENGINES.find((e) => e.id === engine)?.label || engine}
            />
            <ConfigItem label="角色" value={role === 'sender' ? 'Sender (发送方)' : 'Receiver (接收方)'} />
            <ConfigItem
              label="配对模式"
              value={autoPeer ? '本地自动配对' : `手动: ${host}:${port}`}
            />
            <ConfigItem
              label="对方集合大小"
              value={peerCount || '(未设置)'}
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-900/20 border border-red-800 text-red-400 text-sm">
          {error}
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-3xl mx-auto">
      {/* Step Indicator */}
      <div className="mb-8">
        <div className="flex items-center justify-center gap-2">
          {STEPS.map((s, i) => (
            <div key={s.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => s.id < step && setStep(s.id)}
                className={cn(
                  'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all',
                  step === s.id
                    ? 'bg-emerald-500/10 border border-emerald-500/40 text-emerald-400'
                    : step > s.id
                      ? 'bg-surface-hover border border-line-subtle text-content-secondary hover:text-content cursor-pointer'
                      : 'bg-surface-alt border border-line text-content-muted',
                )}
              >
                <s.icon className="h-4 w-4" />
                <span className="hidden sm:inline">{s.label}</span>
              </button>
              {i < STEPS.length - 1 && (
                <ChevronRight className="h-4 w-4 text-content-muted" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Step Content */}
      <div className="rounded-xl bg-surface-alt border border-line p-6">
        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
      </div>

      {/* Navigation Buttons */}
      <div className="mt-6 flex items-center justify-between">
        <button
          type="button"
          onClick={() => step > 1 && setStep(step - 1)}
          disabled={step === 1}
          className={cn(
            'flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all',
            step === 1
              ? 'text-content-muted cursor-not-allowed'
              : 'text-content-secondary hover:text-content hover:bg-surface-hover',
          )}
        >
          <ChevronLeft className="h-4 w-4" />
          上一步
        </button>

        {step < 3 ? (
          <button
            type="button"
            disabled={!canNext()}
            onClick={() => setStep(step + 1)}
            className={cn(
              'flex items-center gap-2 px-6 py-2.5 rounded-lg text-sm font-medium transition-all',
              canNext()
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-surface-hover text-content-muted cursor-not-allowed',
            )}
          >
            下一步
            <ChevronRight className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting}
            className={cn(
              'flex items-center gap-2 px-6 py-2.5 rounded-lg text-sm font-medium transition-all',
              'bg-emerald-600 text-white hover:bg-emerald-500',
              submitting && 'opacity-60 cursor-not-allowed',
            )}
          >
            {submitting ? (
              <>
                <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                提交中...
              </>
            ) : (
              <>
                <Check className="h-4 w-4" />
                提交任务
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}

function ConfigItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-content-muted mb-1">{label}</p>
      <p className="text-sm font-mono text-content break-all">{value}</p>
    </div>
  );
}
