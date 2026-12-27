import { describe, expect, it } from 'vitest'
import {
  buildAutoRigWorkflow,
  buildBiRefNetWorkflow,
  buildDirect3DV3Workflow,
  buildImageTo3DWorkflow,
  buildMeshOptimizeWorkflow,
  buildMotionWorkflow,
  buildZImageWorkflow,
  detectComfyNodeCapabilities
} from '../comfyUIClient'

describe('comfyUIClient workflow builders', () => {
  it('buildBiRefNetWorkflow wires native BiRefNet cutout nodes', () => {
    const wf = buildBiRefNetWorkflow('input.png') as Record<string, { class_type: string }>
    expect(wf['1'].class_type).toBe('LoadImage')
    expect(wf['2'].class_type).toBe('LoadBackgroundRemovalModel')
    expect(wf['3'].class_type).toBe('RemoveBackground')
  })

  it('buildImageTo3DWorkflow builds Pixal3D official pipeline with fixed seed', () => {
    const wf = buildImageTo3DWorkflow('concept.png', 'game-ready', {
      meshModel: 'pixal3d',
      seed: 123456,
      targetTriangles: 120000,
      remeshResolution: 512,
      bakePbrUv: true,
      bakeNormalAndAo: true
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>

    expect(wf['6'].class_type).toBe('Pixal3DConditioning')
    expect(wf['8'].inputs.seed).toBe(123456)
    expect(wf['11'].inputs.seed).toBe(123456)
    expect(wf['12r'].class_type).toBe('RemeshMesh')
    expect(wf['13'].inputs.target_face_count).toBe(120000)
    expect(wf['19n'].class_type).toBe('BakeNormalMapFromMesh')
    expect(wf['19a'].class_type).toBe('BakeAmbientOcclusion')
    expect(wf['22'].class_type).toBe('SaveGLB')
  })

  it('buildImageTo3DWorkflow supports TRELLIS.2 base model without Pixal3D conditioning', () => {
    const wf = buildImageTo3DWorkflow('concept.png', 'fast', {
      meshModel: 'trellis2',
      seed: 999
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>

    const classTypes = Object.values(wf).map((n) => n.class_type)
    expect(classTypes).not.toContain('Pixal3DConditioning')
    expect(wf['8'].inputs.seed).toBe(999)
  })

  it('buildDirect3DV3Workflow uses Load3DAdvanced -> Get3DComponents -> Direct3DV3Conditioning', () => {
    const wf = buildDirect3DV3Workflow('ref.png', '3d/coarse.glb', {
      resolution: '1024',
      steps: 16,
      targetFaceCount: 100000
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>

    expect(wf['2'].class_type).toBe('Load3DAdvanced')
    expect(wf['2m'].class_type).toBe('Get3DComponents')
    expect(wf['5'].class_type).toBe('Direct3DV3Conditioning')
    expect(wf['14s'].class_type).toBe('MeshSmoothNormals')
    expect(wf['15'].class_type).toBe('SaveGLB')
  })

  it('buildMeshOptimizeWorkflow creates valid Weld -> FillHoles -> Decimate -> Smooth -> SaveGLB chain', () => {
    const wf = buildMeshOptimizeWorkflow('3d/src.glb', {
      targetTriangles: 35000,
      fillHoles: true,
      weldVertices: true,
      smoothNormals: true
    }) as Record<string, { class_type: string; inputs: Record<string, unknown> }>

    expect(wf['1'].class_type).toBe('Load3DAdvanced')
    expect(wf['2'].class_type).toBe('Get3DComponents')
    expect(wf['3w'].class_type).toBe('WeldVertices')
    expect(wf['3f'].class_type).toBe('FillHoles')
    expect(wf['3f'].inputs.max_perimeter).toBe(0.03)
    expect(wf['4'].class_type).toBe('DecimateMesh')
    expect(wf['4'].inputs.target_face_count).toBe(35000)
    expect(wf['5'].class_type).toBe('MeshSmoothNormals')
    expect(wf['5'].inputs.crease_angle).toBe(180.0)
    expect(wf['6'].class_type).toBe('SaveGLB')
  })

  it('buildZImageWorkflow creates a SaveImage graph', () => {
    const wf = buildZImageWorkflow('a stylized knight in t-pose', {
      steps: 8,
      seed: 42
    }) as Record<string, { class_type: string }>
    const classTypes = Object.values(wf).map((n) => n.class_type)
    expect(classTypes).toContain('SaveImage')
  })

  it('detectComfyNodeCapabilities detects real MIA, UniRig, and HY-Motion nodes', () => {
    expect(detectComfyNodeCapabilities(null)).toEqual({
      hasMia: false,
      hasUniRig: false,
      hasHyMotion: false
    })
    expect(
      detectComfyNodeCapabilities(
        new Set(['UniRigLoadMesh', 'MIALoadModel', 'MIAAutoRig', 'UniRigPreviewRiggedMesh'])
      )
    ).toEqual({ hasMia: true, hasUniRig: false, hasHyMotion: false })
    expect(detectComfyNodeCapabilities(new Set(['UniRigExtractSkeletonNew']))).toEqual({
      hasMia: false,
      hasUniRig: false,
      hasHyMotion: false
    })
    expect(
      detectComfyNodeCapabilities(
        new Set(['UniRigLoadMesh', 'UniRigLoadModel', 'UniRigAutoRig', 'UniRigPreviewRiggedMesh'])
      )
    ).toEqual({
      hasMia: false,
      hasUniRig: true,
      hasHyMotion: false
    })
    expect(detectComfyNodeCapabilities(new Set(['HYMotionDiTLoader']))).toEqual({
      hasMia: false,
      hasUniRig: false,
      hasHyMotion: true
    })
  })

  it('buildAutoRigWorkflow builds MIA/UniRig graphs and errors cleanly if nodes are missing', () => {
    expect(() =>
      buildAutoRigWorkflow('src.glb', { mode: 'mia' }, new Set(['LoadImage']))
    ).toThrow(/MIA/)

    expect(() =>
      buildAutoRigWorkflow('src.glb', { mode: 'unirig' }, new Set(['UniRigLoadMesh', 'MIALoadModel', 'MIAAutoRig']))
    ).toThrow(/UniRig/)

    expect(() =>
      buildAutoRigWorkflow('src.glb', { mode: 'mia' }, new Set(['UniRigLoadMesh', 'UniRigLoadModel', 'UniRigAutoRig']))
    ).toThrow(/MIA/)

    const miaWf = buildAutoRigWorkflow(
      '3d/src.glb',
      { mode: 'mia', noFingers: true },
      new Set(['UniRigLoadMesh', 'MIALoadModel', 'MIAAutoRig', 'UniRigPreviewRiggedMesh'])
    ) as Record<string, { class_type: string; inputs: Record<string, unknown> }>
    expect(miaWf['1'].class_type).toBe('UniRigLoadMesh')
    expect(miaWf['1'].inputs.source_folder).toBe('input')
    expect(miaWf['1'].inputs.file_path).toBe('3d/src.glb')
    expect(miaWf['2'].class_type).toBe('MIALoadModel')
    expect(miaWf['3'].class_type).toBe('MIAAutoRig')
    expect(miaWf['3'].inputs.no_fingers).toBe(true)
    expect(miaWf['3'].inputs.use_normal).toBe(true)
    expect(miaWf['3'].inputs.reset_to_rest).toBe(false)
    expect(miaWf['4'].class_type).toBe('UniRigPreviewRiggedMesh')
    expect(miaWf['4'].inputs.fbx_output_path).toEqual(['3', 0])

    const uniNodes = new Set(['UniRigLoadMesh', 'UniRigLoadModel', 'UniRigAutoRig', 'UniRigPreviewRiggedMesh'])
    const uniHumanoidWf = buildAutoRigWorkflow(
      '3d/mutant.glb',
      { mode: 'unirig_humanoid' },
      uniNodes
    ) as Record<string, { class_type: string; inputs: Record<string, unknown> }>
    expect(uniHumanoidWf['1'].class_type).toBe('UniRigLoadMesh')
    expect(uniHumanoidWf['2'].class_type).toBe('UniRigLoadModel')
    expect(uniHumanoidWf['3'].class_type).toBe('UniRigAutoRig')
    expect(uniHumanoidWf['3'].inputs.skeleton_template).toBe('mixamo')
    expect(uniHumanoidWf['4'].class_type).toBe('UniRigPreviewRiggedMesh')

    const uniCreatureWf = buildAutoRigWorkflow(
      '3d/dragon.glb',
      { mode: 'unirig' },
      uniNodes
    ) as Record<string, { class_type: string; inputs: Record<string, unknown> }>
    expect(uniCreatureWf['3'].class_type).toBe('UniRigAutoRig')
    expect(uniCreatureWf['3'].inputs.skeleton_template).toBe('articulationxl')
    expect(uniCreatureWf['3'].inputs.target_face_count).toBe(120000)
    expect(uniCreatureWf['4'].class_type).toBe('UniRigPreviewRiggedMesh')
  })

  it('buildMotionWorkflow builds real 5-node HY-Motion graph and errors cleanly if nodes are missing', () => {
    expect(() =>
      buildMotionWorkflow('rigged.fbx', 'walk forward', { durationSeconds: 4 }, new Set(['LoadImage']))
    ).toThrow(/HY-Motion/)

    const wf = buildMotionWorkflow(
      'C:\\proj\\models\\rigged.fbx',
      'slow walk cycle',
      {
        ditModel: 'HY-Motion-1.0-Lite',
        clipName: 'clip-vit-large-patch14.safetensors',
        llmName: 'Qwen3-8B_fp8.safetensors',
        durationSeconds: 4,
        fps: 30,
        seed: 7,
        inPlace: true
      },
      new Set([
        'HYMotionDiTLoader',
        'HYMotionTextEncoderLoader',
        'HYMotionTextEncode',
        'HYMotionSampler',
        'HYMotionRetargetFBX'
      ])
    ) as Record<string, { class_type: string; inputs: Record<string, unknown> }>
    expect(wf['1'].class_type).toBe('HYMotionDiTLoader')
    expect(wf['1'].inputs.model_name).toBe('HY-Motion-1.0-Lite')
    expect(wf['2'].class_type).toBe('HYMotionTextEncoderLoader')
    expect(wf['3'].class_type).toBe('HYMotionTextEncode')
    expect(wf['3'].inputs.text).toBe('slow walk cycle')
    expect(wf['4'].class_type).toBe('HYMotionSampler')
    expect(wf['4'].inputs.seed).toBe(7)
    expect(wf['5'].class_type).toBe('HYMotionRetargetFBX')
    expect(wf['5'].inputs.target_fbx).toBe('C:\\proj\\models\\rigged.fbx')
    expect(wf['5'].inputs.in_place).toBe(true)
    expect(wf['5'].inputs.target_pose_type).toBe('T-Pose')
  })
})
