import React, { useCallback, useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  Info,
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
import { getPackLocalizedText, getRequirementBadge, t } from '../../utils/i18n'
import { LanguageToggle } from '../Toolbar/LanguageToggle'

interface PreloadedLocal3DSettings {
  packs: Local3DPackDefinition[]
  status: Local3DEngineStatus | null
  storage: Local3DStorageInfo | null
  defaultProjectsDir: string
  logs: string[]
}

let preloadedCache: PreloadedLocal3DSettings | null = null

export async function preloadLocal3DSettings(comfyuiUrl: string): Promise<PreloadedLocal3DSettings | null> {
  const api = window.promptrig3d
  if (!api) return null
  try {
    const [p, s, st, dp, logRes] = await Promise.all([
      api.getLocal3DPacks(),
      api.getLocal3DEngineStatus(comfyuiUrl),
      api.getLocal3DStorageInfo(),
      api.getDefaultProjectsFolder ? api.getDefaultProjectsFolder().catch(() => null) : Promise.resolve(null),
      api.getLocal3DEngineLogs ? api.getLocal3DEngineLogs().catch(() => null) : Promise.resolve(null)
    ])
    preloadedCache = {
      packs: p,
      status: s,
      storage: st,
      defaultProjectsDir: dp?.path ?? '',
      logs: logRes?.logs ?? []
    }
    return preloadedCache
  } catch {
    return null
  }
}

export const SettingsModal: React.FC = () => {
  const open = useEditorStore((s) => s.settingsModalOpen)
  const setOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const settings = useEditorStore((s) => s.settings)
  const updateSettings = useEditorStore((s) => s.updateSettings)
  const localEngineHealth = useEditorStore((s) => s.localEngineHealth)
  const mcpStatus = useEditorStore((s) => s.mcpStatus)
  const lang = settings.language

  const [packs, setPacks] = useState<Local3DPackDefinition[]>(() => preloadedCache?.packs ?? [])
  const [status, setStatus] = useState<Local3DEngineStatus | null>(() => preloadedCache?.status ?? null)
  const [storage, setStorage] = useState<Local3DStorageInfo | null>(() => preloadedCache?.storage ?? null)
  const [defaultProjectsDir, setDefaultProjectsDir] = useState<string>(() => preloadedCache?.defaultProjectsDir ?? '')
  const [progressMap, setProgressMap] = useState<Partial<Record<Local3DPackId, Local3DInstallProgress>>>({})
  const [selectedOptional, setSelectedOptional] = useState<Set<Local3DPackId>>(
    () => new Set<Local3DPackId>(['img2d-zimage', 'img2d-birefnet', 'rig-mia'])
  )
  const [logs, setLogs] = useState<string[]>(() => preloadedCache?.logs ?? [])
  const [showLogs, setShowLogs] = useState(false)
  const [logsCopied, setLogsCopied] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [isLoadingInitial, setIsLoadingInitial] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const api = window.promptrig3d

  const refreshLocal3D = useCallback(async () => {
    if (!api) return
    const next = await preloadLocal3DSettings(settings.comfyuiUrl)
    if (!next) return
    setPacks(next.packs)
    setStatus(next.status)
    setStorage(next.storage)
    setDefaultProjectsDir(next.defaultProjectsDir)
    setLogs(next.logs)
  }, [api, settings.comfyuiUrl])

  useEffect(() => {
    if (!open) return
    let active = true
    if (preloadedCache && packs.length === 0) {
      setPacks(preloadedCache.packs)
      setStatus(preloadedCache.status)
      setStorage(preloadedCache.storage)
      setDefaultProjectsDir(preloadedCache.defaultProjectsDir)
      setLogs(preloadedCache.logs)
    }
    const needsSpinner = packs.length === 0 && !preloadedCache
    if (needsSpinner) setIsLoadingInitial(true)
    void refreshLocal3D().finally(() => {
      if (active) setIsLoadingInitial(false)
    })
    if (!api?.onLocal3DProgress) {
      return () => {
        active = false
      }
    }
    const off = api.onLocal3DProgress((prog) => {
      setProgressMap((prev) => ({ ...prev, [prog.packId]: prog }))
      if (prog.done || prog.error) {
        void refreshLocal3D()
      }
    })
    return () => {
      active = false
      off()
    }
  }, [open, api, refreshLocal3D, packs.length])

  if (!open) return null

  const installedIds = new Set((status?.installedPacks ?? []).map((p) => p.id))
  const coreReady = installedIds.has('comfyui-core')
  const requiredPacks = packs.filter((p) => p.requirement === 'required')
  const optionalPacks = packs
    .filter((p) => p.requirement === 'recommended' || p.requirement === 'optional')
    .sort((a, b) => {
      if (a.requirement === 'recommended' && b.requirement !== 'recommended') return -1
      if (b.requirement === 'recommended' && a.requirement !== 'recommended') return 1
      return 0
    })
  const comingSoonPacks = packs.filter((p) => p.requirement === 'coming_soon')

  const isPackChecked = (pack: Local3DPackDefinition): boolean => {
    if (installedIds.has(pack.id)) return true
    if (pack.requirement === 'required') return true
    return selectedOptional.has(pack.id)
  }

  const toggleOptionalPack = (packId: Local3DPackId) => {
    setSelectedOptional((prev) => {
      const next = new Set(prev)
      if (next.has(packId)) {
        next.delete(packId)
      } else {
        next.add(packId)
      }
      return next
    })
  }

  // Order: comfyui-core first, then required models, then selected optional packs
  const packsToInstall = packs
    .filter((p) => p.installable && !installedIds.has(p.id) && isPackChecked(p))
    .sort((a, b) => {
      if (a.id === 'comfyui-core') return -1
      if (b.id === 'comfyui-core') return 1
      if (a.requirement === 'required' && b.requirement !== 'required') return -1
      if (b.requirement === 'required' && a.requirement !== 'required') return 1
      return 0
    })

  const totalSelectedDownloadGb = packsToInstall.reduce((sum, p) => sum + p.estimatedSizeGb, 0)
  const totalSelectedInstalledAndPendingGb = packs
    .filter((p) => p.installable && isPackChecked(p))
    .reduce((sum, p) => sum + (storage?.packSizesGb?.[p.id] ?? p.estimatedSizeGb), 0)
  const hasEnoughDiskSpace =
    storage?.diskFreeGb === null ||
    storage?.diskFreeGb === undefined ||
    storage.diskFreeGb >= totalSelectedDownloadGb + 2

  const handleInstallPack = async (packId: Local3DPackId) => {
    if (!api) return
    setFeedback(null)
    setBusyAction(`install:${packId}`)
    try {
      const res = await api.installLocal3DPack(packId)
      if (!res.success) {
        setFeedback(`${t(lang, 'Install failed', 'Installasjon feilet')}: ${res.error || 'Unknown error'}`)
      }
      await refreshLocal3D()
    } finally {
      setBusyAction(null)
    }
  }

  const handleInstallSelected = async () => {
    if (!api || packsToInstall.length === 0) return
    setFeedback(null)
    setBusyAction('install-selected')
    try {
      for (const pack of packsToInstall) {
        setFeedback(
          t(
            lang,
            `Installing ${getPackLocalizedText(lang, pack.id).title}...`,
            `Installerer ${getPackLocalizedText(lang, pack.id).title}...`
          )
        )
        const res = await api.installLocal3DPack(pack.id)
        if (!res.success) {
          setFeedback(
            `${t(lang, 'Install failed for', 'Installasjon feilet for')} ${
              getPackLocalizedText(lang, pack.id).title
            }: ${res.error || 'Unknown error'}`
          )
          await refreshLocal3D()
          return
        }
        await refreshLocal3D()
      }
      setFeedback(
        t(
          lang,
          'All selected packs are installed and ready!',
          'Alle valgte pakker er installert og klare!'
        )
      )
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
        setFeedback(
          t(
            lang,
            `Removed ${packId} (freed ${res.freedGb.toFixed(2)} GB).`,
            `Fjernet ${packId} (frigjorde ${res.freedGb.toFixed(2)} GB).`
          )
        )
      } else {
        setFeedback(`${t(lang, 'Remove failed', 'Fjerning feilet')}: ${res.error || 'Unknown error'}`)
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
          setFeedback(res.error || t(lang, 'Could not start ComfyUI.', 'Kunne ikke starte ComfyUI.'))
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

  const isBatchBusy = busyAction === 'install-selected'

  const renderPackCard = (pack: Local3DPackDefinition) => {
    const isInstalled = installedIds.has(pack.id)
    const prog = progressMap[pack.id]
    const isInstalling =
      busyAction === `install:${pack.id}` ||
      (prog && !prog.done && !prog.error)
    const localized = getPackLocalizedText(lang, pack.id)
    const badge = getRequirementBadge(lang, pack.requirement)
    const missingCore = pack.requiresCore && !coreReady && pack.installable && !isInstalled
    const actualGb = storage?.packSizesGb?.[pack.id]
    const checked = isPackChecked(pack)
    const checkboxDisabled =
      isInstalled || !pack.installable || pack.requirement === 'required' || isBatchBusy

    return (
      <div
        key={pack.id}
        className={`rounded-lg border p-2.5 flex items-start justify-between gap-2.5 transition ${
          pack.requirement === 'coming_soon'
            ? 'border-slate-800/80 bg-slate-950/35 opacity-75'
            : checked && !isInstalled
            ? 'border-sky-700/70 bg-sky-950/20'
            : 'border-slate-800 bg-slate-950/70'
        }`}
      >
        <div className="pt-0.5 shrink-0">
          <input
            type="checkbox"
            checked={checked}
            disabled={checkboxDisabled}
            onChange={() => toggleOptionalPack(pack.id)}
            className="w-4 h-4 accent-sky-500 rounded cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            title={
              pack.requirement === 'required'
                ? t(lang, 'Required pack', 'Påkrevd pakke')
                : isInstalled
                ? t(lang, 'Already installed', 'Allerede installert')
                : !pack.installable
                ? t(lang, 'Coming soon', 'Kommer snart')
                : t(lang, 'Include in download', 'Ta med i nedlasting')
            }
          />
        </div>

        <div className="min-w-0 space-y-1 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border ${badge.className}`}>
              {badge.label}
            </span>
            <span className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
              {localized.stepLabel}
            </span>
            <span className="text-[11px] font-semibold text-slate-100">{localized.title}</span>
            {isInstalled && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
          </div>
          <p className="text-[10px] text-slate-300 leading-relaxed">{localized.description}</p>
          <p className="text-[9px] text-slate-500">
            {pack.technicalName} ·{' '}
            <span className="text-slate-300 font-medium">
              ~{actualGb ? `${actualGb.toFixed(2)}` : pack.estimatedSizeGb} GB
            </span>{' '}
            {t(lang, 'disk', 'lagring')}
            {pack.vramRequiredGb > 0 ? ` · ~${pack.vramRequiredGb} GB VRAM` : ''}
          </p>
          {localized.statusNote && (
            <p className="text-[9px] text-amber-300/90 flex items-center gap-1">
              <Clock className="w-2.5 h-2.5 shrink-0" />
              {localized.statusNote}
            </p>
          )}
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

        <div className="shrink-0 pt-0.5 flex flex-col gap-1">
          {isInstalled ? (
            <button
              type="button"
              disabled={busyAction === `remove:${pack.id}` || isBatchBusy}
              onClick={() => void handleUninstallPack(pack.id)}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950/70 text-slate-300 hover:text-rose-200 border border-slate-700 text-[10px] flex items-center gap-1 disabled:opacity-45"
            >
              <Trash2 className="w-3 h-3" />
              {t(lang, 'Remove', 'Fjern')}
            </button>
          ) : !pack.installable ? (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 border border-slate-800 text-slate-500 text-[10px] font-medium">
              <Clock className="w-3 h-3" />
              {t(lang, 'Soon', 'Snart')}
            </span>
          ) : isInstalling ? (
            <button
              type="button"
              onClick={() => void api?.cancelLocal3DInstall(pack.id)}
              className="px-2.5 py-1 rounded bg-rose-950/80 hover:bg-rose-900 text-rose-200 border border-rose-700/70 text-[10px] font-medium flex items-center gap-1 transition"
            >
              <Square className="w-3 h-3" />
              {t(lang, 'Cancel', 'Avbryt')}
            </button>
          ) : (
            <button
              type="button"
              disabled={isBatchBusy || missingCore}
              onClick={() => void handleInstallPack(pack.id)}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-sky-600 disabled:opacity-40 text-slate-100 border border-slate-700 hover:border-sky-500 text-[10px] font-medium flex items-center gap-1 transition"
              title={
                missingCore
                  ? t(lang, 'Install ComfyUI Base first (or use Install Selected below)', 'Installer ComfyUI Base først (eller bruk Installer valgte nedenfor)')
                  : t(lang, 'Install this pack only', 'Installer bare denne pakken')
              }
            >
              <Download className="w-3 h-3" />
              {t(lang, 'Install', 'Installer')}
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[92vh] bg-slate-900 border border-slate-700 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between shrink-0 gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {t(lang, 'Local GPU Studio Settings', 'Innstillinger – Lokal GPU-studio')}
              </h2>
              <p className="text-[10px] text-slate-400">
                {t(
                  lang,
                  '100% local pipeline (ComfyUI) · Optimized for 12 GB VRAM (RTX 4070 / 4070 Ti)',
                  '100 % lokal pipeline (ComfyUI) · Optimalisert for 12 GB VRAM (RTX 4070 / 4070 Ti)'
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-100"
              title={t(lang, 'Close', 'Lukk')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {isLoadingInitial ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-300">
              <Loader2 className="w-7 h-7 animate-spin text-sky-400" />
              <div className="text-xs font-medium">
                {t(lang, 'Loading settings & model packs...', 'Laster innstillinger og modellpakker...')}
              </div>
            </div>
          ) : (
            <>
          {feedback && (
            <div className="rounded-lg border border-sky-700/60 bg-sky-950/40 px-3 py-2 text-[11px] text-sky-200">
              {feedback}
            </div>
          )}

          {/* Setup guide summary */}
          <section className="rounded-lg border border-sky-900/60 bg-sky-950/25 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-200">
              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              {t(lang, 'Quick Setup Guide', 'Rask installasjonsguide')}
            </div>
            <p className="text-[10px] text-slate-300 leading-relaxed">
              {t(
                lang,
                'Check the optional packs you want below, verify total disk space, and click "Install Selected". Required packs (ComfyUI + Pixal3D) are always included for Image → 3D.',
                'Huk av de valgfrie pakkene du vil ha nedenfor, sjekk samlet diskplass, og klikk «Installer valgte». Påkrevde pakker (ComfyUI + Pixal3D) er alltid med for Bilde → 3D.'
              )}
            </p>
          </section>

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
                  {t(lang, 'ComfyUI Local Engine', 'ComfyUI lokal motor')}:{' '}
                  {status?.running || localEngineHealth.comfyui === 'online'
                    ? t(lang, 'Running', 'Kjører')
                    : t(lang, 'Stopped', 'Stoppet')}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshLocal3D()}
                  className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title={t(lang, 'Refresh status', 'Oppdater status')}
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
                  {status?.running ? t(lang, 'Stop', 'Stopp') : t(lang, 'Start ComfyUI', 'Start ComfyUI')}
                </button>
              </div>
            </div>

            <div>
              <label className="space-y-1 block">
                <span className="text-[10px] text-slate-400">ComfyUI URL</span>
                <input
                  type="text"
                  value={settings.comfyuiUrl}
                  onChange={(e) => updateSettings({ comfyuiUrl: e.target.value })}
                  className="w-full rounded bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-100"
                />
              </label>
            </div>
          </section>

          {/* Storage Location */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5 flex-wrap">
                <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                {t(lang, 'Engine & Model Storage Folder', 'Lagringsmappe for motor og modeller')}
                {storage?.isPortableDir && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-700/60 text-emerald-300">
                    {t(lang, 'Portable (App Folder)', 'Portabel (App-mappe)')}
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-300 truncate" title={storage?.path}>
                {storage?.path ?? 'local-3d-engine'}
              </div>
              <div className="text-[9px] text-slate-500">
                {storage ? `${storage.usedGb.toFixed(1)} GB ${t(lang, 'used', 'brukt')}` : ''}
                {storage?.diskFreeGb !== null && storage?.diskFreeGb !== undefined
                  ? ` · ${storage.diskFreeGb.toFixed(0)} GB ${t(lang, 'free', 'ledig')}`
                  : ''}
                {' · '}
                {t(
                  lang,
                  'Choose any fast SSD folder before downloading (~13–25 GB).',
                  'Velg gjerne en rask SSD-mappe før nedlasting (~13–25 GB).'
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void api?.openLocal3DFolder()}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1"
              >
                <FolderOpen className="w-3 h-3" />
                {t(lang, 'Open', 'Åpne')}
              </button>
              <button
                type="button"
                onClick={() => void handleChooseFolder()}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
              >
                {t(lang, 'Change', 'Endre')}
              </button>
            </div>
          </section>

          {/* Default Projects Folder */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                {t(lang, 'Default Projects Folder', 'Standard prosjektmappe')}
              </div>
              <div className="text-[10px] text-slate-300 truncate" title={defaultProjectsDir}>
                {defaultProjectsDir || t(lang, 'Documents/PromptRig3D Projects', 'Dokumenter/PromptRig3D Projects')}
              </div>
              <div className="text-[9px] text-slate-500">
                {t(
                  lang,
                  'New project creation always opens here instead of the last export folder.',
                  'Nye prosjekter åpner alltid her i stedet for siste eksportmappe.'
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (defaultProjectsDir) void api?.openProjectFolder(defaultProjectsDir)
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] flex items-center gap-1"
              >
                <FolderOpen className="w-3 h-3" />
                {t(lang, 'Open', 'Åpne')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!api?.chooseDefaultProjectsFolder) return
                  const res = await api.chooseDefaultProjectsFolder()
                  if (!res.canceled && res.path) {
                    setDefaultProjectsDir(res.path)
                  }
                }}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px]"
              >
                {t(lang, 'Change', 'Endre')}
              </button>
            </div>
          </section>

          {/* Model Packs */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200">
                {t(lang, 'Local AI Model Packs', 'Lokale AI-modellpakker')}
              </h3>
              {(installedIds.size > 0 || (storage?.usedGb ?? 0) > 0) && (
                <button
                  type="button"
                  disabled={busyAction === 'remove-all' || isBatchBusy}
                  onClick={async () => {
                    if (!api) return
                    const ok = window.confirm(
                      t(
                        lang,
                        'Delete all downloaded ComfyUI engine and model files from disk?',
                        'Slette alle nedlastede ComfyUI- og modellfiler fra disken?'
                      )
                    )
                    if (!ok) return
                    setBusyAction('remove-all')
                    setFeedback(null)
                    try {
                      const res = await api.uninstallAllLocal3D()
                      setFeedback(
                        res.success
                          ? t(
                              lang,
                              `Removed all local engine & model files (freed ${res.freedGb.toFixed(2)} GB).`,
                              `Fjernet alle motor- og modellfiler (frigjorde ${res.freedGb.toFixed(2)} GB).`
                            )
                          : `${t(lang, 'Uninstall failed', 'Avinstallering feilet')}: ${res.error || 'Unknown error'}`
                      )
                      await refreshLocal3D()
                    } finally {
                      setBusyAction(null)
                    }
                  }}
                  className="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-900 text-rose-200 border border-rose-800/70 text-[10px] font-medium flex items-center gap-1 disabled:opacity-40"
                >
                  <Trash2 className="w-3 h-3" />
                  {busyAction === 'remove-all'
                    ? t(lang, 'Removing...', 'Fjerner...')
                    : t(lang, 'Uninstall All', 'Avinstaller alt')}
                </button>
              )}
              {api?.uninstallApp && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    const ok = window.confirm(
                      t(
                        lang,
                        'Close PromptRig3D and run the Windows uninstaller?\n\nTip: click "Uninstall All" first if you also want to delete downloaded AI model packs.',
                        'Lukke PromptRig3D og starte Windows-avinstallasjonen?\n\nTips: klikk «Avinstaller alt» først hvis du også vil slette nedlastede AI-modellpakker.'
                      )
                    )
                    if (!ok) return
                    const res = await api.uninstallApp!()
                    if (!res.success && res.error) {
                      setFeedback(res.error)
                    }
                  }}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-200 border border-slate-700 hover:border-rose-800/70 text-[10px] font-medium flex items-center gap-1 disabled:opacity-40"
                  title={t(lang, 'Uninstall PromptRig3D from Windows', 'Avinstaller PromptRig3D fra Windows')}
                >
                  <Trash2 className="w-3 h-3" />
                  {t(lang, 'Uninstall App', 'Avinstaller app')}
                </button>
              )}
            </div>

            {/* Live Selected Total + Batch Install Bar */}
            <div className="rounded-lg border border-sky-700/60 bg-slate-950/90 p-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-[11px] font-semibold text-slate-100">
                  {packsToInstall.length > 0
                    ? t(
                        lang,
                        `To download: ${packsToInstall.length} pack${packsToInstall.length > 1 ? 's' : ''} · ~${totalSelectedDownloadGb.toFixed(1)} GB`,
                        `Å laste ned: ${packsToInstall.length} pakke${packsToInstall.length > 1 ? 'r' : ''} · ~${totalSelectedDownloadGb.toFixed(1)} GB`
                      )
                    : t(
                        lang,
                        'All selected packs are installed!',
                        'Alle valgte pakker er allerede installert!'
                      )}
                </div>
                <div className={`text-[9px] ${hasEnoughDiskSpace ? 'text-slate-400' : 'text-rose-300'}`}>
                  {t(
                    lang,
                    `Total selected footprint: ~${totalSelectedInstalledAndPendingGb.toFixed(1)} GB`,
                    `Total plass for valgte pakker: ~${totalSelectedInstalledAndPendingGb.toFixed(1)} GB`
                  )}
                  {storage?.diskFreeGb !== null && storage?.diskFreeGb !== undefined
                    ? ` · ${storage.diskFreeGb.toFixed(0)} GB ${t(lang, 'free', 'ledig')}`
                    : ''}
                  {!hasEnoughDiskSpace
                    ? ` · ${t(lang, 'Low disk space!', 'For lite ledig diskplass!')}`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                disabled={packsToInstall.length === 0 || isBatchBusy || !hasEnoughDiskSpace}
                onClick={() => void handleInstallSelected()}
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow transition shrink-0"
              >
                {isBatchBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                {isBatchBusy
                  ? t(lang, 'Installing selected...', 'Installerer valgte...')
                  : packsToInstall.length > 0
                  ? t(
                      lang,
                      `Install Selected (${totalSelectedDownloadGb.toFixed(1)} GB)`,
                      `Installer valgte (${totalSelectedDownloadGb.toFixed(1)} GB)`
                    )
                  : t(lang, 'Nothing to install', 'Alt er installert')}
              </button>
            </div>

            {/* Required */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-300">
                {t(lang, 'Required (Core Image → 3D)', 'Påkrevd (Kjerne for Bilde → 3D)')}
              </div>
              {requiredPacks.map(renderPackCard)}
            </div>

            {/* Recommended & Optional */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                {t(lang, 'Recommended & Optional (Check what you want)', 'Anbefalt og valgfritt (Huk av det du vil ha)')}
              </div>
              {optionalPacks.map(renderPackCard)}
            </div>

            {/* Coming Soon */}
            {comingSoonPacks.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-300/90">
                  {t(
                    lang,
                    'Coming Soon (Untested / Pending Nodes)',
                    'Kommer snart (Ikke testet / Venter på nodes)'
                  )}
                </div>
                {comingSoonPacks.map(renderPackCard)}
              </div>
            )}
          </section>
            </>
          )}

          {/* MCP Server */}
          <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <span>{t(lang, 'Local MCP Server', 'Lokal MCP-server')}</span>
                <span
                  className={`text-[9px] font-medium px-1.5 py-0.5 rounded border ${
                    mcpStatus.running
                      ? 'bg-emerald-950/70 border-emerald-700/70 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {mcpStatus.running ? t(lang, 'Running', 'Kjører') : t(lang, 'Off', 'Av')}
                </span>
              </div>
              <div className="text-[10px] text-slate-400">
                {t(
                  lang,
                  `Off by default. When enabled, allows local tools on 127.0.0.1:${settings.mcpPort} to inspect/export the scene.`,
                  `Av som standard. Når på, lar lokale verktøy på 127.0.0.1:${settings.mcpPort} lese/eksportere scenen.`
                )}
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
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowLogs((v) => !v)}
                className="text-[11px] font-medium text-slate-300 hover:text-slate-100"
              >
                {showLogs
                  ? t(lang, 'Hide Advanced ComfyUI Logs', 'Skjul avanserte ComfyUI-logger')
                  : t(lang, 'Show Advanced ComfyUI Logs', 'Vis avanserte ComfyUI-logger')}
              </button>
              {showLogs && logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const clean = logs
                      .slice(-200)
                      .join('\n')
                      .replace(/\x1b\[[0-9;]*m/g, '')
                    void navigator.clipboard.writeText(clean).then(() => {
                      setLogsCopied(true)
                      setTimeout(() => setLogsCopied(false), 2000)
                    })
                  }}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-medium text-slate-200 flex items-center gap-1 transition"
                >
                  {logsCopied ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span>{t(lang, 'Copied!', 'Kopiert!')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>{t(lang, 'Copy Logs', 'Kopier logg')}</span>
                    </>
                  )}
                </button>
              )}
            </div>
            {showLogs && (
              <pre className="max-h-56 overflow-auto rounded bg-black/60 border border-slate-800 p-2 text-[10px] text-slate-300 font-mono whitespace-pre-wrap select-text cursor-text">
                {logs.length > 0
                  ? logs
                      .slice(-200)
                      .join('\n')
                      .replace(/\x1b\[[0-9;]*m/g, '')
                  : t(lang, 'No logs yet.', 'Ingen logger ennå.')}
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
            {t(lang, 'Done', 'Ferdig')}
          </button>
        </div>
      </div>
    </div>
  )
}
