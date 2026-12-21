import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MaterialProps, SceneNodeData } from '../types/scene'
import { toPlainBufferGeometry } from './builderHelpers'
import { extractMaterialProps, generateNodeId } from './builderRunner'
import { createDefaultMaterial } from './defaultModel'

const externalGeometryCache = new Map<string, THREE.BufferGeometry>()

export function registerExternalGeometry(id: string, geometry: THREE.BufferGeometry): void {
  externalGeometryCache.set(id, geometry)
}

export function getExternalGeometry(id?: string): THREE.BufferGeometry | undefined {
  return id ? externalGeometryCache.get(id) : undefined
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

function extractGltfMaterial(
  mat: THREE.Material | THREE.Material[] | undefined,
  imgCache: WeakMap<object, string>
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
  return { ...createDefaultMaterial(), flipY: false }
}

export async function parseGlbArrayBufferToSceneNodes(
  arrayBuffer: ArrayBuffer,
  rootName = 'ComfyUI_Model'
): Promise<{ rootNode: SceneNodeData; childNodes: SceneNodeData[] }> {
  const loader = new GLTFLoader()
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      arrayBuffer,
      '',
      (result) => resolve(result as unknown as { scene: THREE.Group }),
      (err) => reject(err instanceof Error ? err : new Error(String(err)))
    )
  })

  const sceneGroup = gltf.scene
  sceneGroup.updateMatrixWorld(true)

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

  const childNodes: SceneNodeData[] = []
  let meshIndex = 0
  const rootInv = new THREE.Matrix4().copy(sceneGroup.matrixWorld).invert()
  const imgCache = new WeakMap<object, string>()

  sceneGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshIndex += 1
      const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld)
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scl = new THREE.Vector3()
      localMatrix.decompose(pos, quat, scl)
      const euler = new THREE.Euler().setFromQuaternion(quat)

      const rawGeom =
        obj.geometry instanceof THREE.BufferGeometry
          ? obj.geometry
          : new THREE.BoxGeometry(1, 1, 1)
      const geom = toPlainBufferGeometry(rawGeom)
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
        material: extractGltfMaterial(obj.material, imgCache),
        externalGeometryId: extGeomId
      })
    }
  })

  if (childNodes.length === 0) {
    throw new Error('The GLB file contained no valid 3D meshes.')
  }

  return { rootNode, childNodes }
}
