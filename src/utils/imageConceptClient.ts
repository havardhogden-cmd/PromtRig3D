export interface Concept2DModelOption {
  id: string
  label: string
  provider: 'comfyui' | 'effigy'
  isLocal?: boolean
}

export const CONCEPT_2D_MODELS: Concept2DModelOption[] = [
  {
    id: 'comfyui:z-image-turbo',
    label: 'Z-Image-Turbo (Local · ComfyUI)',
    provider: 'comfyui',
    isLocal: true
  }
]

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Failed to load image data.'))
    el.src = dataUrl
  })
}

/**
 * Checks whether an image already has a transparent background along its borders.
 */
export async function hasTransparentBackground(dataUrl: string): Promise<boolean> {
  const img = await loadImageElement(dataUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (!w || !h) return false

  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  ctx.drawImage(img, 0, 0, size, size)
  const data = ctx.getImageData(0, 0, size, size).data

  let transparentCount = 0
  let totalBorder = 0
  for (let i = 0; i < size; i++) {
    const pts = [
      (0 * size + i) * 4 + 3,
      ((size - 1) * size + i) * 4 + 3,
      (i * size + 0) * 4 + 3,
      (i * size + (size - 1)) * 4 + 3
    ]
    for (const aIdx of pts) {
      totalBorder++
      if (data[aIdx] < 40) transparentCount++
    }
  }
  return transparentCount / Math.max(1, totalBorder) > 0.35
}

/**
 * Robust local background removal via border-sampled flood-fill.
 * CRITICAL: Zeros out RGB channels on removed background pixels (not just alpha)
 * so ComfyUI's LoadImage (which drops alpha for RGB tensors) never turns a white
 * background into a 3D box!
 */
export async function removeBackgroundLocally(
  dataUrl: string,
  tolerance = 44
): Promise<string> {
  const img = await loadImageElement(dataUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (!w || !h) throw new Error('Invalid image dimensions.')

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not create 2D canvas context.')

  ctx.drawImage(img, 0, 0, w, h)
  const imgData = ctx.getImageData(0, 0, w, h)
  const data = imgData.data

  // Sample border ring (median/mean RGB) for accurate backdrop color detection
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let sampleCount = 0
  const stepX = Math.max(1, Math.floor(w / 32))
  const stepY = Math.max(1, Math.floor(h / 32))
  const samplePx = (x: number, y: number) => {
    const idx = (y * w + x) * 4
    if (data[idx + 3] < 24) return
    sumR += data[idx]
    sumG += data[idx + 1]
    sumB += data[idx + 2]
    sampleCount++
  }
  for (let x = 0; x < w; x += stepX) {
    samplePx(x, 0)
    samplePx(x, h - 1)
  }
  for (let y = 0; y < h; y += stepY) {
    samplePx(0, y)
    samplePx(w - 1, y)
  }

  const bgR = sampleCount > 0 ? sumR / sampleCount : 255
  const bgG = sampleCount > 0 ? sumG / sampleCount : 255
  const bgB = sampleCount > 0 ? sumB / sampleCount : 255
  const bgIsLight = (bgR + bgG + bgB) / 3 > 195

  const colorDist = (pxIdx: number): number => {
    const dr = data[pxIdx] - bgR
    const dg = data[pxIdx + 1] - bgG
    const db = data[pxIdx + 2] - bgB
    return Math.sqrt(dr * dr + dg * dg + db * db)
  }

  // Keep border-only flood-fill conservative so shiny silver armor/highlights are never eaten.
  // For studio-grade cutouts on characters & cast shadows, install BiRefNet (AI) in Settings.
  const isBackdropLike = (pxIdx: number): boolean => {
    if (data[pxIdx + 3] < 20) return true
    const dist = colorDist(pxIdx)
    if (dist <= tolerance) return true
    if (bgIsLight) {
      const r = data[pxIdx]
      const g = data[pxIdx + 1]
      const b = data[pxIdx + 2]
      const lum = (r + g + b) / 3
      const sat = Math.max(r, g, b) - Math.min(r, g, b)
      if (lum > 224 && sat < 18) return true
    }
    return false
  }

  const total = w * h
  const mask = new Uint8Array(total) // 1 = background removed
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0

  const trySeed = (x: number, y: number) => {
    const p = y * w + x
    if (visited[p]) return
    visited[p] = 1
    if (isBackdropLike(p * 4)) {
      mask[p] = 1
      queue[tail++] = p
    }
  }

  for (let x = 0; x < w; x++) {
    trySeed(x, 0)
    trySeed(x, h - 1)
  }
  for (let y = 1; y < h - 1; y++) {
    trySeed(0, y)
    trySeed(w - 1, y)
  }

  while (head < tail) {
    const p = queue[head++]
    const x = p % w
    const y = (p - x) / w

    if (x > 0) trySeed(x - 1, y)
    if (x < w - 1) trySeed(x + 1, y)
    if (y > 0) trySeed(x, y - 1)
    if (y < h - 1) trySeed(x, y + 1)
  }

  // Pass 2: Remove detached floating drop-shadow islands (keep largest component + substantial parts >= 12% of largest)
  const compId = new Int32Array(total)
  const compSizes: number[] = [0]
  let currentComp = 0
  for (let i = 0; i < total; i++) {
    if (mask[i] === 1 || compId[i] !== 0) continue
    currentComp++
    let size = 0
    let qh = 0
    let qt = 0
    queue[qt++] = i
    compId[i] = currentComp
    while (qh < qt) {
      const p = queue[qh++]
      size++
      const x = p % w
      const y = (p - x) / w
      if (x > 0 && mask[p - 1] === 0 && compId[p - 1] === 0) {
        compId[p - 1] = currentComp
        queue[qt++] = p - 1
      }
      if (x < w - 1 && mask[p + 1] === 0 && compId[p + 1] === 0) {
        compId[p + 1] = currentComp
        queue[qt++] = p + 1
      }
      if (y > 0 && mask[p - w] === 0 && compId[p - w] === 0) {
        compId[p - w] = currentComp
        queue[qt++] = p - w
      }
      if (y < h - 1 && mask[p + w] === 0 && compId[p + w] === 0) {
        compId[p + w] = currentComp
        queue[qt++] = p + w
      }
    }
    compSizes[currentComp] = size
  }

  let maxCompSize = 0
  for (let c = 1; c < compSizes.length; c++) {
    if (compSizes[c] > maxCompSize) maxCompSize = compSizes[c]
  }
  const minKeepSize = Math.max(64, maxCompSize * 0.12)
  for (let i = 0; i < total; i++) {
    const cid = compId[i]
    if (cid > 0 && compSizes[cid] < minKeepSize) {
      mask[i] = 1
    }
  }

  // Zero out RGB + Alpha on removed pixels and gently feather 1px boundary
  const featherTol = tolerance * 1.55
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x
      const idx = p * 4
      if (mask[p] === 1) {
        data[idx] = 0
        data[idx + 1] = 0
        data[idx + 2] = 0
        data[idx + 3] = 0
      } else {
        const hasBgNeighbor =
          (x > 0 && mask[p - 1] === 1) ||
          (x < w - 1 && mask[p + 1] === 1) ||
          (y > 0 && mask[p - w] === 1) ||
          (y < h - 1 && mask[p + w] === 1)
        if (hasBgNeighbor) {
          const d = colorDist(idx)
          if (d < featherTol) {
            const factor = Math.max(
              0,
              Math.min(1, (d - tolerance * 0.55) / (featherTol - tolerance * 0.55))
            )
            // Premultiply RGB to kill white halo fringes
            data[idx] = Math.round(data[idx] * factor)
            data[idx + 1] = Math.round(data[idx + 1] * factor)
            data[idx + 2] = Math.round(data[idx + 2] * factor)
            data[idx + 3] = Math.round(data[idx + 3] * factor)
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0)
  return canvas.toDataURL('image/png')
}

/**
 * Pre-flight preparation for Trellis 2 & Hi3D v1.0:
 * 1. Automatically removes opaque white/gray studio backgrounds if not already transparent.
 * 2. Tightly crops to the subject bounding box and centers it on a 1024x1024 square with padding.
 * 3. Composites background to solid pure BLACK (#000000) so ComfyUI LoadImage never feeds
 *    a white square box into Trellis2Conditioning or Hi3DConditioning.
 */
export async function prepareReferenceImageFor3D(
  dataUrl: string,
  options?: { outputSize?: number; paddingRatio?: number; skipLocalBgRemoval?: boolean }
): Promise<{ dataUrl: string; backgroundWasRemoved: boolean; alreadyTransparent: boolean }> {
  const outputSize = options?.outputSize ?? 1024
  const paddingRatio = options?.paddingRatio ?? 0.05

  let workingUrl = dataUrl
  let backgroundWasRemoved = false

  const alreadyTransparent = await hasTransparentBackground(workingUrl)
  if (!alreadyTransparent) {
    if (options?.skipLocalBgRemoval) {
      // Let ComfyUI's native BiRefNet + ImageCropToMask handle cutout cleanly (avoids
      // flood-fill nibbling gray skin/armor/shadows against studio gray backgrounds).
      return { dataUrl: workingUrl, backgroundWasRemoved: false, alreadyTransparent: false }
    }
    workingUrl = await removeBackgroundLocally(workingUrl, 44)
    backgroundWasRemoved = true
  }

  const img = await loadImageElement(workingUrl)
  const w = img.naturalWidth || img.width
  const h = img.naturalHeight || img.height
  if (!w || !h) return { dataUrl: workingUrl, backgroundWasRemoved, alreadyTransparent }

  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = w
  srcCanvas.height = h
  const srcCtx = srcCanvas.getContext('2d')
  if (!srcCtx) return { dataUrl: workingUrl, backgroundWasRemoved, alreadyTransparent }
  srcCtx.drawImage(img, 0, 0, w, h)
  const srcData = srcCtx.getImageData(0, 0, w, h).data

  let minX = w
  let minY = h
  let maxX = 0
  let maxY = 0
  let found = false

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = srcData[(y * w + x) * 4 + 3]
      if (a > 32) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
        found = true
      }
    }
  }

  const outCanvas = document.createElement('canvas')
  outCanvas.width = outputSize
  outCanvas.height = outputSize
  const outCtx = outCanvas.getContext('2d')
  if (!outCtx) return { dataUrl: workingUrl, backgroundWasRemoved, alreadyTransparent }

  // Official Comfy-Org TRELLIS.2 ImageCropToMask background (#000000) with pad_factor=1.1.
  outCtx.fillStyle = '#000000'
  outCtx.fillRect(0, 0, outputSize, outputSize)

  if (!found || maxX <= minX || maxY <= minY) {
    outCtx.drawImage(img, 0, 0, outputSize, outputSize)
    return { dataUrl: outCanvas.toDataURL('image/png'), backgroundWasRemoved, alreadyTransparent }
  }

  const cropW = maxX - minX + 1
  const cropH = maxY - minY + 1
  const maxDim = Math.max(cropW, cropH)
  const targetSpan = outputSize * (1 - paddingRatio * 2)
  const scale = targetSpan / maxDim
  const drawW = cropW * scale
  const drawH = cropH * scale
  const drawX = (outputSize - drawW) / 2
  const drawY = (outputSize - drawH) / 2

  outCtx.drawImage(img, minX, minY, cropW, cropH, drawX, drawY, drawW, drawH)
  return {
    dataUrl: outCanvas.toDataURL('image/png'),
    backgroundWasRemoved,
    alreadyTransparent
  }
}
