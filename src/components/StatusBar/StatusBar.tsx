import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { AppLanguage, GpuVramReport, LocalComfyJobType } from '../../types/scene'
import { freeComfyUIMemory } from '../../utils/comfyUIClient'
import { computeObjectDimensions, subscribeSceneRegistry } from '../../utils/sceneRegistry'
import { formatVramMb } from '../../utils/vramGuard'
import { t } from '../../utils/i18n'

function formatComfyJobType(jobType: LocalComfyJobType | null, lang: AppLanguage): string {
  switch (jobType) {
    case 'comfy-2d':
      return t(lang, '2D Image (Z-Image-Turbo)', '2D-bilde (Z-Image-Turbo)')
    case 'comfy-3d':
      return t(lang, 'Image → 3D (Pixal3D / TRELLIS.2)', 'Bilde → 3D (Pixal3D / TRELLIS.2)')
    case 'comfy-refine':
      return t(lang, 'Refine (Direct3D-V3 1.1)', 'Forfin (Direct3D-V3 1.1)')
    case 'comfy-rig':
      return t(lang, 'Rigging (UniRig / MIA)', 'Rigging (UniRig / MIA)')
    case 'comfy-anim':
      return t(lang, 'Animation (HY-Motion)', 'Animasjon (HY-Motion)')
    default:
      return t(lang, 'Idle', 'Inaktiv')
  }
}

