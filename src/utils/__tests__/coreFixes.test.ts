import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { extractMaterialProps } from '../builderRunner'
import { stripHeavyNodeTextures } from '../projectManager'
import { exportSceneToArrayBuffer } from '../exportUtils'
import {
  computeObjectDimensions,
  registerSceneObject,
  subscribeSceneRegistry
} from '../sceneRegistry'
import { useEditorStore } from '../../store/useEditorStore'
import { getConceptImageKey } from '../projectManager'
import { getExternalGeometry, registerExternalGeometry } from '../glbImporter'
import type { SceneNodeData } from '../../types/scene'

describe('core audit fixes', () => {
  it('extractMaterialProps preserves full metalness = 1.0 (no 0.65 clamp)', () => {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 1.0, roughness: 0.25 })
    const props = extractMaterialProps(mat)
    expect(props.metalness).toBe(1)
    expect(props.roughness).toBe(0.25)
    mat.dispose()
  })

  it('stripHeavyNodeTextures strips base64 maps from both externalGeometryId and riggedSceneId nodes', () => {
    const nodes: Record<string, SceneNodeData> = {
      static_m: {
        id: 'static_m',
        name: 'Static',
        kind: 'mesh',
        parentId: null,
        visible: true,
        locked: false,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        externalGeometryId: 'ext_1',
        material: {
          color: '#ffffff',
          roughness: 1,
          metalness: 1,
          emissive: '#000000',
          emissiveIntensity: 0,
          flatShading: false,
          mapDataUrl: 'data:image/png;base64,AAA',
          normalMapDataUrl: 'data:image/png;base64,BBB'
        }
      },
      rigged_m: {
        id: 'rigged_m',
        name: 'Rigged',
        kind: 'mesh',
        parentId: null,
        visible: true,
        locked: false,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        riggedSceneId: 'rig_1',
        material: {
          color: '#ffffff',
          roughness: 1,
          metalness: 1,
          emissive: '#000000',
          emissiveIntensity: 0,
          flatShading: false,
          mapDataUrl: 'data:image/png;base64,CCC',
          roughnessMapDataUrl: 'data:image/png;base64,DDD',
          metalnessMapDataUrl: 'data:image/png;base64,EEE',
          aoMapDataUrl: 'data:image/png;base64,FFF'
        }
      }
    }

    const stripped = stripHeavyNodeTextures(nodes)
    expect(stripped.static_m.material?.mapDataUrl).toBeUndefined()
    expect(stripped.static_m.material?.normalMapDataUrl).toBeUndefined()
    expect(stripped.rigged_m.material?.mapDataUrl).toBeUndefined()
    expect(stripped.rigged_m.material?.roughnessMapDataUrl).toBeUndefined()
    expect(stripped.rigged_m.material?.metalnessMapDataUrl).toBeUndefined()
    expect(stripped.rigged_m.material?.aoMapDataUrl).toBeUndefined()
  })

  it('exportSceneToArrayBuffer strips helpers and selection glow/wireframe from live meshes', async () => {
    const geom = new THREE.BoxGeometry(1, 1, 1)
    const dirtyMat = new THREE.MeshStandardMaterial({
      color: '#ff0000',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.5,
      wireframe: true
    })
    const mesh = new THREE.Mesh(geom, dirtyMat)
    mesh.name = 'CleanExportTest'
    mesh.userData = { nodeId: 'exp_1' }

    const helper = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom),
      new THREE.LineBasicMaterial({ color: '#38bdf8' })
    )
    helper.userData = { isViewportHelper: true }
    mesh.add(helper)

    registerSceneObject('exp_1', mesh)
    const nodes: Record<string, SceneNodeData> = {
      exp_1: {
        id: 'exp_1',
        name: 'CleanExportTest',
        kind: 'mesh',
        parentId: null,
        visible: true,
        locked: false,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        material: {
          color: '#ff0000',
          roughness: 0.4,
          metalness: 0.9,
          emissive: '#000000',
          emissiveIntensity: 0,
          flatShading: false
        }
      }
    }

    const prevFileReader = globalThis.FileReader
    if (typeof globalThis.FileReader === 'undefined') {
      class NodeFileReader {
        result: ArrayBuffer | string | null = null
        onloadend: (() => void) | null = null
        onload: (() => void) | null = null
        onerror: ((err: unknown) => void) | null = null
        readAsArrayBuffer(blob: Blob) {
          blob
            .arrayBuffer()
            .then((ab) => {
              this.result = ab
              this.onload?.()
              this.onloadend?.()
            })
            .catch((err) => {
              this.onerror?.(err)
              this.onloadend?.()
            })
        }
        readAsDataURL(blob: Blob) {
          blob
            .arrayBuffer()
            .then((ab) => {
              this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(ab).toString('base64')}`
              this.onload?.()
              this.onloadend?.()
            })
            .catch((err) => {
              this.onerror?.(err)
              this.onloadend?.()
            })
        }
      }
      ;(globalThis as unknown as { FileReader: typeof NodeFileReader }).FileReader = NodeFileReader
    }

    let buf: ArrayBuffer
    try {
      buf = await exportSceneToArrayBuffer(nodes, ['exp_1'], ['exp_1'], {
        format: 'glb',
        pivotBottomCenter: true,
        selectedOnly: true
      })
    } finally {
      if (typeof prevFileReader === 'undefined') {
        delete (globalThis as unknown as { FileReader?: unknown }).FileReader
      } else {
        globalThis.FileReader = prevFileReader
      }
    }

    // Parse GLB JSON chunk
    const view = new DataView(buf)
    const jsonLen = view.getUint32(12, true)
    const jsonText = new TextDecoder('utf-8').decode(new Uint8Array(buf, 20, jsonLen))
    const gltf = JSON.parse(jsonText) as {
      meshes?: Array<{ primitives?: Array<{ mode?: number }> }>
      materials?: Array<{
        emissiveFactor?: number[]
        pbrMetallicRoughness?: { metallicFactor?: number }
      }>
    }

    // Only the solid mesh primitive (no LineSegments helper mode=1)
    expect(gltf.meshes?.length).toBe(1)
    expect(gltf.meshes?.[0].primitives?.every((p) => p.mode !== 1)).toBe(true)
    // Pure PBR emissive (no blue #0ea5e9 selection glow) and preserved metalness
    expect(gltf.materials?.[0].emissiveFactor ?? [0, 0, 0]).toEqual([0, 0, 0])
    expect(gltf.materials?.[0].pbrMetallicRoughness?.metallicFactor).toBeCloseTo(0.9, 3)

    registerSceneObject('exp_1', null)
    helper.geometry.dispose()
    ;(helper.material as THREE.Material).dispose()
    dirtyMat.dispose()
    geom.dispose()
  })

  it('subscribeSceneRegistry deduplicates identical refs and computeObjectDimensions excludes helpers', () => {
    let calls = 0
    const unsub = subscribeSceneRegistry(() => {
      calls += 1
    })

    const group = new THREE.Group()
    const bodyGeom = new THREE.BoxGeometry(1, 2, 0.5)
    const bodyMat = new THREE.MeshStandardMaterial()
    const body = new THREE.Mesh(bodyGeom, bodyMat)
    group.add(body)

    const helperGeom = new THREE.BoxGeometry(10, 10, 10)
    const helperMat = new THREE.MeshBasicMaterial()
    const helper = new THREE.Mesh(helperGeom, helperMat)
    helper.userData = { isViewportHelper: true }
    group.add(helper)

    registerSceneObject('reg_test', group)
    expect(calls).toBe(1)

    // Re-registering the exact same instance must NOT notify again (prevents R3F ref loops)
    registerSceneObject('reg_test', group)
    expect(calls).toBe(1)

    expect(computeObjectDimensions('reg_test')).toEqual([1, 2, 0.5])

    registerSceneObject('reg_test', null)
    expect(calls).toBe(2)

    unsub()
    bodyGeom.dispose()
    bodyMat.dispose()
    helperGeom.dispose()
    helperMat.dispose()
  })

  it('concept 2D history delete & prune return linked disk files and fallback cleanly', () => {
    const prev = useEditorStore.getState()
    const prevState = {
      referenceImage: prev.referenceImage,
      concept2DHistory: prev.concept2DHistory,
      phase2Assets: prev.phase2Assets,
      hasUnsavedChanges: prev.hasUnsavedChanges
    }
    try {
      useEditorStore.setState({
        referenceImage: null,
        concept2DHistory: [],
        phase2Assets: {}
      })

      const img1 = 'data:image/png;base64,IMAGE_ONE_AAAA'
      const img2 = 'data:image/png;base64,IMAGE_TWO_BBBB'
      const img3 = 'data:image/png;base64,IMAGE_THREE_CCCC'

      useEditorStore.getState().pushConcept2DImage(img1, ['c1_cutout.png', 'c1_raw.png'])
      useEditorStore.getState().pushConcept2DImage(img2, ['c2_cutout.png'])
      useEditorStore.getState().pushConcept2DImage(img3, ['c3_cutout.png'])

      expect(useEditorStore.getState().concept2DHistory).toEqual([img3, img2, img1])
      expect(useEditorStore.getState().referenceImage).toBe(img3)
      expect(useEditorStore.getState().phase2Assets.conceptFileMap?.[getConceptImageKey(img1)]).toEqual([
        'c1_cutout.png',
        'c1_raw.png'
      ])

      // Removing active image switches referenceImage to next remaining version
      const deletedActive = useEditorStore.getState().removeConcept2DImage(img3)
      expect(deletedActive).toEqual(['c3_cutout.png'])
      expect(useEditorStore.getState().referenceImage).toBe(img2)
      expect(useEditorStore.getState().concept2DHistory).toEqual([img2, img1])

      // Removing a non-active image keeps referenceImage unchanged
      const deletedNonActive = useEditorStore.getState().removeConcept2DImage(img1)
      expect(deletedNonActive).toEqual(['c1_cutout.png', 'c1_raw.png'])
      expect(useEditorStore.getState().referenceImage).toBe(img2)
      expect(useEditorStore.getState().concept2DHistory).toEqual([img2])

      // Add another image and prune others (keeping active img2)
      useEditorStore.getState().pushConcept2DImage(img1, ['c1_new.png'])
      useEditorStore.getState().setReferenceImage(img2)
      const pruned = useEditorStore.getState().pruneOtherConcept2DImages()
      expect(pruned).toEqual(['c1_new.png'])
      expect(useEditorStore.getState().concept2DHistory).toEqual([img2])

      // Removing the last remaining image clears referenceImage to null
      const deletedLast = useEditorStore.getState().removeConcept2DImage(img2)
      expect(deletedLast).toEqual(['c2_cutout.png'])
      expect(useEditorStore.getState().referenceImage).toBeNull()
      expect(useEditorStore.getState().concept2DHistory).toEqual([])
    } finally {
      useEditorStore.setState(prevState)
    }
  })

  it('importExternalModel does not evict freshly registered external geometries during history push', () => {
    const prevState = useEditorStore.getState()
    const extId = 'extgeom_regression_keep_alive'
    const geom = new THREE.BoxGeometry(1, 2, 1)
    registerExternalGeometry(extId, geom)

    try {
      const rootNode: SceneNodeData = {
        id: 'glb_reg_root',
        name: 'pixal3d_test.glb',
        kind: 'group',
        parentId: null,
        visible: true,
        locked: false,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1]
      }
      const childNode: SceneNodeData = {
        id: 'glb_reg_mesh',
        name: 'mesh_0',
        kind: 'mesh',
        parentId: rootNode.id,
        visible: true,
        locked: false,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        externalGeometryId: extId
      }

      useEditorStore.getState().importExternalModel(rootNode, [childNode])
      expect(getExternalGeometry(extId)).toBe(geom)
      expect(useEditorStore.getState().nodes[childNode.id]?.externalGeometryId).toBe(extId)
    } finally {
      useEditorStore.setState(prevState)
      geom.dispose()
    }
  })
})
