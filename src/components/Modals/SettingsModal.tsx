import React, { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import {
  Local3DEngineStatus,
  Local3DInstallProgress,
  Local3DPackDefinition,
  Local3DPackId,
  Local3DStorageInfo
} from '../../types/scene'
import { refreshAvailableModelsAndEngines } from '../../utils/modelDiscovery'

export const SettingsModal: React.FC = () => {
  const open = useEditorStore((s) => s.settingsModalOpen)
  const setOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const settings = useEditorStore((s) => s.settings)
  const updateSettings = useEditorStore((s) => s.updateSettings)
  const localEngineHealth = useEditorStore((s) => s.localEngineHealth)

  const [packs, setPacks] = useState<Local3DPackDefinition[]>([])
  const [status, setStatus] = useState<Local3DEngineStatus | null>(null)
  const [storage, setStorage] = useState<Local3DStorageInfo | null>(null)
  const [progressMap, setProgressMap] = useState<Partial<Record<Local3DPackId, Local3DInstallProgress>>>({})
  const [logs, setLogs] = useState<string[]>([])
  const [showLogs, setShowLogs] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const api = window.promptrig3d ?? window.forge3d

  const refreshLocal3D = useCallback(async () => {
    if (!api) return
    try {
      const [p, s, st] = await Promise.all([
        api.getLocal3DPacks(),
        api.getLocal3DEngineStatus(settings.comfyuiUrl),
        api.getLocal3DStorageInfo()
      ])
      setPacks(p)
      setStatus(s)
      setStorage(st)
      if (api.getLocal3DEngineLogs) {
        const logRes = await api.getLocal3DEngineLogs()
        setLogs(logRes.logs ?? [])
      }
    } catch {
      // Ignore if unavailable in browser preview
    }
  }, [api, settings.comfyuiUrl])

  useEffect(() => {
    if (!open) return
    void refreshLocal3D()
    if (!api?.onLocal3DProgress) return
    const off = api.onLocal3DProgress((prog) => {
      setProgressMap((prev) => ({ ...prev, [prog.packId]: prog }))
      if (prog.done || prog.error) {
        void refreshLocal3D()
      }
    })
    return () => off()
  }, [open, api, refreshLocal3D])

  if (!open) return null

  const handleInstallPack = async (packId: Local3DPackId) => {
    if (!api) return
    setFeedback(null)
    setBusyAction(`install:${packId}`)
    try {
      const res = await api.installLocal3DPack(packId)
      if (!res.success) {
        setFeedback(`Install failed: ${res.error || 'Unknown error'}`)
      }
      await refreshLocal3D()
    } finally {
      setBusyAction(null)
    }
  }

  const handleUninstallPack = async (packId: Local3DPackId) => {
    if (!api) return
    setFeedback(null)
    setBusyAction(`remove:${packId}`)
    try {
      const res = await api.uninstallLocal3DPack(packId)
      if (res.success) {
        setFeedback(`Removed ${packId} (freed ${res.freedGb.toFixed(2)} GB).`)
      } else {
        setFeedback(`Remove failed: ${res.error || 'Unknown error'}`)
      }
      await refreshLocal3D()
    } finally {
      setBusyAction(null)
    }
  }

  const handleStartStop = async () => {
    if (!api) return
    setFeedback(null)
    setBusyAction('engine')
    try {
      if (status?.running) {
        await api.stopLocal3DEngine()
      } else {
        const res = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
        if (!res.success) {
          setFeedback(res.error || 'Could not start ComfyUI.')
        }
      }
      await refreshLocal3D()
      await refreshAvailableModelsAndEngines()
    } finally {
      setBusyAction(null)
    }
  }

  const handleChooseFolder = async () => {
    if (!api) return
    const res = await api.chooseLocal3DFolder()
    if (!res.canceled) {
      await refreshLocal3D()
    }
  }

  const installedIds = new Set((status?.installedPacks ?? []).map((p) => p.id))

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Local GPU Studio Settings</h2>
              <p className="text-[10px] text-slate-400">
                100% local pipeline (ComfyUI) · Optimized for 12 GB VRAM (RTX 4070 / 4070 Ti)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {feedback && (
            <div className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-2 text-[11px] text-sky-200">
              {feedback}
            </div>
          )}

          {/* Engine Status & Controls */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    status?.running || localEngineHealth.comfyui === 'online'
                      ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                      : 'bg-slate-600'
                  }`}
                />
                <span className="text-xs font-semibold text-slate-100">
                  ComfyUI Local Engine:{' '}
                  {status?.running || localEngineHealth.comfyui === 'online' ? 'Running' : 'Stopped'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshLocal3D()}
                  className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Refresh status"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'engine' || !api}
                  onClick={() => void handleStartStop()}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 disabled:opacity-40 ${
                    status?.running
                      ? 'bg-rose-950/80 hover:bg-rose-900 border border-rose-700/70 text-rose-200'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {busyAction === 'engine' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : status?.running ? (
                    <Square className="w-3 h-3" />
                  ) : (
                    <Play className="w-3 h-3" />
                  )}
                  {status?.running ? 'Stop' : 'Start ComfyUI'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">ComfyUI URL</span>
                <input
                  type="text"
                  value={settings.comfyuiUrl}
                  onChange={(e) => updateSettings({ comfyuiUrl: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Optional Effigy URL (Rig/Anim)</span>
                <input
                  type="text"
                  value={settings.effigyUrl}
                  onChange={(e) => updateSettings({ effigyUrl: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
                />
              </label>
            </div>
          </section>

          {/* Hi3D v1.0 Defaults */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <h3 className="text-xs font-semibold text-slate-100">Hi3D v1.0 Refiner Defaults</h3>
            <p className="text-[10px] text-slate-400">
              Hi3D v1.0 (Sparc3D) refines your coarse Trellis 2 mesh using the matching 2D image.
              1536³ is disabled because it requires 24 GB+ VRAM.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Default Resolution</span>
                <select
                  value={settings.hi3dResolution}
                  onChange={(e) =>
                    updateSettings({ hi3dResolution: e.target.value as '512' | '1024' })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
                >
                  <option value="1024">1024³ · 2-pass (Best quality)</option>
                  <option value="512">512³ · 1-pass (Fast & safest)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400">Weight Precision</span>
                <select
                  value={settings.hi3dWeightDtype}
                  onChange={(e) =>
                    updateSettings({ hi3dWeightDtype: e.target.value as 'fp16' | 'fp8' })
                  }
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
                >
                  <option value="fp8">fp8 (~2 GB/transformer · Best for 1024³ on 12 GB)</option>
                  <option value="fp16">fp16 (~3.7 GB/transformer · Best for 512³)</option>
                </select>
              </label>
            </div>
          </section>

          {/* Storage Location */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                Local Model Storage
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                {storage?.path ?? 'Default userData/local-3d-engine'}
                {storage ? ` · ${storage.usedGb.toFixed(1)} GB used` : ''}
                {storage?.diskFreeGb !== null && storage?.diskFreeGb !== undefined
                  ? ` · ${storage.diskFreeGb.toFixed(0)} GB free`
                  : ''}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void api?.openLocal3DFolder()}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1"
              >
                <FolderOpen className="w-3 h-3" />
                Open
              </button>
              <button
                type="button"
                onClick={() => void handleChooseFolder()}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
              >
                Change
              </button>
            </div>
          </section>

          {/* Model Packs */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200">Local Model Packs (On-Demand)</h3>
              {(installedIds.size > 0 || (storage?.usedGb ?? 0) > 0) && (
                <button
                  type="button"
                  disabled={busyAction === 'remove-all'}
                  onClick={async () => {
                    if (!api) return
                    setBusyAction('remove-all')
                    setFeedback(null)
                    try {
                      const res = await api.uninstallAllLocal3D()
                      setFeedback(
                        res.success
                          ? `Removed all local engine & model files (freed ${res.freedGb.toFixed(2)} GB).`
                          : `Uninstall failed: ${res.error || 'Unknown error'}`
                      )
                      await refreshLocal3D()
                    } finally {
                      setBusyAction(null)
                    }
                  }}
                  className="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-800/70 text-[10px] font-medium flex items-center gap-1 disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3" />
                  {busyAction === 'remove-all' ? 'Removing...' : 'Uninstall All'}
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {packs.map((pack) => {
                const isInstalled = installedIds.has(pack.id)
                const prog = progressMap[pack.id]
                const isInstalling = busyAction === `install:${pack.id}` || (prog && !prog.done && !prog.error)
                return (
                  <div
                    key={pack.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-100 truncate">
                          {pack.title}
                        </span>
                        {isInstalled && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                      </div>
                      <p className="text-[10px] text-slate-400">{pack.description}</p>
                      <p className="text-[9px] text-slate-500">
                        {pack.technicalName} · ~{pack.estimatedSizeGb} GB disk · ~{pack.vramRequiredGb} GB VRAM
                      </p>
                      {isInstalling && prog && (
                        <div className="pt-1 space-y-1">
                          <div className="h-1.5 bg-slate-800 rounded overflow-hidden">
                            <div
                              className="h-full bg-sky-500 transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, prog.percent))}%` }}
                            />
                          </div>
                          <div className="text-[9px] text-sky-300">{prog.statusText}</div>
                        </div>
                      )}
                    </div>

                    <div className="shrink-0">
                      {isInstalled ? (
                        <button
                          type="button"
                          disabled={busyAction === `remove:${pack.id}`}
                          onClick={() => void handleUninstallPack(pack.id)}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950/70 text-slate-300 hover:text-rose-200 border border-slate-700 text-[10px] flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(isInstalling)}
                          onClick={() => void handleInstallPack(pack.id)}
                          className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-[10px] font-medium flex items-center gap-1"
                        >
                          {isInstalling ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          {isInstalling ? 'Installing...' : 'Install'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* MCP Server */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-slate-100">Local MCP Server</div>
              <div className="text-[10px] text-slate-400">
                Allows external tools on 127.0.0.1:{settings.mcpPort} to inspect/export the scene.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.mcpEnabled}
              onChange={(e) => updateSettings({ mcpEnabled: e.target.checked })}
              className="accent-sky-500 w-4 h-4"
            />
          </section>

          {/* Collapsible Logs */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
            <button
              type="button"
              onClick={() => setShowLogs((v) => !v)}
              className="text-[11px] font-medium text-slate-300 hover:text-slate-100"
            >
              {showLogs ? 'Hide Advanced ComfyUI Logs' : 'Show Advanced ComfyUI Logs'}
            </button>
            {showLogs && (
              <pre className="max-h-40 overflow-auto rounded bg-black/60 border border-slate-800 p-2 text-[9px] text-slate-300 font-mono whitespace-pre-wrap">
                {logs.length > 0 ? logs.slice(-80).join('\n') : 'No logs yet.'}
              </pre>
            )}
          </section>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-3.5 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
