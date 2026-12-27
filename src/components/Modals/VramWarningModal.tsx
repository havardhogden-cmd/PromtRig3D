import React, { useEffect } from 'react'
import { AlertTriangle, CheckCircle2, Cpu, Loader2, RefreshCw } from 'lucide-react'
import { AppLanguage } from '../../types/scene'
import { formatVramMb, VramPreFlightResult } from '../../utils/vramGuard'
import { t } from '../../utils/i18n'

interface VramWarningModalProps {
  lang: AppLanguage
  jobLabel: string
  result: VramPreFlightResult
  isChecking: boolean
  onRecheck: () => void
  onCancel: () => void
  onProceed: () => void
}

export const VramWarningModal: React.FC<VramWarningModalProps> = ({
  lang,
  jobLabel,
  result,
  isChecking,
  onRecheck,
  onCancel,
  onProceed
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  const { report, status, requiredMb, effectiveAvailableMb, reclaimableByClosingMb, suggestedAppsToClose } = result
  const isOk = status === 'ok'
  const isCritical = status === 'critical'
  const usedPercent =
    report.vramTotalMb > 0
      ? Math.min(100, Math.round((report.vramUsedMb / report.vramTotalMb) * 100))
      : 0

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 shadow-2xl p-4 space-y-3 text-xs text-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2.5">
          <div
            className={`p-2 rounded-lg border shrink-0 ${
              isOk
                ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-300'
                : isCritical
                ? 'bg-rose-950/70 border-rose-700/60 text-rose-300'
                : 'bg-amber-950/70 border-amber-700/60 text-amber-300'
            }`}
          >
            {isOk ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-sm font-semibold text-slate-100">
              {isOk
                ? t(lang, 'Ready to run!', 'Klar til å kjøre!')
                : isCritical
                ? t(lang, 'Critically low GPU VRAM', 'Kritisk lav VRAM på grafikkortet')
                : t(lang, 'Tight GPU VRAM', 'Trangt med VRAM på grafikkortet')}
            </h3>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isOk
                ? t(
                    lang,
                    `Enough VRAM is now available for "${jobLabel}".`,
                    `Det er nå nok ledig VRAM til «${jobLabel}».`
                  )
                : t(
                    lang,
                    `"${jobLabel}" needs about ${formatVramMb(requiredMb)} VRAM. Closing other GPU-heavy apps reduces the risk of out-of-memory crashes.`,
                    `«${jobLabel}» trenger rundt ${formatVramMb(requiredMb)} VRAM. Å lukke andre programmer som bruker grafikkortet reduserer risikoen for krasj.`
                  )}
            </p>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[10px]">
            <span className="flex items-center gap-1.5 font-medium text-slate-300 truncate">
              <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="truncate">{report.gpuName || 'GPU'}</span>
            </span>
            <span className="font-mono text-slate-300 shrink-0">
              {formatVramMb(report.vramUsedMb)} / {formatVramMb(report.vramTotalMb)} ({usedPercent}%)
            </span>
          </div>
          <div className="h-2 bg-slate-800 rounded overflow-hidden">
            <div
              className={`h-full transition-all ${
                isOk ? 'bg-emerald-500' : isCritical ? 'bg-rose-500' : 'bg-amber-500'
              }`}
              style={{ width: `${usedPercent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
            <span>
              {t(lang, 'Available for AI:', 'Tilgjengelig for AI:')} {formatVramMb(effectiveAvailableMb)}
            </span>
            <span>
              {t(lang, 'Needed:', 'Trenger:')} ~{formatVramMb(requiredMb)}
            </span>
          </div>
          {report.comfyUsedMb >= 100 && (
            <p className="text-[10px] text-sky-300/90 leading-snug">
              {t(
                lang,
                `ComfyUI holds ${formatVramMb(report.comfyUsedMb)} cached VRAM — this is cleared automatically before starting.`,
                `ComfyUI har ${formatVramMb(report.comfyUsedMb)} i hurtigbuffer — dette tømmes automatisk før start.`
              )}
            </p>
          )}
        </div>

        {!isOk && suggestedAppsToClose.length > 0 && (
          <div className="rounded-lg border border-amber-800/50 bg-amber-950/20 p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-amber-200">
              <span>{t(lang, 'Suggested apps to close:', 'Forslag til programmer du kan lukke:')}</span>
              <span className="font-mono text-[10px] text-amber-300">
                +{formatVramMb(reclaimableByClosingMb)}
              </span>
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1">
              {suggestedAppsToClose.map((proc) => (
                <div
                  key={`${proc.category}_${proc.name}`}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-950/70 border border-slate-800/80 text-[10px]"
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 font-medium truncate">{proc.name}</div>
                    {proc.windowTitle && proc.windowTitle !== proc.name && (
                      <div className="text-[9px] text-slate-500 truncate">{proc.windowTitle}</div>
                    )}
                  </div>
                  <span className="font-mono text-amber-300 shrink-0 tabular-nums">
                    {formatVramMb(proc.vramMb)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={isChecking}
            onClick={onRecheck}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            {t(lang, 'Re-check', 'Sjekk på nytt')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-medium transition"
            >
              {t(lang, 'Cancel', 'Avbryt')}
            </button>
            <button
              type="button"
              onClick={onProceed}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-[11px] font-semibold transition ${
                isOk
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : isCritical
                  ? 'bg-rose-600 hover:bg-rose-500'
                  : 'bg-amber-600 hover:bg-amber-500'
              }`}
            >
              {isChecking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {isOk
                ? t(lang, 'Start now', 'Start nå')
                : t(lang, 'Continue anyway', 'Kjør likevel')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
