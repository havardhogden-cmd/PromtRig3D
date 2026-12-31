import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { MaterialProps, SceneNodeData } from '../types/scene'
import { toPlainBufferGeometry } from './builderHelpers'
import { extractMaterialProps, generateNodeId } from './builderRunner'
import { createDefaultMaterial } from './defaultModel'
import { optimizeHumanoidSkeleton, RigSkeletonPreset } from './skeletonOptimizer'

const externalGeometryCache = new Map<string, THREE.BufferGeometry>()

export interface RiggedSceneEntry {
  scene: THREE.Group
  animations: THREE.AnimationClip[]
  boneCount: number
}

const riggedSceneCache = new Map<string, RiggedSceneEntry>()

const MATERIAL_TEXTURE_SLOTS = [
  'map',
  'roughnessMap',
  'metalnessMap',
  'normalMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'specularMap',
  'alphaMap'
] as const

function collectMaterialTextures(mat: THREE.Material, out: Set<THREE.Texture>): void {
  const rec = mat as unknown as Record<string, unknown>
  for (const slot of MATERIAL_TEXTURE_SLOTS) {
    const val = rec[slot]
    if (val instanceof THREE.Texture) {
      out.add(val)
    }
  }
}

function disposeTextureAndBitmap(tex: THREE.Texture): void {
  const img = tex.image as unknown
  tex.dispose()
  if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
    try {
      img.close()
    } catch {
      // Already closed
    }
  }
}

/**
 * Recomputes smooth, area-weighted vertex normals by welding duplicate vertex positions
 * ONLY for the normal calculation (without modifying vertex order, UVs, skinIndex, or skinWeight).
 * Fixes faceted / flat-shaded "disco ball" triangles produced when UniRig/MIA unwelds FBX meshes.
 */
