import { describe, expect, it } from 'vitest'
import {
  findDerivedModels,
  findParentModel,
  findPbrDonorForModel
} from '../modelLineage'

describe('modelLineage', () => {
  it('cascade-deletes explicit descendants transitively without touching unrelated models', () => {
    const allModels = [
      'pixal3d_1700000000001.glb',
      'rigged_mia_1700000000002.fbx',
      'anim_1700000000003.fbx',
      'lod_35k_1700000000004.glb',
      'pixal3d_1700000000010.glb',
      'rigged_mia_1700000000011.fbx'
    ]
    const parents: Record<string, string> = {
      'rigged_mia_1700000000002.fbx': 'pixal3d_1700000000001.glb',
      'anim_1700000000003.fbx': 'rigged_mia_1700000000002.fbx',
      'lod_35k_1700000000004.glb': 'pixal3d_1700000000001.glb',
      'rigged_mia_1700000000011.fbx': 'pixal3d_1700000000010.glb'
    }

    const derived = findDerivedModels('pixal3d_1700000000001.glb', allModels, parents)
    expect(derived).toEqual([
      'rigged_mia_1700000000002.fbx',
      'anim_1700000000003.fbx',
      'lod_35k_1700000000004.glb'
    ])
  })

  it('deletes animation linked to a rig without touching its parent base GLB', () => {
    const allModels = [
      'pixal3d_1700000000001.glb',
      'rigged_mia_1700000000002.fbx',
      'anim_1700000000003.fbx'
    ]
    const parents: Record<string, string> = {
      'rigged_mia_1700000000002.fbx': 'pixal3d_1700000000001.glb',
      'anim_1700000000003.fbx': 'rigged_mia_1700000000002.fbx'
    }

    expect(findDerivedModels('rigged_mia_1700000000002.fbx', allModels, parents)).toEqual([
      'anim_1700000000003.fbx'
    ])
    expect(findParentModel('rigged_mia_1700000000002.fbx', allModels, parents)).toBe(
      'pixal3d_1700000000001.glb'
    )
  })

  it('uses single-base legacy fallback when modelParents is empty (e.g. NyTest)', () => {
    const allModels = ['pixal3d_1798391629145.glb', 'rigged_mia_1798391725028.fbx']
    expect(findDerivedModels('pixal3d_1798391629145.glb', allModels, {})).toEqual([
      'rigged_mia_1798391725028.fbx'
    ])
    expect(findParentModel('rigged_mia_1798391725028.fbx', allModels, {})).toBe(
      'pixal3d_1798391629145.glb'
    )
  })

  it('scopes multi-base legacy timestamp fallback strictly to each base model', () => {
    const allModels = [
      'pixal3d_1000000000000.glb',
      'rigged_mia_1000000005000.fbx',
      'anim_1000000006000.fbx',
      'pixal3d_2000000000000.glb',
      'rigged_mia_2000000005000.fbx'
    ]
    expect(findDerivedModels('pixal3d_1000000000000.glb', allModels, {})).toEqual([
      'rigged_mia_1000000005000.fbx',
      'anim_1000000006000.fbx'
    ])
    expect(findDerivedModels('pixal3d_2000000000000.glb', allModels, {})).toEqual([
      'rigged_mia_2000000005000.fbx'
    ])
  })

  it('findPbrDonorForModel walks explicit parent chain (anim -> rig -> base.glb)', () => {
    const allModels = [
      'pixal3d_2000000000000.glb',
      'pixal3d_1000000000000.glb',
      'rigged_mia_1000000005000.fbx',
      'anim_1000000006000.fbx'
    ]
    const parents: Record<string, string> = {
      'rigged_mia_1000000005000.fbx': 'pixal3d_1000000000000.glb',
      'anim_1000000006000.fbx': 'rigged_mia_1000000005000.fbx'
    }
    expect(findPbrDonorForModel('anim_1000000006000.fbx', allModels, parents)).toBe(
      'pixal3d_1000000000000.glb'
    )
    expect(findPbrDonorForModel('pixal3d_1000000000000.glb', allModels, parents)).toBeUndefined()
  })
})
