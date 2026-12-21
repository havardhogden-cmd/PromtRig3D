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
  | 'refiner-hi3d'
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
    id: 'mesh-trellis2',
    title: 'TRELLIS.2 – Alternative Image → 3D',
    description: 'Optional alternative image-to-3D model (shares VAEs with Pixal3D). You can safely remove this if you only use Pixal3D (~6.1 GB saved).',
    technicalName: 'Trellis 2 (INT8 + DINOv3 + Shared VAEs)',
    estimatedSizeGb: 6.1,
    vramRequiredGb: 8.0,
    requiresCore: true,
    requirement: 'optional',
    installable: true,
    stepLabel: 'Step 2',
    ownedPaths: [
      'ComfyUI/models/diffusion_models/trellis_2_int8_convrot.safetensors',
      'ComfyUI/models/clip_vision/dino_v3_vit_l.safetensors',
      'ComfyUI/models/vae/trellis_2_shape_vae_bf16.safetensors',
      'ComfyUI/models/vae/trellis_2_texture_vae_bf16.safetensors'
    ],
    downloadFiles: [
      {
        url: 'https://huggingface.co/Comfy-Org/TRELLIS.2/resolve/main/diffusion_models/trellis_2_int8_convrot.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/trellis_2_int8_convrot.safetensors',
        approxMb: 5010
      },
      {
        url: 'https://huggingface.co/Comfy-Org/TRELLIS.2/resolve/main/clip_vision/dino_v3_vit_l.safetensors',
        relativePath: 'ComfyUI/models/clip_vision/dino_v3_vit_l.safetensors',
        approxMb: 1156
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
    id: 'img2d-zimage',
    title: '2D Concept Generator (Z-Image-Turbo)',
    description:
      'Optional. Generates and edits 2D concept images locally from English text prompts. Skip if you import your own artwork or renders.',
    technicalName: 'Z-Image-Turbo (INT8 + Qwen3-4B FP8) · ComfyUI',
    estimatedSizeGb: 11.3,
    vramRequiredGb: 8.0,
    requiresCore: true,
    requirement: 'optional',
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
    id: 'refiner-hi3d',
    title: 'Hi3D v1.0 Geometry Refiner',
    description:
      'Multi-pass Sparc3D refiner that sharpens fine geometry on a base mesh. Pending ComfyUI custom node integration (Aero-Ex-ComfyUI-Hi3D).',
    technicalName: 'Hi3D v1.0 (Sparc3D) · Pending custom nodes',
    estimatedSizeGb: 7.8,
    vramRequiredGb: 9.0,
    requiresCore: true,
    requirement: 'coming_soon',
    installable: false,
    stepLabel: 'Step 2/3',
    ownedPaths: [
      'ComfyUI/models/diffusion_models/hi3d/hi3d_transformer_512.safetensors',
      'ComfyUI/models/diffusion_models/hi3d/hi3d_transformer_1024.safetensors',
      'ComfyUI/models/vae/hi3d/hi3d_sparse_vae.safetensors'
    ],
    downloadFiles: [
      {
        url: 'https://huggingface.co/hi3d-official/Hi3Dv1.0/resolve/main/transformer_512/model.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/hi3d/hi3d_transformer_512.safetensors',
        approxMb: 3700
      },
      {
        url: 'https://huggingface.co/hi3d-official/Hi3Dv1.0/resolve/main/transformer_1024/model.safetensors',
        relativePath: 'ComfyUI/models/diffusion_models/hi3d/hi3d_transformer_1024.safetensors',
        approxMb: 3700
      },
      {
        url: 'https://huggingface.co/hi3d-official/Hi3Dv1.0/resolve/main/vae/model.safetensors',
        relativePath: 'ComfyUI/models/vae/hi3d/hi3d_sparse_vae.safetensors',
        approxMb: 420
      }
    ],
    category: 'refiner'
  },
  {
    id: 'rig-mia',
    title: 'Auto-Rigging (MIA – Make It Animatable)',
    description: 'Automatically places a skeleton and skin weights inside a character mesh. Not tested or wired yet.',
    technicalName: 'MIA – Make It Animatable · Coming soon',
    estimatedSizeGb: 2.8,
    vramRequiredGb: 6.0,
    requiresCore: true,
    requirement: 'coming_soon',
    installable: false,
    stepLabel: 'Step 4',
    ownedPaths: ['ComfyUI/custom_nodes/ComfyUI-MIA', 'ComfyUI/models/mia'],
    category: 'rig'
  },
  {
    id: 'anim-hymotion',
    title: 'Text → Animation (HY-Motion 1.0 Lite)',
    description: 'Generates walk, idle, and attack animations from simple English text. Not tested or wired yet.',
    technicalName: 'HY-Motion 1.0 Lite · Coming soon',
    estimatedSizeGb: 3.4,
    vramRequiredGb: 7.0,
    requiresCore: true,
    requirement: 'coming_soon',
    installable: false,
    stepLabel: 'Step 5',
    ownedPaths: ['ComfyUI/custom_nodes/ComfyUI-HYMotion', 'ComfyUI/models/hymotion'],
    category: 'anim'
  }
]

