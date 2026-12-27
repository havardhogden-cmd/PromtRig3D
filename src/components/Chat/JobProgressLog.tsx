import React, { useEffect, useRef } from 'react'
import { Loader2 } from 'lucide-react'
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
  onCancel: () => void
}

export const JobProgressLog: React.FC<JobProgressLogProps> = ({
  lang,
  isRunning,
  statusText,
  jobPercent,
  activityLog,
  onCancel
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const logBoxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (isRunning) {
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [isRunning])

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight
    }
  }, [activityLog, isRunning])

  if (!isRunning) return null

  return (
    <div ref={containerRef} className="space-y-1.5">
      <div className="flex gap-2">
        <div className="flex-1 min-w-0 rounded bg-sky-950/60 border border-sky-700/60 px-2.5 py-2 space-y-1.5">
          <div className="text-[10px] text-sky-200 flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{statusText}</span>
            <span className="ml-auto font-mono text-[9px] text-sky-300/80 shrink-0 tabular-nums">
              {Math.min(100, Math.max(0, Math.round(jobPercent)))}%
            </span>
          </div>
          <div className="h-1 bg-slate-900 rounded overflow-hidden">
            <div
              className="h-full bg-sky-400 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(4, jobPercent))}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-2.5 rounded bg-rose-950/80 hover:bg-rose-900/90 border border-rose-700/60 text-rose-200 text-[10px] shrink-0 transition"
        >
          {t(lang, 'Cancel', 'Avbryt')}
        </button>
      </div>
      {activityLog.length > 0 && (
        <div
          ref={logBoxRef}
          className="max-h-32 overflow-y-auto rounded bg-slate-950/90 border border-slate-800 px-2 py-1.5 space-y-0.5 font-mono text-[9px] text-slate-300"
        >
          {activityLog.map((entry, idx) => (
            <div
              key={`${entry.time}_${idx}`}
              className={`flex gap-1.5 ${
                idx === activityLog.length - 1 ? 'text-sky-300 font-semibold' : 'text-slate-400'
              }`}
            >
              <span className="text-slate-600 shrink-0 tabular-nums">{entry.time}</span>
              <span className="break-words min-w-0">{entry.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
