import React, { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, Clock, Loader2 } from 'lucide-react'
import { AppLanguage } from '../../types/scene'
import { t } from '../../utils/i18n'

export interface ActivityLogEntry {
  time: string
  text: string
}

interface JobProgressLogProps {
  lang: AppLanguage
  isRunning: boolean
  statusText: string
  jobPercent: number
  activityLog: ActivityLogEntry[]
  errorText?: string | null
  onCancel: () => void
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return mins > 0 ? `${mins}:${secs.toString().padStart(2, '0')}` : `${secs}s`
}

export const JobProgressLog: React.FC<JobProgressLogProps> = ({
  lang,
  isRunning,
  statusText,
  jobPercent,
  activityLog,
  errorText,
  onCancel
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const logBoxRef = useRef<HTMLDivElement | null>(null)
  const startTimeRef = useRef<number | null>(null)
  const [elapsedSec, setElapsedSec] = useState<number>(0)
  const [lastDurationSec, setLastDurationSec] = useState<number>(0)
  const [showCompletedLog, setShowCompletedLog] = useState<boolean>(false)

  useEffect(() => {
    if (isRunning) {
      startTimeRef.current = Date.now()
      setElapsedSec(0)
      setShowCompletedLog(false)
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      const timer = window.setInterval(() => {
        if (startTimeRef.current !== null) {
          setElapsedSec(Math.floor((Date.now() - startTimeRef.current) / 1000))
        }
      }, 1000)
      return () => window.clearInterval(timer)
    }
    if (startTimeRef.current !== null) {
      setLastDurationSec(Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000)))
      startTimeRef.current = null
    }
  }, [isRunning])

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight
    }
  }, [activityLog, isRunning])

  if (isRunning) {
    const pct = Math.min(100, Math.max(0, Math.round(jobPercent)))
    return (
      <div ref={containerRef} className="space-y-1.5">
        <div className="rounded-lg bg-sky-950/65 border border-sky-600/60 p-2.5 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-sky-200">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
              <span>{t(lang, 'Working...', 'Jobber...')}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex items-center gap-1 font-mono text-[9px] text-sky-300/90 tabular-nums">
                <Clock className="w-2.5 h-2.5" />
                {formatElapsed(elapsedSec)}
              </span>
              <span className="font-mono text-[9px] font-semibold text-sky-200 tabular-nums">
                {pct}%
              </span>
              <button
                type="button"
                onClick={onCancel}
                className="px-2 py-0.5 rounded bg-rose-950/85 hover:bg-rose-900 border border-rose-700/60 text-rose-200 text-[9px] font-medium transition"
              >
                {t(lang, 'Cancel', 'Avbryt')}
              </button>
            </div>
          </div>

          <p className="text-[10px] text-slate-100 leading-snug break-words">
            {statusText || t(lang, 'Processing...', 'Behandler...')}
          </p>

          <div className="h-1.5 bg-slate-900/90 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-all duration-300"
              style={{ width: `${Math.max(5, pct)}%` }}
            />
          </div>
        </div>

        {activityLog.length > 0 && (
          <div
            ref={logBoxRef}
            className="max-h-32 overflow-y-auto rounded bg-slate-950/90 border border-slate-800 px-2 py-1.5 space-y-1 font-mono text-[9px]"
          >
            {activityLog.map((entry, idx) => {
              const isLatest = idx === activityLog.length - 1
              return (
                <div
                  key={`${entry.time}_${idx}`}
                  className={`flex items-start gap-1.5 ${
                    isLatest ? 'text-sky-300 font-semibold' : 'text-slate-400'
                  }`}
                >
                  <span className={`shrink-0 ${isLatest ? 'text-sky-400' : 'text-emerald-500'}`}>
                    {isLatest ? '▸' : '✓'}
                  </span>
                  <span className="text-slate-600 shrink-0 tabular-nums">{entry.time}</span>
                  <span className="break-words min-w-0">{entry.text}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // Completed summary card — stays visible so the user clearly sees what was just done
  if (!errorText && statusText) {
    return (
      <div className="rounded-lg bg-emerald-950/40 border border-emerald-700/60 p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>{t(lang, 'Done', 'Ferdig')}</span>
          </div>
          {lastDurationSec > 0 && (
            <span className="font-mono text-[9px] text-emerald-300/75 tabular-nums">
              {formatElapsed(lastDurationSec)}
            </span>
          )}
        </div>
        <p className="text-[10px] text-emerald-100/95 leading-snug break-words">{statusText}</p>
        {activityLog.length > 0 && (
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => setShowCompletedLog((v) => !v)}
              className="inline-flex items-center gap-1 text-[9px] text-emerald-300/80 hover:text-emerald-200 transition"
            >
              {showCompletedLog ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              {t(
                lang,
                `${showCompletedLog ? 'Hide' : 'Show'} completed steps (${activityLog.length})`,
                `${showCompletedLog ? 'Skjul' : 'Vis'} utførte steg (${activityLog.length})`
              )}
            </button>
            {showCompletedLog && (
              <div className="mt-1.5 max-h-28 overflow-y-auto rounded bg-slate-950/80 border border-emerald-900/50 px-2 py-1.5 space-y-0.5 font-mono text-[9px] text-slate-300">
                {activityLog.map((entry, idx) => (
                  <div key={`${entry.time}_${idx}`} className="flex items-start gap-1.5">
                    <span className="text-emerald-500 shrink-0">✓</span>
                    <span className="text-slate-600 shrink-0 tabular-nums">{entry.time}</span>
                    <span className="break-words min-w-0">{entry.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  return null
}
