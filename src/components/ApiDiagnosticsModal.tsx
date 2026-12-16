import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Server,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  DEGRADED_LATENCY_THRESHOLD_MS,
  fetchLiveApiDiagnostics,
  type ApiDiagnosticsReport,
  type ApiProbeStatus,
} from '../lib/apiDiagnostics';

interface ApiDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
}

function getLatencyBarWidthPct(latencyMs: number | null): number {
  if (latencyMs === null || latencyMs <= 0) return 0;
  return Math.max(8, Math.min(100, Math.round((latencyMs / DEGRADED_LATENCY_THRESHOLD_MS) * 100)));
}

function getLatencyColorClass(latencyMs: number | null, status: ApiProbeStatus): string {
  if (status === 'offline') return 'bg-rose-500';
  if (status === 'cors-fallback') return 'bg-sky-500';
  if (status === 'degraded' || (latencyMs !== null && latencyMs >= 700)) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export function ApiDiagnosticsModal({ open, onClose }: ApiDiagnosticsModalProps) {
  const { t } = useI18n();
  const [report, setReport] = useState<ApiDiagnosticsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const next = await fetchLiveApiDiagnostics();
      setReport(next);
    } catch {
      setErrorMsg(t('diagnostics.errorFetch'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    void runCheck();
  }, [open, runCheck]);

  useEffect(() => {
    if (!open || !autoRefresh) return;
    const interval = window.setInterval(() => {
      void runCheck();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [open, autoRefresh, runCheck]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const renderStatusBadge = (status: ApiProbeStatus) => {
    switch (status) {
      case 'operational':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            {t('diagnostics.statusOperational')}
          </span>
        );
      case 'degraded':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {t('diagnostics.statusDegraded')}
          </span>
        );
      case 'cors-fallback':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            {t('diagnostics.statusFallback')}
          </span>
        );
      case 'offline':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            {t('diagnostics.statusOffline')}
          </span>
        );
    }
  };

  const formattedTime = report?.checkedAt
    ? new Date(report.checkedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '--:--:--';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-modal-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-diagnostics-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-[var(--theme-border)] shadow-2xl overflow-hidden animate-modal-panel-in"
        style={{ backgroundColor: 'var(--theme-surface)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b border-[var(--theme-border)] flex items-start justify-between gap-4"
          style={{ backgroundColor: 'var(--theme-surface-alt)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[var(--game-accent)] shrink-0" />
              <h2
                id="api-diagnostics-title"
                className="text-base font-bold text-slate-900 dark:text-white tracking-tight"
              >
                {t('diagnostics.title')}
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {t('diagnostics.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-500/10 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Summary KPI Strip & Controls */}
        <div className="px-5 py-3.5 border-b border-[var(--theme-border)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('diagnostics.kpiAvailability')}
              </p>
              <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                {report
                  ? `${report.operationalCount + report.fallbackCount}/${report.totalApis}`
                  : '—'}
              </p>
            </div>
            <div className="h-7 w-px bg-[var(--theme-border)]" />
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('diagnostics.kpiAvgLatency')}
              </p>
              <p className="font-mono-tabular text-base font-bold text-slate-900 dark:text-white">
                {report?.avgLatencyMs !== null && report?.avgLatencyMs !== undefined
                  ? `${report.avgLatencyMs} ms`
                  : '—'}
              </p>
            </div>
            <div className="h-7 w-px bg-[var(--theme-border)]" />
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('diagnostics.kpiMode')}
              </p>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                <Server className="h-3.5 w-3.5 text-[var(--game-accent)]" />
                {report?.mode === 'static-browser'
                  ? t('diagnostics.modeStatic')
                  : t('diagnostics.modeServer')}
              </p>
            </div>
            <div className="h-7 w-px bg-[var(--theme-border)] hidden sm:block" />
            <div className="hidden sm:block">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('diagnostics.kpiLastCheck')}
              </p>
              <p className="inline-flex items-center gap-1 font-mono-tabular text-xs font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                <Clock className="h-3 w-3 text-slate-400" />
                {formattedTime}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              aria-pressed={autoRefresh}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                autoRefresh
                  ? 'border-[var(--game-accent)] bg-[var(--game-accent-soft)] text-slate-900 dark:text-white'
                  : 'border-[var(--theme-border)] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {autoRefresh ? t('diagnostics.autoOn') : t('diagnostics.autoOff')}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void runCheck()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-opacity hover:opacity-95 disabled:opacity-60"
              style={{
                backgroundColor: 'var(--game-accent)',
                color: 'var(--game-accent-fg)',
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? t('diagnostics.checking') : t('diagnostics.recheckNow')}
            </button>
          </div>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {errorMsg && (
            <div className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="rounded-lg border border-[var(--theme-border)] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b border-[var(--theme-border)] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
                  style={{ backgroundColor: 'var(--theme-surface-alt)' }}
                >
                  <th className="py-2.5 px-3.5">{t('diagnostics.colService')}</th>
                  <th className="py-2.5 px-3">{t('diagnostics.colScope')}</th>
                  <th className="py-2.5 px-3">{t('diagnostics.colStatus')}</th>
                  <th className="py-2.5 px-3 text-right">{t('diagnostics.colHttp')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('diagnostics.colLatency')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--theme-border)] text-xs">
                {loading && !report
                  ? Array.from({ length: 5 }).map((_, idx) => (
                      <tr key={`skel-${idx}`} className="animate-pulse">
                        <td className="py-3.5 px-3.5">
                          <div className="h-3.5 w-40 rounded bg-slate-500/20" />
                          <div className="mt-1.5 h-2.5 w-56 rounded bg-slate-500/15" />
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="h-3 w-16 rounded bg-slate-500/20" />
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="h-3 w-24 rounded bg-slate-500/20" />
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="ml-auto h-3 w-10 rounded bg-slate-500/20" />
                        </td>
                        <td className="py-3.5 px-3.5 text-right">
                          <div className="ml-auto h-3 w-14 rounded bg-slate-500/20" />
                        </td>
                      </tr>
                    ))
                  : (report?.results ?? []).map((row) => (
                      <tr
                        key={row.id}
                        data-testid={`diag-row-${row.id}`}
                        className="hover:bg-slate-500/5 transition-colors"
                      >
                        <td className="py-3 px-3.5 align-top">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {row.name}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {row.host}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                            {row.detail}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {row.gameId === 'lol' ? 'League of Legends' : 'Deadlock'}
                          </span>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            {row.providerGroup}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          {renderStatusBadge(row.status)}
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono-tabular whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {row.httpStatus !== null ? row.httpStatus : '—'}
                        </td>
                        <td className="py-3 px-3.5 align-top text-right whitespace-nowrap">
                          <div className="font-mono-tabular font-semibold text-slate-900 dark:text-white">
                            {row.latencyMs !== null ? `${row.latencyMs} ms` : 'Fallback'}
                          </div>
                          <div className="mt-1.5 ml-auto h-1.5 w-20 rounded-sm bg-slate-500/15 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-300 ${getLatencyColorClass(
                                row.latencyMs,
                                row.status
                              )}`}
                              style={{
                                width:
                                  row.status === 'cors-fallback'
                                    ? '100%'
                                    : `${getLatencyBarWidthPct(row.latencyMs)}%`,
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
            {t('diagnostics.footerNote')}
          </p>
        </div>
      </div>
    </div>
  );
}
