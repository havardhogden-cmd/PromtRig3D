import type {
  GpuProcessCategory,
  GpuProcessVramEntry,
  GpuVramReport,
  LocalComfyJobType
} from '../types/scene'

export interface RawGpuProcessSample {
  pid: number
  processName: string
  exePath?: string
  windowTitle?: string
  vramMb: number
}

export const JOB_MIN_VRAM_MB: Record<LocalComfyJobType, number> = {
  'comfy-2d': 5500,
  'comfy-3d': 8000,
  'comfy-refine': 7500,
  'comfy-rig': 6000,
  'comfy-anim': 9500
}

const SYSTEM_PROCESS_NAMES = new Set([
  'dwm',
  'csrss',
  'explorer',
  'shellhost',
  'shellexperiencehost',
  'startmenuexperiencehost',
  'searchhost',
  'textinputhost',
  'lockapp',
  'runtimebroker',
  'system',
  'winlogon',
  'applicationframehost',
  'widgetboard',
  'phoneexperiencehost',
  'crossdeviceresume',
  'sihost',
  'ctfmon',
  'audiodg',
  'fontdrvhost',
  'taskmgr',
  'msedgewebview2',
  'searchapp',
  'systemsettings',
  'nvidia share'
])

const FRIENDLY_APP_NAMES: Record<string, string> = {
  blender: 'Blender',
  unrealeditor: 'Unreal Engine',
  unity: 'Unity Editor',
  godot: 'Godot',
  'substance 3d painter': 'Substance 3D Painter',
  'adobe substance 3d painter': 'Substance 3D Painter',
  photoshop: 'Adobe Photoshop',
  maya: 'Autodesk Maya',
  '3dsmax': '3ds Max',
  zbrush: 'ZBrush',
  chrome: 'Google Chrome',
  msedge: 'Microsoft Edge',
  firefox: 'Firefox',
  brave: 'Brave',
  opera: 'Opera',
  vivaldi: 'Vivaldi',
  discord: 'Discord',
  obs64: 'OBS Studio',
  'nvidia overlay': 'NVIDIA Overlay',
  steamwebhelper: 'Steam',
  steam: 'Steam',
  ollama: 'Ollama',
  ollama_llama_server: 'Ollama',
  'lm studio': 'LM Studio',
  'protonvpn.client': 'Proton VPN',
  antigravity: 'Antigravity'
}

export interface ComfyClassifyOptions {
  pids?: number[]
  rootDir?: string
}

