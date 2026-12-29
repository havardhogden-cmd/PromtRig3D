import { app, BrowserWindow, dialog, shell } from 'electron'
import { ChildProcess, exec, spawn } from 'child_process'
import fsSync from 'fs'
import fs from 'fs/promises'
import path from 'path'
import { promisify } from 'util'

const execAsync = promisify(exec)

export type Local3DPackId =
  | 'comfyui-core'
  | 'img2d-zimage'
  | 'img2d-birefnet'
  | 'mesh-trellis2'
  | 'mesh-pixal3d'
  | 'refiner-direct3dv3'
  | 'rig-mia'
  | 'anim-hymotion'

export interface Local3DPackFileSpec {
  url: string
  relativePath: string
  approxMb: number
}

export type Local3DPackRequirement = 'required' | 'recommended' | 'optional' | 'coming_soon'

export interface Local3DPackDefinition {
  id: Local3DPackId
  title: string
  description: string
  technicalName: string
  estimatedSizeGb: number
  vramRequiredGb: number
  requiresCore: boolean
  requirement: Local3DPackRequirement
  installable: boolean
  stepLabel: string
  ownedPaths: string[]
  downloadFiles?: Local3DPackFileSpec[]
  customNodeRepo?: string
  customNodeDir?: string
  postInstallNote?: string
  category: 'core' | 'img2d' | 'mesh' | 'refiner' | 'rig' | 'anim'
}

export interface InstalledLocal3DPack {
  id: Local3DPackId
  installedAt: number
  sizeBytes: number
  ownedPaths: string[]
}

export interface Local3DStorageInfo {
  path: string
  usedGb: number
  diskFreeGb: number | null
  isCustom: boolean
  isPortableDir?: boolean
  packSizesGb: Partial<Record<Local3DPackId, number>>
}

export interface Local3DEngineStatus {
  installed: boolean
  coreMissingFiles?: boolean
  running: boolean
  managedRunning: boolean
  externalRunning: boolean
  url: string
  installedPacks: InstalledLocal3DPack[]
  error?: string
}

export interface Local3DInstallProgress {
  packId: Local3DPackId
  percent: number
  statusText: string
  downloadedMb: number
  totalMb: number
  done?: boolean
  error?: string
}

export const LOCAL_3D_PACKS: Local3DPackDefinition[] = [
  {
    id: 'comfyui-core',
    title: 'Local 3D Engine (ComfyUI Base)',
    description: 'The background GPU engine that runs all local AI models (starts and stops automatically with the app).',
    technicalName: 'ComfyUI 0.42+ · CUDA 12.8 / Python 3.12',
    estimatedSizeGb: 5.5,
    vramRequiredGb: 0,
    requiresCore: false,
    requirement: 'required',
    installable: true,
    stepLabel: 'Engine',
    ownedPaths: ['ComfyUI', 'python_embeded', 'run_nvidia_gpu.bat', 'core-manifest.json'],
    category: 'core'
  },
  {
    id: 'mesh-pixal3d',
    title: 'Pixal3D – Pixel-Aligned 3D + PBR (Primary)',
    description:
      'Best default image-to-3D model: explicit pixel-to-3D projection for crisp eyes, beard, face, and clothing with full 2K/4K PBR textures. Includes shared TRELLIS.2 VAEs (zero custom nodes!).',
    technicalName: 'Pixal3D INT8 + DINOv3-L NAF + Shared VAEs · Comfy-Org',
    estimatedSizeGb: 8.2,
    vramRequiredGb: 9.0,
    requiresCore: true,
    requirement: 'required',
    installable: true,
    stepLabel: 'Step 2',
    ownedPaths: [
      'ComfyUI/models/diffusion_models/pixal3d_int8_convrot.safetensors',
      'ComfyUI/models/clip_vision/dino_v3_L_naf_fp32.safetensors',
      'ComfyUI/models/vae/trellis_2_shape_vae_bf16.safetensors',
      'ComfyUI/models/vae/trellis_2_texture_vae_bf16.safetensors'
    ],
    downloadFiles: [
      {
        url: 'https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/diffusion_models/pixal3d_int8_convrot.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/pixal3d_int8_convrot.safetensors',
        approxMb: 5326
      },
      {
        url: 'https://huggingface.co/Comfy-Org/Pixal3D/resolve/main/clip_vision/dino_v3_L_naf_fp32.safetensors',
        relativePath: 'ComfyUI/models/clip_vision/dino_v3_L_naf_fp32.safetensors',
        approxMb: 1159
      },
      {
        url: 'https://huggingface.co/Comfy-Org/TRELLIS.2/resolve/main/vae/trellis_2_shape_vae_bf16.safetensors',
        relativePath: 'ComfyUI/models/vae/trellis_2_shape_vae_bf16.safetensors',
        approxMb: 1045
      },
      {
        url: 'https://huggingface.co/Comfy-Org/TRELLIS.2/resolve/main/vae/trellis_2_texture_vae_bf16.safetensors',
        relativePath: 'ComfyUI/models/vae/trellis_2_texture_vae_bf16.safetensors',
        approxMb: 905
      }
    ],
    category: 'mesh'
  },
  {
    id: 'img2d-zimage',
    title: '2D Concept Generator (Z-Image-Turbo)',
    description:
      'Recommended. Generates and edits 2D concept images locally from English text prompts. Skip if you import your own artwork or renders.',
    technicalName: 'Z-Image-Turbo (INT8 + Qwen3-4B FP8) · ComfyUI',
    estimatedSizeGb: 11.3,
    vramRequiredGb: 8.0,
    requiresCore: true,
    requirement: 'recommended',
    installable: true,
    stepLabel: 'Step 1',
    ownedPaths: [
      'ComfyUI/models/diffusion_models/z_image_turbo_int8_convrot.safetensors',
      'ComfyUI/models/text_encoders/qwen_3_4b_fp8_mixed.safetensors',
      'ComfyUI/models/vae/ae.safetensors'
    ],
    downloadFiles: [
      {
        url: 'https://huggingface.co/Comfy-Org/Z-Image-Turbo/resolve/main/split_files/diffusion_models/z_image_turbo_int8_convrot.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/z_image_turbo_int8_convrot.safetensors',
        approxMb: 5914
      },
      {
        url: 'https://huggingface.co/Comfy-Org/Z-Image-Turbo/resolve/main/split_files/text_encoders/qwen_3_4b_fp8_mixed.safetensors',
        relativePath: 'ComfyUI/models/text_encoders/qwen_3_4b_fp8_mixed.safetensors',
        approxMb: 5371
      },
      {
        url: 'https://huggingface.co/Comfy-Org/Z-Image-Turbo/resolve/main/split_files/vae/ae.safetensors',
        relativePath: 'ComfyUI/models/vae/ae.safetensors',
        approxMb: 320
      }
    ],
    category: 'img2d'
  },
  {
    id: 'img2d-birefnet',
    title: 'AI Background Removal (BiRefNet)',
    description:
      'Cleanly cuts out characters, shadows, and gaps between legs without eating shiny armor or gray skin.',
    technicalName: 'BiRefNet (Native ComfyUI nodes) · ~0.44 GB',
    estimatedSizeGb: 0.44,
    vramRequiredGb: 2.0,
    requiresCore: true,
    requirement: 'recommended',
    installable: true,
    stepLabel: 'Step 1 & 2',
    ownedPaths: ['ComfyUI/models/background_removal/birefnet.safetensors'],
    downloadFiles: [
      {
        url: 'https://huggingface.co/Comfy-Org/BiRefNet/resolve/main/background_removal/birefnet.safetensors',
        relativePath: 'ComfyUI/models/background_removal/birefnet.safetensors',
        approxMb: 444
      }
    ],
    category: 'img2d'
  },
  {
    id: 'refiner-direct3dv3',
    title: 'Direct3D-V3 1.1 Geometry Refiner (INT8)',
    description:
      'Sharpens faces, buckles, hair, straps, and weapon edges on top of TRELLIS.2 using native ComfyUI nodes (zero custom nodes needed). Optimized INT8 weights for 12 GB VRAM.',
    technicalName: 'Direct3D-V3 1.1 INT8 (512 + 1024 + DINOv3 ViT-H) · Comfy-Org',
    estimatedSizeGb: 4.5,
    vramRequiredGb: 9.0,
    requiresCore: true,
    requirement: 'optional',
    installable: true,
    stepLabel: 'Step 2',
    ownedPaths: [
      'ComfyUI/models/diffusion_models/direct3d_v3_1.1_512_int8_convrot.safetensors',
      'ComfyUI/models/diffusion_models/direct3d_v3_1.1_1024_int8_convrot.safetensors',
      'ComfyUI/models/clip_vision/dino_v3_vit_h_bf16.safetensors'
    ],
    downloadFiles: [
      {
        url: 'https://huggingface.co/Comfy-Org/Direct3D-v3/resolve/main/diffusion_models/direct3d_v3_1.1_512_int8_convrot.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/direct3d_v3_1.1_512_int8_convrot.safetensors',
        approxMb: 1509
      },
      {
        url: 'https://huggingface.co/Comfy-Org/Direct3D-v3/resolve/main/diffusion_models/direct3d_v3_1.1_1024_int8_convrot.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/direct3d_v3_1.1_1024_int8_convrot.safetensors',
        approxMb: 1509
      },
      {
        url: 'https://huggingface.co/Comfy-Org/Direct3D-v3/resolve/main/clip_vision/dino_v3_vit_h_bf16.safetensors',
        relativePath: 'ComfyUI/models/clip_vision/dino_v3_vit_h_bf16.safetensors',
        approxMb: 1603
      }
    ],
    category: 'refiner'
  },
  {
    id: 'rig-mia',
    title: 'Auto-Rigging (UniRig + MIA)',
    description:
      'Automatically adds a game-ready skeleton & skin weights to characters and creatures (MIA for humanoids, UniRig for creatures). Installs ComfyUI-UniRig custom node.',
    technicalName: 'ComfyUI-UniRig (MIA + UniRig) · Git + Python',
    estimatedSizeGb: 2.8,
    vramRequiredGb: 6.0,
    requiresCore: true,
    requirement: 'recommended',
    installable: true,
    stepLabel: 'Step 4',
    customNodeRepo: 'https://github.com/PozzettiAndrea/ComfyUI-UniRig.git',
    customNodeDir: 'ComfyUI-UniRig',
    postInstallNote: 'Restart ComfyUI to load UniRig / MIA nodes.',
    ownedPaths: ['ComfyUI/custom_nodes/ComfyUI-UniRig'],
    category: 'rig'
  },
  {
    id: 'anim-hymotion',
    title: 'Text → Animation (HY-Motion 1.0 Lite)',
    description:
      'Generates walk, idle, and combat animations from simple English text with Mixamo/UniRig retargeting. Installs ComfyUI-HyMotion custom node + Lite model weights (CLIP-L + Qwen3-8B FP8).',
    technicalName: 'ComfyUI-HyMotion (HY-Motion 1.0 Lite + CLIP-L + Qwen3-8B FP8)',
    estimatedSizeGb: 10.6,
    vramRequiredGb: 8.0,
    requiresCore: true,
    requirement: 'coming_soon',
    installable: false,
    stepLabel: 'Step 5',
    customNodeRepo: 'https://github.com/Aero-Ex/ComfyUI-HyMotion.git',
    customNodeDir: 'ComfyUI-HyMotion',
    postInstallNote: 'Restart ComfyUI to load HY-Motion nodes & weights.',
    ownedPaths: [
      'ComfyUI/custom_nodes/ComfyUI-HyMotion',
      'ComfyUI/models/hymotion/HY-Motion-1.0-Lite/latest.ckpt',
      'ComfyUI/models/text_encoders/clip-vit-large-patch14.safetensors',
      'ComfyUI/models/text_encoders/Qwen3-8B_fp8.safetensors'
    ],
    downloadFiles: [
      {
        url: 'https://huggingface.co/SumitMathur8956/Hy-Motion1.0/resolve/main/hymotion/HY-Motion-1.0-Lite/latest.ckpt',
        relativePath: 'ComfyUI/models/hymotion/HY-Motion-1.0-Lite/latest.ckpt',
        approxMb: 1850
      },
      {
        url: 'https://huggingface.co/SumitMathur8956/Hy-Motion1.0/resolve/main/text_encoders/clip-vit-large-patch14.safetensors',
        relativePath: 'ComfyUI/models/text_encoders/clip-vit-large-patch14.safetensors',
        approxMb: 1710
      },
      {
        url: 'https://huggingface.co/SumitMathur8956/Hy-Motion1.0/resolve/main/text_encoders/Qwen3-8B_fp8.safetensors',
        relativePath: 'ComfyUI/models/text_encoders/Qwen3-8B_fp8.safetensors',
        approxMb: 8190
      }
    ],
    category: 'anim'
  }
]

