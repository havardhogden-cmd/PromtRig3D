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
  step?: number
  totalSteps?: number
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
    timeoutMs && signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : timeoutMs
        ? AbortSignal.timeout(timeoutMs)
        : signal

  return await fetch(targetUrl, { ...rest, signal: combinedSignal })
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
  onStatus?: (text: string) => void
}): Promise<void> {
  const store = useEditorStore.getState()
  if (store.activeLocalGpuJob) {
    throw new Error(
      `Cannot start a new local job while "${store.activeLocalGpuJob.label}" is running. Wait for it to finish or cancel it first.`
    )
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
      const api = typeof window !== 'undefined' ? window.promptrig3d : undefined
      const logRes = await api?.getLocal3DEngineLogs?.()
      if (logRes?.lastExitError) {
        crashHint = ` (${logRes.lastExitError})`
      }
    } catch {
      // Ignore
    }
    throw new Error(
      freedMemory
        ? `ComfyUI did not respond after clearing VRAM (${base})${crashHint}. Check "Show Advanced ComfyUI Logs" under Settings.`
        : `Cannot connect to ComfyUI at ${base}${crashHint}. Open Settings and start the local 3D engine first.`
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
      const api = typeof window !== 'undefined' ? window.promptrig3d : undefined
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
  signal?: AbortSignal,
  subfolder?: string
): Promise<ComfyOutputFile> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const formData = new FormData()
  formData.append('image', blob, filename)
  formData.append('overwrite', 'true')
  formData.append('type', 'input')
  if (subfolder) {
    formData.append('subfolder', subfolder)
  }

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
        node_errors?: Record<
          string,
          { class_type?: string; errors?: Array<{ type?: string; message?: string; details?: string }> }
        >
      }
      const nodeErrorDetails = Object.values(parsed.node_errors ?? {})
        .map((n) => {
          const e = n.errors?.[0]
          const label = n.class_type || 'node'
          if (!e) return label
          return e.details ? `${label}: ${e.message} (${e.details})` : `${label}: ${e.message}`
        })
        .filter(Boolean)
      if (nodeErrorDetails.length > 0) {
        throw new Error(`ComfyUI workflow error — ${nodeErrorDetails.join(' | ')}`)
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

  let lastNodeId: string | undefined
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
            const pct = Math.min(95, Math.max(5, Math.round(((msg.data.value ?? 0) / msg.data.max) * 100)))
            const nodeId = msg.data.node || lastNodeId
            onProgress?.({
              percent: pct,
              statusText: `Running local GPU pipeline (${msg.data.value ?? 0}/${msg.data.max})...`,
              nodeId,
              step: msg.data.value,
              totalSteps: msg.data.max
            })
          } else if (msg.type === 'executing' && msg.data?.node) {
            lastNodeId = msg.data.node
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

  let consecutiveHttpFailures = 0

  try {
    while (true) {
      if (signal?.aborted) {
        await interruptComfyJob(base)
        throw new DOMException('Job was cancelled by user.', 'AbortError')
      }

      let res: Response | null = null
      try {
        res = await comfyFetch(`${base}/history/${encodeURIComponent(promptId)}`, {
          timeoutMs: 4000,
          signal
        })
      } catch (fetchErr) {
        if (signal?.aborted) {
          await interruptComfyJob(base)
          throw new DOMException('Job was cancelled by user.', 'AbortError')
        }
        const errName = (fetchErr as { name?: string })?.name
        if (errName === 'TimeoutError') {
          consecutiveHttpFailures++
          if (consecutiveHttpFailures >= 15) {
            throw new Error('ComfyUI stopped responding while polling job status.')
          }
          continue
        }
        throw fetchErr
      }

      if (res.ok) {
        consecutiveHttpFailures = 0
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
                  } else if (
                    typeof item === 'string' &&
                    /\.(fbx|glb|gltf|obj|png|webp)$/i.test(item)
                  ) {
                    const rawNorm = item.replace(/\\/g, '/')
                    const isAbsPath = /^[a-zA-Z]:\//.test(rawNorm) || rawNorm.startsWith('/')
                    let relPath = rawNorm.replace(/^\/+/, '')
                    if (isAbsPath) {
                      const outMatch = rawNorm.match(/(?:^|\/)output\/(.+)$/i)
                      if (outMatch && outMatch[1]) {
                        relPath = outMatch[1]
                      } else {
                        const baseSlash = rawNorm.lastIndexOf('/')
                        relPath = baseSlash >= 0 ? rawNorm.slice(baseSlash + 1) : rawNorm
                      }
                    }
                    const slashIdx = relPath.lastIndexOf('/')
                    files.push({
                      filename: slashIdx >= 0 ? relPath.slice(slashIdx + 1) : relPath,
                      subfolder: slashIdx >= 0 ? relPath.slice(0, slashIdx) : '',
                      type: 'output'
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
      } else {
        consecutiveHttpFailures++
        if (consecutiveHttpFailures >= 10) {
          throw new Error(`ComfyUI /history returned HTTP ${res.status} repeatedly.`)
        }
      }

      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 1000)
        if (signal) {
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              void interruptComfyJob(base)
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
  const res = await comfyFetch(`${base}/view?${qs.toString()}`, { signal, cache: 'no-store' })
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

export type Concept2DStyle = 'realistic' | 'dark' | 'stylized' | 'raw'
export type Concept2DPose = 't-pose' | 'a-pose' | 'free'

function getZImagePoseText(pose: Concept2DPose): string {
  switch (pose) {
    case 't-pose':
      return 'strict symmetrical T-pose, both arms extended straight out horizontally at 90 degrees at shoulder height forming a clear letter T shape, wide open space under both arms, palms facing down, fingers spread and clearly visible, straight legs standing slightly apart, full body head to boots facing directly forward, generous left and right margin so outstretched hands are completely inside frame'
    case 'a-pose':
      return 'clean symmetrical A-pose, both arms angled downward and outward at 45 degrees away from the torso with clear empty gap between arms and waist, fingers clearly visible, legs slightly apart, full body head to boots facing directly forward'
    case 'free':
    default:
      return 'full object completely visible from top to bottom with generous margin'
  }
}

function getZImageStylePrefix(style: Concept2DStyle, pose: Concept2DPose = 'a-pose'): string {
  const poseText = getZImagePoseText(pose)
  switch (style) {
    case 'dark':
      return `photorealistic gritty dark survival horror AAA Unreal Engine 5 character render, lifelike realistic human anatomy and natural proportions, heavily weathered worn fabric, scuffed leather, tarnished metal, realistic skin pores and dirt, muted desaturated filmic colors, plain flat mid-gray seamless studio backdrop, even diffused softbox lighting, ${poseText}, isolated subject, no floor plane, no cast shadow, no pedestal, no cropping`
    case 'stylized':
      return `high quality stylized AAA 3D game asset render, clean sculpted shapes, rich balanced colors, detailed PBR materials and textures, plain flat neutral mid-gray studio backdrop, even soft studio lighting, ${poseText}, isolated subject, no floor plane, no cast shadow, no pedestal, no cropping`
    case 'raw':
      return `single isolated subject centered on a plain flat mid-gray studio backdrop, ${poseText}, even soft lighting, no floor plane, no cast shadow, no cropping`
    case 'realistic':
    default:
      return `photorealistic full-body studio photograph, AAA Unreal Engine 5 realistic game character and asset render, lifelike human anatomy and natural proportions, authentic detailed skin pores and hair strands, fine fabric weave, worn leather, brushed real metal, natural filmic colors, plain flat neutral mid-gray seamless studio backdrop, even diffused studio lighting, ${poseText}, isolated single subject, no floor plane, no cast shadow, no pedestal, no text, no cropping`
  }
}

export function buildZImageWorkflow(
  prompt: string,
  options?: { seed?: number; steps?: number; style?: Concept2DStyle; pose?: Concept2DPose }
): Record<string, unknown> {
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  const pose = options?.pose ?? 'a-pose'
  const stylePrefix = getZImageStylePrefix(options?.style ?? 'realistic', pose)
  // Put pose instruction FIRST when T-pose/A-pose is chosen so Z-Image-Turbo obeys the silhouette!
  const poseLead =
    pose === 't-pose'
      ? 'Full-body character in strict T-pose with both arms stretched straight out horizontally to the left and right sides. '
      : pose === 'a-pose'
      ? 'Full-body character in clean A-pose with arms angled away from body. '
      : ''
  // Note: Z-Image-Turbo is distilled for cfg=1.0, so positive style descriptors do the heavy lifting
  // (negative prompts are ignored at cfg=1.0).
  const fullPrompt = `${poseLead}${prompt.trim()}. ${stylePrefix}`
  const negativePrompt =
    'cartoon, chibi, toy, plastic, clay figure, vinyl figure, pixar, fortnite, low poly, blurry, cropped, out of frame, cluttered background, floor shadow, text, watermark'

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
  options?: { denoise?: number; seed?: number; steps?: number; style?: Concept2DStyle; pose?: Concept2DPose }
): Record<string, unknown> {
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  const denoise = Math.max(0.25, Math.min(0.95, options?.denoise ?? 0.8))
  const stylePrefix = getZImageStylePrefix(options?.style ?? 'realistic', options?.pose ?? 'free')
  const fullPrompt = `${editPrompt.trim()}. ${stylePrefix}`
  const negativePrompt =
    'cartoon, chibi, toy, plastic, clay figure, vinyl figure, pixar, blurry, cropped, out of frame, cluttered background, floor shadow, text, watermark'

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
    shapeSteps?: number
    textureResolution?: 2048 | 4096
    bakePbrUv?: boolean
    bakeNormalAndAo?: boolean
    useRemeshSolid?: boolean
    useFillHoles?: boolean
    useDirect3DV3Refine?: boolean
    direct3dSteps?: number
    pixal3dFov?: number
    remeshResolution?: 512 | 768
    useComfyBiRefNet?: boolean
    seed?: number
  }
): Record<string, unknown> {
  const meshModel = options?.meshModel ?? 'trellis2'
  const textureMode = options?.textureMode ?? 'trellis2'
  if (textureMode === 'ultratex') {
    throw new Error(
      'UltraTex requires dedicated UltraTex model weights that are not downloaded yet. Select "Standard (Trellis 2)".'
    )
  }
  const usePixal3D = meshModel === 'pixal3d'

  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  const targetFaceCount =
    options?.targetTriangles ??
    (preset === 'fast' ? 50000 : preset === 'max-detail' ? 500000 : 120000)
  const shapeSteps =
    options?.shapeSteps ?? (preset === 'fast' ? 12 : preset === 'max-detail' ? 36 : 24)
  const textureResolution =
    options?.textureResolution ?? (preset === 'max-detail' ? 4096 : 2048)
  const bakePbrUv = options?.bakePbrUv !== false
  const bakeNormalAndAo = options?.bakeNormalAndAo !== false
  const useRemeshSolid = options?.useRemeshSolid !== false
  const useFillHoles = Boolean(options?.useFillHoles)
  const useDirect3DV3Refine = Boolean(options?.useDirect3DV3Refine)
  const direct3dSteps = options?.direct3dSteps ?? 16
  const pixal3dFov = options?.pixal3dFov ?? 49.13
  const remeshResolution = options?.remeshResolution ?? (preset === 'max-detail' ? 768 : 512)
  const useComfyBiRefNet = Boolean(options?.useComfyBiRefNet)

  // Official Comfy-Org Pixal3D / TRELLIS.2 pipeline (verified against ComfyUI's bundled
  // 3d_pixal3d_trellis2_image_to_model.json template):
  //   - Optional native BiRefNet RemoveBackground -> ImageCropToMask(1024, 1024, pad_factor=1.1, '#000000')
  //   - CFGOverride(1.0, 0.667, 1.0) -> RescaleCFG(0.7) -> ModelSamplingSD3(shift=5.0)
  //     -> Structure KSampler (steps=12, cfg=7.5, euler, normal)
  //   - VaeDecodeStructureTrellis2(resolution='32')
  //   - CFGOverride(1.0, 0.769, 1.0) -> RescaleCFG(0.5)
  //     -> Shape KSampler (steps=20, cfg=7.5, euler, normal)
  //   - Trellis2UpsampleStage(1024) -> Upsample KSampler (steps=12, cfg=7.5, euler, simple)
  //   - RemeshMesh(sign_mode='solid', fill=20, smooth_iters=4) BEFORE DecimateMesh!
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
        unet_name: usePixal3D ? 'pixal3d_int8_convrot.safetensors' : 'trellis_2_int8_convrot.safetensors',
        weight_dtype: 'default'
      }
    },
    '2c': {
      class_type: 'CFGOverride',
      inputs: {
        model: ['2', 0],
        cfg: 1.0,
        start_percent: 0.667,
        end_percent: 1.0
      }
    },
    '2d': {
      class_type: 'RescaleCFG',
      inputs: {
        model: ['2c', 0],
        multiplier: 0.7
      }
    },
    '2a': {
      class_type: 'ModelSamplingSD3',
      inputs: {
        model: ['2d', 0],
        shift: 5.0
      }
    },
    '2e': {
      class_type: 'CFGOverride',
      inputs: {
        model: ['2', 0],
        cfg: 1.0,
        start_percent: 0.769,
        end_percent: 1.0
      }
    },
    '2b': {
      class_type: 'RescaleCFG',
      inputs: {
        model: ['2e', 0],
        multiplier: 0.5
      }
    },
    '3': {
      class_type: 'CLIPVisionLoader',
      inputs: {
        clip_name: usePixal3D ? 'dino_v3_L_naf_fp32.safetensors' : 'dino_v3_vit_l.safetensors'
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
    '6': usePixal3D
      ? {
          class_type: 'Pixal3DConditioning',
          inputs: {
            clip_vision_model: ['3', 0],
            image: conditioningImageRef,
            camera_angle_x: pixal3dFov
          }
        }
      : {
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
        steps: shapeSteps,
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
          smooth_iters: 3,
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

  // Optional inline Direct3D-V3 1.1 INT8 geometry refinement pass (512 -> 1024).
  // Runs using native ComfyUI nodes (nodes_direct3d_v3.py) BEFORE remesh & PBR bake so
  // TRELLIS.2's full 2K/4K PBR textures are preserved on the sharpened Direct3D-V3 geometry!
  let highPolyMeshRef: [string, number] = ['12', 0]
  if (useDirect3DV3Refine) {
    const d3dCondInputs: Record<string, unknown> = {
      clip_vision: ['d1', 0],
      resolution: '512',
      mesh: ['12', 0],
      front_image: useComfyBiRefNet ? ['1', 0] : conditioningImageRef
    }
    if (useComfyBiRefNet) {
      // Align 1:1 with the uncropped image loaded at node '1'
      d3dCondInputs.front_mask = ['1b', 0]
    }
    workflow['d1'] = {
      class_type: 'CLIPVisionLoader',
      inputs: { clip_name: 'dino_v3_vit_h_bf16.safetensors' }
    }
    workflow['d2'] = {
      class_type: 'UNETLoader',
      inputs: { unet_name: 'direct3d_v3_1.1_512_int8_convrot.safetensors', weight_dtype: 'default' }
    }
    workflow['d3'] = {
      class_type: 'Direct3DV3Conditioning',
      inputs: d3dCondInputs
    }
    workflow['d4'] = {
      class_type: 'KSampler',
      inputs: {
        model: ['d2', 0],
        positive: ['d3', 0],
        negative: ['d3', 1],
        latent_image: ['d3', 2],
        seed,
        steps: direct3dSteps,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    }
    workflow['d5'] = {
      class_type: 'UNETLoader',
      inputs: { unet_name: 'direct3d_v3_1.1_1024_int8_convrot.safetensors', weight_dtype: 'default' }
    }
    workflow['d6'] = {
      class_type: 'Direct3DV3UpsampleStage',
      inputs: {
        positive: ['d3', 0],
        samples: ['d4', 0],
        resolution: '1024'
      }
    }
    workflow['d7'] = {
      class_type: 'KSampler',
      inputs: {
        model: ['d5', 0],
        positive: ['d6', 0],
        negative: ['d6', 1],
        latent_image: ['d6', 2],
        seed,
        steps: direct3dSteps,
        cfg: 7.5,
        sampler_name: 'euler',
        scheduler: 'normal',
        denoise: 1.0
      }
    }
    workflow['d8'] = {
      class_type: 'Direct3DV3Decode',
      inputs: { samples: ['d7', 0] }
    }
    highPolyMeshRef = ['d8', 0]
  }

  let meshForDecimate: [string, number] = highPolyMeshRef
  if (useRemeshSolid) {
    workflow['12r'] = {
      class_type: 'RemeshMesh',
      inputs: {
        mesh: highPolyMeshRef,
        resolution: remeshResolution,
        sign_mode: 'solid',
        'sign_mode.fill': 20.0,
        'sign_mode.qef': false,
        band: 1.0,
        project_back: 0.0,
        fix_poles: false,
        smooth_iters: 5,
        drop_small_components: 0.01,
        precluster_max_verts: 20_000_000
      }
    }
    meshForDecimate = ['12r', 0]
  }

  if (useFillHoles) {
    workflow['12f'] = {
      class_type: 'FillHoles',
      inputs: {
        mesh: meshForDecimate,
        max_perimeter: 0.03,
        weld_epsilon_rel: 1e-5,
        max_vertices: 16,
        fill_chains: false
      }
    }
    meshForDecimate = ['12f', 0]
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
    //   UnwrapMesh (GPU pec atlas, padding=1, 2048 or 4096)
    //   -> BakeTextureFromVoxel (back-projects onto dense raw/refined high-poly mesh!)
    //   -> Optional BakeNormalMapFromMesh (2048/4096) + BakeAmbientOcclusion (1024)
    //   -> ApplyTextureToMesh (albedo + ORM + normal_map + tangents)
    //   -> MeshSmoothNormals(180°) -> SaveGLB
    workflow['18'] = {
      class_type: 'UnwrapMesh',
      inputs: {
        mesh: ['14', 0],
        segmenter: 'pec',
        resolution: textureResolution,
        padding: textureResolution >= 4096 ? 2 : 1,
        weld_distance: 0.0002
      }
    }
    workflow['19'] = {
      class_type: 'BakeTextureFromVoxel',
      inputs: {
        mesh: ['18', 0],
        voxel_colors: ['17', 0],
        texture_size: textureResolution,
        reference_mesh: highPolyMeshRef
      }
    }

    const applyInputs: Record<string, unknown> = {
      mesh: ['18', 0],
      base_color: ['19', 0],
      metallic: ['19', 1],
      roughness: ['19', 2]
    }

    if (bakeNormalAndAo) {
      // Bake normal & AO from the Taubin-smoothed solid remesh on Pixal3D/TRELLIS.2 so raw
      // voxel bumpiness ("orange peel") is not baked back into the PBR maps; only bake from
      // raw highPolyMeshRef when Direct3D-V3 refinement explicitly replaced it with a clean mesh.
      const normalBakeSourceRef = useDirect3DV3Refine ? highPolyMeshRef : meshForDecimate
      workflow['19n'] = {
        class_type: 'BakeNormalMapFromMesh',
        inputs: {
          low_poly: ['18', 0],
          high_poly: normalBakeSourceRef,
          resolution: textureResolution,
          cage_distance: 0.05,
          ignore_backfaces: true
        }
      }
      workflow['19a'] = {
        class_type: 'BakeAmbientOcclusion',
        inputs: {
          low_poly: ['18', 0],
          high_poly: normalBakeSourceRef,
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
        filename_prefix: `PromptRig3D_${usePixal3D ? 'Pixal3D' : 'Trellis2'}_${preset}_${useDirect3DV3Refine ? 'D3DV3_' : ''}${textureResolution}_PBR`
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
  /** Run native ComfyUI BiRefNet background removal and pass mask to Direct3DV3Conditioning */
  useComfyBiRefNet?: boolean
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
  const model512 = options?.model512 ?? 'direct3d_v3_1.1_512_int8_convrot.safetensors'
  const model1024 = options?.model1024 ?? 'direct3d_v3_1.1_1024_int8_convrot.safetensors'
  const model1536 = options?.model1536 ?? 'direct3d_v3_1.1_1536_int8_convrot.safetensors'
  const clipVisionName = options?.clipVisionName ?? 'dino_v3_vit_h_bf16.safetensors'
  const useComfyBiRefNet = Boolean(options?.useComfyBiRefNet)

  const conditioningInputs: Record<string, unknown> = {
    clip_vision: ['3', 0],
    resolution: '512',
    mesh: ['2m', 0],
    front_image: ['1', 0]
  }
  if (useComfyBiRefNet) {
    conditioningInputs.front_mask = ['1b', 0]
  }

  const workflow: Record<string, unknown> = {
    '1': {
      class_type: 'LoadImage',
      inputs: { image: imageFilename }
    },
    ...(useComfyBiRefNet
      ? {
          '1a': {
            class_type: 'LoadBackgroundRemovalModel',
            inputs: { bg_removal_name: 'birefnet.safetensors' }
          },
          '1b': {
            class_type: 'RemoveBackground',
            inputs: { bg_removal_model: ['1a', 0], image: ['1', 0] }
          }
        }
      : {}),
    '2': {
      class_type: 'Load3DAdvanced',
      inputs: {
        model_file: coarseMeshFilename,
        viewport_state: {},
        width: 1024,
        height: 1024
      }
    },
    '2m': {
      class_type: 'Get3DComponents',
      inputs: {
        model_3d: ['2', 0]
      }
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
      inputs: conditioningInputs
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

  workflow['14s'] = {
    class_type: 'MeshSmoothNormals',
    inputs: {
      mesh: finalMesh,
      crease_angle: 180.0
    }
  }

  workflow['15'] = {
    class_type: 'SaveGLB',
    inputs: {
      mesh: ['14s', 0],
      filename_prefix: `PromptRig3D_Direct3DV3_${resolution}`
    }
  }

  return workflow
}

export interface MeshOptimizeOptions {
  targetTriangles: number
  fillHoles?: boolean
  weldVertices?: boolean
  smoothNormals?: boolean
}

/**
 * Native ComfyUI LOD / Mesh Optimizer workflow.
 * Runs Load3DAdvanced -> Get3DComponents -> [WeldVertices] -> [FillHoles] -> DecimateMesh(midpoint) -> [MeshSmoothNormals] -> SaveGLB.
 * Note: Decimate outputs geometry-only (no UV textures preserved after simplification).
 */
export function buildMeshOptimizeWorkflow(
  meshFilename: string,
  options: MeshOptimizeOptions
): Record<string, unknown> {
  const targetFaceCount = Math.max(500, Math.round(options.targetTriangles))
  const weldVertices = options.weldVertices !== false
  const fillHoles = Boolean(options.fillHoles)
  const smoothNormals = options.smoothNormals !== false

  const workflow: Record<string, unknown> = {
    '1': {
      class_type: 'Load3DAdvanced',
      inputs: {
        model_file: meshFilename,
        viewport_state: {},
        width: 1024,
        height: 1024
      }
    },
    '2': {
      class_type: 'Get3DComponents',
      inputs: {
        model_3d: ['1', 0]
      }
    }
  }

  let latestMesh: [string, number] = ['2', 0]

  if (weldVertices) {
    workflow['3w'] = {
      class_type: 'WeldVertices',
      inputs: {
        mesh: latestMesh,
        epsilon_rel: 1e-5,
        epsilon_abs: 0.0
      }
    }
    latestMesh = ['3w', 0]
  }

  if (fillHoles) {
    workflow['3f'] = {
      class_type: 'FillHoles',
      inputs: {
        mesh: latestMesh,
        max_perimeter: 0.03,
        weld_epsilon_rel: 1e-5,
        max_vertices: 16,
        fill_chains: false
      }
    }
    latestMesh = ['3f', 0]
  }

  workflow['4'] = {
    class_type: 'DecimateMesh',
    inputs: {
      mesh: latestMesh,
      target_face_count: targetFaceCount,
      placement_mode: 'midpoint'
    }
  }
  latestMesh = ['4', 0]

  if (smoothNormals) {
    workflow['5'] = {
      class_type: 'MeshSmoothNormals',
      inputs: {
        mesh: latestMesh,
        crease_angle: 180.0
      }
    }
    latestMesh = ['5', 0]
  }

  const labelK = Math.max(1, Math.round(targetFaceCount / 1000))
  workflow['6'] = {
    class_type: 'SaveGLB',
    inputs: {
      mesh: latestMesh,
      filename_prefix: `PromptRig3D_LOD_${labelK}k`
    }
  }

  return workflow
}

export async function getComfyAvailableNodes(comfyuiUrl: string): Promise<Set<string>> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const res = await comfyFetch(`${base}/object_info`, { timeoutMs: 8000 })
  if (!res.ok) {
    throw new Error(`Could not query ComfyUI nodes (${res.status}). Is ComfyUI running?`)
  }
  const json = (await res.json()) as Record<string, unknown>
  return new Set(Object.keys(json))
}

export interface ComfyNodeCapabilities {
  hasMia: boolean
  hasUniRig: boolean
  hasHyMotion: boolean
}

export function detectComfyNodeCapabilities(availableNodes: Set<string> | null): ComfyNodeCapabilities {
  if (!availableNodes || availableNodes.size === 0) {
    return { hasMia: false, hasUniRig: false, hasHyMotion: false }
  }
  const hasMia =
    availableNodes.has('MIAAutoRig') &&
    availableNodes.has('MIALoadModel') &&
    availableNodes.has('UniRigLoadMesh') &&
    availableNodes.has('UniRigPreviewRiggedMesh')
  const hasUniRig =
    availableNodes.has('UniRigAutoRig') &&
    availableNodes.has('UniRigLoadModel') &&
    availableNodes.has('UniRigLoadMesh') &&
    availableNodes.has('UniRigPreviewRiggedMesh')
  const hasHyMotion = [...availableNodes].some((name) => /^HYMotion|^HyMotion/i.test(name))
  return { hasMia, hasUniRig, hasHyMotion }
}

export interface AutoRigWorkflowOptions {
  mode?: 'mia' | 'unirig' | 'unirig_humanoid'
  skeletonTemplate?: 'mixamo' | 'articulationxl'
  targetFaceCount?: number
  noFingers?: boolean
  useNormal?: boolean
  resetToRest?: boolean
  characterType?: 'humanoid' | 'quadruped' | 'auto'
}

export function buildAutoRigWorkflow(
  glbFilename: string,
  options?: AutoRigWorkflowOptions,
  availableNodes?: Set<string>
): Record<string, unknown> {
  const mode = options?.mode ?? (options?.characterType === 'quadruped' ? 'unirig' : 'mia')
  const noFingers = options?.noFingers !== false
  const useNormal = options?.useNormal !== false
  const resetToRest = Boolean(options?.resetToRest)
  const skeletonTemplate =
    options?.skeletonTemplate ?? (mode === 'unirig_humanoid' ? 'mixamo' : 'articulationxl')
  const targetFaceCount = options?.targetFaceCount ?? 120000

  const hasFullMia =
    !availableNodes ||
    (availableNodes.has('MIAAutoRig') &&
      availableNodes.has('MIALoadModel') &&
      availableNodes.has('UniRigLoadMesh') &&
      availableNodes.has('UniRigPreviewRiggedMesh'))
  const hasFullUniRig =
    !availableNodes ||
    (availableNodes.has('UniRigAutoRig') &&
      availableNodes.has('UniRigLoadModel') &&
      availableNodes.has('UniRigLoadMesh') &&
      availableNodes.has('UniRigPreviewRiggedMesh'))

  if (availableNodes && mode === 'mia' && !hasFullMia) {
    throw new Error(
      'MIA rigging nodes are not loaded in ComfyUI yet. Open Settings → install "Auto-Rigging (UniRig + MIA)", then click Restart ComfyUI. (Tip: You can also export .GLB for free Mixamo rigging right now!)'
    )
  }
  if (availableNodes && mode !== 'mia' && !hasFullUniRig) {
    throw new Error(
      'UniRig rigging nodes are not loaded in ComfyUI yet. Open Settings → install "Auto-Rigging (UniRig + MIA)", then click Restart ComfyUI. (Tip: You can also export .GLB for free Mixamo rigging right now!)'
    )
  }

  // Real ComfyUI-UniRig MIA pipeline (verified against nodes/mia_auto_rig.py & workflows/mia_humanoid.json)
  if (mode === 'mia' && hasFullMia) {
    return {
      '1': {
        class_type: 'UniRigLoadMesh',
        inputs: {
          source_folder: 'input',
          file_path: glbFilename
        }
      },
      '2': {
        class_type: 'MIALoadModel',
        inputs: {
          precision: 'auto',
          attn_backend: 'auto'
        }
      },
      '3': {
        class_type: 'MIAAutoRig',
        inputs: {
          trimesh: ['1', 0],
          model: ['2', 0],
          fbx_name: `PromptRig3D_MIA_${Date.now()}`,
          no_fingers: noFingers,
          use_normal: useNormal,
          reset_to_rest: resetToRest
        }
      },
      '4': {
        class_type: 'UniRigPreviewRiggedMesh',
        inputs: {
          fbx_output_path: ['3', 0]
        }
      }
    }
  }

  // Real ComfyUI-UniRig general-purpose pipeline (verified against nodes/auto_rig.py & workflows/unirig_bird.json)
  // Supports bulky humanoids ('mixamo') and any creature/quadruped/monster ('articulationxl').
  return {
    '1': {
      class_type: 'UniRigLoadMesh',
      inputs: {
        source_folder: 'input',
        file_path: glbFilename
      }
    },
    '2': {
      class_type: 'UniRigLoadModel',
      inputs: {
        precision: 'auto',
        attn_backend: 'auto'
      }
    },
    '3': {
      class_type: 'UniRigAutoRig',
      inputs: {
        trimesh: ['1', 0],
        model: ['2', 0],
        skeleton_template: skeletonTemplate,
        fbx_name:
          mode === 'unirig_humanoid'
            ? `PromptRig3D_UniRig_Mixamo_${Date.now()}`
            : `PromptRig3D_UniRig_${Date.now()}`,
        target_face_count: targetFaceCount,
        debug: false
      }
    },
    '4': {
      class_type: 'UniRigPreviewRiggedMesh',
      inputs: {
        fbx_output_path: ['3', 0]
      }
    }
  }
}

export interface HyMotionAvailableModels {
  ditModels: string[]
  clipModels: string[]
  llmModels: string[]
}

export async function getComfyHyMotionModels(comfyuiUrl: string): Promise<HyMotionAvailableModels> {
  const base = normalizeBaseUrl(comfyuiUrl)
  const extractCombo = (json: unknown, nodeName: string, inputName: string): string[] => {
    const node = (json as Record<string, { input?: { required?: Record<string, unknown[]> } }> | null)?.[nodeName]
    const spec = node?.input?.required?.[inputName]
    return Array.isArray(spec) && Array.isArray(spec[0])
      ? spec[0].filter((x): x is string => typeof x === 'string' && x !== 'none')
      : []
  }

  const [ditRes, encRes] = await Promise.all([
    comfyFetch(`${base}/object_info/HYMotionDiTLoader`, { timeoutMs: 5000 }).catch(() => null),
    comfyFetch(`${base}/object_info/HYMotionTextEncoderLoader`, { timeoutMs: 5000 }).catch(() => null)
  ])

  const ditJson = ditRes?.ok ? await ditRes.json().catch(() => null) : null
  const encJson = encRes?.ok ? await encRes.json().catch(() => null) : null

  return {
    ditModels: extractCombo(ditJson, 'HYMotionDiTLoader', 'model_name'),
    clipModels: extractCombo(encJson, 'HYMotionTextEncoderLoader', 'clip_name'),
    llmModels: extractCombo(encJson, 'HYMotionTextEncoderLoader', 'llm_name')
  }
}

export interface MotionWorkflowOptions {
  ditModel?: string
  clipName?: string
  llmName?: string
  durationSeconds?: number
  fps?: number
  seed?: number
  inPlace?: boolean
  targetPoseType?: 'A-Pose' | 'T-Pose'
}

/**
 * Exact ComfyUI-HyMotion 5-node retargeting workflow (verified against nodes_modular.py):
 * HYMotionDiTLoader -> HYMotionTextEncoderLoader -> HYMotionTextEncode -> HYMotionSampler -> HYMotionRetargetFBX
 */
export function buildMotionWorkflow(
  riggedFilename: string,
  motionPrompt: string,
  options?: MotionWorkflowOptions,
  availableNodes?: Set<string>
): Record<string, unknown> {
  const durationSeconds = Math.max(1, Math.min(12, options?.durationSeconds ?? 4))
  const fps = options?.fps ?? 30
  const seed = options?.seed ?? Math.floor(Math.random() * 1_000_000_000)
  const ditModel = options?.ditModel ?? 'HY-Motion-1.0-Lite'
  const clipName = options?.clipName ?? 'clip-vit-large-patch14.safetensors'
  const llmName = options?.llmName ?? 'Qwen3-8B_fp8.safetensors'
  const inPlace = options?.inPlace !== false
  // Use 'T-Pose' (smart_arm_align=False) because retarget_animation's position-based
  // vector-space solver handles both A-Pose and T-Pose skeletons natively; enabling
  // smart_arm_align rotates rest_rotation without updating joint positions and double-rotates arms.
  const targetPoseType = options?.targetPoseType ?? 'T-Pose'

  if (
    availableNodes &&
    (!availableNodes.has('HYMotionDiTLoader') ||
      !availableNodes.has('HYMotionTextEncoderLoader') ||
      !availableNodes.has('HYMotionTextEncode') ||
      !availableNodes.has('HYMotionSampler') ||
      !availableNodes.has('HYMotionRetargetFBX'))
  ) {
    throw new Error(
      'HY-Motion nodes are not fully loaded in ComfyUI yet. Open Settings → install "Text → Animation (HY-Motion 1.0 Lite)", then click Restart ComfyUI.'
    )
  }

  return {
    '1': {
      class_type: 'HYMotionDiTLoader',
      inputs: {
        model_name: ditModel,
        device: 'cuda'
      }
    },
    '2': {
      class_type: 'HYMotionTextEncoderLoader',
      inputs: {
        clip_name: clipName,
        llm_name: llmName,
        device: 'cuda'
      }
    },
    '3': {
      class_type: 'HYMotionTextEncode',
      inputs: {
        text_encoder: ['2', 0],
        text: motionPrompt.trim() || 'Idle breathing animation, subtle arm movement'
      }
    },
    '4': {
      class_type: 'HYMotionSampler',
      inputs: {
        dit_model: ['1', 0],
        text_embeds: ['3', 0],
        duration: durationSeconds,
        seed,
        cfg_scale: 5.0,
        num_samples: 1,
        validation_steps: 30,
        sampler_method: 'dopri5'
      }
    },
    '5': {
      class_type: 'HYMotionRetargetFBX',
      inputs: {
        motion_data: ['4', 0],
        target_fbx: riggedFilename,
        output_dir: 'hymotion_retarget',
        filename_prefix: 'PromptRig3D_Anim',
        neutral_fingers: true,
        unique_names: true,
        in_place: inPlace,
        fps,
        target_pose_type: targetPoseType
      }
    }
  }
}
