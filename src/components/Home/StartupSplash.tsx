import React, { useEffect, useState } from 'react'
import { Cpu, CheckCircle2, AlertTriangle, Boxes, Sparkles, Download } from 'lucide-react'
import { t } from '../../utils/i18n'

export type SplashPhase = 'checking' | 'starting' | 'loading_models' | 'ready' | 'error'

export interface AppUpdateStatus {
  state: 'checking' | 'available' | 'downloading' | 'downloaded' | 'none' | 'error'
  version?: string
  percent?: number
  message?: string
}

interface StartupSplashProps {
  visible: boolean
  phase: SplashPhase
  detail?: string
  updateStatus?: AppUpdateStatus | null
  lang: 'en' | 'no'
  onSkip: () => void
}

const PHASE_PERCENT: Record<SplashPhase, number> = {
  checking: 22,
  starting: 58,
  loading_models: 86,
  ready: 100,
  error: 100
}

export const StartupSplash: React.FC<StartupSplashProps> = ({
  visible,
  phase,
  detail,
  updateStatus,
  lang,
  onSkip
}) => {
  const [shouldRender, setShouldRender] = useState(visible)

  useEffect(() => {
    if (visible) {
      setShouldRender(true)
      return
    }
    const timer = setTimeout(() => setShouldRender(false), 450)
    return () => clearTimeout(timer)
  }, [visible])

  if (!shouldRender) return null

  const label = (() => {
    switch (phase) {
      case 'checking':
        return t(lang, 'Checking local GPU engine…', 'Sjekker lokal GPU-motor…')
      case 'starting':
        return t(lang, 'Starting ComfyUI on GPU…', 'Starter ComfyUI på GPU…')
      case 'loading_models':
        return t(lang, 'Loading 3D models & nodes…', 'Laster 3D-modeller og noder…')
      case 'ready':
        return t(lang, 'Studio ready!', 'Studioet er klart!')
      case 'error':
        return t(lang, 'Could not start GPU engine', 'Kunne ikke starte GPU-motor')
    }
  })()

  const progress = PHASE_PERCENT[phase]
  const steps: Array<{ id: SplashPhase; labelEn: string; labelNo: string; icon: React.ReactNode }> = [
    { id: 'checking', labelEn: 'GPU Check', labelNo: 'GPU-sjekk', icon: <Cpu className="w-3 h-3" /> },
    { id: 'starting', labelEn: 'ComfyUI', labelNo: 'ComfyUI', icon: <Sparkles className="w-3 h-3" /> },
    { id: 'loading_models', labelEn: 'Models', labelNo: 'Modeller', icon: <Boxes className="w-3 h-3" /> }
  ]

  const phaseOrder: SplashPhase[] = ['checking', 'starting', 'loading_models', 'ready']
  const currentIdx = phase === 'error' ? -1 : phaseOrder.indexOf(phase)

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-slate-950 text-slate-100 overflow-hidden transition-opacity duration-450 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      }`}
    >
      {/* Animated 3D perspective grid backdrop */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(56,189,248,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.12) 1px, transparent 1px)',
          backgroundSize: '42px 42px',
          maskImage: 'radial-gradient(ellipse at 50% 45%, black 22%, transparent 72%)',
          WebkitMaskImage: 'radial-gradient(ellipse at 50% 45%, black 22%, transparent 72%)'
        }}
      />

      {/* Ambient radial glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            phase === 'ready'
              ? 'radial-gradient(circle at 50% 42%, rgba(16,185,129,0.20) 0%, rgba(14,165,233,0.08) 32%, rgba(2,6,23,0) 66%)'
              : 'radial-gradient(circle at 50% 42%, rgba(14,165,233,0.20) 0%, rgba(99,102,241,0.10) 32%, rgba(2,6,23,0) 66%)'
        }}
      />

      <div className="relative flex flex-col items-center gap-6 w-full max-w-md px-8 py-9 rounded-3xl bg-slate-900/55 border border-slate-700/50 backdrop-blur-xl shadow-[0_25px_80px_rgba(0,0,0,0.65)]">
        <style>{`
          @keyframes prig-cube-spin {
            0%   { transform: rotateX(0deg) rotateY(0deg) rotateZ(0deg); }
            25%  { transform: rotateX(90deg) rotateY(90deg) rotateZ(45deg); }
            50%  { transform: rotateX(180deg) rotateY(180deg) rotateZ(90deg); }
            75%  { transform: rotateX(270deg) rotateY(270deg) rotateZ(45deg); }
            100% { transform: rotateX(360deg) rotateY(360deg) rotateZ(0deg); }
          }
        `}</style>

        {/* Logo with rotating 3D wireframe/glass cube behind it */}
        <div className="relative flex items-center justify-center w-44 h-44" style={{ perspective: '720px' }}>
          <div
            className={`absolute inset-4 rounded-full blur-2xl transition-all duration-700 ${
              phase === 'ready'
                ? 'bg-emerald-500/30 opacity-90'
                : phase === 'error'
                ? 'bg-amber-500/25 opacity-80'
                : 'bg-sky-500/25 opacity-75 animate-pulse'
            }`}
          />

          {/* Static upright PromptRig3D logo centered inside the tumbling cube */}
          <div
            className={`absolute z-10 w-20 h-20 rounded-2xl bg-slate-950/90 border shadow-2xl overflow-hidden flex items-center justify-center transition-colors duration-500 ${
              phase === 'ready'
                ? 'border-emerald-400/70'
                : phase === 'error'
                ? 'border-amber-400/70'
                : 'border-sky-400/50'
            }`}
          >
            <img
              src="./logo.png"
              alt="PromptRig3D"
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </div>

          {/* Amiga demoscene multi-axis tumbling 3D glass cube */}
          <div
            className="relative w-36 h-36 flex items-center justify-center"
            style={{
              transformStyle: 'preserve-3d',
              animation:
                phase === 'error'
                  ? 'prig-cube-spin 18s linear infinite'
                  : 'prig-cube-spin 9s linear infinite'
            }}
          >

            {[
              'translateZ(72px)',
              'rotateY(180deg) translateZ(72px)',
              'rotateY(90deg) translateZ(72px)',
              'rotateY(-90deg) translateZ(72px)',
              'rotateX(90deg) translateZ(72px)',
              'rotateX(-90deg) translateZ(72px)'
            ].map((transform) => (
              <div
                key={transform}
                className={`absolute inset-0 rounded-lg border transition-colors duration-500 pointer-events-none ${
                  phase === 'ready'
                    ? 'border-emerald-400/60 bg-emerald-500/[0.04] shadow-[inset_0_0_24px_rgba(52,211,153,0.16)]'
                    : phase === 'error'
                    ? 'border-amber-400/55 bg-amber-500/[0.04] shadow-[inset_0_0_24px_rgba(251,191,36,0.12)]'
                    : 'border-sky-400/55 bg-sky-500/[0.04] shadow-[inset_0_0_24px_rgba(56,189,248,0.14)]'
                }`}
                style={{ transform, backfaceVisibility: 'visible' }}
              />
            ))}
          </div>
        </div>

        {/* Title & tagline */}
        <div className="text-center space-y-1.5">
          <h1 className="text-3xl font-extrabold tracking-tight bg-gradient-to-r from-white via-sky-100 to-indigo-200 bg-clip-text text-transparent">
            PromptRig3D
          </h1>
          <p className="text-[11px] uppercase tracking-[0.22em] text-sky-400/85 font-medium">
            {t(lang, 'Local AI 3D Asset Studio', 'Lokalt AI 3D-studio')}
          </p>
        </div>

        {/* Stage pills */}
        <div className="flex items-center justify-center gap-2 w-full">
          {steps.map((s, idx) => {
            const isDone = phase === 'ready' || (currentIdx > idx)
            const isActive = currentIdx === idx
            return (
              <div
                key={s.id}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-medium transition-all duration-300 ${
                  isDone
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : isActive
                    ? 'bg-sky-500/15 border-sky-400/50 text-sky-200 shadow-[0_0_16px_rgba(56,189,248,0.25)]'
                    : 'bg-slate-950/60 border-slate-800 text-slate-500'
                }`}
              >
                {isDone ? <CheckCircle2 className="w-3 h-3" /> : s.icon}
                <span>{t(lang, s.labelEn, s.labelNo)}</span>
              </div>
            )
          })}
        </div>

        {/* Progress Bar */}
        <div className="w-full space-y-2.5">
          <div className="h-2 w-full rounded-full bg-slate-950/90 border border-slate-800/90 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${
                phase === 'ready'
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-300'
                  : phase === 'error'
                  ? 'bg-amber-400'
                  : 'bg-gradient-to-r from-sky-500 via-indigo-400 to-cyan-300'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="flex items-center justify-center gap-2 text-xs text-slate-200">
            {phase === 'ready' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : phase === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            ) : (
              <Cpu className="w-3.5 h-3.5 text-sky-400 animate-pulse shrink-0" />
            )}
            <span>{label}</span>
          </div>

          {detail && (
            <p className="text-[11px] text-slate-400 text-center leading-relaxed break-words">
              {detail}
            </p>
          )}

          {updateStatus &&
            (updateStatus.state === 'available' ||
              updateStatus.state === 'downloading' ||
              updateStatus.state === 'downloaded') && (
              <div className="mt-2 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200 flex flex-col gap-1.5">
                <div className="flex items-center justify-center gap-1.5 font-medium">
                  <Download className="w-3.5 h-3.5 text-sky-400 animate-bounce shrink-0" />
                  <span>
                    {updateStatus.state === 'downloaded'
                      ? t(
                          lang,
                          `Update ${updateStatus.version ? `v${updateStatus.version}` : ''} ready — installing & restarting automatically…`,
                          `Oppdatering ${updateStatus.version ? `v${updateStatus.version}` : ''} klar — installerer og starter på nytt automatisk…`
                        )
                      : updateStatus.state === 'downloading'
                      ? t(
                          lang,
                          `Downloading new update${updateStatus.version ? ` v${updateStatus.version}` : ''}… ${updateStatus.percent ?? 0}%`,
                          `Laster ned ny oppdatering${updateStatus.version ? ` v${updateStatus.version}` : ''}… ${updateStatus.percent ?? 0} %`
                        )
                      : t(
                          lang,
                          `New update available${updateStatus.version ? ` (v${updateStatus.version})` : ''}…`,
                          `Ny oppdatering funnet${updateStatus.version ? ` (v${updateStatus.version})` : ''}…`
                        )}
                  </span>
                </div>
                {updateStatus.state === 'downloading' && (
                  <div className="h-1 w-full rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${Math.max(5, Math.min(100, updateStatus.percent ?? 0))}%` }}
                    />
                  </div>
                )}
              </div>
            )}
        </div>

        {/* Skip / Continue button (hidden while an auto-update is downloading/restarting) */}
        {!(
          updateStatus &&
          (updateStatus.state === 'available' ||
            updateStatus.state === 'downloading' ||
            updateStatus.state === 'downloaded')
        ) && (
          <button
            type="button"
            onClick={onSkip}
            className="px-4 py-1.5 rounded-lg bg-slate-950/70 hover:bg-slate-800/90 border border-slate-700/70 text-[11px] text-slate-300 hover:text-white transition"
          >
            {phase === 'error'
              ? t(lang, 'Continue to Studio', 'Fortsett til studio')
              : t(lang, 'Skip and open Studio', 'Hopp over og åpne studio')}
          </button>
        )}
      </div>
    </div>
  )
}
