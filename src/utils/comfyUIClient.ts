import { useEditorStore } from '../store/useEditorStore'
import { LocalComfyJobType } from '../types/scene'

export type ImageTo3DPreset = 'fast' | 'game-ready' | 'max-detail'
export type ImageTo3DTextureMode = 'trellis2' | 'ultratex'
export type ImageTo3DMeshModel = 'trellis2' | 'pixal3d'

export interface ComfyOutputFile {
  filename: string
  subfolder: string
  type: string
}

export interface ComfyJobProgress {
  percent: number
  statusText: string
  nodeId?: string
}

function normalizeBaseUrl(url: string): string {
  return (url || 'http://127.0.0.1:8188').trim().replace(/\/+$/, '')
}

async function comfyFetch(
  targetUrl: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs, signal, ...rest } = init
  const combinedSignal =
    timeoutMs && !signal ? AbortSignal.timeout(timeoutMs) : signal

  // FormData cannot be JSON-proxied; call ComfyUI directly
  if (rest.body instanceof FormData) {
    return await fetch(targetUrl, { ...rest, signal: combinedSignal })
  }

  try {
    return await fetch(targetUrl, { ...rest, signal: combinedSignal })
  } catch (directErr) {
    // Fallback to Electron /api/proxy if direct fetch fails in browser context
    const useElectronProxy =
      typeof window !== 'undefined' &&
      window.location.hostname === '127.0.0.1' &&
      targetUrl.startsWith('http')

    if (!useElectronProxy) throw directErr

    const method = (rest.method ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET'
    let parsedBody: unknown = undefined
    if (typeof rest.body === 'string') {
      try {
        parsedBody = JSON.parse(rest.body)
      } catch {
        parsedBody = rest.body
      }
    }

    return await fetch('/api/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: combinedSignal,
      body: JSON.stringify({
        url: targetUrl,
        method,
        headers: (rest.headers as Record<string, string>) ?? { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: parsedBody } : {})
      })
    })
  }
}

export async function ejectOllamaFromVram(ollamaUrl = 'http://127.0.0.1:11434'): Promise<void> {
  const base = normalizeBaseUrl(ollamaUrl)
  try {
    const psRes = await comfyFetch(`${base}/api/ps`, { timeoutMs: 2000 })
    if (!psRes.ok) return
    const psJson = (await psRes.json()) as { models?: Array<{ name?: string }> }
    for (const m of psJson.models ?? []) {
      if (!m.name) continue
      await comfyFetch(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: m.name, keep_alive: 0 }),
        timeoutMs: 3000
      }).catch(() => {})
    }
  } catch {
    // Ollama not running
  }
}

export async function freeComfyUIMemory(comfyuiUrl = 'http://127.0.0.1:8188'): Promise<void> {
  const base = normalizeBaseUrl(comfyuiUrl)
  try {
    await comfyFetch(`${base}/free`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
      timeoutMs: 3000
    })
  } catch {
    // Graceful no-op if ComfyUI /free endpoint is unreachable
  }
}

export async function prepareVRAMForLocalJob(opts: {
  jobType: LocalComfyJobType
  comfyuiUrl: string
  ejectOllama?: boolean
  ollamaUrl?: string
  onStatus?: (text: string) => void
}): Promise<void> {
  const store = useEditorStore.getState()
  if (store.activeLocalGpuJob) {
    throw new Error(
      `Cannot start a new local job while "${store.activeLocalGpuJob.label}" is running. Wait for it to finish or cancel it first.`
    )
  }

  if (opts.ejectOllama !== false) {
    opts.onStatus?.('Freeing VRAM from Ollama…')
    await ejectOllamaFromVram(opts.ollamaUrl)
  }

  let freedMemory = false
  if (store.lastLocalComfyJobType && store.lastLocalComfyJobType !== opts.jobType) {
    opts.onStatus?.('Freeing VRAM from previous model…')
    await freeComfyUIMemory(opts.comfyuiUrl)
    freedMemory = true
    await new Promise((r) => setTimeout(r, 500))
  }

  const base = normalizeBaseUrl(opts.comfyuiUrl)
  try {
    const res = await comfyFetch(`${base}/system_stats`, { timeoutMs: 4000 })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
  } catch {
    let crashHint = ''
    try {
      const api = typeof window !== 'undefined' ? (window.promptrig3d ?? window.forge3d) : undefined
      const logRes = await api?.getLocal3DEngineLogs?.()
      if (logRes?.lastExitError) {
        crashHint = ` (${logRes.lastExitError})`
      }
    } catch {
      // Ignore
    }
    throw new Error(
      freedMemory
        ? `ComfyUI did not respond after clearing VRAM (${base})${crashHint}. Check "View ComfyUI Log" under Settings → Local 3D Engines (GPU) → Advanced.`
        : `Cannot connect to ComfyUI at ${base}${crashHint}. Open Settings → Local 3D Engines (GPU) and start the local 3D engine first.`
    )
  }

  store.setLastLocalComfyJobType(opts.jobType)
}

function dataUrlToBlob(dataUrl: string): Blob {
  if (!dataUrl.startsWith('data:')) {
    throw new Error('Invalid image format for upload to ComfyUI (expected data URL).')
  }
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx === -1) {
    throw new Error('Invalid base64 data URL.')
  }
  const header = dataUrl.slice(0, commaIdx)
  const base64 = dataUrl.slice(commaIdx + 1)
  const mimeMatch = header.match(/data:([^;]+)/)
  const mimeType = mimeMatch?.[1] ?? 'image/png'
  const binaryStr = atob(base64)
  const bytes = new Uint8Array(binaryStr.length)
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i)
  }
  return new Blob([bytes], { type: mimeType })
}