const CONFIG_FILE_NAME = 'local-3d-config.json'
const INSTALLED_PACKS_FILE = 'installed-packs.json'
const MIN_REAL_PACK_BYTES = 10 * 1024 * 1024 // 10 MB minimum to avoid 0.00 GB false positives

let managedComfyProcess: ChildProcess | null = null
let intentionalComfyStop = false
let lastComfyExitError: string | null = null
const comfyLogLines: string[] = []
const MAX_COMFY_LOG_LINES = 80
const activeInstallControllers = new Map<Local3DPackId, AbortController>()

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

  // Preserve an existing sibling portable folder inside the program/app folder
  if (fsSync.existsSync(portableCandidate)) {
    return { path: portableCandidate, isPortableDir: true }
  }

  // Keep existing AppData install if already present (so we never strand installed weights)
  if (
    fsSync.existsSync(path.join(userDataDir, 'installed-packs.json')) ||
    fsSync.existsSync(path.join(userDataDir, 'ComfyUI'))
  ) {
    return { path: userDataDir, isPortableDir: false }
  }

  // Prefer storing ComfyUI + models right inside the program/app folder if writable!
  const appBaseDir = path.dirname(portableCandidate)
  const lowerBaseDir = appBaseDir.toLowerCase()
  const inProgramFiles =
    lowerBaseDir.includes('\\program files\\') || lowerBaseDir.includes('\\program files (x86)\\')
  if (!inProgramFiles && isDirectoryWritable(appBaseDir)) {
    return { path: portableCandidate, isPortableDir: true }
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
  await fs.mkdir(rootDir, { recursive: true })
  const tempPath = path.join(rootDir, `${INSTALLED_PACKS_FILE}.part`)
  const finalPath = path.join(rootDir, INSTALLED_PACKS_FILE)
  await fs.writeFile(tempPath, JSON.stringify({ packs }, null, 2), 'utf-8')
  await fs.rename(tempPath, finalPath)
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
      if (bytes >= MIN_REAL_PACK_BYTES) {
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
    if (bytes >= MIN_REAL_PACK_BYTES) {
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

export async function startLocal3DEngine(opts?: {
  comfyuiUrl?: string
}): Promise<{ success: boolean; running: boolean; external?: boolean; error?: string }> {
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

  try {
    intentionalComfyStop = false
    lastComfyExitError = null
    comfyLogLines.length = 0

    if (hasEmbeddedPy && hasMainPy) {
      managedComfyProcess = spawn(
        embeddedPy,
        ['-s', mainPy, '--listen', '127.0.0.1', '--port', '8188', '--enable-cors-header', '*'],
        {
          cwd: rootDir,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      )
    } else {
      managedComfyProcess = spawn('cmd.exe', ['/c', batFile], {
        cwd: rootDir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    }

    managedComfyProcess.stdout?.on('data', (chunk: Buffer) => appendComfyLog(chunk))
    managedComfyProcess.stderr?.on('data', (chunk: Buffer) => appendComfyLog(chunk, '[stderr] '))

    managedComfyProcess.on('exit', (code, signal) => {
      if (!intentionalComfyStop) {
        const lastNonEmpty = [...comfyLogLines].reverse().find((l) => l.trim().length > 0)
        const exitDesc = `ComfyUI stopped unexpectedly (code ${code ?? 'unknown'}${signal ? `, signal ${signal}` : ''})${
          lastNonEmpty ? `: ${lastNonEmpty}` : ''
        }`
        lastComfyExitError = exitDesc
        appendComfyLog(exitDesc, '[exit] ')
      }
      managedComfyProcess = null
    })

    for (let i = 0; i < 30; i++) {
      if (await checkExternalComfyUI(comfyuiUrl)) {
        return { success: true, running: true }
      }
      await new Promise((r) => setTimeout(r, 500))
    }

    return {
      success: true,
      running: Boolean(managedComfyProcess && managedComfyProcess.exitCode === null),
      ...(lastComfyExitError ? { error: lastComfyExitError } : {})
    }
  } catch (err) {
    managedComfyProcess = null
    return {
      success: false,
      running: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}

export async function stopLocal3DEngine(): Promise<{
  success: boolean
  stopped: boolean
  error?: string
}> {
  if (!managedComfyProcess || managedComfyProcess.exitCode !== null) {
    managedComfyProcess = null
    return { success: true, stopped: false }
  }

  intentionalComfyStop = true
  const pid = managedComfyProcess.pid
  try {
    if (process.platform === 'win32' && pid) {
      await execAsync(`taskkill /pid ${pid} /T /F`).catch(() => {})
    } else {
      managedComfyProcess.kill('SIGTERM')
    }
    managedComfyProcess = null
    return { success: true, stopped: true }
  } catch (err) {
    return {
      success: false,
      stopped: false,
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
  let downloadedBytes = 0
  let lastEmit = 0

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

    await Promise.all(
      ranges.map(async ({ start, end }) => {
        const res = await fetch(finalUrl, {
          headers: {
            'User-Agent': 'PromptRig3D',
            Range: `bytes=${start}-${end}`
          },
          signal
        })
        if (res.status !== 206 && res.status !== 200) {
          throw new Error(`Range download failed (${res.status})`)
        }
        if (!res.body) {
          throw new Error('Missing response stream from server.')
        }
        const reader = res.body.getReader()
        let offset = start
        while (true) {
          if (signal.aborted) {
            throw new DOMException('Aborted', 'AbortError')
          }
          const { done, value } = await reader.read()
          if (done) break
          if (value) {
            const buf = Buffer.from(value)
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
      })
    )

    onChunk(downloadedBytes, totalBytes)
    await fh.close()
    await fs.rename(partPath, destPath)
  } catch (err) {
    await fh.close().catch(() => {})
    await fs.rm(partPath, { force: true }).catch(() => {})
    throw err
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

  if (pack.requiresCore && !manifest['comfyui-core']) {
    return {
      success: false,
      error: 'Install "Local 3D Engine (Base Pack)" first.'
    }
  }

  const controller = new AbortController()
  activeInstallControllers.set(packId, controller)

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
        await execAsync(`tar -xf "${archivePath}" -C "${rootDir}" --strip-components=1`, {
          maxBuffer: 1024 * 1024 * 10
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

    let sizeBytes = 0
    for (const rel of pack.ownedPaths) {
      sizeBytes += await getPathSizeBytes(assertInsideRoot(rootDir, rel))
    }

    if (sizeBytes < MIN_REAL_PACK_BYTES) {
      throw new Error(
        `Download of ${pack.title} resulted in a file size that is too small (${(sizeBytes / 1024 ** 2).toFixed(1)} MB). The pack was not marked as installed.`
      )
    }

    manifest[pack.id] = {
      id: pack.id,
      installedAt: Date.now(),
      sizeBytes,
      ownedPaths: pack.ownedPaths
    }
    await writeInstalledPacksManifest(rootDir, manifest)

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
  }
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
    await stopLocal3DEngine()
    const { path: rootDir } = await getConfiguredLocal3DDir()
    const manifest = await readInstalledPacksManifest(rootDir)
    const ownedPaths = manifest[packId]?.ownedPaths ?? pack.ownedPaths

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

    delete manifest[packId]
    await writeInstalledPacksManifest(rootDir, manifest)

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
    for (const controller of activeInstallControllers.values()) {
      controller.abort()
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