export function smoothSplitVertexNormals(geom: THREE.BufferGeometry): void {
  const pos = geom.getAttribute('position')
  if (!pos || pos.count < 3) return
  const index = geom.index
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3)
  if (triCount <= 0) return

  const keyToSum = new Map<string, [number, number, number]>()
  const vertKeys = new Array<string>(pos.count)
  const scale = 1e4

  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * scale)},${Math.round(pos.getY(i) * scale)},${Math.round(pos.getZ(i) * scale)}`
    vertKeys[i] = key
    if (!keyToSum.has(key)) {
      keyToSum.set(key, [0, 0, 0])
    }
  }

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2

    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0)
    const e1x = pos.getX(i1) - x0, e1y = pos.getY(i1) - y0, e1z = pos.getZ(i1) - z0
    const e2x = pos.getX(i2) - x0, e2y = pos.getY(i2) - y0, e2z = pos.getZ(i2) - z0

    // Area-weighted face normal = cross(e1, e2)
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x

    const s0 = keyToSum.get(vertKeys[i0])!
    s0[0] += nx; s0[1] += ny; s0[2] += nz
    const s1 = keyToSum.get(vertKeys[i1])!
    s1[0] += nx; s1[1] += ny; s1[2] += nz
    const s2 = keyToSum.get(vertKeys[i2])!
    s2[0] += nx; s2[1] += ny; s2[2] += nz
  }

  const normals = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const s = keyToSum.get(vertKeys[i])!
    const len = Math.hypot(s[0], s[1], s[2])
    if (len > 1e-8) {
      normals[i * 3] = s[0] / len
      normals[i * 3 + 1] = s[1] / len
      normals[i * 3 + 2] = s[2] / len
    } else {
      normals[i * 3 + 1] = 1
    }
  }
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
}

function disposeMaterialsOnly(root: THREE.Object3D): void {
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (m) materials.add(m)
      }
      const origMats = obj.userData?.originalMaterials
      if (Array.isArray(origMats)) {
        for (const m of origMats) {
          if (m instanceof THREE.Material) materials.add(m)
        }
      }
    }
  })
  for (const m of materials) {
    collectMaterialTextures(m, textures)
    m.dispose()
  }
  for (const t of textures) {
    disposeTextureAndBitmap(t)
  }
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry)
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (m) materials.add(m)
      }
      const origMats = obj.userData?.originalMaterials
      if (Array.isArray(origMats)) {
        for (const m of origMats) {
          if (m instanceof THREE.Material) materials.add(m)
        }
      }
    }
  })
  for (const g of geometries) g.dispose()
  for (const m of materials) {
    collectMaterialTextures(m, textures)
    m.dispose()
  }
  for (const t of textures) disposeTextureAndBitmap(t)
}

export function registerRiggedScene(id: string, entry: RiggedSceneEntry): void {
  const prev = riggedSceneCache.get(id)
  if (prev && prev !== entry) {
    disposeObjectTree(prev.scene)
  }
  riggedSceneCache.set(id, entry)
}

export function getRiggedScene(id?: string): RiggedSceneEntry | undefined {
  return id ? riggedSceneCache.get(id) : undefined
}

export function moveRiggedSceneKey(oldId: string, newId: string, updatedEntry: RiggedSceneEntry): void {
  if (oldId !== newId) {
    riggedSceneCache.delete(oldId)
  }
  riggedSceneCache.set(newId, updatedEntry)
}

export function pruneRiggedScenes(keepIds: Set<string>): number {
  let disposed = 0
  for (const [id, entry] of riggedSceneCache.entries()) {
    if (!keepIds.has(id)) {
      disposeObjectTree(entry.scene)
      riggedSceneCache.delete(id)
      disposed++
    }
  }
  return disposed
}

export function clearRiggedScenes(): void {
  for (const entry of riggedSceneCache.values()) {
    disposeObjectTree(entry.scene)
  }
  riggedSceneCache.clear()
}

export function registerExternalGeometry(id: string, geometry: THREE.BufferGeometry): void {
  const prev = externalGeometryCache.get(id)
  if (prev && prev !== geometry) {
    prev.dispose()
  }
  externalGeometryCache.set(id, geometry)
}

export function getExternalGeometry(id?: string): THREE.BufferGeometry | undefined {
  return id ? externalGeometryCache.get(id) : undefined
}

export function disposeExternalGeometry(id: string): void {
  const geom = externalGeometryCache.get(id)
  if (!geom) return
  geom.dispose()
  externalGeometryCache.delete(id)
}

export function pruneExternalGeometries(keepIds: Set<string>): number {
  let disposed = 0
  for (const [id, geom] of externalGeometryCache.entries()) {
    if (!keepIds.has(id)) {
      geom.dispose()
      externalGeometryCache.delete(id)
      disposed++
    }
  }
  return disposed
}

export function clearExternalGeometries(): void {
  for (const geom of externalGeometryCache.values()) {
    geom.dispose()
  }
  externalGeometryCache.clear()
}

function imageToDataUrl(img: unknown, cache?: WeakMap<object, string>): string | undefined {
  if (!img || typeof img !== 'object') return undefined
  if (cache?.has(img)) {
    return cache.get(img)
  }
  let result: string | undefined
  if (img instanceof HTMLCanvasElement) {
    try {
      result = img.toDataURL('image/png')
    } catch {
      result = undefined
    }
  } else if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) {
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.drawImage(img, 0, 0)
      result = canvas.toDataURL('image/png')
    }
  } else if (img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0) {
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.drawImage(img, 0, 0)
      result = canvas.toDataURL('image/png')
    }
  }
  if (result && cache) {
    cache.set(img, result)
  }
  return result
}

function createCanvasTextureFromSource(
  tex: THREE.Texture | null | undefined,
  targetFlipY: boolean,
  isSrgb: boolean,
  cache?: WeakMap<object, Map<string, THREE.CanvasTexture>>
): THREE.CanvasTexture | null {
  if (!tex || !tex.image || typeof document === 'undefined') return null
  const imgObj = tex.image as object
  const key = `${targetFlipY ? 1 : 0}_${isSrgb ? 1 : 0}`
  if (cache) {
    const byVariant = cache.get(imgObj)
    const hit = byVariant?.get(key)
    if (hit) return hit
  }
  const img = tex.image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }
  const w = img.naturalWidth || img.width || 0
  const h = img.naturalHeight || img.height || 0
  if (w <= 0 || h <= 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(tex.image as CanvasImageSource, 0, 0, w, h)
  const canvasTex = new THREE.CanvasTexture(canvas)
  canvasTex.flipY = targetFlipY
  canvasTex.wrapS = THREE.ClampToEdgeWrapping
  canvasTex.wrapT = THREE.ClampToEdgeWrapping
  canvasTex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  canvasTex.needsUpdate = true
  if (cache) {
    let byVariant = cache.get(imgObj)
    if (!byVariant) {
      byVariant = new Map()
      cache.set(imgObj, byVariant)
    }
    byVariant.set(key, canvasTex)
  }
  return canvasTex
}

function extractLightweightMaterial(mat: THREE.Material | THREE.Material[] | undefined): MaterialProps {
  const m = Array.isArray(mat) ? mat[0] : mat
  if (m && m instanceof THREE.MeshStandardMaterial) {
    const flipY = m.map
      ? m.map.flipY
      : m.roughnessMap
        ? m.roughnessMap.flipY
        : m.normalMap
          ? m.normalMap.flipY
          : false
    return {
      color: `#${m.color.getHexString()}`,
      roughness: m.roughness,
      metalness: Math.min(1, Math.max(0, m.metalness)),
      emissive: `#${m.emissive.getHexString()}`,
      emissiveIntensity: m.emissiveIntensity,
      flatShading: m.flatShading,
      flipY
    }
  }
  return { ...createDefaultMaterial(), flipY: false }
}