async function runStepFetch(
  stepLabel: string,
  targetUrl: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  try {
    return await comfyFetch(targetUrl, init)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err
    }
    const rawMsg = err instanceof Error ? err.message : String(err)
    let crashHint = ''
    try {
      const api = typeof window !== 'undefined' ? (window.promptrig3d ?? window.forge3d) : undefined
      const logRes = await api?.getLocal3DEngineLogs?.()
      if (logRes?.lastExitError) {
        crashHint = ` — ${logRes.lastExitError}`
      }
    } catch {
      // Ignore
    }
    throw new Error(
      `${stepLabel} failed against ${targetUrl} (${rawMsg}${crashHint}). Check that ComfyUI is still running and see "View ComfyUI Log" under Advanced if needed.`
    )
  }
}

export async function uploadImageToComfyUI(
  comfyuiUrl: string,
  base64DataUrl: string,
  filename = `promptrig3d_${Date.now()}.png`,
  signal?: AbortSignal
): Promise<ComfyOutputFile> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const blob = dataUrlToBlob(base64DataUrl)

  const formData = new FormData()
  formData.append('image', blob, filename)
  formData.append('overwrite', 'true')
  formData.append('type', 'input')

  const res = await runStepFetch('Image upload', `${base}/upload/image`, {
    method: 'POST',
    body: formData,
    signal
  })

  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(`Could not upload image to ComfyUI (${res.status}): ${txt || res.statusText}`)
  }

  const json = (await res.json()) as Partial<ComfyOutputFile>
  return {
    filename: json.filename || (json as { name?: string }).name || filename,
    subfolder: json.subfolder ?? '',
    type: json.type ?? 'input'
  }
}

export async function uploadBinaryToComfyUI(
  comfyuiUrl: string,
  blob: Blob,
  filename: string,
  signal?: AbortSignal
): Promise<ComfyOutputFile> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const formData = new FormData()
  formData.append('image', blob, filename)
  formData.append('overwrite', 'true')
  formData.append('type', 'input')

  const res = await runStepFetch('3D file upload', `${base}/upload/image`, {
    method: 'POST',
    body: formData,
    signal
  })

  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new Error(`Could not upload file to ComfyUI (${res.status}): ${txt || res.statusText}`)
  }

  const json = (await res.json()) as Partial<ComfyOutputFile>
  return {
    filename: json.filename || (json as { name?: string }).name || filename,
    subfolder: json.subfolder ?? '',
    type: json.type ?? 'input'
  }
}

export async function queueComfyWorkflow(
  comfyuiUrl: string,
  workflowJson: Record<string, unknown>,
  clientId: string,
  signal?: AbortSignal
): Promise<string> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const res = await runStepFetch('Queueing ComfyUI workflow', `${base}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflowJson, client_id: clientId }),
    signal
  })

  const rawText = await res.text().catch(() => '')
  if (!res.ok) {
    try {
      const parsed = JSON.parse(rawText) as {
        error?: { message?: string; details?: string }
        node_errors?: Record<string, { class_type?: string; errors?: Array<{ message?: string }> }>
      }
      const missingNodes = Object.values(parsed.node_errors ?? {})
        .map((n) => n.class_type || n.errors?.[0]?.message)
        .filter(Boolean)
      if (missingNodes.length > 0) {
        throw new Error(
          `ComfyUI is missing required nodes (${missingNodes.join(', ')}). Verify that the corresponding package is installed in ComfyUI.`
        )
      }
      const msg = parsed.error?.message || parsed.error?.details || rawText
      throw new Error(`ComfyUI rejected the job: ${msg}`)
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('ComfyUI')) throw e
      throw new Error(`ComfyUI error (${res.status}): ${rawText || res.statusText}`)
    }
  }

  const json = JSON.parse(rawText) as { prompt_id?: string }
  if (!json.prompt_id) {
    throw new Error('ComfyUI did not return a prompt_id.')
  }
  return json.prompt_id
}

export async function interruptComfyJob(comfyuiUrl: string): Promise<void> {
  const base = normalizeBaseUrl(comfyuiUrl)
  await comfyFetch(`${base}/interrupt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
    timeoutMs: 2500
  }).catch(() => {})
}

