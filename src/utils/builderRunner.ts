import * as THREE from 'three'
import { AIParametersMap, MaterialProps, PrimitiveType, SceneNodeData } from '../types/scene'
import { createDefaultMaterial } from './defaultModel'
import { builderHelpers, toPlainBufferGeometry } from './builderHelpers'

export interface BuilderExecutionResult {
  success: boolean
  error?: string
  rootNode?: SceneNodeData
  childNodes?: SceneNodeData[]
}

let uidCounter = 0
export function generateNodeId(prefix = 'node'): string {
  uidCounter += 1
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}`
}

export function extractFlatParams(parameters?: AIParametersMap): Record<string, number> {
  const flat: Record<string, number> = {}
  if (!parameters) return flat
  for (const [key, def] of Object.entries(parameters)) {
    if (def && typeof def.value === 'number' && !Number.isNaN(def.value)) {
      flat[key] = def.value
    }
  }
  return flat
}

export function extractMaterialProps(mat: THREE.Material | THREE.Material[] | undefined): MaterialProps {
  const m = Array.isArray(mat) ? mat[0] : mat
  if (m && m instanceof THREE.MeshStandardMaterial) {
    const mapDataUrl =
      m.map && m.map.image instanceof HTMLCanvasElement
        ? m.map.image.toDataURL('image/png')
        : undefined
    const roughnessMapDataUrl =
      m.roughnessMap && m.roughnessMap.image instanceof HTMLCanvasElement
        ? m.roughnessMap.image.toDataURL('image/png')
        : undefined

    return {
      color: `#${m.color.getHexString()}`,
      roughness: m.roughness,
      metalness: Math.min(1, Math.max(0, m.metalness)),
      emissive: `#${m.emissive.getHexString()}`,
      emissiveIntensity: m.emissiveIntensity,
      flatShading: m.flatShading,
      ...(mapDataUrl ? { mapDataUrl } : {}),
      ...(roughnessMapDataUrl ? { roughnessMapDataUrl } : {})
    }
  }
  if (m && 'color' in m && (m as THREE.MeshBasicMaterial).color instanceof THREE.Color) {
    return createDefaultMaterial({
      color: `#${(m as THREE.MeshBasicMaterial).color.getHexString()}`
    })
  }
  return createDefaultMaterial()
}

export function createPrimitiveGeometry(type: PrimitiveType): THREE.BufferGeometry {
  switch (type) {
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1)
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 24)
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 24, 18)
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 24)
    case 'torus':
      return new THREE.TorusGeometry(0.45, 0.16, 16, 32)
  }
}