export function classifyGpuProcess(
  sample: RawGpuProcessSample,
  selfPids: Set<number>,
  comfyOpts?: ComfyClassifyOptions
): { category: GpuProcessCategory; friendlyName: string } {
  const procName = (sample.processName || '').trim()
  const procLower = procName.toLowerCase().replace(/\.exe$/i, '')
  const exePath = sample.exePath || ''
  const normExe = exePath.replace(/\//g, '\\').toLowerCase()
  const normRoot = (comfyOpts?.rootDir || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
  const comfyPidSet = comfyOpts?.pids ? new Set(comfyOpts.pids) : null

  if (
    (comfyPidSet && comfyPidSet.has(sample.pid)) ||
    (/^pythonw?$/i.test(procLower) &&
      ((normRoot.length > 0 && normExe.startsWith(normRoot + '\\')) ||
        /local-3d-engine|comfy-env|comfyui|python_embeded\\python/i.test(normExe)))
  ) {
    return { category: 'comfyui', friendlyName: 'ComfyUI' }
  }

  if (
    selfPids.has(sample.pid) ||
    (/^(electron|promptrig3d)$/i.test(procLower) &&
      /3dgameartist|promptrig3d/i.test(exePath))
  ) {
    return { category: 'self', friendlyName: 'PromptRig3D' }
  }

  if (SYSTEM_PROCESS_NAMES.has(procLower)) {
    return { category: 'system', friendlyName: procName || 'Windows System' }
  }

  const mapped = FRIENDLY_APP_NAMES[procLower]
  if (mapped) {
    return { category: 'user_app', friendlyName: mapped }
  }

  const title = (sample.windowTitle || '').trim()
  const friendlyName = title && title.length <= 42 ? title : procName || `PID ${sample.pid}`
  return { category: 'user_app', friendlyName }
}

export function buildGpuVramReport(
  gpu: { name: string; totalMb: number; usedMb: number; freeMb: number } | null,
  samples: RawGpuProcessSample[],
  selfPids: number[] = [],
  comfyOpts?: ComfyClassifyOptions
): GpuVramReport {
  if (!gpu || !Number.isFinite(gpu.totalMb) || gpu.totalMb <= 0) {
    return {
      available: false,
      gpuName: null,
      vramTotalMb: 0,
      vramUsedMb: 0,
      vramFreeMb: 0,
      externalAppsUsedMb: 0,
      comfyUsedMb: 0,
      selfUsedMb: 0,
      processes: []
    }
  }

  const selfPidSet = new Set(selfPids)
  const grouped = new Map<string, GpuProcessVramEntry>()

  for (const sample of samples) {
    if (!Number.isFinite(sample.vramMb) || sample.vramMb <= 0) continue
    const { category, friendlyName } = classifyGpuProcess(sample, selfPidSet, comfyOpts)
    const key = `${category}:${friendlyName.toLowerCase()}`
    const existing = grouped.get(key)
    if (existing) {
      existing.vramMb = Number((existing.vramMb + sample.vramMb).toFixed(1))
      if (!existing.pids.includes(sample.pid)) {
        existing.pids.push(sample.pid)
      }
      if (!existing.windowTitle && sample.windowTitle?.trim()) {
        existing.windowTitle = sample.windowTitle.trim()
      }
    } else {
      grouped.set(key, {
        name: friendlyName,
        processName: sample.processName,
        pids: [sample.pid],
        vramMb: Number(sample.vramMb.toFixed(1)),
        category,
        ...(sample.windowTitle?.trim() ? { windowTitle: sample.windowTitle.trim() } : {})
      })
    }
  }

  const processes = [...grouped.values()].sort((a, b) => b.vramMb - a.vramMb)
  const round1 = (v: number) => Number(v.toFixed(1))

  const comfyUsedMb = round1(
    processes
      .filter((p) => p.category === 'comfyui')
      .reduce((sum, p) => sum + p.vramMb, 0)
  )
  const rawExternalAppsUsedMb = processes
    .filter((p) => p.category === 'user_app')
    .reduce((sum, p) => sum + p.vramMb, 0)
  // On dual-GPU systems Windows Get-Counter includes iGPU dedicated memory; clamp to discrete GPU headroom
  const externalAppsUsedMb = round1(
    Math.min(rawExternalAppsUsedMb, Math.max(0, gpu.usedMb - comfyUsedMb))
  )
  const selfUsedMb = round1(
    processes
      .filter((p) => p.category === 'self')
      .reduce((sum, p) => sum + p.vramMb, 0)
  )

  return {
    available: true,
    gpuName: gpu.name,
    vramTotalMb: Math.round(gpu.totalMb),
    vramUsedMb: Math.round(gpu.usedMb),
    vramFreeMb: Math.max(0, Math.round(gpu.freeMb)),
    externalAppsUsedMb,
    comfyUsedMb,
    selfUsedMb,
    processes
  }
}

export interface VramPreFlightResult {
  status: 'ok' | 'tight' | 'critical'
  requiredMb: number
  effectiveAvailableMb: number
  externalAppsUsedMb: number
  reclaimableByClosingMb: number
  suggestedAppsToClose: GpuProcessVramEntry[]
  report: GpuVramReport
}

export function evaluateVramPreFlight(
  report: GpuVramReport,
  jobType: LocalComfyJobType
): VramPreFlightResult {
  const requiredMb = JOB_MIN_VRAM_MB[jobType]
  if (!report.available || report.vramTotalMb <= 0) {
    return {
      status: 'ok',
      requiredMb,
      effectiveAvailableMb: 0,
      externalAppsUsedMb: 0,
      reclaimableByClosingMb: 0,
      suggestedAppsToClose: [],
      report
    }
  }

  const effectiveAvailableMb = Math.min(
    report.vramTotalMb,
    Math.max(0, Math.round(report.vramFreeMb + report.comfyUsedMb))
  )
  const suggestedAppsToClose = report.processes
    .filter((p) => p.category === 'user_app' && p.vramMb >= 50)
    .slice(0, 6)
  const reclaimableByClosingMb = Math.round(
    suggestedAppsToClose.reduce((sum, p) => sum + p.vramMb, 0)
  )

  let status: 'ok' | 'tight' | 'critical' = 'ok'
  if (
    effectiveAvailableMb < requiredMb * 0.78 ||
    (effectiveAvailableMb < requiredMb && report.externalAppsUsedMb >= 300)
  ) {
    status = 'critical'
  } else if (
    effectiveAvailableMb < requiredMb ||
    (report.externalAppsUsedMb >= 1024 &&
      report.vramTotalMb <= 16384 &&
      effectiveAvailableMb < requiredMb * 1.25) ||
    ((report.vramUsedMb - report.comfyUsedMb) / report.vramTotalMb >= 0.45 &&
      suggestedAppsToClose.length > 0 &&
      effectiveAvailableMb < requiredMb * 1.35)
  ) {
    status = 'tight'
  }

  return {
    status,
    requiredMb,
    effectiveAvailableMb,
    externalAppsUsedMb: report.externalAppsUsedMb,
    reclaimableByClosingMb,
    suggestedAppsToClose,
    report
  }
}

export function formatVramMb(mb: number): string {
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(1)} GB`
  }
  return `${Math.round(mb)} MB`
}