const CONFIG_FILE_NAME = 'local-3d-config.json'
const INSTALLED_PACKS_FILE = 'installed-packs.json'
const MIN_REAL_PACK_BYTES = 10 * 1024 * 1024 // 10 MB minimum to avoid 0.00 GB false positives

let managedComfyProcess: ChildProcess | null = null
let managedComfyPort = 8188
let managedByApp = false
let intentionalComfyStop = false
let startingComfyPromise: Promise<{ success: boolean; running: boolean; external?: boolean; error?: string }> | null = null

export function getManagedComfyPid(): number | null {
  return managedComfyProcess && managedComfyProcess.exitCode === null && typeof managedComfyProcess.pid === 'number'
    ? managedComfyProcess.pid
    : null
}

function parseComfyPort(comfyuiUrl?: string): number {
  if (!comfyuiUrl) return 8188
  try {
    const u = new URL(comfyuiUrl)
    const p = Number(u.port)
    if (Number.isFinite(p) && p > 0 && p < 65536) return p
    return u.protocol === 'https:' ? 443 : 80
  } catch {
    return 8188
  }
}
let lastComfyExitError: string | null = null
const comfyLogLines: string[] = []
const MAX_COMFY_LOG_LINES = 80
const activeInstallControllers = new Map<Local3DPackId, AbortController>()
const activeInstallPromises = new Map<Local3DPackId, Promise<{ success: boolean; error?: string }>>()
let manifestWriteChain: Promise<void> = Promise.resolve()
let manifestWriteSeq = 0

function appendComfyLog(chunk: Buffer | string, prefix = ''): void {
  const text = chunk.toString('utf-8')
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (!line) continue
    comfyLogLines.push(prefix ? `${prefix}${line}` : line)
    if (comfyLogLines.length > MAX_COMFY_LOG_LINES) {
      comfyLogLines.splice(0, comfyLogLines.length - MAX_COMFY_LOG_LINES)
    }
  }
}

export function getLocal3DEngineLogs(): {
  logs: string[]
  lastExitError: string | null
} {
  return {
    logs: [...comfyLogLines],
    lastExitError: lastComfyExitError
  }
}

function getConfigFilePath(): string {
  return path.join(app.getPath('userData'), CONFIG_FILE_NAME)
}

function getPortableLocal3DDir(): string {
  if (app.isPackaged) {
    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(app.getPath('exe'))
    return path.join(exeDir, 'local-3d-engine')
  }
  return path.join(app.getAppPath(), 'local-3d-engine')
}

function isDirectoryWritable(dirPath: string): boolean {
  try {
    fsSync.mkdirSync(dirPath, { recursive: true })
    const probe = path.join(dirPath, `.write_probe_${Date.now()}`)
    fsSync.writeFileSync(probe, 'ok')
    fsSync.unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

export function getDefaultLocal3DDir(): { path: string; isPortableDir: boolean } {
  const userDataDir = path.join(app.getPath('userData'), 'local-3d-engine')
  const portableCandidate = getPortableLocal3DDir()
  const isTruePortable = !app.isPackaged || Boolean(process.env.PORTABLE_EXECUTABLE_DIR)

  // Only allow sibling local-3d-engine inside the program/app folder in dev mode or Portable .exe builds.
  // NSIS-installed apps (both Program Files and %LOCALAPPDATA%\Programs\PromptRig3D) have their install
  // directory wiped during auto-updates, so they MUST always store models in AppData\Roaming\promptrig3d.
  if (isTruePortable) {
    if (fsSync.existsSync(portableCandidate)) {
      return { path: portableCandidate, isPortableDir: true }
    }
    if (
      fsSync.existsSync(path.join(userDataDir, 'installed-packs.json')) ||
      fsSync.existsSync(path.join(userDataDir, 'ComfyUI'))
    ) {
      return { path: userDataDir, isPortableDir: false }
    }
    const appBaseDir = path.dirname(portableCandidate)
    if (isDirectoryWritable(appBaseDir)) {
      return { path: portableCandidate, isPortableDir: true }
    }
    return { path: userDataDir, isPortableDir: false }
  }

  // Packaged NSIS install: if an older build previously placed local-3d-engine inside the install dir
  // (e.g. %LOCALAPPDATA%\Programs\PromptRig3D\local-3d-engine) and AppData doesn't have one yet,
  // migrate it automatically into userDataDir so future updates never wipe it.
  if (fsSync.existsSync(portableCandidate) && !fsSync.existsSync(userDataDir)) {
    try {
      fsSync.mkdirSync(path.dirname(userDataDir), { recursive: true })
      fsSync.renameSync(portableCandidate, userDataDir)
    } catch {
      // Fall through to userDataDir
    }
  }

  return { path: userDataDir, isPortableDir: false }
}

export async function getConfiguredLocal3DDir(): Promise<{
  path: string
  isCustom: boolean
  isPortableDir: boolean
}> {
  try {
    const raw = await fs.readFile(getConfigFilePath(), 'utf-8')
    const parsed = JSON.parse(raw) as { customStoragePath?: string }
    if (parsed.customStoragePath && parsed.customStoragePath.trim()) {
      return { path: path.resolve(parsed.customStoragePath.trim()), isCustom: true, isPortableDir: false }
    }
  } catch {
    // Use default
  }
  const def = getDefaultLocal3DDir()
  return { path: def.path, isCustom: false, isPortableDir: def.isPortableDir }
}

async function setConfiguredLocal3DDir(customPath: string): Promise<void> {
  await fs.writeFile(
    getConfigFilePath(),
    JSON.stringify({ customStoragePath: path.resolve(customPath) }, null, 2),
    'utf-8'
  )
}

function assertInsideRoot(rootDir: string, targetPath: string): string {
  const resolvedRoot = path.resolve(rootDir)
  const resolvedTarget = path.resolve(rootDir, targetPath)
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(resolvedRoot + path.sep)
  ) {
    throw new Error(`Invalid file path outside 3D storage folder: ${targetPath}`)
  }
  return resolvedTarget
}

async function getPathSizeBytes(targetPath: string): Promise<number> {
  let total = 0
  try {
    const stat = await fs.lstat(targetPath)
    if (stat.isFile()) return stat.size
    if (!stat.isDirectory()) return 0
    const entries = await fs.readdir(targetPath, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(targetPath, entry.name)
      if (entry.isDirectory()) {
        total += await getPathSizeBytes(full)
      } else if (entry.isFile()) {
        const s = await fs.stat(full).catch(() => null)
        if (s) total += s.size
      }
    }
  } catch {
    return 0
  }
  return total
}

async function readInstalledPacksManifest(
  rootDir: string
): Promise<Record<string, InstalledLocal3DPack>> {
  try {
    const raw = await fs.readFile(path.join(rootDir, INSTALLED_PACKS_FILE), 'utf-8')
    const parsed = JSON.parse(raw) as { packs?: Record<string, InstalledLocal3DPack> }
    return parsed.packs ?? {}
  } catch {
    return {}
  }
}

async function writeInstalledPacksManifest(
  rootDir: string,
  packs: Record<string, InstalledLocal3DPack>
): Promise<void> {
  const op = async () => {
    await fs.mkdir(rootDir, { recursive: true })
    const tempPath = path.join(rootDir, `${INSTALLED_PACKS_FILE}.${process.pid}.${++manifestWriteSeq}.part`)
    const finalPath = path.join(rootDir, INSTALLED_PACKS_FILE)
    try {
      await fs.writeFile(tempPath, JSON.stringify({ packs }, null, 2), 'utf-8')
      await fs.rename(tempPath, finalPath)
    } catch (err) {
      await fs.rm(tempPath, { force: true }).catch(() => {})
      throw err
    }
  }
  const next = manifestWriteChain.then(op, op)
  manifestWriteChain = next.catch(() => {})
  return next
}

async function updateInstalledPacksManifest(
  rootDir: string,
  updater: (manifest: Record<string, InstalledLocal3DPack>) => void
): Promise<Record<string, InstalledLocal3DPack>> {
  let result: Record<string, InstalledLocal3DPack> = {}
  const op = async () => {
    await fs.mkdir(rootDir, { recursive: true })
    const current = await readInstalledPacksManifest(rootDir)
    updater(current)
    result = current
    const tempPath = path.join(rootDir, `${INSTALLED_PACKS_FILE}.${process.pid}.${++manifestWriteSeq}.part`)
    const finalPath = path.join(rootDir, INSTALLED_PACKS_FILE)
    try {
      await fs.writeFile(tempPath, JSON.stringify({ packs: current }, null, 2), 'utf-8')
      await fs.rename(tempPath, finalPath)
    } catch (err) {
      await fs.rm(tempPath, { force: true }).catch(() => {})
      throw err
    }
  }
  const next = manifestWriteChain.then(op, op)
  manifestWriteChain = next.catch(() => {})
  await next
  return result
}

async function getDiskFreeGb(targetDir: string): Promise<number | null> {
  try {
    await fs.mkdir(targetDir, { recursive: true })
    const statFs = await fs.statfs(targetDir)
    const freeBytes = Number(statFs.bavail) * Number(statFs.bsize)
    return Math.round((freeBytes / 1024 ** 3) * 10) / 10
  } catch {
    return null
  }
}

function sendInstallProgress(
  win: BrowserWindow | null,
  progress: Local3DInstallProgress
): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('local3d:progress', progress)
  }
}

