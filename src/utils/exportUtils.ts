import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { ExportOptions, SceneNodeData } from '../types/scene'
import { getRegisteredObject } from './sceneRegistry'
import { exportGroupToFbxString } from './fbxExporter'
import { exportGroupToQuadObjString } from './objQuadExporter'

function buildExportGroup(
  nodes: Record<string, SceneNodeData>,
  rootIds: string[],
  selectedIds: string[],
  options: ExportOptions
): THREE.Group {
  const exportRoot = new THREE.Group()
  exportRoot.name = 'PromptRig3D_Export'

  const targetIds =
    options.selectedOnly && selectedIds.length > 0 ? selectedIds : rootIds

  for (const id of targetIds) {
    const node = nodes[id]
    if (!node || !node.visible) continue
    const obj = getRegisteredObject(id)
    if (!obj) continue

    obj.updateWorldMatrix(true, true)
    const cloned = obj.clone(true)

    // Bake world transform if exporting a selected child directly
    if (options.selectedOnly && node.parentId !== null) {
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scl = new THREE.Vector3()
      obj.matrixWorld.decompose(pos, quat, scl)
      cloned.position.copy(pos)
      cloned.quaternion.copy(quat)
      cloned.scale.copy(scl)
    }

    exportRoot.add(cloned)
  }

  exportRoot.updateMatrixWorld(true)

  if (options.pivotBottomCenter && exportRoot.children.length > 0) {
    const box = new THREE.Box3().setFromObject(exportRoot)
    if (!box.isEmpty()) {
      const center = new THREE.Vector3()
      box.getCenter(center)
      const offsetX = -center.x
      const offsetY = -box.min.y
      const offsetZ = -center.z
      for (const child of exportRoot.children) {
        child.position.x += offsetX
        child.position.y += offsetY
        child.position.z += offsetZ
      }
      exportRoot.updateMatrixWorld(true)
    }
  }

  return exportRoot
}

export async function exportSceneToArrayBuffer(
  nodes: Record<string, SceneNodeData>,
  rootIds: string[],
  selectedIds: string[],
  options: ExportOptions
): Promise<ArrayBuffer> {
  const exportGroup = buildExportGroup(nodes, rootIds, selectedIds, options)

  if (options.format === 'fbx') {
    const fbxText = exportGroupToFbxString(exportGroup)
    const encoder = new TextEncoder()
    return encoder.encode(fbxText).buffer as ArrayBuffer
  }

  if (options.format === 'obj') {
    const text = exportGroupToQuadObjString(exportGroup)
    const encoder = new TextEncoder()
    return encoder.encode(text).buffer as ArrayBuffer
  }

  const exporter = new GLTFExporter()
  return new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      exportGroup,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result)
        } else {
          const json = JSON.stringify(result)
          const encoder = new TextEncoder()
          resolve(encoder.encode(json).buffer as ArrayBuffer)
        }
      },
      (error) => {
        reject(error instanceof Error ? error : new Error(String(error)))
      },
      { binary: true }
    )
  })
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}