function extractGltfMaterial(
  mat: THREE.Material | THREE.Material[] | undefined,
  imgCache: WeakMap<object, string>,
  donorMat?: THREE.MeshStandardMaterial | null
): MaterialProps {
  const m = Array.isArray(mat) ? mat[0] : mat
  if (m && m instanceof THREE.MeshStandardMaterial) {
    const base = extractMaterialProps(m)
    const mapUrl = base.mapDataUrl ?? imageToDataUrl(m.map?.image, imgCache)
    const roughUrl = base.roughnessMapDataUrl ?? imageToDataUrl(m.roughnessMap?.image, imgCache)
    const metalUrl = imageToDataUrl(m.metalnessMap?.image, imgCache)
    const normalUrl = imageToDataUrl(m.normalMap?.image, imgCache)
    const aoUrl = imageToDataUrl(m.aoMap?.image, imgCache)
    const flipY = m.map
      ? m.map.flipY
      : m.roughnessMap
        ? m.roughnessMap.flipY
        : m.normalMap
          ? m.normalMap.flipY
          : false
    return {
      ...base,
      flipY,
      ...(mapUrl ? { mapDataUrl: mapUrl } : {}),
      ...(roughUrl ? { roughnessMapDataUrl: roughUrl } : {}),
      ...(metalUrl ? { metalnessMapDataUrl: metalUrl } : {}),
      ...(normalUrl ? { normalMapDataUrl: normalUrl } : {}),
      ...(aoUrl ? { aoMapDataUrl: aoUrl } : {})
    }
  }
  if (m && (m instanceof THREE.MeshPhongMaterial || m instanceof THREE.MeshLambertMaterial)) {
    const mapTex = m.map ?? donorMat?.map ?? null
    const normalTex =
      donorMat?.normalMap ?? (m instanceof THREE.MeshPhongMaterial ? m.normalMap : null) ?? null
    const roughTex = donorMat?.roughnessMap ?? null
    const metalTex = donorMat?.metalnessMap ?? null
    const aoTex = donorMat?.aoMap ?? m.aoMap ?? null
    const mapUrl = imageToDataUrl(mapTex?.image, imgCache)
    const normalUrl = imageToDataUrl(normalTex?.image, imgCache)
    const roughUrl = imageToDataUrl(roughTex?.image, imgCache)
    const metalUrl = imageToDataUrl(metalTex?.image, imgCache)
    const aoUrl = imageToDataUrl(aoTex?.image, imgCache)
    const flipY = mapTex ? mapTex.flipY : m.map ? m.map.flipY : true
    return {
      color: mapUrl ? '#ffffff' : `#${m.color.getHexString()}`,
      roughness: roughTex ? (donorMat?.roughness ?? 1.0) : 0.62,
      metalness: metalTex ? Math.min(1, Math.max(0, donorMat?.metalness ?? 1.0)) : 0.08,
      emissive: m.emissiveMap ? `#${m.emissive.getHexString()}` : '#000000',
      emissiveIntensity: m.emissiveMap ? m.emissiveIntensity : 0,
      flatShading: false,
      flipY,
      ...(mapUrl ? { mapDataUrl: mapUrl } : {}),
      ...(roughUrl ? { roughnessMapDataUrl: roughUrl } : {}),
      ...(metalUrl ? { metalnessMapDataUrl: metalUrl } : {}),
      ...(normalUrl ? { normalMapDataUrl: normalUrl } : {}),
      ...(aoUrl ? { aoMapDataUrl: aoUrl } : {})
    }
  }
  return { ...createDefaultMaterial(), flipY: false }
}