export async function getLocal3DDiskFreeGb(): Promise<number | null> {
  const { path: rootDir } = await getConfiguredLocal3DDir()
  return await getDiskFreeGb(rootDir)
}

export async function getLocal3DStorageInfo(): Promise<Local3DStorageInfo> {
  const { path: rootDir, isCustom, isPortableDir } = await getConfiguredLocal3DDir()
  await fs.mkdir(rootDir, { recursive: true })
  const usedBytes = await getPathSizeBytes(rootDir)
  const diskFreeGb = await getDiskFreeGb(rootDir)
  const manifest = await readInstalledPacksManifest(rootDir)
  const packSizesGb: Partial<Record<Local3DPackId, number>> = {}

  for (const pack of LOCAL_3D_PACKS) {
    if (manifest[pack.id]) {
      let bytes = 0
      for (const rel of pack.ownedPaths) {
        bytes += await getPathSizeBytes(assertInsideRoot(rootDir, rel))
      }
      const minBytes = pack.customNodeRepo ? 1024 : MIN_REAL_PACK_BYTES
      if (bytes >= minBytes) {
        packSizesGb[pack.id] = Math.round((bytes / 1024 ** 3) * 100) / 100
      }
    }
  }

  return {
    path: rootDir,
    usedGb: Math.round((usedBytes / 1024 ** 3) * 100) / 100,
    diskFreeGb,
    isCustom,
    isPortableDir,
    packSizesGb
  }
}