export function sanitizeBuilderCode(rawCode: string): string {
  let code = rawCode.trim()

  // Strip accidental markdown fences inside builderCode
  const fenceMatch = code.match(/^```(?:js|javascript|ts|typescript)?\s*([\s\S]*?)```$/i)
  if (fenceMatch && fenceMatch[1]) {
    code = fenceMatch[1].trim()
  }

  // Unescape double-escaped newlines/quotes if code arrived as a single-line escaped string
  if (!code.includes('\n') && code.includes('\\n')) {
    code = code
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
  }

  // Unwrap if AI wrapped the body in `function build(THREE, params, helpers) { ... }` or arrow fn
  const fnWrapMatch = code.match(
    /^(?:(?:export\s+)?(?:function\s*[a-zA-Z0-9_]*\s*\([^)]*\)|(?:\([^)]*\)|[a-zA-Z0-9_]+)\s*=>)\s*\{)([\s\S]*)\}\s*;?\s*$/
  )
  if (fnWrapMatch && fnWrapMatch[1]) {
    code = fnWrapMatch[1].trim()
  }

  // Sanitize common AI mistake: params.foo.value -> params.foo
  code = code.replace(/params\.([a-zA-Z0-9_]+)\s*\.\s*value\b/g, 'params.$1')

  // Strip common TypeScript annotations that cause `Unexpected token ':'` in new Function()
  // Only strip parameter annotations inside actual function / arrow parameter lists
  // (never inside object literals like `{ side: THREE.DoubleSide }`).
  const stripParamTypes = (paramList: string) =>
    paramList.replace(
      /([a-zA-Z_$][\w$]*)\s*\??\s*:\s*(?:THREE\.[A-Za-z0-9_.<>[\]]+|number|string|boolean|any|unknown)(?=\s*[,)=]|$)/g,
      '$1'
    )

  code = code.replace(
    /\b((?:const|let|var)\s+[a-zA-Z_$][\w$]*)\s*:\s*(?:THREE\.[A-Za-z0-9_.<>[\]| ]+|number|string|boolean|any|unknown|void|Array<[^>]+>|(?:\[[^\]]+\](?:\[\])*))(?=\s*=)/g,
    '$1'
  )
  code = code.replace(
    /(\bfunction\s*[a-zA-Z0-9_$]*\s*\()([^)]*)(\))/g,
    (_m, open: string, params: string, close: string) => `${open}${stripParamTypes(params)}${close}`
  )
  code = code.replace(
    /(\()([^()]*?\b:\s*(?:THREE\.[A-Za-z0-9_.<>[\]]+|number|string|boolean|any|unknown)[^()]*?)(\)\s*(?::\s*[^{]+?)?=>)/g,
    (_m, open: string, params: string, close: string) => `${open}${stripParamTypes(params)}${close}`
  )
  code = code.replace(
    /\)\s*:\s*(?:THREE\.[A-Za-z0-9_.<>[\]]+|void|number|string|boolean|any)\s*\{/g,
    ') {'
  )
  code = code.replace(
    /\s+as\s+(?:THREE\.[A-Za-z0-9_.<>[\]]+|number|string|boolean|any|const)\b/g,
    ''
  )

  return code
}

