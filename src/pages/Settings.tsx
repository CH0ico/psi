import { useEffect, useState } from 'react';
import {
  Save,
  RefreshCw,
  Terminal,
  Copy,
  Check,
  Server,
  Cpu,
  HardDrive,
  AlertTriangle,
} from 'lucide-react';
import { useConfigStore } from '@/stores/configStore';
import { cn } from '@/lib/utils';
import { TableSkeleton } from '@/components/LoadingSkeleton';
import { useStyle, type StyleTheme } from '@/hooks/useStyle';
import { Palette } from 'lucide-react';

function StatusDot({ available }: { available: boolean }) {
  return (
    <span className={cn(
      'inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs font-medium',
      available ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500',
    )}>
      <span className={cn('h-1.5 w-1.5 rounded-full', available ? 'bg-emerald-500' : 'bg-red-500')} />
      {available ? '可用' : '不可用'}
    </span>
  );
}

export default function Settings() {
  const { config, status, configLoading, statusLoading, error } =
    useConfigStore();
  const fetchConfig = useConfigStore((s) => s.fetchConfig);
  const fetchStatus = useConfigStore((s) => s.fetchStatus);
  const updateConfig = useConfigStore((s) => s.updateConfig);

  // Form state
  const [form, setForm] = useState({
    balanced_ratio: '',
    unbalanced_ratio: '',
    apsi_small_side_max: '',
    volepsi_sender_template: '',
    volepsi_receiver_template: '',
    apsi_sender_template: '',
    apsi_receiver_template: '',
    apsi_params_dir: '',
  });
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    fetchConfig();
    fetchStatus();
  }, [fetchConfig, fetchStatus]);

  // Sync config to form when loaded
  useEffect(() => {
    if (config) {
      setForm({
        balanced_ratio: String(config.router?.balanced_ratio ?? 0.1),
        unbalanced_ratio: String(config.router?.unbalanced_ratio ?? 1.5),
        apsi_small_side_max: String(config.router?.apsi_small_side_max ?? 10000),
        volepsi_sender_template: config.volepsi?.sender_template ?? '',
        volepsi_receiver_template: config.volepsi?.receiver_template ?? '',
        apsi_sender_template: config.apsi?.sender_template ?? '',
        apsi_receiver_template: config.apsi?.receiver_template ?? '',
        apsi_params_dir: config.apsi?.params_dir ?? '',
      });
    }
  }, [config]);

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      await updateConfig({
        router: {
          balanced_ratio: parseFloat(form.balanced_ratio) || 0.1,
          unbalanced_ratio: parseFloat(form.unbalanced_ratio) || 1.5,
          apsi_small_side_max: parseInt(form.apsi_small_side_max) || 10000,
        },
        volepsi: {
          sender_template: form.volepsi_sender_template,
          receiver_template: form.volepsi_receiver_template,
        },
        apsi: {
          sender_template: form.apsi_sender_template,
          receiver_template: form.apsi_receiver_template,
          params_dir: form.apsi_params_dir,
        },
      });
      setSaveMsg({ type: 'success', text: '配置已保存' });
      fetchConfig();
    } catch (err) {
      setSaveMsg({ type: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      // fallback
    }
  };

  const { style, setStyle } = useStyle();

  const localCmd = 'npm run dev';
  const dockerCmd = `docker compose up -d`;

  const themes: { id: StyleTheme; name: string; desc: string; colors: string[]; accentClass: string }[] = [
    {
      id: 'dark',
      name: 'Night Ops',
      desc: '沉浸执行 · 默认',
      colors: ['#080B12', '#101722', '#172131', '#48E0B2'],
      accentClass: 'bg-[#48E0B2]',
    },
    {
      id: 'light',
      name: 'Paper Lab',
      desc: '清晰报告 · 浅色',
      colors: ['#F5F7FA', '#FFFFFF', '#EEF2F6', '#087F6C'],
      accentClass: 'bg-[#087F6C]',
    },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      {/* Theme Selector */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <Palette className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-semibold text-content tracking-tight">
            主题风格
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
          {themes.map((t) => {
            const isActive = style === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setStyle(t.id)}
                className={cn(
                  'relative flex flex-col gap-2 p-3 rounded-xl text-left transition-all duration-200',
                  'bg-surface-alt border-2',
                  isActive
                    ? 'border-accent shadow-sm'
                    : 'border-line hover:border-line-subtle',
                )}
              >
                {/* Color swatch preview */}
                <div className="flex gap-1 h-10 overflow-hidden rounded-md">
                  {t.colors.map((c, i) => (
                    <div
                      key={i}
                      className="flex-1 h-full"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                {/* Label */}
                <div>
                  <p className="text-sm font-medium text-content leading-tight">{t.name}</p>
                  <p className="text-[10px] text-content-muted leading-tight mt-0.5">{t.desc}</p>
                </div>
                {/* Active check */}
                {isActive && (
                  <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-accent flex items-center justify-center">
                    <Check className="h-3 w-3 text-white" strokeWidth={3} />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Config Editor */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-content tracking-tight">
            配置管理
          </h2>
          <button
            onClick={fetchConfig}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface-hover border border-line-subtle text-content-secondary hover:text-content text-xs transition-all"
          >
            <RefreshCw className={cn('h-3 w-3', configLoading && 'animate-spin')} />
            刷新
          </button>
        </div>

        {configLoading && !config ? (
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-xl bg-surface-alt border border-line p-4">
                <div className="h-4 w-32 bg-surface-hover rounded animate-pulse mb-3" />
                <div className="h-10 w-full bg-surface-hover rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-surface-alt border border-line p-6 space-y-5">
            <SectionHeader label="Router 参数" />

            <FormField label="Balanced Ratio">
              <input
                type="text"
                value={form.balanced_ratio}
                onChange={(e) => setForm({ ...form, balanced_ratio: e.target.value })}
                className={inputClass}
              />
              <p className="text-xs text-content-muted mt-1">平衡比例阈值, 默认 0.1</p>
            </FormField>

            <FormField label="Unbalanced Ratio">
              <input
                type="text"
                value={form.unbalanced_ratio}
                onChange={(e) => setForm({ ...form, unbalanced_ratio: e.target.value })}
                className={inputClass}
              />
              <p className="text-xs text-content-muted mt-1">不平衡比例阈值, 默认 1.5</p>
            </FormField>

            <FormField label="APSI Small Side Max">
              <input
                type="text"
                value={form.apsi_small_side_max}
                onChange={(e) => setForm({ ...form, apsi_small_side_max: e.target.value })}
                className={inputClass}
              />
              <p className="text-xs text-content-muted mt-1">APSI 小方上限, 默认 10000</p>
            </FormField>

            <SectionHeader label="VOLE-PSI 模板" />

            <FormField label="Sender Template">
              <input
                type="text"
                value={form.volepsi_sender_template}
                onChange={(e) => setForm({ ...form, volepsi_sender_template: e.target.value })}
                className={inputClass}
              />
            </FormField>

            <FormField label="Receiver Template">
              <input
                type="text"
                value={form.volepsi_receiver_template}
                onChange={(e) => setForm({ ...form, volepsi_receiver_template: e.target.value })}
                className={inputClass}
              />
            </FormField>

            <SectionHeader label="APSI 模板" />

            <FormField label="Sender Template">
              <input
                type="text"
                value={form.apsi_sender_template}
                onChange={(e) => setForm({ ...form, apsi_sender_template: e.target.value })}
                className={inputClass}
              />
            </FormField>

            <FormField label="Receiver Template">
              <input
                type="text"
                value={form.apsi_receiver_template}
                onChange={(e) => setForm({ ...form, apsi_receiver_template: e.target.value })}
                className={inputClass}
              />
            </FormField>

            <FormField label="Params Directory">
              <input
                type="text"
                value={form.apsi_params_dir}
                onChange={(e) => setForm({ ...form, apsi_params_dir: e.target.value })}
                className={inputClass}
              />
            </FormField>

            {/* Save */}
            <div className="flex items-center gap-4 pt-2">
              <button
                onClick={handleSave}
                disabled={saving}
                className={cn(
                  'flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium transition-all',
                  'bg-emerald-600 text-white hover:bg-emerald-500',
                  saving && 'opacity-60 cursor-not-allowed',
                )}
              >
                {saving ? (
                  <>
                    <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    保存中...
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4" />
                    保存配置
                  </>
                )}
              </button>
              {saveMsg && (
                <span
                  className={cn(
                    'text-sm',
                    saveMsg.type === 'success' ? 'text-emerald-400' : 'text-red-400',
                  )}
                >
                  {saveMsg.text}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* System Status */}
      <div>
        <h2 className="text-lg font-semibold text-content mb-4 tracking-tight">
          系统状态
        </h2>
        {statusLoading && !status ? (
          <TableSkeleton rows={3} />
        ) : status ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl bg-surface-alt border border-line p-5">
              <div className="flex items-center gap-2 text-sm text-content-secondary mb-3">
                <Cpu className="h-4 w-4 text-emerald-400" />
                Python 版本
              </div>
              <p className="text-xl font-bold text-content font-mono tracking-tight">
                {status.python?.version || 'N/A'}
              </p>
            </div>
            <div className="rounded-xl bg-surface-alt border border-line p-5">
              <div className="flex items-center gap-2 text-sm text-content-secondary mb-3">
                <HardDrive className="h-4 w-4 text-sky-400" />
                磁盘
              </div>
              <p className="text-sm font-mono text-content-secondary">
                {status.disk ? (
                  `可用 ${(status.disk.free / 1e9).toFixed(1)} GB / 总计 ${(status.disk.total / 1e9).toFixed(1)} GB`
                ) : (
                  'N/A'
                )}
              </p>
            </div>
            <div className="rounded-xl bg-surface-alt border border-line p-5">
              <div className="flex items-center gap-2 text-sm text-content-secondary mb-3">
                <Server className="h-4 w-4 text-amber-400" />
                运行环境
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between"><span className="text-content-muted">Adaptive PSI 模块</span><StatusDot available={Boolean(status.adaptive_psi?.available)} /></div>
                <div className="flex items-center justify-between"><span className="text-content-muted">默认配置</span><StatusDot available={Boolean(status.configs?.default)} /></div>
                <div className="flex items-center justify-between"><span className="text-content-muted">运行时配置</span><StatusDot available={Boolean(status.configs?.runtime)} /></div>
              </div>
            </div>
            <div className="rounded-xl bg-surface-alt border border-line p-5">
              <div className="flex items-center gap-2 text-sm text-content-secondary mb-3"><Terminal className="h-4 w-4 text-sky-400" />Node 运行时</div>
              <p className="text-xl font-bold text-content font-mono tracking-tight">{status.node?.version || 'N/A'}</p>
              <p className="mt-1 text-xs text-content-muted">进程运行 {status.node ? `${Math.round(status.node.uptime)} 秒` : 'N/A'}</p>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-surface-alt border border-line p-6">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
              <p className="text-sm">
                {error || '无法获取系统状态，请确保后端服务已启动'}
              </p>
            </div>
            <button
              onClick={fetchStatus}
              className="mt-3 flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-900/20 border border-amber-800 text-amber-400 text-sm hover:bg-amber-900/40 transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              重试
            </button>
          </div>
        )}
      </div>

      {/* Deployment Guide */}
      <div>
        <h2 className="text-lg font-semibold text-content mb-4 tracking-tight">
          部署向导
        </h2>
        <div className="space-y-4">
          {/* Mac Local */}
          <div className="rounded-xl bg-surface-alt border border-line p-6">
            <div className="flex items-center gap-2 mb-3">
              <Terminal className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-content">Mac 本地启动</h3>
            </div>
            <p className="text-xs text-content-muted mb-3">
              在项目根目录执行以下命令，同时启动前端 (Vite) 和后端 (Express)
            </p>
            <div className="flex items-center gap-2 bg-surface rounded-lg border border-line-subtle p-3">
              <code className="flex-1 text-sm font-mono text-emerald-400">{localCmd}</code>
              <button
                onClick={() => copyToClipboard(localCmd, 'local')}
                className="p-1.5 rounded-md text-content-muted hover:text-emerald-400 hover:bg-surface-hover transition-all"
              >
                {copied === 'local' ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* Docker */}
          <div className="rounded-xl bg-surface-alt border border-line p-6">
            <div className="flex items-center gap-2 mb-3">
              <Server className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-content">Docker Compose 启动</h3>
            </div>
            <p className="text-xs text-content-muted mb-3">
              使用 Docker Compose 一键部署，确保 Docker 和 docker-compose 已安装
            </p>
            <div className="flex items-center gap-2 bg-surface rounded-lg border border-line-subtle p-3">
              <code className="flex-1 text-sm font-mono text-sky-400">{dockerCmd}</code>
              <button
                onClick={() => copyToClipboard(dockerCmd, 'docker')}
                className="p-1.5 rounded-md text-content-muted hover:text-emerald-400 hover:bg-surface-hover transition-all"
              >
                {copied === 'docker' ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---- Reusable sub-components ---- */

function SectionHeader({ label }: { label: string }) {
  return (
    <div className="pt-2 pb-1">
      <p className="text-xs font-semibold uppercase tracking-wider text-content-muted">
        {label}
      </p>
      <div className="mt-1 h-px bg-surface-hover" />
    </div>
  );
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm text-content-secondary mb-1.5">{label}</label>
      {children}
    </div>
  );
}

const inputClass =
  'w-full px-4 py-2.5 rounded-lg bg-surface border border-line-subtle text-content placeholder-content-muted text-sm font-mono focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/30 transition-colors';