export async function pollComfyJob(
  comfyuiUrl: string,
  promptId: string,
  onProgress?: (progress: ComfyJobProgress) => void,
  signal?: AbortSignal,
  clientId?: string
): Promise<ComfyOutputFile[]> {
  const base = normalizeBaseUrl(comfyuiUrl)
  let ws: WebSocket | null = null

  if (typeof WebSocket !== 'undefined' && clientId) {
    try {
      const wsUrl = base.replace(/^http/i, 'ws') + `/ws?clientId=${encodeURIComponent(clientId)}`
      ws = new WebSocket(wsUrl)
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string
            data?: { value?: number; max?: number; node?: string; prompt_id?: string }
          }
          if (msg.type === 'progress' && msg.data?.max) {
            const pct = Math.min(95, Math.max(10, Math.round(((msg.data.value ?? 0) / msg.data.max) * 100)))
            onProgress?.({
              percent: pct,
              statusText: `Running local GPU pipeline (${pct}%)...`,
              nodeId: msg.data.node
            })
          } else if (msg.type === 'executing' && msg.data?.node) {
            onProgress?.({
              percent: 30,
              statusText: `Running node ${msg.data.node} in ComfyUI...`,
              nodeId: msg.data.node
            })
          }
        } catch {
          // Ignore non-JSON ws frames
        }
      }
    } catch {
      ws = null
    }
  }

  try {
    while (true) {
      if (signal?.aborted) {
        await interruptComfyJob(base)
        throw new DOMException('Job was cancelled by user.', 'AbortError')
      }

      const res = await comfyFetch(`${base}/history/${encodeURIComponent(promptId)}`, {
        timeoutMs: 4000,
        signal
      })

      if (res.ok) {
        const hist = (await res.json()) as Record<
          string,
          {
            status?: { completed?: boolean; status_str?: string; messages?: unknown[] }
            outputs?: Record<string, Record<string, unknown>>
          }
        >

        const entry = hist[promptId]
        if (entry) {
          if (entry.status?.status_str === 'error') {
            let errDetail = 'ComfyUI reported a runtime error during generation.'
            for (const msgItem of entry.status.messages ?? []) {
              if (Array.isArray(msgItem) && msgItem[0] === 'execution_error' && msgItem[1]) {
                const errObj = msgItem[1] as {
                  node_type?: string
                  exception_message?: string
                }
                if (errObj.exception_message) {
                  errDetail = `ComfyUI error in ${errObj.node_type || 'node'}: ${errObj.exception_message.trim()}`
                }
              }
            }
            throw new Error(errDetail)
          }
          const outputs = entry.outputs ?? {}
          const files: ComfyOutputFile[] = []
          for (const nodeOut of Object.values(outputs)) {
            if (!nodeOut || typeof nodeOut !== 'object') continue
            for (const list of Object.values(nodeOut)) {
              if (Array.isArray(list)) {
                for (const item of list) {
                  if (
                    item &&
                    typeof item === 'object' &&
                    'filename' in item &&
                    typeof (item as { filename?: unknown }).filename === 'string'
                  ) {
                    const typed = item as Partial<ComfyOutputFile>
                    files.push({
                      filename: typed.filename!,
                      subfolder: typed.subfolder ?? '',
                      type: typed.type ?? 'output'
                    })
                  }
                }
              }
            }
          }
          if (entry.status?.completed || files.length > 0) {
            onProgress?.({ percent: 100, statusText: 'Done! Loading result...' })
            return files
          }
        }
      }

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 1000)
        if (signal) {
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              reject(new DOMException('Job was cancelled by user.', 'AbortError'))
            },
            { once: true }
          )
        }
      })
    }
  } finally {
    if (ws) {
      try {
        ws.close()
      } catch {
        // Ignore
      }
    }
  }
}

export async function downloadComfyOutput(
  comfyuiUrl: string,
  fileDesc: ComfyOutputFile,
  signal?: AbortSignal
): Promise<{ blob: Blob; arrayBuffer: ArrayBuffer; mimeType: string }> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const qs = new URLSearchParams({
    filename: fileDesc.filename,
    subfolder: fileDesc.subfolder ?? '',
    type: fileDesc.type ?? 'output'
  })
  const res = await comfyFetch(`${base}/view?${qs.toString()}`, { signal })
  if (!res.ok) {
    throw new Error(`Could not download ComfyUI file (${res.status}): ${fileDesc.filename}`)
  }
  const blob = await res.blob()
  const arrayBuffer = await blob.arrayBuffer()
  return {
    blob,
    arrayBuffer,
    mimeType: res.headers.get('content-type') ?? blob.type ?? 'application/octet-stream'
  }
}

// ---------------------------------------------------------------------------
// ComfyUI Workflow Builders (verified against ComfyUI nodes.py & comfy_extras)
// ---------------------------------------------------------------------------

export function buildZImageWorkflow(
  prompt: string,
  options?: { seed?: number; steps?: number }
): Record<string, unknown> {
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  // Built-in game-asset rules: rich painted PBR materials + clean neutral backdrop (no white bleed onto subject!)
  const fullPrompt = `1:1 square aspect ratio, single isolated 3D game asset centered with generous margin, rich vibrant colors, detailed painted PBR materials and textures, plain flat neutral light-gray studio backdrop, even soft studio lighting, no floor plane, no cast shadow, no drop shadow, no reflection, no pedestal, no vignette, no frame, crisp clean silhouette, full object completely visible from top to bottom, no cropping: ${prompt.trim()}`
  const negativePrompt =
    'white clay render, untextured, blank white model, monochrome, grayscale, washed out, desaturated, blurry, cropped, cut off head, cut off feet, out of frame, low quality, multiple objects, cluttered background, floor, ground plane, platform, pedestal, cast shadow, drop shadow, floor reflection, vignette, border, text, watermark, logo, signature, extra limbs, fused arms, overlapping props'

  return {
    '1': {
      class_type: 'UNETLoader',
      inputs: {
        unet_name: 'z_image_turbo_int8_convrot.safetensors',
        weight_dtype: 'default'
      }
    },
    '2': {
      class_type: 'CLIPLoader',
      inputs: {
        clip_name: 'qwen_3_4b_fp8_mixed.safetensors',
        type: 'lumina2'
      }
    },
    '3': {
      class_type: 'VAELoader',
      inputs: {
        vae_name: 'ae.safetensors'
      }
    },
    '4': {
      class_type: 'ModelSamplingAuraFlow',
      inputs: {
        model: ['1', 0],
        shift: 3.0
      }
    },
    '5': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: fullPrompt,
        clip: ['2', 0]
      }
    },
    '6': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt,
        clip: ['2', 0]
      }
    },
    '7': {
      class_type: 'EmptySD3LatentImage',
      inputs: {
        width: 1024,
        height: 1024,
        batch_size: 1
      }
    },
    '8': {
      class_type: 'KSampler',
      inputs: {
        model: ['4', 0],
        positive: ['5', 0],
        negative: ['6', 0],
        latent_image: ['7', 0],
        seed,
        steps: options?.steps ?? 9,
        cfg: 1.0,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1.0
      }
    },
    '9': {
      class_type: 'VAEDecode',
      inputs: {
        samples: ['8', 0],
        vae: ['3', 0]
      }
    },
    '10': {
      class_type: 'SaveImage',
      inputs: {
        images: ['9', 0],
        filename_prefix: 'PromptRig3D_2D'
      }
    }
  }
}

