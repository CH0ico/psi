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
  slate: 'border-slate-700 bg-slate-800/30 hover:border-slate-600',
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
  const [keyColumns, setKeyColumns] = useState<string[]>([]);
  const [labelColumn, setLabelColumn] = useState('');

  // Step 2: Protocol config
  const [operation, setOperation] = useState<string>('intersect');
  const [engine, setEngine] = useState<string>('auto');
  const [matchAutoEngine, setMatchAutoEngine] = useState(false);
  const [peerCount, setPeerCount] = useState('');
  const [role, setRole] = useState<'sender' | 'receiver'>('receiver');
  const [host, setHost] = useState('127.0.0.1');
  const [port, setPort] = useState('12345');
  const [autoPeer, setAutoPeer] = useState(true);

  const addKeyColumn = () => {
    const trimmed = keyColumnInput.trim();
    if (trimmed && !keyColumns.includes(trimmed)) {
      setKeyColumns([...keyColumns, trimmed]);
      setKeyColumnInput('');
    }
  };

  const removeKeyColumn = (col: string) => {
    setKeyColumns(keyColumns.filter((c) => c !== col));
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addKeyColumn();
    }
  };

  const useExampleData = () => {
    setLeftFile('examples/left.csv');
    setRightFile('examples/right.csv');
    setKeyColumns(['id']);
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
    if (step === 1) return leftFile && rightFile && keyColumns.length > 0;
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
        keyColumns,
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
          <label className="text-sm font-medium text-slate-400 flex items-center gap-2">
            <FileText className="h-4 w-4 text-sky-400" />
            左方数据文件路径
          </label>
          <input
            type="text"
            value={leftFile}
            onChange={(e) => setLeftFile(e.target.value)}
            placeholder="e.g. examples/left.csv"
            className="w-full px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
          />
        </div>
        <div className="space-y-2">
          <label className="text-sm font-medium text-slate-400 flex items-center gap-2">
            <FileText className="h-4 w-4 text-amber-400" />
            右方数据文件路径
          </label>
          <input
            type="text"
            value={rightFile}
            onChange={(e) => setRightFile(e.target.value)}
            placeholder="e.g. examples/right.csv"
            className="w-full px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
          />
        </div>
      </div>

      {/* Example Data Button */}
      <button
        type="button"
        onClick={useExampleData}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm text-slate-400 hover:text-emerald-400 hover:border-emerald-800 transition-all"
      >
        <Upload className="h-4 w-4" />
        使用示例数据 (examples/left.csv, examples/right.csv)
      </button>

      {/* Key Columns */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-400">
          关键列名 (Key Columns)
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={keyColumnInput}
            onChange={(e) => setKeyColumnInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入列名后按 Enter 添加"
            className="flex-1 px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
          />
          <button
            type="button"
            onClick={addKeyColumn}
            className="px-4 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-emerald-400 hover:border-emerald-800 transition-all text-sm"
          >
            添加
          </button>
        </div>
        {keyColumns.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2">
            {keyColumns.map((col) => (
              <span
                key={col}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-sm"
              >
                {col}
                <button
                  type="button"
                  onClick={() => removeKeyColumn(col)}
                  className="text-emerald-400/60 hover:text-red-400 transition-colors"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Label Column (Optional) */}
      <div className="space-y-2">
        <label className="text-sm font-medium text-slate-400">
          标签列 (可选, 用于 APSI labeled-PSI)
        </label>
        <input
          type="text"
          value={labelColumn}
          onChange={(e) => setLabelColumn(e.target.value)}
          placeholder="e.g. label"
          className="w-full px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
        />
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="space-y-6">
      {/* Operation Type Selection */}
      <div className="space-y-3">
        <label className="text-sm font-medium text-slate-400 flex items-center gap-2">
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
                    ? `${aStyle} ring-1 ring-offset-1 ring-offset-slate-950`
                    : 'border-slate-700/50 bg-slate-900/50 hover:bg-slate-800/30',
                )}
              >
                <div
                  className={cn(
                    'text-sm font-semibold',
                    isSelected ? 'text-slate-100' : 'text-slate-400',
                  )}
                >
                  {op.label}
                </div>
                <div className="text-xs text-slate-500 mt-1">{op.desc}</div>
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
        <label className="text-sm font-medium text-slate-400 flex items-center gap-2">
          <Cpu className="h-4 w-4 text-emerald-400" />
          引擎选择
          {operation === 'match' && (
            <span className="text-xs text-amber-400/80 ml-1">(已自动选择 APSI)</span>
          )}
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ENGINES.map((eng) => {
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
                  'p-4 rounded-xl border text-left transition-all duration-200',
                  isDisabled && 'opacity-50 cursor-not-allowed',
                  isSelected
                    ? `${aStyle} ring-1 ring-offset-1 ring-offset-slate-950`
                    : 'border-slate-700/50 bg-slate-900/50 hover:bg-slate-800/30',
                )}
              >
                <div
                  className={cn(
                    'text-sm font-semibold',
                    isSelected ? 'text-slate-100' : 'text-slate-400',
                  )}
                >
                  {eng.label}
                </div>
                <div className="text-xs text-slate-500 mt-1">{eng.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-slate-300">智能推荐</p>
            <p className="text-xs text-slate-500 mt-1">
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
          <div className="mt-4 rounded-lg bg-slate-950 border border-slate-800 p-3">
            <div className="flex items-center gap-3">
              <span className="text-sm font-mono text-emerald-400">
                {recommendation.recommended.engine}
              </span>
              <span className="text-xs text-slate-500">
                score {recommendation.recommended.score} · {recommendation.leftCount} / {recommendation.rightCount}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-2">
              {recommendation.recommended.reason}
            </p>
          </div>
        )}
      </div>

      {/* Role */}
      <div className="space-y-3">
        <label className="text-sm font-medium text-slate-400 flex items-center gap-2">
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
                  : 'border-slate-700 bg-slate-900 text-slate-500 hover:border-slate-600',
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
                : 'border-slate-700 bg-slate-900',
            )}
          >
            <div className="flex items-center gap-3">
              <div
                className={cn(
                  'relative w-10 h-5 rounded-full transition-colors duration-200',
                  autoPeer ? 'bg-emerald-500' : 'bg-slate-700',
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
                <span className="text-sm font-medium text-slate-300">
                  本地自动配对
                </span>
                <p className="text-xs text-slate-500 mt-0.5">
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
        <label className="text-sm font-medium text-slate-400">
          对方集合大小 (Peer Count)
        </label>
        <input
          type="number"
          value={peerCount}
          onChange={(e) => setPeerCount(e.target.value)}
          placeholder="可选, 用于路由决策"
          className="w-full px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
        />
      </div>

      {/* Host & Port (hidden when auto-pair is on) */}
      {!autoPeer && (
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-400">
              主机地址
            </label>
            <input
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="127.0.0.1"
              className="w-full px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-400">端口</label>
            <input
              type="text"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              placeholder="12345"
              className="w-full px-4 py-2.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 placeholder-slate-600 text-sm focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 transition-colors"
            />
          </div>
        </div>
      )}
    </div>
  );

  const renderStep3 = () => (
    <div className="space-y-6">
      <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800">
          <h3 className="text-sm font-semibold text-slate-300">任务配置预览</h3>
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
                      ? 'bg-slate-800 border border-slate-700 text-slate-400 hover:text-slate-300 cursor-pointer'
                      : 'bg-slate-900 border border-slate-800 text-slate-600',
                )}
              >
                <s.icon className="h-4 w-4" />
                <span className="hidden sm:inline">{s.label}</span>
              </button>
              {i < STEPS.length - 1 && (
                <ChevronRight className="h-4 w-4 text-slate-700" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Step Content */}
      <div className="rounded-xl bg-slate-900 border border-slate-800 p-6">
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
              ? 'text-slate-600 cursor-not-allowed'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800',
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
                : 'bg-slate-800 text-slate-600 cursor-not-allowed',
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
      <p className="text-xs text-slate-500 mb-1">{label}</p>
      <p className="text-sm font-mono text-slate-300 break-all">{value}</p>
    </div>
  );
}