export function executeBuilderCode(
  builderCode: string,
  parameters?: AIParametersMap,
  rootNameOverride?: string,
  parentId: string | null = null,
  groundY = parentId === null,
  centerXZ = parentId === null
): BuilderExecutionResult {
  if (!builderCode || typeof builderCode !== 'string') {
    return { success: false, error: 'builderCode is missing or empty.' }
  }

  try {
    const sanitizedCode = sanitizeBuilderCode(builderCode)

    const fn = new Function('THREE', 'params', 'helpers', sanitizedCode) as (
      three: typeof THREE,
      params: Record<string, number>,
      helpers: typeof builderHelpers
    ) => unknown

    const flatParams = extractFlatParams(parameters)
    const result = fn(THREE, flatParams, builderHelpers)

    if (!(result instanceof THREE.Object3D)) {
      return {
        success: false,
        error: 'builderCode must return a THREE.Group or THREE.Object3D.'
      }
    }

    try {
      // Ensure every mesh has a valid MeshStandardMaterial with sensible defaults
      result.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (!obj.material) {
            obj.material = new THREE.MeshStandardMaterial({
              color: '#64748b',
              roughness: 0.65,
              metalness: 0.1
            })
          } else if (
            obj.material instanceof THREE.MeshBasicMaterial &&
            obj.material.color.getHexString() === 'ffffff'
          ) {
            obj.material = new THREE.MeshStandardMaterial({
              color: '#64748b',
              roughness: 0.65,
              metalness: 0.1
            })
          }
        }
      })

      result.updateMatrixWorld(true)

      // Auto-ground bottom at y = 0 and optionally center X/Z at 0 in world space
      if (groundY || centerXZ) {
        const box = new THREE.Box3().setFromObject(result)
        if (!box.isEmpty()) {
          const offsetX = centerXZ ? -(box.min.x + box.max.x) / 2 : 0
          const offsetY = groundY ? -box.min.y : 0
          const offsetZ = centerXZ ? -(box.min.z + box.max.z) / 2 : 0
          result.position.x += offsetX
          result.position.y += offsetY
          result.position.z += offsetZ
          result.updateMatrixWorld(true)
        }
      }

      const rootId = generateNodeId('grp')
      const rootName = rootNameOverride || result.name || 'AI_Model'

      const rootNode: SceneNodeData = {
        id: rootId,
        name: rootName,
        kind: 'group',
        parentId,
        visible: result.visible,
        locked: false,
        position: [result.position.x, result.position.y, result.position.z],
        rotation: [result.rotation.x, result.rotation.y, result.rotation.z],
        scale: [result.scale.x, result.scale.y, result.scale.z],
        builderCode,
        parameters: parameters ? structuredClone(parameters) : undefined
      }

      const childNodes: SceneNodeData[] = []
      let meshIndex = 0

      // Collect meshes relative to root
      const rootInv = new THREE.Matrix4().copy(result.matrixWorld).invert()

      result.traverse((obj) => {
        if (obj === result) return
        if (obj instanceof THREE.Mesh) {
          meshIndex += 1
          obj.castShadow = true
          obj.receiveShadow = true

          const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld)
          const pos = new THREE.Vector3()
          const quat = new THREE.Quaternion()
          const scl = new THREE.Vector3()
          localMatrix.decompose(pos, quat, scl)
          const euler = new THREE.Euler().setFromQuaternion(quat)

          const rawGeom = obj.geometry instanceof THREE.BufferGeometry ? obj.geometry : new THREE.BoxGeometry(1, 1, 1)
          const geom = toPlainBufferGeometry(rawGeom)
          const serializedGeometry = geom.toJSON() as unknown as Record<string, unknown>

          childNodes.push({
            id: generateNodeId('mesh'),
            name: obj.name || `${rootName}_Part_${meshIndex}`,
            kind: 'mesh',
            parentId: rootId,
            visible: obj.visible,
            locked: false,
            position: [
              Number(pos.x.toFixed(4)),
              Number(pos.y.toFixed(4)),
              Number(pos.z.toFixed(4))
            ],
            rotation: [
              Number(euler.x.toFixed(4)),
              Number(euler.y.toFixed(4)),
              Number(euler.z.toFixed(4))
            ],
            scale: [
              Number(scl.x.toFixed(4)),
              Number(scl.y.toFixed(4)),
              Number(scl.z.toFixed(4))
            ],
            material: extractMaterialProps(obj.material),
            serializedGeometry
          })
        }
      })

      if (childNodes.length === 0 && !(result instanceof THREE.Mesh)) {
        return {
          success: false,
          error: 'The model contained no THREE.Mesh parts.'
        }
      }

      // If result itself was a single Mesh
      if (result instanceof THREE.Mesh) {
        const plain = toPlainBufferGeometry(result.geometry)
        const serializedGeometry = plain.toJSON() as unknown as Record<string, unknown>
        childNodes.push({
          id: generateNodeId('mesh'),
          name: result.name || `${rootName}_Mesh`,
          kind: 'mesh',
          parentId: rootId,
          visible: true,
          locked: false,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          material: extractMaterialProps(result.material),
          serializedGeometry
        })
      }

      return {
        success: true,
        rootNode,
        childNodes
      }
    } finally {
      const disposedGeoms = new Set<THREE.BufferGeometry>()
      const disposedMats = new Set<THREE.Material>()
      const disposedTexs = new Set<THREE.Texture>()
      result.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return
        if (obj.geometry) disposedGeoms.add(obj.geometry)
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          if (!m) continue
          disposedMats.add(m)
          const rec = m as unknown as Record<string, unknown>
          for (const k of ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap', 'emissiveMap']) {
            if (rec[k] instanceof THREE.Texture) disposedTexs.add(rec[k] as THREE.Texture)
          }
        }
      })
      for (const t of disposedTexs) t.dispose()
      for (const m of disposedMats) m.dispose()
      for (const g of disposedGeoms) g.dispose()
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
