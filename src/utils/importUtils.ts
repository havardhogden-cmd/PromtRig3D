import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { SceneNodeData } from '../types/scene'
import { extractMaterialProps, generateNodeId } from './builderRunner'
import { toPlainBufferGeometry } from './builderHelpers'

function convertObject3DToNodes(
  rootObj: THREE.Object3D,
  baseName: string
): { rootNode: SceneNodeData; childNodes: SceneNodeData[] } {
  rootObj.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(rootObj)
  if (!box.isEmpty()) {
    const offsetX = -(box.min.x + box.max.x) / 2
    const offsetY = -box.min.y
    const offsetZ = -(box.min.z + box.max.z) / 2
    rootObj.position.x += offsetX
    rootObj.position.y += offsetY
    rootObj.position.z += offsetZ
    rootObj.updateMatrixWorld(true)
  }

  const rootId = generateNodeId('grp')
  const rootNode: SceneNodeData = {
    id: rootId,
    name: baseName,
    kind: 'group',
    parentId: null,
    visible: true,
    locked: false,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1]
  }

  const childNodes: SceneNodeData[] = []
  let idx = 0

  rootObj.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.geometry) {
      idx += 1
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scl = new THREE.Vector3()
      obj.matrixWorld.decompose(pos, quat, scl)
      const euler = new THREE.Euler().setFromQuaternion(quat)

      const plain = toPlainBufferGeometry(obj.geometry)
      const serializedGeometry = plain.toJSON() as unknown as Record<string, unknown>

      childNodes.push({
        id: generateNodeId('mesh'),
        name: obj.name || `${baseName}_Part_${idx}`,
        kind: 'mesh',
        parentId: rootId,
        visible: true,
        locked: false,
        position: [Number(pos.x.toFixed(4)), Number(pos.y.toFixed(4)), Number(pos.z.toFixed(4))],
        rotation: [
          Number(euler.x.toFixed(4)),
          Number(euler.y.toFixed(4)),
          Number(euler.z.toFixed(4))
        ],
        scale: [Number(scl.x.toFixed(4)), Number(scl.y.toFixed(4)), Number(scl.z.toFixed(4))],
        material: extractMaterialProps(obj.material),
        serializedGeometry
      })
    }
  })

  return { rootNode, childNodes }
}

export async function importModelFromBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<{ rootNode: SceneNodeData; childNodes: SceneNodeData[] }> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  const baseName = fileName.replace(/\.[^/.]+$/, '') || 'Imported_Model'

  if (ext === 'glb' || ext === 'gltf') {
    const loader = new GLTFLoader()
    const gltf = await loader.parseAsync(buffer, '')
    return convertObject3DToNodes(gltf.scene, baseName)
  }

  if (ext === 'fbx') {
    const loader = new FBXLoader()
    const fbxGroup = loader.parse(buffer, '')
    return convertObject3DToNodes(fbxGroup, baseName)
  }

  throw new Error(`File format ".${ext}" is not supported for 3D import.`)
}
