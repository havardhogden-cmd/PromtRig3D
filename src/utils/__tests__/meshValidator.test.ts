import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { getMeshBudgetForPreset, inspectGameReadiness } from '../meshValidator'
import { registerSceneObject } from '../sceneRegistry'
import type { SceneNodeData } from '../../types/scene'

describe('meshValidator', () => {
  it('returns expected budgets per preset', () => {
    expect(getMeshBudgetForPreset('low').maxTriangles).toBe(6000)
    expect(getMeshBudgetForPreset('balanced').maxTriangles).toBe(20000)
    expect(getMeshBudgetForPreset('high_flow').maxTriangles).toBe(60000)
  })

  it('inspectGameReadiness handles empty scenes gracefully', () => {
    const report = inspectGameReadiness([], {})
    expect(report.triangleCount).toBe(0)
    expect(report.vertexCount).toBe(0)
    expect(report.meshCount).toBe(0)
    expect(report.hasUVs).toBe(false)
    expect(report.hasNormals).toBe(false)
    expect(report.hasTangents).toBe(false)
    expect(report.isGrounded).toBe(false)
    expect(report.polyTier).toBe('mobile')
  })

  it('inspectGameReadiness detects PBR maps on visible nodes', () => {
    const nodes: Record<string, SceneNodeData> = {
      m1: {
        id: 'm1',
        name: 'Mesh',
        kind: 'mesh',
        parentId: null,
        visible: true,
        locked: false,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        material: {
          color: '#ffffff',
          roughness: 0.5,
          metalness: 0,
          emissive: '#000000',
          emissiveIntensity: 0,
          flatShading: false,
          mapDataUrl: 'data:image/png;base64,AAA',
          normalMapDataUrl: 'data:image/png;base64,BBB',
          aoMapDataUrl: 'data:image/png;base64,CCC'
        }
      }
    }
    const report = inspectGameReadiness(['m1'], nodes)
    expect(report.pbrMaps.albedo).toBe(true)
    expect(report.pbrMaps.normal).toBe(true)
    expect(report.pbrMaps.ao).toBe(true)
    expect(report.pbrMaps.roughness).toBe(false)
  })

  it('inspectGameReadiness assigns updated poly-tier thresholds accurately', () => {
    const mkNode = (id: string): SceneNodeData => ({
      id,
      name: id,
      kind: 'mesh',
      parentId: null,
      visible: true,
      locked: false,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1]
    })

    const mkMeshWithTris = (tris: number) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris * 9), 3))
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(tris * 9), 3))
      return new THREE.Mesh(g, new THREE.MeshStandardMaterial())
    }

    const mGame = mkMeshWithTris(60000)
    registerSceneObject('t_game', mGame)
    expect(inspectGameReadiness(['t_game'], { t_game: mkNode('t_game') }).polyTier).toBe('game')
    registerSceneObject('t_game', null)
    mGame.geometry.dispose()

    const mHero = mkMeshWithTris(125000)
    registerSceneObject('t_hero', mHero)
    expect(inspectGameReadiness(['t_hero'], { t_hero: mkNode('t_hero') }).polyTier).toBe('hero')
    registerSceneObject('t_hero', null)
    mHero.geometry.dispose()
  })

  it('inspectGameReadiness detects live PBR maps from MeshStandardMaterial on registered objects', () => {
    const geom = new THREE.BoxGeometry(1, 1, 1)
    const mat = new THREE.MeshStandardMaterial({
      map: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
      metalnessMap: new THREE.Texture(),
      aoMap: new THREE.Texture()
    })
    const mesh = new THREE.Mesh(geom, mat)
    registerSceneObject('t_rigged_pbr', mesh)
    const node: SceneNodeData = {
      id: 't_rigged_pbr',
      name: 'RiggedMesh',
      kind: 'mesh',
      parentId: null,
      visible: true,
      locked: false,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      riggedSceneId: 'rigged_1'
    }
    const report = inspectGameReadiness(['t_rigged_pbr'], { t_rigged_pbr: node })
    expect(report.pbrMaps).toEqual({
      albedo: true,
      normal: true,
      roughness: true,
      metalness: true,
      ao: true
    })
    registerSceneObject('t_rigged_pbr', null)
    mat.map?.dispose()
    mat.normalMap?.dispose()
    mat.roughnessMap?.dispose()
    mat.metalnessMap?.dispose()
    mat.aoMap?.dispose()
    mat.dispose()
    geom.dispose()
  })
})
