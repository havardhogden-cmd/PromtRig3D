import React from 'react'
import { ArrowRight, CheckCircle2, Lightbulb } from 'lucide-react'

export interface StepGuideCardProps {
  step: number
  title: string
  description: string
  tips?: string[]
  statusLabel?: string
  ready?: boolean
  nextLabel?: string
  onNext?: () => void
}

export const StepGuideCard: React.FC<StepGuideCardProps> = ({
  step,
  title,
  description,
  tips,
  statusLabel,
  ready = false,
  nextLabel,
  onNext
}) => {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
              ready ? 'bg-emerald-600 text-white' : 'bg-sky-600 text-white'
            }`}
          >
            {ready ? <CheckCircle2 className="w-3.5 h-3.5" /> : step}
          </span>
          <span className="text-[12px] font-semibold text-slate-100 truncate">{title}</span>
        </div>
        {statusLabel && (
          <span
            className={`text-[9px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
              ready
                ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-700/60'
                : 'bg-slate-800 text-slate-400 border border-slate-700/60'
            }`}
          >
            {statusLabel}
          </span>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-slate-300">{description}</p>

      {tips && tips.length > 0 && (
        <div className="rounded bg-slate-900/80 border border-slate-800/80 px-2 py-1.5 space-y-1">
          {tips.map((tip, i) => (
            <div key={i} className="flex items-start gap-1.5 text-[10px] text-slate-400">
              <Lightbulb className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
              <span>{tip}</span>
            </div>
          ))}
        </div>
      )}

      {onNext && nextLabel && (
        <button
          type="button"
          onClick={onNext}
          className={`w-full py-1.5 px-2.5 rounded text-[11px] font-semibold flex items-center justify-center gap-1.5 transition ${
            ready
              ? 'bg-sky-600 hover:bg-sky-500 text-white shadow-sm'
              : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700'
          }`}
        >
          <span>{nextLabel}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}