/**
 * Local Z-Image-Turbo img2img editing workflow.
 * Takes the current 2D concept image and applies natural-language edits while keeping
 * the same pose, composition, and identity (controlled by denoise strength).
 */
export function buildZImageEditWorkflow(
  uploadedImageName: string,
  editPrompt: string,
  options?: { denoise?: number; seed?: number; steps?: number }
): Record<string, unknown> {
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  const denoise = Math.max(0.2, Math.min(0.95, options?.denoise ?? 0.68))
  const fullPrompt = `1:1 square aspect ratio, single isolated 3D game asset centered with generous margin, rich vibrant colors, detailed painted PBR materials and textures, plain neutral studio backdrop, no floor plane, no cast shadow, no drop shadow, crisp clean silhouette, full object completely visible, no cropping: ${editPrompt.trim()}`
  const negativePrompt =
    'white clay render, untextured, blank white model, monochrome, grayscale, washed out, desaturated, blurry, cropped, cut off head, cut off feet, out of frame, low quality, multiple objects, cluttered background, floor, ground plane, pedestal, cast shadow, drop shadow, floor reflection, vignette, border, text, watermark, extra limbs, fused arms'

  return {
    '1': {
      class_type: 'UNETLoader',
      inputs: {
        unet_name: 'z_image_turbo_int8_convrot.safetensors',
        weight_dtype: 'default'
      }
    },
    '2': {
      class_type: 'CLIPLoader',
      inputs: {
        clip_name: 'qwen_3_4b_fp8_mixed.safetensors',
        type: 'lumina2'
      }
    },
    '3': {
      class_type: 'VAELoader',
      inputs: {
        vae_name: 'ae.safetensors'
      }
    },
    '4': {
      class_type: 'ModelSamplingAuraFlow',
      inputs: {
        model: ['1', 0],
        shift: 3.0
      }
    },
    '5': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: fullPrompt,
        clip: ['2', 0]
      }
    },
    '6': {
      class_type: 'CLIPTextEncode',
      inputs: {
        text: negativePrompt,
        clip: ['2', 0]
      }
    },
    '7': {
      class_type: 'LoadImage',
      inputs: {
        image: uploadedImageName
      }
    },
    '8': {
      class_type: 'VAEEncode',
      inputs: {
        pixels: ['7', 0],
        vae: ['3', 0]
      }
    },
    '9': {
      class_type: 'KSampler',
      inputs: {
        model: ['4', 0],
        positive: ['5', 0],
        negative: ['6', 0],
        latent_image: ['8', 0],
        seed,
        steps: options?.steps ?? 9,
        cfg: 1.0,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise
      }
    },
    '10': {
      class_type: 'VAEDecode',
      inputs: {
        samples: ['9', 0],
        vae: ['3', 0]
      }
    },
    '11': {
      class_type: 'SaveImage',
      inputs: {
        images: ['10', 0],
        filename_prefix: 'PromptRig3D_2DEdit'
      }
    }
  }
}

/**
 * Official native ComfyUI BiRefNet background removal workflow.
 * Uses built-in core nodes (LoadBackgroundRemovalModel + RemoveBackground) with zero custom nodes.
 * Preserves shiny metallic armor, eyes, and fine hair while cleanly removing gaps between legs & cast shadows.
 */
export function buildBiRefNetWorkflow(uploadedImageName: string): Record<string, unknown> {
  return {
    '1': {
      class_type: 'LoadImage',
      inputs: { image: uploadedImageName }
    },
    '2': {
      class_type: 'LoadBackgroundRemovalModel',
      inputs: {
        bg_removal_name: 'birefnet.safetensors'
      }
    },
    '3': {
      class_type: 'RemoveBackground',
      inputs: {
        bg_removal_model: ['2', 0],
        image: ['1', 0]
      }
    },
    '4': {
      class_type: 'InvertMask',
      inputs: {
        mask: ['3', 0]
      }
    },
    '5': {
      class_type: 'JoinImageWithAlpha',
      inputs: {
        image: ['1', 0],
        alpha: ['4', 0]
      }
    },
    '6': {
      class_type: 'SaveImage',
      inputs: {
        images: ['5', 0],
        filename_prefix: 'PromptRig3D_Cutout'
      }
    }
  }
}