export async function openLocal3DFolder(): Promise<{ success: boolean; error?: string }> {
  try {
    const { path: rootDir } = await getConfiguredLocal3DDir()
    await fs.mkdir(rootDir, { recursive: true })
    const err = await shell.openPath(rootDir)
    return err ? { success: false, error: err } : { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export async function chooseLocal3DFolder(
  win: BrowserWindow | null
): Promise<{
  canceled: boolean
  path?: string
  usedGb?: number
  isCustom?: boolean
  isPortableDir?: boolean
}> {
  const current = await getConfiguredLocal3DDir()
  const opts: Electron.OpenDialogOptions = {
    title: 'Choose storage folder for local 3D engine & models',
    defaultPath: current.path,
    properties: ['openDirectory', 'createDirectory']
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled || res.filePaths.length === 0) {
    return { canceled: true }
  }
  const chosen = res.filePaths[0]
  await fs.mkdir(chosen, { recursive: true })
  await setConfiguredLocal3DDir(chosen)
  const info = await getLocal3DStorageInfo()
  return {
    canceled: false,
    path: info.path,
    usedGb: info.usedGb,
    isCustom: info.isCustom,
    isPortableDir: info.isPortableDir
  }
}

async function checkExternalComfyUI(comfyuiUrl: string): Promise<boolean> {
  try {
    const base = comfyuiUrl.replace(/\/+$/, '')
    const res = await fetch(`${base}/system_stats`, {
      signal: AbortSignal.timeout(2000)
    })
    return res.ok
  } catch {
    return false
  }
}

async function hasComfyCoreRuntimeOnDisk(rootDir: string): Promise<boolean> {
  const mainPy = path.join(rootDir, 'ComfyUI', 'main.py')
  const embeddedPy = path.join(rootDir, 'python_embeded', 'python.exe')
  const batFile = path.join(rootDir, 'run_nvidia_gpu.bat')
  const hasBat = await fs.access(batFile).then(() => true).catch(() => false)
  const hasMainPy = await fs.access(mainPy).then(() => true).catch(() => false)
  const hasEmbeddedPy = await fs.access(embeddedPy).then(() => true).catch(() => false)
  return hasBat || (hasMainPy && hasEmbeddedPy)
}

export async function getLocal3DEngineStatus(
  comfyuiUrl = 'http://127.0.0.1:8188'
): Promise<Local3DEngineStatus> {
  const { path: rootDir } = await getConfiguredLocal3DDir()
  const manifest = await readInstalledPacksManifest(rootDir)
  const managedRunning = Boolean(managedComfyProcess && managedComfyProcess.exitCode === null)
  const externalRunning = await checkExternalComfyUI(comfyuiUrl)

  const hasCoreRuntime = await hasComfyCoreRuntimeOnDisk(rootDir)
  const manifestHasCore = Boolean(manifest['comfyui-core'])
  const coreMissingFiles = manifestHasCore && !hasCoreRuntime

  // Only report packs as installed if they actually have >= 10 MB real files on disk
  // (and for comfyui-core, require actual ComfyUI runtime binaries/scripts).
  // Automatically prune stale 0.00 GB / placeholder entries from installed-packs.json.
  const installedPacks: InstalledLocal3DPack[] = []
  let prunedStale = false
  for (const [key, entry] of Object.entries(manifest)) {
    if (entry.id === 'comfyui-core') {
      if (hasCoreRuntime) {
        installedPacks.push(entry)
      }
      continue
    }
    let bytes = 0
    for (const rel of entry.ownedPaths) {
      bytes += await getPathSizeBytes(assertInsideRoot(rootDir, rel))
    }
    const def = LOCAL_3D_PACKS.find((p) => p.id === entry.id)
    const minBytes = def?.customNodeRepo ? 1024 : MIN_REAL_PACK_BYTES
    if (bytes >= minBytes) {
      installedPacks.push({ ...entry, sizeBytes: bytes })
    } else {
      delete manifest[key]
      prunedStale = true
    }
  }
  if (prunedStale) {
    await writeInstalledPacksManifest(rootDir, manifest).catch(() => {})
  }

  return {
    installed: hasCoreRuntime,
    coreMissingFiles,
    running: managedRunning || externalRunning,
    managedRunning,
    externalRunning,
    url: comfyuiUrl,
    installedPacks,
    error: !managedRunning && !externalRunning && lastComfyExitError ? lastComfyExitError : undefined
  }
}

/**
 * Patches comfy-env 0.4.1's isolation/metadata.py so a harmless C++ teardown crash
 * (e.g. exit -1073741819 / 0xC0000005 from bpy/torch AFTER pickle.dump already wrote
 * the complete node metadata) does not discard all 16 UniRig/MIA nodes as "0 nodes".
 */
export async function patchComfyEnvMetadataIfNeeded(rootDir: string): Promise<boolean> {
  const metaPath = path.join(
    rootDir,
    'python_embeded',
    'Lib',
    'site-packages',
    'comfy_env',
    'isolation',
    'metadata.py'
  )
  try {
    const content = await fs.readFile(metaPath, 'utf-8')
    const marker = '# PromptRig3D: recover valid metadata written before C++ teardown crash'
    if (content.includes(marker)) return false

    const target = [
      '        if result.returncode != 0:',
      '            rc = result.returncode',
      '            hex_rc = f" 0x{rc & 0xFFFFFFFF:08X}" if sys.platform == "win32" and rc < 0 else ""',
      '            stderr = result.stderr.decode("utf-8", errors="replace").strip()',
      '            print(f"[comfy-env] Metadata scan failed for {package_name} "',
      '                  f"(exit {rc}{hex_rc}, {elapsed:.1f}s):", file=sys.stderr, flush=True)',
      '            for line in stderr.splitlines()[-10:]:',
      '                print(f"[comfy-env]   {line}", file=sys.stderr, flush=True)',
      '            return {"nodes": {}, "display": {}}'
    ].join('\n')

    const replacement = [
      '        if result.returncode != 0:',
      `            ${marker}`,
      '            if os.path.exists(output_file) and os.path.getsize(output_file) > 0:',
      '                try:',
      '                    with open(output_file, "rb") as _rf:',
      '                        _recovered = pickle.load(_rf)',
      '                    if isinstance(_recovered, dict) and _recovered.get("nodes"):',
      '                        print(f"[comfy-env] Recovered {len(_recovered[\'nodes\'])} node(s) for {package_name} despite teardown exit {result.returncode}", file=sys.stderr, flush=True)',
      '                        try:',
      '                            cache_file.write_bytes(pickle.dumps({"cache_key": cache_key, "payload": _recovered}))',
      '                        except Exception:',
      '                            pass',
      '                        return _recovered',
      '                except Exception:',
      '                    pass',
      '            rc = result.returncode',
      '            hex_rc = f" 0x{rc & 0xFFFFFFFF:08X}" if sys.platform == "win32" and rc < 0 else ""',
      '            stderr = result.stderr.decode("utf-8", errors="replace").strip()',
      '            print(f"[comfy-env] Metadata scan failed for {package_name} "',
      '                  f"(exit {rc}{hex_rc}, {elapsed:.1f}s):", file=sys.stderr, flush=True)',
      '            for line in stderr.splitlines()[-10:]:',
      '                print(f"[comfy-env]   {line}", file=sys.stderr, flush=True)',
      '            return {"nodes": {}, "display": {}}'
    ].join('\n')

    const hasCrlf = content.includes('\r\n')
    const normalized = content.replace(/\r\n/g, '\n')
    if (!normalized.includes(target)) return false
    const updated = normalized.replace(target, replacement)
    await fs.writeFile(metaPath, hasCrlf ? updated.replace(/\n/g, '\r\n') : updated, 'utf-8')
    appendComfyLog('Patched comfy-env metadata.py to recover UniRig nodes after teardown crash.', '[PromptRig3D] ')
    return true
  } catch {
    return false
  }
}

/**
 * Patches ComfyUI-UniRig's nodes/mesh_io.py so UniRigLoadMesh.file_path is a
 * free-form String input instead of a static Combo list. Because comfy-env
 * caches node schemas at scan time, a Combo input freezes file_path to the
 * sample meshes present on first launch and rejects freshly uploaded GLBs.
 */
export async function patchUniRigLoadMeshIfNeeded(rootDir: string): Promise<boolean> {
  const meshIoPath = path.join(
    rootDir,
    'ComfyUI',
    'custom_nodes',
    'ComfyUI-UniRig',
    'nodes',
    'mesh_io.py'
  )
  try {
    const content = await fs.readFile(meshIoPath, 'utf-8')
    const hasCrlf = content.includes('\r\n')
    const normalized = content.replace(/\r\n/g, '\n')
    const comboPattern =
      /io\.Combo\.Input\(\s*["']file_path["']\s*,\s*options\s*=\s*mesh_files\s*,[\s\S]*?\),/
    if (!comboPattern.test(normalized)) return false

    const replacement = [
      'io.String.Input("file_path", default="",',
      '                               tooltip="Mesh file to load relative to source_folder (accepts freshly uploaded files too)."),'
    ].join('\n')

    const updated = normalized.replace(comboPattern, replacement)
    if (updated === normalized) return false
    await fs.writeFile(meshIoPath, hasCrlf ? updated.replace(/\n/g, '\r\n') : updated, 'utf-8')
    appendComfyLog(
      'Patched ComfyUI-UniRig mesh_io.py so UniRigLoadMesh accepts freshly uploaded meshes.',
      '[PromptRig3D] '
    )
    return true
  } catch {
    return false
  }
}

export async function startLocal3DEngine(opts?: {
  comfyuiUrl?: string
}): Promise<{ success: boolean; running: boolean; external?: boolean; error?: string }> {
  if (startingComfyPromise) {
    return startingComfyPromise
  }

  const run = async (): Promise<{ success: boolean; running: boolean; external?: boolean; error?: string }> => {
    const comfyuiUrl = opts?.comfyuiUrl || 'http://127.0.0.1:8188'

    if (await checkExternalComfyUI(comfyuiUrl)) {
      return { success: true, running: true, external: true }
    }

    if (managedComfyProcess && managedComfyProcess.exitCode === null) {
      return { success: true, running: true }
    }

    const { path: rootDir } = await getConfiguredLocal3DDir()
    const mainPy = path.join(rootDir, 'ComfyUI', 'main.py')
    const embeddedPy = path.join(rootDir, 'python_embeded', 'python.exe')
    const batFile = path.join(rootDir, 'run_nvidia_gpu.bat')

    const hasBat = await fs.access(batFile).then(() => true).catch(() => false)
    const hasMainPy = await fs.access(mainPy).then(() => true).catch(() => false)
    const hasEmbeddedPy = await fs.access(embeddedPy).then(() => true).catch(() => false)

    if (!hasBat && (!hasMainPy || !hasEmbeddedPy)) {
      return {
        success: false,
        running: false,
        error:
          'ComfyUI runtime files have not been downloaded yet. Use "Download" on the base pack or connect an existing ComfyUI under "Advanced".'
      }
    }

    let proc: ChildProcess | null = null
    const stopState = { stoppedIntentionally: false }

    try {
      intentionalComfyStop = false
      lastComfyExitError = null
      comfyLogLines.length = 0
      const port = parseComfyPort(comfyuiUrl)
      managedComfyPort = port
      managedByApp = true

      await patchComfyEnvMetadataIfNeeded(rootDir)
      await patchUniRigLoadMeshIfNeeded(rootDir)

      const uniRigDir = path.join(rootDir, 'ComfyUI', 'custom_nodes', 'ComfyUI-UniRig')
      const uniRigReadyMarker = path.join(uniRigDir, '.prig_unirig_env_ready')
      const hasUniRigDir = fsSync.existsSync(uniRigDir)
      const needsUniRigFirstRun = hasUniRigDir && !fsSync.existsSync(uniRigReadyMarker)
      const autoInstallEnvVal = needsUniRigFirstRun ? '1' : '0'
      if (needsUniRigFirstRun) {
        appendComfyLog('ComfyUI-UniRig first-run setup: enabling COMFY_ENV_AUTO_INSTALL=1', '[PromptRig3D] ')
      }

      if (hasEmbeddedPy && hasMainPy) {
        proc = spawn(
          embeddedPy,
          [
            '-s',
            mainPy,
            '--listen',
            '127.0.0.1',
            '--port',
            String(port),
            '--enable-cors-header',
            '*',
            '--disable-auto-launch'
          ],
          {
            cwd: rootDir,
            // Enable COMFY_ENV_AUTO_INSTALL only on first startup after installing ComfyUI-UniRig;
            // keep '0' afterwards so normal startups stay fast.
            env: { ...process.env, COMFY_ENV_AUTO_INSTALL: autoInstallEnvVal },
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
          }
        )
      } else {
        proc = spawn('cmd.exe', ['/c', batFile], {
          cwd: rootDir,
          env: { ...process.env, COMFY_ENV_AUTO_INSTALL: autoInstallEnvVal },
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        })
      }

      managedComfyProcess = proc
      const currentProc = proc
      currentProc.stdout?.on('data', (chunk: Buffer) => appendComfyLog(chunk))
      currentProc.stderr?.on('data', (chunk: Buffer) => appendComfyLog(chunk, '[stderr] '))

      currentProc.on('error', (err) => {
        const msg = `Failed to launch ComfyUI: ${err.message}`
        if (managedComfyProcess === currentProc) {
          lastComfyExitError = msg
          managedComfyProcess = null
          managedByApp = false
        }
        appendComfyLog(msg, '[error] ')
      })

      currentProc.on('exit', (code, signal) => {
        if (!stopState.stoppedIntentionally && !intentionalComfyStop) {
          const lastNonEmpty = [...comfyLogLines].reverse().find((l) => l.trim().length > 0)
          const exitDesc = `ComfyUI stopped unexpectedly (code ${code ?? 'unknown'}${signal ? `, signal ${signal}` : ''})${
            lastNonEmpty ? `: ${lastNonEmpty}` : ''
          }`
          if (managedComfyProcess === currentProc) {
            lastComfyExitError = exitDesc
          }
          appendComfyLog(exitDesc, '[exit] ')
        }
        if (managedComfyProcess === currentProc) {
          managedComfyProcess = null
          managedByApp = false
        }
      })

      // Wait up to 60s for ComfyUI's HTTP server to actually respond so the splash screen
      // stays accurate instead of declaring ready after 15s while Python is still importing.
      let ready = false
      for (let i = 0; i < 120; i++) {
        if (managedComfyProcess !== currentProc || currentProc.exitCode !== null) {
          break
        }
        if (await checkExternalComfyUI(comfyuiUrl)) {
          ready = true
          break
        }
        await new Promise((r) => setTimeout(r, 500))
      }

      if (ready) {
        if (needsUniRigFirstRun) {
          try {
            const checkRes = await fetch(`${comfyuiUrl.replace(/\/+$/, '')}/object_info/MIAAutoRig`, {
              signal: AbortSignal.timeout(5000)
            })
            if (checkRes.ok) {
              const info = (await checkRes.json()) as Record<string, unknown>
              if (info && 'MIAAutoRig' in info) {
                await fs.writeFile(uniRigReadyMarker, new Date().toISOString(), 'utf-8').catch(() => {})
              }
            }
          } catch {
            // Non-fatal; will retry auto-install check next restart if still missing
          }
        }
        return { success: true, running: true }
      }

      const running = Boolean(managedComfyProcess === currentProc && currentProc.exitCode === null)
      return {
        success: false,
        running,
        error:
          lastComfyExitError ??
          (running
            ? 'ComfyUI is still starting up (timed out after 60s). It will keep loading in the background.'
            : 'ComfyUI stopped before responding.')
      }
    } catch (err) {
      stopState.stoppedIntentionally = true
      if (managedComfyProcess === proc) {
        managedComfyProcess = null
        managedByApp = false
      }
      return {
        success: false,
        running: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }

  startingComfyPromise = run().finally(() => {
    startingComfyPromise = null
  })
  return startingComfyPromise
}

async function findListeningPythonPidsOnPort(port: number): Promise<number[]> {
  if (process.platform !== 'win32') return []
  try {
    const { stdout } = await execAsync(
      `powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique"`
    )
    const rawPids = stdout
      .split(/\r?\n/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0)
    const pythonPids: number[] = []
    for (const pid of rawPids) {
      const procOut = await execAsync(
        `powershell -NoProfile -Command "(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).Name"`
      ).catch(() => ({ stdout: '' }))
      if (procOut.stdout.trim().toLowerCase().startsWith('python')) {
        pythonPids.push(pid)
      }
    }
    return pythonPids
  } catch {
    return []
  }
}

async function waitForPortFree(port: number, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const pids = await findListeningPythonPidsOnPort(port)
    if (pids.length === 0) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

export async function stopLocal3DEngine(forceKillOrphan = false): Promise<{
  success: boolean
  stopped: boolean
  error?: string
}> {
  let stopped = false
  intentionalComfyStop = true

  try {
    const wasManagedByApp = managedByApp
    if (managedComfyProcess && managedComfyProcess.exitCode === null) {
      const pid = managedComfyProcess.pid
      if (process.platform === 'win32' && pid) {
        await execAsync(`taskkill /pid ${pid} /T /F`).catch(() => {})
      } else {
        managedComfyProcess.kill('SIGTERM')
      }
      stopped = true
    }
    managedComfyProcess = null
    managedByApp = false

    if (process.platform === 'win32' && (wasManagedByApp || forceKillOrphan)) {
      const orphanPids = await findListeningPythonPidsOnPort(managedComfyPort)
      for (const pid of orphanPids) {
        await execAsync(`taskkill /pid ${pid} /T /F`).catch(() => {})
        stopped = true
      }
      if (orphanPids.length > 0) {
        await waitForPortFree(managedComfyPort, 3000)
      }
    }

    return { success: true, stopped }
  } catch (err) {
    return {
      success: false,
      stopped,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

async function atomicWriteFileWithPart(
  targetPath: string,
  content: string | Buffer,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
  const partPath = `${targetPath}.part`
  await fs.mkdir(path.dirname(targetPath), { recursive: true })
  try {
    await fs.writeFile(partPath, content)
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    await fs.rename(partPath, targetPath)
  } catch (err) {
    await fs.rm(partPath, { force: true }).catch(() => {})
    throw err
  }
}

async function streamSingleDownload(
  url: string,
  destPath: string,
  signal: AbortSignal,
  onChunk: (downloadedBytes: number, totalBytes: number) => void
): Promise<void> {
  const partPath = `${destPath}.part`
  await fs.mkdir(path.dirname(destPath), { recursive: true })
  await fs.rm(partPath, { force: true }).catch(() => {})

  const res = await fetch(url, {
    headers: { 'User-Agent': 'PromptRig3D' },
    signal
  })
  if (!res.ok || !res.body) {
    throw new Error(`Download failed (${res.status} ${res.statusText})`)
  }

  const totalBytes = Number(res.headers.get('content-length') ?? 0)
  const writer = fsSync.createWriteStream(partPath)
  const reader = res.body.getReader()
  let downloadedBytes = 0
  let lastEmit = 0

  try {
    while (true) {
      if (signal.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        downloadedBytes += value.byteLength
        if (!writer.write(Buffer.from(value))) {
          await new Promise<void>((resolve) => writer.once('drain', resolve))
        }
        const now = Date.now()
        if (now - lastEmit > 250) {
          lastEmit = now
          onChunk(downloadedBytes, totalBytes)
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.on('finish', resolve)
      writer.on('error', reject)
      writer.end()
    })
    onChunk(downloadedBytes, totalBytes)
    if (totalBytes > 0 && downloadedBytes !== totalBytes) {
      throw new Error(`Incomplete download (${downloadedBytes} / ${totalBytes} bytes).`)
    }
    await fs.rename(partPath, destPath)
  } catch (err) {
    writer.destroy()
    await fs.rm(partPath, { force: true }).catch(() => {})
    throw err
  }
}

async function streamDownloadFile(
  url: string,
  destPath: string,
  signal: AbortSignal,
  onChunk: (downloadedBytes: number, totalBytes: number) => void
): Promise<void> {
  // Probe final URL, Content-Length, and Range support for parallel download
  let finalUrl = url
  let totalBytes = 0
  let supportsRanges = false

  try {
    const headRes = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': 'PromptRig3D' },
      redirect: 'follow',
      signal
    })
    if (headRes.ok) {
      finalUrl = headRes.url || url
      totalBytes = Number(headRes.headers.get('content-length') ?? 0)
      supportsRanges = (headRes.headers.get('accept-ranges') ?? '').toLowerCase().includes('bytes')
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
  }

  const PARALLEL_STREAMS = 8
  if (!supportsRanges || totalBytes < 16 * 1024 * 1024) {
    return await streamSingleDownload(finalUrl, destPath, signal, onChunk)
  }

  const partPath = `${destPath}.part`
  await fs.mkdir(path.dirname(destPath), { recursive: true })
  await fs.rm(partPath, { force: true }).catch(() => {})

  const fh = await fs.open(partPath, 'w+')
  const dlController = new AbortController()
  const onParentAbort = () => dlController.abort(signal.reason)
  signal.addEventListener('abort', onParentAbort, { once: true })
  let downloadedBytes = 0
  let lastEmit = 0
  let rangeUnsupported = false

  try {
    await fh.truncate(totalBytes)
    const sliceSize = Math.ceil(totalBytes / PARALLEL_STREAMS)
    const ranges: Array<{ start: number; end: number }> = []
    for (let i = 0; i < PARALLEL_STREAMS; i++) {
      const start = i * sliceSize
      if (start >= totalBytes) break
      const end = Math.min(totalBytes - 1, start + sliceSize - 1)
      ranges.push({ start, end })
    }

    const workers = ranges.map(async ({ start, end }) => {
      try {
        const res = await fetch(finalUrl, {
          headers: {
            'User-Agent': 'PromptRig3D',
            Range: `bytes=${start}-${end}`
          },
          signal: dlController.signal
        })
        if (res.status === 200) {
          rangeUnsupported = true
          dlController.abort()
          throw new Error('RANGE_NOT_SUPPORTED')
        }
        if (res.status !== 206) {
          throw new Error(`Range download failed (${res.status})`)
        }
        if (!res.body) {
          throw new Error('Missing response stream from server.')
        }
        const reader = res.body.getReader()
        let offset = start
        while (true) {
          if (dlController.signal.aborted) {
            throw new DOMException('Aborted', 'AbortError')
          }
          const { done, value } = await reader.read()
          if (done) break
          if (value) {
            const buf = Buffer.from(value)
            if (offset + buf.length > end + 1) {
              throw new Error(`Range response exceeded requested bounds (${start}-${end})`)
            }
            await fh.write(buf, 0, buf.length, offset)
            offset += buf.length
            downloadedBytes += buf.length
            const now = Date.now()
            if (now - lastEmit > 250) {
              lastEmit = now
              onChunk(downloadedBytes, totalBytes)
            }
          }
        }
        if (offset !== end + 1) {
          throw new Error(`Incomplete range slice (${start}-${end}, ended at ${offset})`)
        }
      } catch (err) {
        if (!dlController.signal.aborted) {
          dlController.abort(err)
        }
        throw err
      }
    })

    const settled = await Promise.allSettled(workers)
    const firstRejected = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (firstRejected) {
      throw firstRejected.reason
    }
    if (downloadedBytes !== totalBytes) {
      throw new Error(`Incomplete parallel download (${downloadedBytes} / ${totalBytes} bytes).`)
    }

    onChunk(downloadedBytes, totalBytes)
    await fh.close()
    await fs.rename(partPath, destPath)
  } catch (err) {
    await fh.close().catch(() => {})
    await fs.rm(partPath, { force: true }).catch(() => {})
    if (rangeUnsupported || (err instanceof Error && err.message === 'RANGE_NOT_SUPPORTED')) {
      return await streamSingleDownload(finalUrl, destPath, signal, onChunk)
    }
    throw err
  } finally {
    signal.removeEventListener('abort', onParentAbort)
  }
}

export async function installLocal3DPack(
  packId: Local3DPackId,
  win: BrowserWindow | null
): Promise<{ success: boolean; error?: string }> {
  const pack = LOCAL_3D_PACKS.find((p) => p.id === packId)
  if (!pack) {
    return { success: false, error: `Unknown pack: ${packId}` }
  }
  if (!pack.installable) {
    return {
      success: false,
      error: `${pack.title} is not available for automatic installation yet (coming soon).`
    }
  }

  if (activeInstallControllers.has(packId)) {
    return { success: false, error: `${pack.title} is already downloading.` }
  }

  const { path: rootDir } = await getConfiguredLocal3DDir()
  await fs.mkdir(rootDir, { recursive: true })
  const manifest = await readInstalledPacksManifest(rootDir)

  if (pack.requiresCore && !manifest['comfyui-core'] && !(await hasComfyCoreRuntimeOnDisk(rootDir))) {
    return {
      success: false,
      error: 'Install "Local 3D Engine (Base Pack)" first.'
    }
  }

  const controller = new AbortController()
  activeInstallControllers.set(packId, controller)

  const installTask = (async (): Promise<{ success: boolean; error?: string }> => {
  try {
    sendInstallProgress(win, {
      packId,
      percent: 10,
      statusText: `Preparing ${pack.title}...`,
      downloadedMb: 0,
      totalMb: Math.round(pack.estimatedSizeGb * 1024)
    })

    if (pack.id === 'comfyui-core') {
      sendInstallProgress(win, {
        packId,
        percent: 2,
        statusText: 'Fetching latest ComfyUI release from GitHub...',
        downloadedMb: 0,
        totalMb: Math.round(pack.estimatedSizeGb * 1024)
      })

      let assetUrl =
        'https://github.com/Comfy-Org/ComfyUI/releases/latest/download/ComfyUI_windows_portable_nvidia.7z'
      let latestTag = 'latest'
      let releaseUrl = 'https://github.com/Comfy-Org/ComfyUI/releases'

      try {
        const res = await fetch('https://api.github.com/repos/Comfy-Org/ComfyUI/releases/latest', {
          headers: { 'User-Agent': 'PromptRig3D' },
          signal: controller.signal
        })
        if (res.ok) {
          const json = (await res.json()) as {
            tag_name?: string
            html_url?: string
            assets?: Array<{ name?: string; browser_download_url?: string }>
          }
          latestTag = json.tag_name ?? latestTag
          releaseUrl = json.html_url ?? releaseUrl
          const winAsset = (json.assets ?? []).find(
            (a) =>
              a.name &&
              /ComfyUI_windows_portable_nvidia.*\.7z$/i.test(a.name) &&
              a.browser_download_url
          )
          if (winAsset?.browser_download_url) {
            assetUrl = winAsset.browser_download_url
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err
      }

      const archivePath = assertInsideRoot(rootDir, 'ComfyUI_windows_portable_nvidia.7z')
      const dlStartMs = Date.now()
      await streamDownloadFile(
        assetUrl,
        archivePath,
        controller.signal,
        (downloadedBytes, totalBytes) => {
          const dlMb = Math.round(downloadedBytes / 1024 ** 2)
          const totMb =
            totalBytes > 0
              ? Math.round(totalBytes / 1024 ** 2)
              : Math.round(pack.estimatedSizeGb * 1024)
          const pct =
            totalBytes > 0
              ? Math.min(85, Math.max(5, Math.round((downloadedBytes / totalBytes) * 85)))
              : 25
          const elapsedSec = Math.max(0.5, (Date.now() - dlStartMs) / 1000)
          const speedMb = (downloadedBytes / 1024 ** 2 / elapsedSec).toFixed(1)
          sendInstallProgress(win, {
            packId,
            percent: pct,
            statusText: `Downloading ComfyUI (${dlMb} / ${totMb} MB · ${speedMb} MB/s)...`,
            downloadedMb: dlMb,
            totalMb: totMb
          })
        }
      )

      sendInstallProgress(win, {
        packId,
        percent: 90,
        statusText: 'Extracting ComfyUI (this may take 1–2 minutes)...',
        downloadedMb: Math.round(pack.estimatedSizeGb * 1024),
        totalMb: Math.round(pack.estimatedSizeGb * 1024)
      })

      try {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(
            'tar',
            ['-xf', archivePath, '-C', rootDir, '--strip-components=1'],
            { windowsHide: true }
          )
          let stderrTail = ''
          const onAbort = () => {
            try {
              child.kill()
            } catch {
              // ignore
            }
          }
          controller.signal.addEventListener('abort', onAbort, { once: true })
          child.stderr?.on('data', (chunk) => {
            stderrTail = (stderrTail + chunk.toString('utf-8')).slice(-1200)
          })
          child.on('error', (err) => {
            controller.signal.removeEventListener('abort', onAbort)
            reject(err)
          })
          child.on('close', (code) => {
            controller.signal.removeEventListener('abort', onAbort)
            if (controller.signal.aborted) {
              reject(new DOMException('Cancelled', 'AbortError'))
            } else if (code === 0) {
              resolve()
            } else {
              reject(new Error(stderrTail.trim() || `tar exited with code ${code}`))
            }
          })
        })
      } finally {
        await fs.rm(archivePath, { force: true }).catch(() => {})
      }

      const runtimeOk = await hasComfyCoreRuntimeOnDisk(rootDir)
      if (!runtimeOk) {
        throw new Error(
          'Extraction finished, but ComfyUI/main.py or run_nvidia_gpu.bat was not found in the folder.'
        )
      }

      await atomicWriteFileWithPart(
        assertInsideRoot(rootDir, 'core-manifest.json'),
        JSON.stringify(
          {
            package: 'comfyui-core',
            latestTag,
            releaseUrl,
            configuredAt: new Date().toISOString()
          },
          null,
          2
        ),
        controller.signal
      )
    } else if (pack.customNodeRepo && pack.customNodeDir) {
      sendInstallProgress(win, {
        packId,
        percent: 8,
        statusText: `Checking Git for ${pack.customNodeDir}...`,
        downloadedMb: 0,
        totalMb: 100
      })

      try {
        await execAsync('git --version', { timeout: 10000 })
      } catch {
        throw new Error(
          'Git is required to install ComfyUI custom nodes. Please install Git for Windows (git-scm.com) and restart PromptRig3D.'
        )
      }

      const customNodesRoot = assertInsideRoot(rootDir, 'ComfyUI/custom_nodes')
      await fs.mkdir(customNodesRoot, { recursive: true })
      const targetDir = assertInsideRoot(rootDir, `ComfyUI/custom_nodes/${pack.customNodeDir}`)

      const runCmd = (cmd: string, args: string[], cwd: string) =>
        new Promise<void>((resolve, reject) => {
          const child = spawn(cmd, args, {
            cwd,
            env: { ...process.env, COMFY_ENV_AUTO_INSTALL: '1' },
            windowsHide: true
          })
          let stderrTail = ''
          const onAbort = () => {
            try {
              child.kill()
            } catch {
              // ignore
            }
          }
          controller.signal.addEventListener('abort', onAbort, { once: true })
          child.stdout?.on('data', (chunk) => {
            const line = chunk.toString('utf-8').trim().split(/\r?\n/).pop()
            if (line) appendComfyLog(line, `[${pack.customNodeDir}] `)
          })
          child.stderr?.on('data', (chunk) => {
            const text = chunk.toString('utf-8')
            stderrTail = (stderrTail + text).slice(-1200)
            const line = text.trim().split(/\r?\n/).pop()
            if (line) appendComfyLog(line, `[${pack.customNodeDir}] `)
          })
          child.on('error', (err) => {
            controller.signal.removeEventListener('abort', onAbort)
            reject(err)
          })
          child.on('close', (code) => {
            controller.signal.removeEventListener('abort', onAbort)
            if (controller.signal.aborted) {
              reject(new DOMException('Cancelled', 'AbortError'))
            } else if (code === 0) {
              resolve()
            } else {
              reject(new Error(stderrTail.trim() || `${cmd} exited with code ${code}`))
            }
          })
        })

      if (fsSync.existsSync(path.join(targetDir, '.git'))) {
        sendInstallProgress(win, {
          packId,
          percent: 30,
          statusText: `Updating ${pack.customNodeDir} (git pull)...`,
          downloadedMb: 30,
          totalMb: 100
        })
        await runCmd('git', ['checkout', '--', '.'], targetDir).catch(() => {})
        await runCmd('git', ['pull', '--ff-only'], targetDir)
      } else {
        sendInstallProgress(win, {
          packId,
          percent: 25,
          statusText: `Cloning ${pack.customNodeDir} from GitHub...`,
          downloadedMb: 25,
          totalMb: 100
        })
        if (fsSync.existsSync(targetDir) && !fsSync.existsSync(path.join(targetDir, '.git'))) {
          await fs.rm(targetDir, { recursive: true, force: true }).catch(() => {})
        }
        try {
          await runCmd('git', ['clone', '--depth', '1', pack.customNodeRepo, targetDir], customNodesRoot)
        } catch (err) {
          if (fsSync.existsSync(targetDir) && !fsSync.existsSync(path.join(targetDir, '.git'))) {
            await fs.rm(targetDir, { recursive: true, force: true }).catch(() => {})
          }
          throw err
        }
      }

      const reqPath = path.join(targetDir, 'requirements.txt')
      const embeddedPy = assertInsideRoot(rootDir, 'python_embeded/python.exe')
      if (fsSync.existsSync(reqPath) && fsSync.existsSync(embeddedPy)) {
        sendInstallProgress(win, {
          packId,
          percent: 55,
          statusText: `Installing Python dependencies for ${pack.customNodeDir}...`,
          downloadedMb: 55,
          totalMb: 100
        })
        await runCmd(embeddedPy, ['-m', 'pip', 'install', '-r', 'requirements.txt'], targetDir)
      }

      const installPyPath = path.join(targetDir, 'install.py')
      if (fsSync.existsSync(installPyPath) && fsSync.existsSync(embeddedPy)) {
        sendInstallProgress(win, {
          packId,
          percent: 78,
          statusText: `Running install.py for ${pack.customNodeDir} (this may take a few minutes)...`,
          downloadedMb: 78,
          totalMb: 100
        })
        await runCmd(embeddedPy, ['install.py'], targetDir)
      }
      // Clear first-run marker so next ComfyUI launch verifies and finalizes comfy_env setup
      await fs.rm(path.join(targetDir, '.prig_unirig_env_ready'), { force: true }).catch(() => {})
      await patchComfyEnvMetadataIfNeeded(rootDir)
      await patchUniRigLoadMeshIfNeeded(rootDir)

      if (pack.id === 'anim-hymotion') {
        const textEncoderPath = path.join(
          targetDir,
          'hymotion',
          'network',
          'text_encoders',
          'text_encoder.py'
        )
        if (fsSync.existsSync(textEncoderPath)) {
          let content = fsSync.readFileSync(textEncoderPath, 'utf8')
          const eol = content.includes('\r\n') ? '\r\n' : '\n'
          let patched = false

          const lmNeedle = `        with torch.no_grad():${eol}            out = self.llm_text_encoder(**enc, output_hidden_states=True, return_dict=True)`
          const lmReplacement = `        with torch.no_grad():${eol}            llm_backbone = getattr(self.llm_text_encoder, "model", self.llm_text_encoder)${eol}            out = llm_backbone(**enc, output_hidden_states=True, return_dict=True)`
          if (content.includes(lmNeedle) && !content.includes('llm_backbone = getattr')) {
            content = content.replace(lmNeedle, lmReplacement)
            patched = true
          }

          const normNeedle = `                    elif hasattr(mod, "num_embeddings"):${eol}                        expected_shape = (mod.num_embeddings, mod.embedding_dim)`
          const normReplacement = `${normNeedle}${eol}                    elif hasattr(mod, "normalized_shape"):${eol}                        expected_shape = tuple(mod.normalized_shape)`
          if (content.includes(normNeedle) && !content.includes('elif hasattr(mod, "normalized_shape"):')) {
            content = content.replace(normNeedle, normReplacement)
            patched = true
          }

          const aimdoNeedle = `                            set_module_tensor_to_device(model, target_key, target_device, value=weight)`
          const aimdoReplacement = `                            if param is None:${eol}                                # ComfyUI aimdo lazy-init leaves Linear weight/bias as None${eol}                                setattr(mod, param_name, torch.nn.Parameter(weight.to(target_device), requires_grad=False))${eol}                            else:${eol}                                set_module_tensor_to_device(model, target_key, target_device, value=weight)`
          if (content.includes(aimdoNeedle) && !content.includes('if param is None:')) {
            content = content.replace(aimdoNeedle, aimdoReplacement)
            patched = true
          }

          if (patched) {
            fsSync.writeFileSync(textEncoderPath, content, 'utf8')
            appendComfyLog(
              'Patched text_encoder.py for Qwen3-8B_fp8 (bypass lm_head) and ComfyUI aimdo lazy-Linear weights.',
              '[ComfyUI-HyMotion] '
            )
          }
        }

        const retargetFbxPath = path.join(targetDir, 'hymotion', 'utils', 'retarget_fbx.py')
        if (fsSync.existsSync(retargetFbxPath)) {
          let rContent = fsSync.readFileSync(retargetFbxPath, 'utf8')
          let rPatched = false
          if (rContent.includes('tgt_skel.bone_children.get(tb.name, [])')) {
            rContent = rContent.replace(
              'tgt_skel.bone_children.get(tb.name, [])',
              'tgt_skel.bone_children.get(tb.name.lower(), [])'
            )
            rPatched = true
          }
          if (rContent.includes('skel.bone_children.get(bone_name, [])')) {
            rContent = rContent.replace(
              'skel.bone_children.get(bone_name, [])',
              'skel.bone_children.get(bone_name.lower(), [])'
            )
            rPatched = true
          }
          const rEol = rContent.includes('\r\n') ? '\r\n' : '\n'
          const wristNeedle = `                                t_rot_f = quaternion_multiply(p_rot_tgt, off_q)${rEol}                                tgt_world_anims[tb.name][f] = t_rot_f`
          if (rContent.includes(wristNeedle) && !rContent.includes('Follow parent forearm rotation for terminal hand/wrist bones')) {
            const wristSnippet = [
              wristNeedle,
              '',
              '    # Follow parent forearm rotation for terminal hand/wrist bones',
              '    # Prevents 130-150 deg wrist flips caused by raw rotation mapping after Vector-Space limb solving.',
              '    for s_bone, t_bone_val, _ in active:',
              '        t_bone_list = t_bone_val if isinstance(t_bone_val, list) else [t_bone_val]',
              '        for tb in t_bone_list:',
              '            t_low = tb.name.lower()',
              '            if not ("hand" in t_low or "wrist" in t_low):',
              '                continue',
              '            if any(fk in t_low for fk in ["thumb", "index", "middle", "ring", "pinky", "finger"]):',
              '                continue',
              '            pname = tb.parent_name',
              '            if not pname:',
              '                continue',
              '            p_bone = tgt_skel.get_bone_case_insensitive(pname)',
              '            if not p_bone or p_bone.name not in tgt_world_anims:',
              '                continue',
              '            if not any(k in p_bone.name.lower() for k in ["forearm", "lowerarm", "elbow", "arm"]):',
              '                continue',
              '            p_rest_inv = quaternion_inverse(p_bone.rest_rotation)',
              '            t_rest = tb.rest_rotation',
              '            for f in frames:',
              '                p_rot_f = tgt_world_anims[p_bone.name].get(f, p_bone.rest_rotation)',
              '                p_delta = quaternion_multiply(p_rot_f, p_rest_inv)',
              '                t_rot_f = quaternion_multiply(p_delta, t_rest)',
              '                tgt_world_anims[tb.name][f] = t_rot_f / (np.linalg.norm(t_rot_f) + 1e-12)'
            ].join(rEol)
            rContent = rContent.replace(wristNeedle, wristSnippet)
            rPatched = true
          }
          const saveNeedle = `def save_fbx(manager, scene, path):${rEol}    """Save FBX with materials and textures preserved (matching HY-Motion implementation)"""${rEol}${rEol}    exporter = FbxExporter.Create(manager, "")`
          if (rContent.includes(saveNeedle) && !rContent.includes('def cleanup_limb_weight_bleed(')) {
            const bleedSnippet = [
              'def cleanup_limb_weight_bleed(scene):',
              '    """Remove spurious arm/hand <-> thigh/hip cross-weighting left by auto-riggers in A-Pose."""',
              '    arm_keys = ("arm", "forearm", "hand", "finger", "wrist", "thumb", "index", "middle", "ring", "pinky")',
              '    leg_keys = ("upleg", "thigh", "leg", "hip", "pelvis", "foot", "calf", "toe")',
              '',
              '    def classify(bone_name):',
              '        n = bone_name.lower()',
              '        if any(k in n for k in arm_keys):',
              '            return "arm"',
              '        if any(k in n for k in leg_keys):',
              '            return "leg"',
              '        return None',
              '',
              '    def walk(node):',
              '        mesh = node.GetMesh()',
              '        if mesh:',
              '            skin_count = mesh.GetDeformerCount(FbxDeformer.EDeformerType.eSkin)',
              '            for si in range(skin_count):',
              '                skin = mesh.GetDeformer(si, FbxDeformer.EDeformerType.eSkin)',
              '                if not skin:',
              '                    continue',
              '                cluster_count = skin.GetClusterCount()',
              '                clusters = []',
              '                vert_entries = {}',
              '                for ci in range(cluster_count):',
              '                    cl = skin.GetCluster(ci)',
              '                    link = cl.GetLink()',
              '                    grp = classify(link.GetName() if link else "")',
              '                    idxs = list(cl.GetControlPointIndices())',
              '                    wts = list(cl.GetControlPointWeights())',
              '                    clusters.append((cl, idxs, wts))',
              '                    for pos_i, (vi, w) in enumerate(zip(idxs, wts)):',
              '                        if w > 1e-5:',
              '                            vert_entries.setdefault(vi, []).append((ci, pos_i, w, grp))',
              '                changed_clusters = set()',
              '                cleaned_verts = 0',
              '                for vi, entries in vert_entries.items():',
              '                    arm_sum = sum(w for _, _, w, g in entries if g == "arm")',
              '                    leg_sum = sum(w for _, _, w, g in entries if g == "leg")',
              '                    if arm_sum > 1e-4 and leg_sum > 1e-4:',
              '                        drop_grp = "leg" if arm_sum >= leg_sum else "arm"',
              '                        kept = [(ci, pos_i, w) for ci, pos_i, w, g in entries if g != drop_grp]',
              '                        total_kept = sum(w for _, _, w in kept)',
              '                        if total_kept <= 1e-6:',
              '                            continue',
              '                        inv_total = 1.0 / total_kept',
              '                        for ci, pos_i, _ in (e[:3] for e in entries if e[3] == drop_grp):',
              '                            clusters[ci][2][pos_i] = 0.0',
              '                            changed_clusters.add(ci)',
              '                        for ci, pos_i, w in kept:',
              '                            clusters[ci][2][pos_i] = w * inv_total',
              '                            changed_clusters.add(ci)',
              '                        cleaned_verts += 1',
              '                for ci in changed_clusters:',
              '                    cl, idxs, wts = clusters[ci]',
              '                    new_pairs = [(vi, w) for vi, w in zip(idxs, wts) if w > 1e-6]',
              '                    cl.SetControlPointIWCount(0)',
              '                    for vi, w in new_pairs:',
              '                        cl.AddControlPointIndex(int(vi), float(w))',
              '                if cleaned_verts > 0:',
              '                    print(f"[Retarget] Cleaned {cleaned_verts} arm/leg cross-weighted vertices on mesh \'{node.GetName()}\'")',
              '        for i in range(node.GetChildCount()):',
              '            walk(node.GetChild(i))',
              '',
              '    try:',
              '        walk(scene.GetRootNode())',
              '    except Exception as e:',
              '        print(f"[Retarget] Warning: cleanup_limb_weight_bleed failed: {e}")',
              '',
              '',
              'def save_fbx(manager, scene, path):',
              '    """Save FBX with materials and textures preserved (matching HY-Motion implementation)"""',
              '',
              '    cleanup_limb_weight_bleed(scene)',
              '    exporter = FbxExporter.Create(manager, "")'
            ].join(rEol)
            rContent = rContent.replace(saveNeedle, bleedSnippet)
            rPatched = true
          }
          if (rPatched) {
            fsSync.writeFileSync(retargetFbxPath, rContent, 'utf8')
            appendComfyLog(
              'Patched retarget_fbx.py (lowercase bone_children, wrist follow-parent, arm/leg weight-bleed cleanup).',
              '[ComfyUI-HyMotion] '
            )
          }
        }
      }

      sendInstallProgress(win, {
        packId,
        percent: pack.downloadFiles?.length ? 25 : 95,
        statusText: pack.postInstallNote || `Installed ${pack.customNodeDir}. Restart ComfyUI to load nodes.`,
        downloadedMb: pack.downloadFiles?.length ? 25 : 95,
        totalMb: 100
      })

      if (pack.downloadFiles && pack.downloadFiles.length > 0) {
        const totalPackMb = pack.downloadFiles.reduce((sum, f) => sum + f.approxMb, 0)
        let completedMbBefore = 0
        for (let i = 0; i < pack.downloadFiles.length; i++) {
          const fileSpec = pack.downloadFiles[i]
          const destPath = assertInsideRoot(rootDir, fileSpec.relativePath)
          const fileLabel = path.basename(fileSpec.relativePath)
          const existingBytes = await getPathSizeBytes(destPath)
          if (existingBytes >= MIN_REAL_PACK_BYTES) {
            completedMbBefore += Math.round(existingBytes / 1024 ** 2)
            continue
          }
          const dlStartMs = Date.now()
          await streamDownloadFile(
            fileSpec.url,
            destPath,
            controller.signal,
            (downloadedBytes, totalBytes) => {
              const fileDlMb = Math.round(downloadedBytes / 1024 ** 2)
              const overallDlMb = completedMbBefore + fileDlMb
              const pct = Math.min(
                98,
                Math.max(25, Math.round((overallDlMb / Math.max(1, totalPackMb)) * 98))
              )
              const elapsedSec = Math.max(0.5, (Date.now() - dlStartMs) / 1000)
              const speedMb = (downloadedBytes / 1024 ** 2 / elapsedSec).toFixed(1)
              const fileTotMb =
                totalBytes > 0 ? Math.round(totalBytes / 1024 ** 2) : fileSpec.approxMb
              sendInstallProgress(win, {
                packId,
                percent: pct,
                statusText: `Weight ${i + 1}/${pack.downloadFiles!.length} (${fileLabel}): ${fileDlMb} / ${fileTotMb} MB · ${speedMb} MB/s`,
                downloadedMb: overallDlMb,
                totalMb: totalPackMb
              })
            }
          )
          const fileStat = await fs.stat(destPath)
          completedMbBefore += Math.round(fileStat.size / 1024 ** 2)
        }
      }
    } else {
      if (!pack.downloadFiles || pack.downloadFiles.length === 0) {
        throw new Error(
          `Automatic download for "${pack.title}" (${pack.technicalName}) is not enabled yet because it requires manual custom node installation in ComfyUI.`
        )
      }

      const totalPackMb = pack.downloadFiles.reduce((sum, f) => sum + f.approxMb, 0)
      let completedMbBefore = 0

      for (let i = 0; i < pack.downloadFiles.length; i++) {
        const fileSpec = pack.downloadFiles[i]
        const destPath = assertInsideRoot(rootDir, fileSpec.relativePath)
        const fileLabel = path.basename(fileSpec.relativePath)

        // Skip re-downloading shared files (e.g. TRELLIS.2 VAEs already installed by Pixal3D/TRELLIS.2)
        const existingBytes = await getPathSizeBytes(destPath)
        if (existingBytes >= MIN_REAL_PACK_BYTES) {
          completedMbBefore += Math.round(existingBytes / 1024 ** 2)
          continue
        }

        const dlStartMs = Date.now()

        await streamDownloadFile(
          fileSpec.url,
          destPath,
          controller.signal,
          (downloadedBytes, totalBytes) => {
            const fileDlMb = Math.round(downloadedBytes / 1024 ** 2)
            const overallDlMb = completedMbBefore + fileDlMb
            const pct = Math.min(
              98,
              Math.max(2, Math.round((overallDlMb / Math.max(1, totalPackMb)) * 98))
            )
            const elapsedSec = Math.max(0.5, (Date.now() - dlStartMs) / 1000)
            const speedMb = (downloadedBytes / 1024 ** 2 / elapsedSec).toFixed(1)
            const fileTotMb =
              totalBytes > 0 ? Math.round(totalBytes / 1024 ** 2) : fileSpec.approxMb
            sendInstallProgress(win, {
              packId,
              percent: pct,
              statusText: `File ${i + 1}/${pack.downloadFiles!.length} (${fileLabel}): ${fileDlMb} / ${fileTotMb} MB · ${speedMb} MB/s`,
              downloadedMb: overallDlMb,
              totalMb: totalPackMb
            })
          }
        )

        const fileStat = await fs.stat(destPath)
        completedMbBefore += Math.round(fileStat.size / 1024 ** 2)
      }
    }

    // Verify pack completeness: every declared downloadFile and customNodeDir must exist
    if (pack.customNodeDir) {
      const nodeDir = assertInsideRoot(rootDir, `ComfyUI/custom_nodes/${pack.customNodeDir}`)
      if (!fsSync.existsSync(nodeDir)) {
        throw new Error(`Custom node folder missing after install: ${pack.customNodeDir}`)
      }
    }
    if (pack.downloadFiles && pack.downloadFiles.length > 0) {
      for (const fileSpec of pack.downloadFiles) {
        const destPath = assertInsideRoot(rootDir, fileSpec.relativePath)
        const fileBytes = await getPathSizeBytes(destPath)
        if (fileBytes < MIN_REAL_PACK_BYTES) {
          throw new Error(
            `Required file missing or incomplete after download: ${path.basename(fileSpec.relativePath)}`
          )
        }
      }
    }

    let sizeBytes = 0
    for (const rel of pack.ownedPaths) {
      sizeBytes += await getPathSizeBytes(assertInsideRoot(rootDir, rel))
    }

    const minBytes = pack.customNodeRepo ? 1024 : MIN_REAL_PACK_BYTES
    if (sizeBytes < minBytes) {
      throw new Error(
        `Download of ${pack.title} resulted in a file size that is too small (${(sizeBytes / 1024 ** 2).toFixed(1)} MB). The pack was not marked as installed.`
      )
    }

    await updateInstalledPacksManifest(rootDir, (freshManifest) => {
      freshManifest[pack.id] = {
        id: pack.id,
        installedAt: Date.now(),
        sizeBytes,
        ownedPaths: pack.ownedPaths
      }
    })

    sendInstallProgress(win, {
      packId,
      percent: 100,
      statusText: `${pack.title} is ready.`,
      downloadedMb: Math.round(sizeBytes / 1024 ** 2),
      totalMb: Math.round(sizeBytes / 1024 ** 2),
      done: true
    })

    return { success: true }
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError'
    const msg = isAbort
      ? 'Download canceled.'
      : err instanceof Error
        ? err.message
        : String(err)
    sendInstallProgress(win, {
      packId,
      percent: 0,
      statusText: msg,
      downloadedMb: 0,
      totalMb: 0,
      done: true,
      error: msg
    })
    return { success: false, error: msg }
  } finally {
    activeInstallControllers.delete(packId)
    activeInstallPromises.delete(packId)
  }
  })()

  activeInstallPromises.set(packId, installTask)
  return installTask
}

export function cancelLocal3DInstall(packId: Local3DPackId): { canceled: boolean } {
  const controller = activeInstallControllers.get(packId)
  if (!controller) return { canceled: false }
  controller.abort()
  return { canceled: true }
}

export async function uninstallLocal3DPack(
  packId: Local3DPackId
): Promise<{ success: boolean; freedGb: number; error?: string }> {
  const pack = LOCAL_3D_PACKS.find((p) => p.id === packId)
  if (!pack) {
    return { success: false, freedGb: 0, error: `Unknown pack: ${packId}` }
  }

  try {
    const activeCtrl = activeInstallControllers.get(packId)
    const activeProm = activeInstallPromises.get(packId)
    if (activeCtrl) activeCtrl.abort()
    if (activeProm) await activeProm.catch(() => {})
    await stopLocal3DEngine()
    const { path: rootDir } = await getConfiguredLocal3DDir()
    const manifest = await readInstalledPacksManifest(rootDir)
    const ownedPaths = Array.from(
      new Set([...(manifest[packId]?.ownedPaths ?? []), ...pack.ownedPaths])
    )

    // Protect any shared files (e.g. TRELLIS.2 VAEs) still needed by another installed pack!
    const protectedPaths = new Set<string>()
    for (const [otherId, otherEntry] of Object.entries(manifest)) {
      if (otherId === packId) continue
      const def = LOCAL_3D_PACKS.find((p) => p.id === otherId)
      for (const p of otherEntry.ownedPaths ?? []) protectedPaths.add(p)
      for (const p of def?.ownedPaths ?? []) protectedPaths.add(p)
    }

    let freedBytes = 0
    for (const rel of ownedPaths) {
      if (protectedPaths.has(rel)) continue
      const target = assertInsideRoot(rootDir, rel)
      freedBytes += await getPathSizeBytes(target)
      await fs.rm(target, { recursive: true, force: true })
    }

    await updateInstalledPacksManifest(rootDir, (freshManifest) => {
      delete freshManifest[packId]
    })

    return {
      success: true,
      freedGb: Math.round((freedBytes / 1024 ** 3) * 1000) / 1000
    }
  } catch (err) {
    return {
      success: false,
      freedGb: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

export async function uninstallAllLocal3D(): Promise<{
  success: boolean
  freedGb: number
  error?: string
}> {
  try {
    const pending = Array.from(activeInstallPromises.values())
    for (const controller of activeInstallControllers.values()) {
      controller.abort()
    }
    if (pending.length > 0) {
      await Promise.allSettled(pending)
    }
    await stopLocal3DEngine()

    const { path: rootDir } = await getConfiguredLocal3DDir()
    const freedBytes = await getPathSizeBytes(rootDir)

    const entries = await fs.readdir(rootDir).catch(() => [] as string[])
    for (const entry of entries) {
      const target = assertInsideRoot(rootDir, entry)
      await fs.rm(target, { recursive: true, force: true })
    }
    await writeInstalledPacksManifest(rootDir, {})

    return {
      success: true,
      freedGb: Math.round((freedBytes / 1024 ** 3) * 1000) / 1000
    }
  } catch (err) {
    return {
      success: false,
      freedGb: 0,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