export const StatusBar: React.FC = () => {
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const nodes = useEditorStore((s) => s.nodes)
  const totalTriangles = useEditorStore((s) => s.totalTriangles)
  const mcpStatus = useEditorStore((s) => s.mcpStatus)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language
  const activeLocalGpuJob = useEditorStore((s) => s.activeLocalGpuJob)
  const lastLocalComfyJobType = useEditorStore((s) => s.lastLocalComfyJobType)
  const setLastLocalComfyJobType = useEditorStore((s) => s.setLastLocalComfyJobType)

  const [dims, setDims] = useState<[number, number, number]>([0, 0, 0])
  const [vramUsedGb, setVramUsedGb] = useState<number | null>(null)
  const [vramTotalGb, setVramTotalGb] = useState<number | null>(null)
  const [vramReport, setVramReport] = useState<GpuVramReport | null>(null)
  const [loadingVramReport, setLoadingVramReport] = useState(false)
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [clearingVram, setClearingVram] = useState(false)
  const popoverRef = useRef<HTMLDivElement | null>(null)

  const primaryId = selectedIds[0] ?? null
  const primaryNode = primaryId ? nodes[primaryId] : null

  useEffect(() => {
    if (!primaryId) {
      setDims([0, 0, 0])
      return
    }
    const measure = () => {
      setDims(computeObjectDimensions(primaryId))
    }
    const timer = requestAnimationFrame(measure)
    const unsubscribe = subscribeSceneRegistry(measure)
    return () => {
      cancelAnimationFrame(timer)
      unsubscribe()
    }
  }, [primaryId, nodes])

  const pollVram = useCallback(async () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return

    const api = window.promptrig3d
    let gotVram = false

    if (api?.getSystemResources) {
      try {
        const res = await api.getSystemResources()
        if (res.gpu) {
          setVramUsedGb(res.gpu.vramUsedGb)
          setVramTotalGb(res.gpu.vramTotalGb)
          gotVram = true
        }
      } catch {
        // Fallback below
      }
    }

    if (!gotVram) {
      try {
        const base = (settings.comfyuiUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '')
        const res = await fetch(`${base}/system_stats`, { signal: AbortSignal.timeout(2000) })
        if (res.ok) {
          const json = (await res.json()) as {
            devices?: Array<{ vram_total?: number; vram_free?: number }>
          }
          const dev = json.devices?.[0]
          if (dev?.vram_total) {
            const total = dev.vram_total / 1024 ** 3
            const used = (dev.vram_total - (dev.vram_free ?? dev.vram_total)) / 1024 ** 3
            setVramTotalGb(Math.round(total * 10) / 10)
            setVramUsedGb(Math.max(0, Math.round(used * 10) / 10))
          }
        }
      } catch {
        // ComfyUI offline
      }
    }
  }, [settings.comfyuiUrl])

  useEffect(() => {
    void pollVram()
    const timer = setInterval(() => {
      void pollVram()
    }, 4000)
    return () => clearInterval(timer)
  }, [pollVram])

  const fetchVramReport = useCallback(async () => {
    const api = window.promptrig3d
    if (!api?.getGpuVramReport) return
    setLoadingVramReport(true)
    try {
      const report = await api.getGpuVramReport()
      setVramReport(report)
      if (report.available && report.vramTotalMb > 0) {
        setVramTotalGb(Number((report.vramTotalMb / 1024).toFixed(1)))
        setVramUsedGb(Number((report.vramUsedMb / 1024).toFixed(1)))
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingVramReport(false)
    }
  }, [])

  useEffect(() => {
    if (!popoverOpen) return
    void fetchVramReport()
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [popoverOpen])

  const handleClearVramNow = async () => {
    if (activeLocalGpuJob || clearingVram) return
    setClearingVram(true)
    try {
      await freeComfyUIMemory(settings.comfyuiUrl)
      setLastLocalComfyJobType(null)
      await pollVram()
      await fetchVramReport()
    } finally {
      setClearingVram(false)
    }
  }

  const vramPercent =
    vramUsedGb !== null && vramTotalGb && vramTotalGb > 0
      ? Math.round((vramUsedGb / vramTotalGb) * 100)
      : null
  const isHighVram = vramPercent !== null && vramPercent > 85
  const vramText =
    vramUsedGb !== null && vramTotalGb !== null
      ? `VRAM: ${vramUsedGb.toFixed(1)} / ${vramTotalGb.toFixed(1)} GB`
      : 'VRAM: —'

  let modelStatusText = t(lang, 'Local GPU ready', 'Lokal GPU klar')
  let dotClass = 'bg-emerald-400 shadow-[0_0_5px_#34d399]'

  if (activeLocalGpuJob) {
    modelStatusText = `${t(lang, 'Working', 'Jobber')}: ${activeLocalGpuJob.label}`
    dotClass = 'bg-sky-400 animate-pulse shadow-[0_0_6px_#38bdf8]'
  } else if (lastLocalComfyJobType) {
    modelStatusText = `ComfyUI: ${formatComfyJobType(lastLocalComfyJobType, lang)}`
    dotClass = isHighVram ? 'bg-amber-400 shadow-[0_0_6px_#fbbf24]' : 'bg-amber-400'
  } else if (isHighVram) {
    dotClass = 'bg-orange-400 shadow-[0_0_6px_#fb923c]'
  }

  return (
    <footer className="h-6 bg-slate-950 border-t border-slate-800 px-3 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
      <div className="flex items-center gap-4 min-w-0">
        <div className="flex items-center gap-1.5 truncate">
          <span className="text-slate-500">{t(lang, 'Selected:', 'Valgt:')}</span>
          {primaryNode ? (
            <span className="text-slate-200 font-medium truncate">
              {primaryNode.name} (H: {Math.round(dims[1] * 100)} cm · {t(lang, 'W', 'B')}: {Math.round(dims[0] * 100)} cm · D: {Math.round(dims[2] * 100)} cm)
            </span>
          ) : (
            <span className="text-slate-500">{t(lang, 'None', 'Ingen')}</span>
          )}
        </div>

        <div className="h-3 w-px bg-slate-800 shrink-0" />

        <div className="shrink-0">
          <span className="text-slate-500">{t(lang, 'Triangles:', 'Triangler:')} </span>
          <span className="text-slate-200 font-mono">{totalTriangles.toLocaleString('en-US')} tris</span>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <div ref={popoverRef} className="relative">
          <button
            type="button"
            onClick={() => setPopoverOpen((v) => !v)}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded border transition ${
              isHighVram
                ? 'border-orange-700/60 bg-orange-950/30 text-orange-200'
                : 'border-slate-800 bg-slate-900/70 hover:border-slate-700 text-slate-300'
            }`}
            title={t(lang, 'Click for local GPU VRAM details and cleanup', 'Klikk for GPU/VRAM-detaljer og opprydding')}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
            <span className="truncate max-w-[290px]">
              {vramText} · {modelStatusText}
            </span>
          </button>

          {popoverOpen && (
            <div className="absolute right-0 bottom-full mb-1.5 w-80 z-50 bg-slate-950 border border-slate-700 rounded-lg shadow-2xl p-2.5 space-y-2 text-[11px]">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                <span className="font-semibold text-slate-200">{t(lang, 'Local GPU / VRAM Status', 'Lokal GPU / VRAM-status')}</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] text-slate-300">
                    {vramText}
                    {vramPercent !== null ? ` (${vramPercent}%)` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchVramReport()}
                    disabled={loadingVramReport}
                    title={t(lang, 'Refresh GPU app usage', 'Oppdater GPU-bruk per program')}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 disabled:opacity-40 transition"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingVramReport ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {vramPercent !== null && (
                <div className="space-y-1">
                  <div className="h-1.5 bg-slate-800 rounded overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        isHighVram ? 'bg-orange-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(2, vramPercent))}%` }}
                    />
                  </div>
                  {vramReport?.available && (
                    <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
                      <span>{t(lang, 'Free:', 'Ledig:')} {formatVramMb(vramReport.vramFreeMb)}</span>
                      {vramReport.comfyUsedMb > 0 && (
                        <span className="text-sky-300">ComfyUI: {formatVramMb(vramReport.comfyUsedMb)}</span>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-0.5">
                <div className="text-[10px] font-medium text-slate-400">
                  {t(lang, 'ComfyUI status:', 'ComfyUI-status:')}
                </div>
                <div className="text-[10px] text-slate-200 bg-slate-900/80 px-2 py-1 rounded">
                  {activeLocalGpuJob
                    ? `${t(lang, 'Running now', 'Kjører nå')}: ${activeLocalGpuJob.label}`
                    : `${t(lang, 'Last loaded', 'Sist lastet')}: ${formatComfyJobType(lastLocalComfyJobType, lang)}`}
                </div>
              </div>

              {vramReport?.available && (() => {
                const userApps = vramReport.processes.filter((p) => p.category === 'user_app').slice(0, 5)
                if (userApps.length === 0) return null
                return (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-medium text-slate-400">
                      <span>{t(lang, 'Other apps using VRAM:', 'Andre programmer som bruker VRAM:')}</span>
                      <span className="font-mono text-[9px] text-amber-300">
                        {formatVramMb(vramReport.externalAppsUsedMb)}
                      </span>
                    </div>
                    <div className="rounded bg-slate-900/70 border border-slate-800/80 p-1.5 space-y-1 max-h-28 overflow-y-auto">
                      {userApps.map((app) => (
                        <div key={`${app.category}_${app.name}`} className="flex items-center justify-between gap-2 text-[10px]">
                          <span className="truncate text-slate-200">{app.name}</span>
                          <span className="font-mono text-[9px] text-slate-400 shrink-0 tabular-nums">
                            {formatVramMb(app.vramMb)}
                          </span>
                        </div>
                      ))}
                    </div>
                    {vramReport.externalAppsUsedMb >= 400 && (
                      <div className="flex items-start gap-1.5 rounded bg-amber-950/35 border border-amber-800/60 px-2 py-1 text-[9px] text-amber-200 leading-snug">
                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5 text-amber-400" />
                        <span>
                          {t(
                            lang,
                            `Close ${userApps.slice(0, 2).map((a) => a.name).join(', ')} if you hit out-of-memory errors.`,
                            `Lukk ${userApps.slice(0, 2).map((a) => a.name).join(', ')} hvis du får VRAM-feil/krasj.`
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )
              })()}

              <button
                type="button"
                disabled={Boolean(activeLocalGpuJob) || clearingVram}
                onClick={() => void handleClearVramNow()}
                className="w-full py-1.5 px-2.5 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-700/60 text-[10px] font-medium disabled:opacity-40 transition"
              >
                {clearingVram
                  ? t(lang, 'Clearing VRAM...', 'Tømmer VRAM...')
                  : t(lang, 'Clear VRAM now', 'Tøm VRAM nå')}
              </button>
            </div>
          )}
        </div>

        <button
          onClick={() => setSettingsModalOpen(true)}
          className="flex items-center gap-1.5 hover:text-slate-200 transition"
          title={t(lang, 'Open Local Studio Settings & MCP Server', 'Åpne innstillinger og MCP-server')}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              mcpStatus.running ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-slate-600'
            }`}
          />
          <span>
            {mcpStatus.running
              ? `MCP: ${t(lang, 'Active', 'Aktiv')} (${mcpStatus.host}:${mcpStatus.port})`
              : `MCP: ${t(lang, 'Off', 'Av')}`}
          </span>
        </button>
      </div>
    </footer>
  )
}