export async function parseGlbArrayBufferToSceneNodes(
  arrayBuffer: ArrayBuffer,
  rootName = 'ComfyUI_Model',
  pbrDonorBuffer?: ArrayBuffer,
  rigPreset: RigSkeletonPreset = 'standard'
): Promise<{ rootNode: SceneNodeData; childNodes: SceneNodeData[] }> {
  const headerBytes = new Uint8Array(arrayBuffer, 0, Math.min(20, arrayBuffer.byteLength))
  const headerText = new TextDecoder('ascii').decode(headerBytes)
  const isFbx = /\.fbx$/i.test(rootName) || headerText.startsWith('Kaydara FBX') || headerText.startsWith('; FBX')

  let sceneGroup: THREE.Group
  let animations: THREE.AnimationClip[] = []
  let donorMat: THREE.MeshStandardMaterial | null = null
  let donorSceneToDispose: THREE.Group | null = null

  if (isFbx && pbrDonorBuffer && pbrDonorBuffer.byteLength > 0) {
    try {
      const donorLoader = new GLTFLoader()
      const donorGltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        donorLoader.parse(
          pbrDonorBuffer,
          '',
          (result) => resolve(result as unknown as { scene: THREE.Group }),
          (err) => reject(err instanceof Error ? err : new Error(String(err)))
        )
      })
      donorSceneToDispose = donorGltf.scene
      donorGltf.scene.traverse((obj) => {
        if (!donorMat && obj instanceof THREE.Mesh) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          const found = mats.find((mm): mm is THREE.MeshStandardMaterial => mm instanceof THREE.MeshStandardMaterial)
          if (found) donorMat = found
        }
      })
    } catch (e) {
      console.warn('[glbImporter] Failed to parse PBR donor GLB:', e)
    }
  }

  if (isFbx) {
    const fbxLoader = new FBXLoader()
    const parsedFbx = fbxLoader.parse(arrayBuffer, '')
    sceneGroup = parsedFbx
    animations = Array.isArray(parsedFbx.animations) ? parsedFbx.animations : []
  } else {
    const loader = new GLTFLoader()
    const gltf = await new Promise<{ scene: THREE.Group; animations?: THREE.AnimationClip[] }>((resolve, reject) => {
      loader.parse(
        arrayBuffer,
        '',
        (result) => resolve(result as unknown as { scene: THREE.Group; animations?: THREE.AnimationClip[] }),
        (err) => reject(err instanceof Error ? err : new Error(String(err)))
      )
    })
    sceneGroup = gltf.scene
    animations = Array.isArray(gltf.animations) ? gltf.animations : []
  }

  sceneGroup.updateMatrixWorld(true)

  // Check if this GLB contains a skeleton, skinned mesh, or animations
  let boneCount = 0
  let hasSkinnedMesh = false
  let meshCountRaw = 0
  sceneGroup.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) hasSkinnedMesh = true
    if ((obj as THREE.Bone).isBone) boneCount++
    if (obj instanceof THREE.Mesh) meshCountRaw++
  })
  const isRiggedOrAnimated = hasSkinnedMesh || boneCount > 0 || animations.length > 0

  // Normalize scale if unusually tiny or huge, then center X/Z on 0 and place min.y at 0
  const initialBox = new THREE.Box3().setFromObject(sceneGroup)
  if (!initialBox.isEmpty()) {
    const size = new THREE.Vector3()
    initialBox.getSize(size)
    const maxDim = Math.max(size.x, size.y, size.z)
    if (maxDim > 0 && (maxDim < 0.25 || maxDim > 8)) {
      const targetScale = 1.8 / maxDim
      sceneGroup.scale.multiplyScalar(targetScale)
      sceneGroup.updateMatrixWorld(true)
    }

    const scaledBox = new THREE.Box3().setFromObject(sceneGroup)
    const center = new THREE.Vector3()
    scaledBox.getCenter(center)
    sceneGroup.position.x -= center.x
    sceneGroup.position.z -= center.z
    sceneGroup.position.y -= scaledBox.min.y
    sceneGroup.updateMatrixWorld(true)
  }

  const rootId = generateNodeId('glb')
  const rootNode: SceneNodeData = {
    id: rootId,
    name: rootName,
    kind: 'group',
    parentId: null,
    visible: true,
    locked: false,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1]
  }

  if (isRiggedOrAnimated && meshCountRaw > 0) {
    const wrapper = new THREE.Group()
    wrapper.name = `${rootName}_Rigged`
    wrapper.add(sceneGroup)
    let firstMat: THREE.Material | undefined
    const donorTexCache = new WeakMap<object, Map<string, THREE.CanvasTexture>>()
    try {
      sceneGroup.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true
          obj.receiveShadow = true
          if (obj.geometry) {
            // UniRig/MIA exports unwelded FBX/GLB meshes with ~3-4x split vertices and flat
            // per-triangle normals; recompute smooth area-weighted normals by welded position
            // so metallic PBR armor and skin match the smooth pre-rig GLB!
            const posAttr = obj.geometry.getAttribute('position')
            const triCount = obj.geometry.index
              ? obj.geometry.index.count / 3
              : posAttr
                ? posAttr.count / 3
                : 0
            const looksUnwelded = Boolean(
              posAttr && (!obj.geometry.index || (triCount > 0 && posAttr.count > triCount * 1.8))
            )
            if (isFbx || looksUnwelded || !obj.geometry.getAttribute('normal')) {
              smoothSplitVertexNormals(obj.geometry)
            }
          }
          const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material]
          const convertedMats = rawMats.map((m) => {
            if (!m) return m
            if (
              isFbx &&
              (m instanceof THREE.MeshPhongMaterial || m instanceof THREE.MeshLambertMaterial)
            ) {
              if (m.map) {
                m.map.colorSpace = THREE.SRGBColorSpace
                m.map.needsUpdate = true
              }
              const targetFlipY = m.map ? m.map.flipY : true
              // WebGL ignores flipY=true on ImageBitmap textures created by GLTFLoader,
              // so redraw donor PBR maps into cached CanvasTextures so ORM maps stay shared
              // and flipY matches the FBX UV space.
              const activeMap =
                m.map ?? createCanvasTextureFromSource(donorMat?.map, targetFlipY, true, donorTexCache)
              const activeNormalMap =
                createCanvasTextureFromSource(donorMat?.normalMap, targetFlipY, false, donorTexCache) ??
                (m instanceof THREE.MeshPhongMaterial ? m.normalMap : null)
              const activeRoughnessMap = createCanvasTextureFromSource(
                donorMat?.roughnessMap,
                targetFlipY,
                false,
                donorTexCache
              )
              const activeMetalnessMap = createCanvasTextureFromSource(
                donorMat?.metalnessMap,
                targetFlipY,
                false,
                donorTexCache
              )
              const activeAoMap =
                createCanvasTextureFromSource(donorMat?.aoMap, targetFlipY, false, donorTexCache) ?? m.aoMap
              if (activeAoMap) {
                activeAoMap.channel = 0
                if (obj.geometry && !obj.geometry.getAttribute('uv1') && obj.geometry.getAttribute('uv')) {
                  obj.geometry.setAttribute('uv1', obj.geometry.getAttribute('uv'))
                }
              }
              // Only compute tangents when the FBX mesh is genuinely indexed with shared vertices.
              // On unwelded/non-indexed meshes (like MIA/UniRig outputs with ~3x vertices per tri),
              // forcing computeTangents() with a fake sequential index creates flat per-triangle
              // seams/blocky cracks when paired with a normalMap. Leaving tangent unset lets
              // Three.js compute smooth screen-space derivatives (dFdx/dFdy) automatically.
              if (
                activeNormalMap &&
                obj.geometry &&
                obj.geometry.index &&
                !obj.geometry.getAttribute('tangent') &&
                obj.geometry.getAttribute('uv') &&
                obj.geometry.getAttribute('normal')
              ) {
                try {
                  obj.geometry.computeTangents()
                } catch {
                  // Ignore if geometry topology prevents tangent generation
                }
              }
              const std = new THREE.MeshStandardMaterial({
                name: m.name,
                color: activeMap ? new THREE.Color('#ffffff') : m.color.clone(),
                map: activeMap ?? null,
                normalMap: activeNormalMap ?? null,
                ...(donorMat?.normalScale
                  ? { normalScale: donorMat.normalScale.clone() }
                  : m instanceof THREE.MeshPhongMaterial && m.normalScale
                    ? { normalScale: m.normalScale.clone() }
                    : {}),
                bumpMap: activeNormalMap ? null : m.bumpMap ?? null,
                bumpScale: m.bumpScale,
                roughnessMap: activeRoughnessMap ?? null,
                metalnessMap: activeMetalnessMap ?? null,
                aoMap: activeAoMap ?? null,
                aoMapIntensity: activeAoMap ? (donorMat?.aoMapIntensity ?? 0.85) : 0,
                emissive: m.emissiveMap ? m.emissive.clone() : new THREE.Color('#000000'),
                emissiveMap: m.emissiveMap ?? null,
                emissiveIntensity: m.emissiveMap ? m.emissiveIntensity : 0,
                roughness: activeRoughnessMap ? (donorMat?.roughness ?? 1.0) : 0.62,
                metalness: activeMetalnessMap ? (donorMat?.metalness ?? 1.0) : 0.08,
                transparent: m.transparent,
                opacity: m.opacity,
                alphaTest: m.alphaTest,
                side: THREE.DoubleSide
              })

              // Dispose any FBX textures from `m` that were replaced and not transferred to `std`
              const oldTex = new Set<THREE.Texture>()
              const keptTex = new Set<THREE.Texture>()
              collectMaterialTextures(m, oldTex)
              collectMaterialTextures(std, keptTex)
              for (const t of oldTex) {
                if (!keptTex.has(t)) disposeTextureAndBitmap(t)
              }
              m.dispose()
              return std
            }
            m.side = THREE.DoubleSide
            if (m instanceof THREE.MeshStandardMaterial && !isFbx) {
              for (const tex of [m.map, m.roughnessMap, m.metalnessMap, m.normalMap, m.aoMap]) {
                if (tex) {
                  tex.flipY = false
                  tex.needsUpdate = true
                }
              }
            }
            return m
          })
          if (Array.isArray(obj.material)) {
            obj.material = convertedMats
          } else if (convertedMats[0]) {
            obj.material = convertedMats[0]
          }
          if (!firstMat && convertedMats[0]) firstMat = convertedMats[0]
        }
      })
    } finally {
      if (donorSceneToDispose) {
        disposeObjectTree(donorSceneToDispose)
        donorSceneToDispose = null
      }
    }

    if (rigPreset === 'game17') {
      const opt = optimizeHumanoidSkeleton(wrapper, rigPreset, animations)
      if (opt.applied) {
        boneCount = opt.finalBoneCount
      }
    }

    const riggedId = `rigged_${rootId}`
    registerRiggedScene(riggedId, {
      scene: wrapper,
      animations,
      boneCount
    })

    const meshId = generateNodeId('rigmesh')
    const clipMeta = animations.map((clip, idx) => ({
      name: clip.name || `Clip_${idx + 1}`,
      duration: Number((clip.duration || 0).toFixed(2))
    }))

    return {
      rootNode,
      childNodes: [
        {
          id: meshId,
          name: `${rootName}_Rig`,
          kind: 'mesh',
          parentId: rootId,
          visible: true,
          locked: false,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          material: extractLightweightMaterial(firstMat),
          riggedSceneId: riggedId,
          boneCount,
          animationClips: clipMeta
        }
      ]
    }
  }

  const childNodes: SceneNodeData[] = []
  let meshIndex = 0
  const imgCache = new WeakMap<object, string>()
  const seenGeoms = new Set<THREE.BufferGeometry>()

  try {
    // Use obj.matrixWorld directly (NOT rootInv) so scale normalization and
    // bottom-center grounding (sceneGroup.position.y -= scaledBox.min.y) are preserved!
    sceneGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        meshIndex += 1
        const pos = new THREE.Vector3()
        const quat = new THREE.Quaternion()
        const scl = new THREE.Vector3()
        obj.matrixWorld.decompose(pos, quat, scl)
        const euler = new THREE.Euler().setFromQuaternion(quat)

        const rawGeom =
          obj.geometry instanceof THREE.BufferGeometry
            ? obj.geometry
            : new THREE.BoxGeometry(1, 1, 1)
        let geom = toPlainBufferGeometry(rawGeom)
        if (seenGeoms.has(geom)) {
          geom = geom.clone()
        }
        seenGeoms.add(geom)
        if (!geom.getAttribute('normal')) {
          geom.computeVertexNormals()
        }
        const meshId = generateNodeId('mesh')
        const extGeomId = `extgeom_${meshId}`
        registerExternalGeometry(extGeomId, geom)

        childNodes.push({
          id: meshId,
          name: obj.name || `${rootName}_Part_${meshIndex}`,
          kind: 'mesh',
          parentId: rootId,
          visible: obj.visible,
          locked: false,
          position: [pos.x, pos.y, pos.z],
          rotation: [euler.x, euler.y, euler.z],
          scale: [scl.x, scl.y, scl.z],
          material: extractGltfMaterial(obj.material, imgCache, donorMat),
          externalGeometryId: extGeomId
        })
      }
    })
  } finally {
    // Dispose temporary parsed materials, textures & ImageBitmaps without disposing geometries
    // that are now owned by externalGeometryCache.
    disposeMaterialsOnly(sceneGroup)
    if (donorSceneToDispose) {
      disposeObjectTree(donorSceneToDispose)
      donorSceneToDispose = null
    }
  }

  if (childNodes.length === 0) {
    throw new Error('The GLB file contained no valid 3D meshes.')
  }

  return { rootNode, childNodes }
}
