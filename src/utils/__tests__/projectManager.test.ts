import { describe, expect, it } from 'vitest'
import { parseProjectFileJson, stageToStepNumber, stepNumberToStage } from '../projectManager'

describe('projectManager helpers', () => {
  it('maps pipeline stages and step numbers symmetrically', () => {
    expect(stageToStepNumber('concept_2d')).toBe(1)
    expect(stageToStepNumber('mesh_3d')).toBe(2)
    expect(stageToStepNumber('texture_topo')).toBe(3)
    expect(stageToStepNumber('rigging')).toBe(4)
    expect(stageToStepNumber('animation')).toBe(5)

    expect(stepNumberToStage(1)).toBe('concept_2d')
    expect(stepNumberToStage(2)).toBe('mesh_3d')
    expect(stepNumberToStage(3)).toBe('texture_topo')
    expect(stepNumberToStage(4)).toBe('rigging')
    expect(stepNumberToStage(5)).toBe('animation')
    expect(stepNumberToStage(99)).toBe('mesh_3d')
  })

  it('parses modern PromptRigProject v1 JSON', () => {
    const json = JSON.stringify({
      version: 1,
      app: 'PromptRig3D',
      id: 'proj_1',
      name: 'Knight',
      activeStep: 2,
      concept2D: { referenceImage: null, historyImages: [] },
      scene: { nodes: {}, rootIds: [], meshDensity: 'balanced' },
      chatMessages: [],
      phase2Assets: { activeModelFile: 'models/pixal3d_1.glb' }
    })

    const res = parseProjectFileJson(json)
    expect(res.error).toBeUndefined()
    expect(res.project?.id).toBe('proj_1')
    expect(res.project?.name).toBe('Knight')
    expect(res.project?.phase2Assets.activeModelFile).toBe('models/pixal3d_1.glb')
  })

  it('parses legacy { nodes, rootIds } format', () => {
    const json = JSON.stringify({ nodes: {}, rootIds: [] })
    const res = parseProjectFileJson(json)
    expect(res.error).toBeUndefined()
    expect(res.project?.version).toBe(1)
    expect(res.project?.name).toBe('Imported Project')
  })

  it('returns error for invalid JSON', () => {
    expect(parseProjectFileJson('{not-json').error).toBeTruthy()
    expect(parseProjectFileJson('{"foo":"bar"}').error).toBeTruthy()
  })
})