export function buildImageTo3DWorkflow(
  uploadedImageName: string,
  preset: ImageTo3DPreset = 'game-ready',
  options?: {
    meshModel?: ImageTo3DMeshModel
    textureMode?: ImageTo3DTextureMode
    targetTriangles?: number
    bakePbrUv?: boolean
    bakeNormalAndAo?: boolean
    useRemeshSolid?: boolean
    remeshResolution?: 512 | 768
    useComfyBiRefNet?: boolean
    seed?: number
  }
): Record<string, unknown> {
  const meshModel = options?.meshModel ?? 'trellis2'
  const textureMode = options?.textureMode ?? 'trellis2'
  if (meshModel === 'pixal3d') {
    throw new Error(
      'Pixal3D nodes require dedicated Pixal3D model files that are not downloaded yet. Select "Trellis 2 (Recommended)".'
    )
  }
  if (textureMode === 'ultratex') {
    throw new Error(
      'UltraTex requires an external UltraTex custom node that is not installed in ComfyUI. Select "Standard (Trellis 2)".'
    )
  }

  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  const targetFaceCount =
    options?.targetTriangles ??
    (preset === 'fast' ? 50000 : preset === 'max-detail' ? 500000 : 120000)
  const bakePbrUv = options?.bakePbrUv !== false
  const bakeNormalAndAo = options?.bakeNormalAndAo !== false
  const useRemeshSolid = options?.useRemeshSolid !== false
  const remeshResolution = options?.remeshResolution ?? (preset === 'max-detail' ? 768 : 512)
  const useComfyBiRefNet = Boolean(options?.useComfyBiRefNet)

  // Official Comfy-Org TRELLIS.2 pipeline (verified against ComfyUI's bundled
  // 3d_pixal3d_trellis2_image_to_model.json template):
  //   - Optional native BiRefNet RemoveBackground -> ImageCropToMask(1024, 1024, pad_factor=1.1, '#000000')
  //   - ModelSamplingSD3(shift=5.0) -> Structure KSampler (steps=12, cfg=7.5, euler, normal)
  //   - VaeDecodeStructureTrellis2(resolution='32')
  //   - RescaleCFG(multiplier=0.5) -> Shape KSampler (steps=20, cfg=7.5, euler, normal)
  //   - Trellis2UpsampleStage(1024) -> Upsample KSampler (steps=12, cfg=7.5, euler, simple)
  //   - RemeshMesh(sign_mode='solid', fill=20) BEFORE DecimateMesh!
  //     (Crucial: raw VaeDecodeShapeTrellis outputs 6M-15M non-manifold multi-shell triangles;
  //      decimating it directly destroys limbs while wasting vertices on hair/jacket noise!)
  //   - Texture KSampler MUST use cfg=1.0, euler, normal (cfg=7.5 destroys colors to black!)
  //   - Full PBR UV Bake: UnwrapMesh(pec, 2048, padding=1) -> BakeTextureFromVoxel(2048, ref=['12', 0])
  //     + BakeNormalMapFromMesh(2048, 0.05, true) + BakeAmbientOcclusion(1024, 64)
  //     -> ApplyTextureToMesh (albedo + ORM + normal_map + tangents) -> MeshSmoothNormals(180°) -> SaveGLB
  const workflow: Record<string, unknown> = {
    '1': {
      class_type: 'LoadImage',
      inputs: { image: uploadedImageName }
    }
  }

  let conditioningImageRef: [string, number] = ['1', 0]
  if (useComfyBiRefNet) {
    workflow['1a'] = {
      class_type: 'LoadBackgroundRemovalModel',
      inputs: {
        bg_removal_name: 'birefnet.safetensors'
      }
    }
    workflow['1b'] = {
      class_type: 'RemoveBackground',
      inputs: {
        bg_removal_model: ['1a', 0],
        image: ['1', 0]
      }
    }
    workflow['1c'] = {
      class_type: 'ImageCropToMask',
      inputs: {
        images: ['1', 0],
        masks: ['1b', 0],
        width: 1024,
        height: 1024,
        pad_factor: 1.1,
        grow_mask: 0,
        background: '#000000'
      }
    }
    conditioningImageRef = ['1c', 0]
  }

  Object.assign(workflow, {
    '2': {
      class_type: 'UNETLoader',
      inputs: {
        unet_name: 'trellis_2_int8_convrot.safetensors',
        weight_dtype: 'default'
      }
    },
    '2a': {
      class_type: 'ModelSamplingSD3',
      inputs: {
        model: ['2', 0],
        shift: 5.0
      }
    },
    '2b': {
      class_type: 'RescaleCFG',
      inputs: {
        model: ['2', 0],
        multiplier: 0.5
      }
    },
    '3': {
      class_type: 'CLIPVisionLoader',
      inputs: {
        clip_name: 'dino_v3_vit_l.safetensors'
      }
    },
    '4': {
      class_type: 'VAELoader',
      inputs: {
        vae_name: 'trellis_2_shape_vae_bf16.safetensors'
      }
    },
    '5': {
      class_type: 'VAELoader',
      inputs: {
        vae_name: 'trellis_2_texture_vae_bf16.safetensors'
      }
    },
    '6': {
      class_type: 'Trellis2Conditioning',
      inputs: {
        clip_vision_model: ['3', 0],
        image: conditioningImageRef
      }
    },
    '7': {
      class_type: 'EmptyTrellis2LatentStructure',
      inputs: { batch_size: 1 }
    },
    '8': {
      class_type: 'KSampler',
      inputs: {
        model: ['2a', 0],
        positive: ['6', 0],
        negative: ['6', 1],
        latent_image: ['7', 0],
        seed,
        steps: 12,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    },
    '9': {
      class_type: 'VaeDecodeStructureTrellis2',
      inputs: {
        samples: ['8', 0],
        vae: ['4', 0],
        resolution: '32'
      }
    },
    '10': {
      class_type: 'Trellis2ShapeStage',
      inputs: {
        positive: ['6', 0],
        negative: ['6', 1],
        voxel: ['9', 0]
      }
    },
    '11': {
      class_type: 'KSampler',
      inputs: {
        model: ['2b', 0],
        positive: ['10', 0],
        negative: ['10', 1],
        latent_image: ['10', 2],
        seed,
        steps: preset === 'fast' ? 12 : 20,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    }
  })

  if (preset === 'fast') {
    workflow['12'] = {
      class_type: 'VaeDecodeShapeTrellis',
      inputs: {
        samples: ['11', 0],
        vae: ['4', 0]
      }
    }
    let meshForDecimate: [string, number] = ['12', 0]
    if (useRemeshSolid) {
      workflow['12r'] = {
        class_type: 'RemeshMesh',
        inputs: {
          mesh: ['12', 0],
          resolution: Math.min(512, remeshResolution),
          sign_mode: 'solid',
          'sign_mode.fill': 20.0,
          'sign_mode.qef': false,
          band: 1.0,
          project_back: 0.0,
          fix_poles: false,
          smooth_iters: 0,
          drop_small_components: 0.01,
          precluster_max_verts: 20_000_000
        }
      }
      meshForDecimate = ['12r', 0]
    }
    workflow['13'] = {
      class_type: 'DecimateMesh',
      inputs: {
        mesh: meshForDecimate,
        target_face_count: targetFaceCount,
        placement_mode: 'midpoint'
      }
    }
    workflow['14'] = {
      class_type: 'MeshSmoothNormals',
      inputs: {
        mesh: ['13', 0],
        crease_angle: 180.0
      }
    }
    workflow['15'] = {
      class_type: 'SaveGLB',
      inputs: {
        mesh: ['14', 0],
        filename_prefix: 'PromptRig3D_Fast'
      }
    }
    return workflow
  }

  // Cascade upsample to 1024 for sharp armor, face, hands & fine features (12 GB VRAM safe)
  workflow['11a'] = {
    class_type: 'Trellis2UpsampleStage',
    inputs: {
      positive: ['10', 0],
      negative: ['10', 1],
      shape_latent: ['11', 0],
      vae: ['4', 0],
      target_resolution: 1024
    }
  }
  workflow['11b'] = {
    class_type: 'KSampler',
    inputs: {
      model: ['2b', 0],
      positive: ['11a', 0],
      negative: ['11a', 1],
      latent_image: ['11a', 2],
      seed,
      steps: 12,
      cfg: 7.5,
      sampler_name: 'euler',
      scheduler: 'simple',
      denoise: 1.0
    }
  }
  workflow['12'] = {
    class_type: 'VaeDecodeShapeTrellis',
    inputs: {
      samples: ['11b', 0],
      vae: ['4', 0]
    }
  }

  let meshForDecimate: [string, number] = ['12', 0]
  if (useRemeshSolid) {
    workflow['12r'] = {
      class_type: 'RemeshMesh',
      inputs: {
        mesh: ['12', 0],
        resolution: remeshResolution,
        sign_mode: 'solid',
        'sign_mode.fill': 20.0,
        'sign_mode.qef': false,
        band: 1.0,
        project_back: 0.0,
        fix_poles: false,
        smooth_iters: 0,
        drop_small_components: 0.01,
        precluster_max_verts: 20_000_000
      }
    }
    meshForDecimate = ['12r', 0]
  }

  workflow['13'] = {
    class_type: 'DecimateMesh',
    inputs: {
      mesh: meshForDecimate,
      target_face_count: targetFaceCount,
      placement_mode: 'midpoint'
    }
  }
  workflow['14'] = {
    class_type: 'MeshSmoothNormals',
    inputs: {
      mesh: ['13', 0],
      crease_angle: 180.0
    }
  }
  workflow['15'] = {
    class_type: 'Trellis2TextureStage',
    inputs: {
      positive: ['11a', 0],
      negative: ['11a', 1],
      shape_latent: ['11b', 0]
    }
  }
  workflow['16'] = {
    class_type: 'KSampler',
    inputs: {
      model: ['2', 0],
      positive: ['15', 0],
      negative: ['15', 1],
      latent_image: ['15', 2],
      seed,
      steps: 12,
      cfg: 1.0,
      sampler_name: 'euler',
      scheduler: 'normal',
      denoise: 1.0
    }
  }
  workflow['17'] = {
    class_type: 'VaeDecodeTextureTrellis',
    inputs: {
      samples: ['16', 0],
      vae: ['5', 0],
      shape_subdivides: ['12', 1]
    }
  }
  if (bakePbrUv) {
    // Official Comfy-Org PBR UV bake pipeline:
    //   UnwrapMesh (GPU pec atlas, padding=1)
    //   -> BakeTextureFromVoxel (2048px, back-projects onto dense raw mesh!)
    //   -> Optional BakeNormalMapFromMesh (2048px) + BakeAmbientOcclusion (1024px)
    //   -> ApplyTextureToMesh (albedo + ORM + normal_map + tangents)
    //   -> MeshSmoothNormals(180°) -> SaveGLB
    workflow['18'] = {
      class_type: 'UnwrapMesh',
      inputs: {
        mesh: ['14', 0],
        segmenter: 'pec',
        resolution: 2048,
        padding: 1,
        weld_distance: 0.0002
      }
    }
    workflow['19'] = {
      class_type: 'BakeTextureFromVoxel',
      inputs: {
        mesh: ['18', 0],
        voxel_colors: ['17', 0],
        texture_size: 2048,
        reference_mesh: ['12', 0]
      }
    }

    const applyInputs: Record<string, unknown> = {
      mesh: ['18', 0],
      base_color: ['19', 0],
      metallic: ['19', 1],
      roughness: ['19', 2]
    }

    if (bakeNormalAndAo) {
      workflow['19n'] = {
        class_type: 'BakeNormalMapFromMesh',
        inputs: {
          low_poly: ['18', 0],
          high_poly: ['12', 0],
          resolution: 2048,
          cage_distance: 0.05,
          ignore_backfaces: true
        }
      }
      workflow['19a'] = {
        class_type: 'BakeAmbientOcclusion',
        inputs: {
          low_poly: ['18', 0],
          high_poly: ['12', 0],
          resolution: 1024,
          samples: 64,
          max_distance: 0.5,
          strength: 1.0,
          bias: 0.01
        }
      }
      applyInputs.normal_map = ['19n', 0]
      applyInputs.occlusion = ['19a', 0]
    }

    workflow['20'] = {
      class_type: 'ApplyTextureToMesh',
      inputs: applyInputs
    }
    workflow['21'] = {
      class_type: 'MeshSmoothNormals',
      inputs: {
        mesh: ['20', 0],
        crease_angle: 180.0
      }
    }
    workflow['22'] = {
      class_type: 'SaveGLB',
      inputs: {
        mesh: ['21', 0],
        filename_prefix: `PromptRig3D_${preset}_PBR`
      }
    }
    return workflow
  }

  workflow['18'] = {
    class_type: 'PaintMesh',
    inputs: {
      mesh: ['14', 0],
      voxel_colors: ['17', 0]
    }
  }
  workflow['19'] = {
    class_type: 'SaveGLB',
    inputs: {
      mesh: ['18', 0],
      filename_prefix: `PromptRig3D_${preset}`
    }
  }
  return workflow
}

export interface Hi3DRefineOptions {
  /** Sparc3D extraction resolution ladder: '512' (1 pass) or '1024' (2 passes). '1536' is blocked for 12 GB GPUs. */
  resolution?: '512' | '1024' | '1536'
  /** 'fp8' recommended for 1024³ on 12 GB VRAM (~2 GB per transformer); 'fp16' recommended for 512³. */
  weightDtype?: 'fp16' | 'fp8'
  /** Optional target face count after refinement for game-ready output */
  targetFaceCount?: number
  seed?: number
}

/**
 * Builds a ComfyUI-Hi3D (pure PyTorch) geometry refinement workflow based on Hi3D v1.0 (Sparc3D).
 * Takes a coarse mesh (e.g. from Trellis 2) and the matching reference image in the same orientation.
 *
 * Refinement ladder:
 *  - 512³:  Pass 1 only (64³ grid, ~80k voxels) using transformer_512
 *  - 1024³: Pass 1 + Pass 2 (128³ grid, ~90k voxels) using transformer_1024
 *  - 1536³: Pass 1 + Pass 2 + Pass 3 (192³ grid, ~110k voxels) — requires 24 GB+ VRAM
 */
export function buildHi3DRefineWorkflow(
  imageFilename: string,
  coarseMeshFilename: string,
  options?: Hi3DRefineOptions
): Record<string, unknown> {
  const resolution = options?.resolution ?? '1024'
  if (resolution === '1536') {
    throw new Error(
      'Hi3D v1.0 at 1536³ requires 24 GB+ VRAM and is disabled on 12 GB GPUs to prevent out-of-memory crashes. Choose 1024³ (fp8) for best quality on 12 GB VRAM.'
    )
  }

  const weightDtype = options?.weightDtype ?? (resolution === '1024' ? 'fp8' : 'fp16')
  const transformerFile =
    resolution === '1024'
      ? 'hi3d/hi3d_transformer_1024.safetensors'
      : 'hi3d/hi3d_transformer_512.safetensors'
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000)

  const workflow: Record<string, unknown> = {
    '1': {
      class_type: 'LoadImage',
      inputs: { image: imageFilename }
    },
    '2': {
      class_type: 'Load3D',
      inputs: { model_file: coarseMeshFilename }
    },
    '3': {
      class_type: 'LoadHi3DTransformer',
      inputs: {
        model_name: transformerFile,
        weight_dtype: weightDtype
      }
    },
    '4': {
      class_type: 'LoadHi3DVAE',
      inputs: {
        vae_name: 'hi3d/hi3d_sparse_vae.safetensors'
      }
    },
    '5': {
      class_type: 'Hi3DConditioning',
      inputs: {
        image: ['1', 0]
      }
    },
    '6': {
      class_type: 'Hi3DRefineMesh',
      inputs: {
        model: ['3', 0],
        vae: ['4', 0],
        conditioning: ['5', 0],
        mesh: ['2', 0],
        resolution: Number(resolution),
        seed
      }
    }
  }

  if (options?.targetFaceCount && options.targetFaceCount > 0) {
    workflow['7'] = {
      class_type: 'DecimateMesh',
      inputs: {
        mesh: ['6', 0],
        target_face_count: options.targetFaceCount,
        placement_mode: 'midpoint'
      }
    }
    workflow['8'] = {
      class_type: 'SaveGLB',
      inputs: {
        mesh: ['7', 0],
        filename_prefix: `PromptRig3D_Hi3D_${resolution}`
      }
    }
  } else {
    workflow['7'] = {
      class_type: 'SaveGLB',
      inputs: {
        mesh: ['6', 0],
        filename_prefix: `PromptRig3D_Hi3D_${resolution}`
      }
    }
  }

  return workflow
}

export interface Direct3DV3RefineOptions {
  /** Final SDF voxel grid resolution ('512' fast, '1024' 12 GB recommended, '1536' requires ~13-15 GB VRAM). */
  resolution?: '512' | '1024' | '1536'
  /** Sampling steps per stage (PixelArtistry recommends 16-20 for sharp edges & fewer loose pieces). */
  steps?: number
  /** Optional model filenames matching ComfyUI/models/diffusion_models/ */
  model512?: string
  model1024?: string
  model1536?: string
  clipVisionName?: string
  /** Optional target face count after refinement */
  targetFaceCount?: number
  seed?: number
}

/**
 * Builds a native ComfyUI Direct3D-V3 1.1 cascaded mesh refinement workflow (verified against
 * comfy_extras/nodes_direct3d_v3.py). Feed a grey clay render as `imageFilename` for maximum
 * geometric detail, paired with a coarse base mesh from TRELLIS.2 / VecShape / Pixal3D.
 */
export function buildDirect3DV3Workflow(
  imageFilename: string,
  coarseMeshFilename: string,
  options?: Direct3DV3RefineOptions
): Record<string, unknown> {
  const resolution = options?.resolution ?? '1024'
  const steps = options?.steps ?? 16
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000)
  const model512 = options?.model512 ?? 'direct3d_v3_1.1_512_bf16.safetensors'
  const model1024 = options?.model1024 ?? 'direct3d_v3_1.1_1024_bf16.safetensors'
  const model1536 = options?.model1536 ?? 'direct3d_v3_1.1_1536_bf16.safetensors'
  const clipVisionName = options?.clipVisionName ?? 'dino_v3_vit_h16plus.safetensors'

  const workflow: Record<string, unknown> = {
    '1': {
      class_type: 'LoadImage',
      inputs: { image: imageFilename }
    },
    '2': {
      class_type: 'Load3D',
      inputs: { model_file: coarseMeshFilename }
    },
    '3': {
      class_type: 'CLIPVisionLoader',
      inputs: { clip_name: clipVisionName }
    },
    '4': {
      class_type: 'UNETLoader',
      inputs: { unet_name: model512, weight_dtype: 'default' }
    },
    '5': {
      class_type: 'Direct3DV3Conditioning',
      inputs: {
        clip_vision: ['3', 0],
        resolution: '512',
        mesh: ['2', 0],
        front_image: ['1', 0]
      }
    },
    '6': {
      class_type: 'KSampler',
      inputs: {
        model: ['4', 0],
        positive: ['5', 0],
        negative: ['5', 1],
        latent_image: ['5', 2],
        seed,
        steps,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    }
  }

  let latestLatent: [string, number] = ['6', 0]
  let latestPositive: [string, number] = ['5', 0]

  if (resolution === '1024' || resolution === '1536') {
    workflow['7'] = {
      class_type: 'UNETLoader',
      inputs: { unet_name: model1024, weight_dtype: 'default' }
    }
    workflow['8'] = {
      class_type: 'Direct3DV3UpsampleStage',
      inputs: {
        positive: latestPositive,
        samples: latestLatent,
        resolution: '1024'
      }
    }
    workflow['9'] = {
      class_type: 'KSampler',
      inputs: {
        model: ['7', 0],
        positive: ['8', 0],
        negative: ['8', 1],
        latent_image: ['8', 2],
        seed,
        steps,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    }
    latestPositive = ['8', 0]
    latestLatent = ['9', 0]
  }

  if (resolution === '1536') {
    workflow['10'] = {
      class_type: 'UNETLoader',
      inputs: { unet_name: model1536, weight_dtype: 'default' }
    }
    workflow['11'] = {
      class_type: 'Direct3DV3UpsampleStage',
      inputs: {
        positive: latestPositive,
        samples: latestLatent,
        resolution: '1536'
      }
    }
    workflow['12'] = {
      class_type: 'KSampler',
      inputs: {
        model: ['10', 0],
        positive: ['11', 0],
        negative: ['11', 1],
        latent_image: ['11', 2],
        seed,
        steps,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    }
    latestLatent = ['12', 0]
  }

  workflow['13'] = {
    class_type: 'Direct3DV3Decode',
    inputs: { samples: latestLatent }
  }

  let finalMesh: [string, number] = ['13', 0]
  if (options?.targetFaceCount && options.targetFaceCount > 0) {
    workflow['14'] = {
      class_type: 'DecimateMesh',
      inputs: {
        mesh: finalMesh,
        target_face_count: options.targetFaceCount,
        placement_mode: 'midpoint'
      }
    }
    finalMesh = ['14', 0]
  }

  workflow['15'] = {
    class_type: 'SaveGLB',
    inputs: {
      mesh: finalMesh,
      filename_prefix: `PromptRig3D_Direct3DV3_${resolution}`
    }
  }

  return workflow
}

export function buildAutoRigWorkflow(
  _glbFilename: string,
  _options?: { characterType?: 'humanoid' | 'quadruped' | 'auto' }
): Record<string, unknown> {
  throw new Error(
    'Auto-rigging (MIA – Make It Animatable) is missing installed ComfyUI custom nodes and model weights. This feature will be enabled once MIA nodes are installed.'
  )
}

export function buildMotionWorkflow(
  _riggedFilename: string,
  _motionPrompt: string,
  _options?: { durationSeconds?: number; fps?: number }
): Record<string, unknown> {
  throw new Error(
    'Text-to-animation (HY-Motion 1.0 Lite) is missing installed ComfyUI custom nodes and model weights. This feature will be enabled once HY-Motion nodes are installed.'
  )
}
