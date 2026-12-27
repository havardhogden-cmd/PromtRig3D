import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Environment, Grid, Lightformer, OrbitControls, TransformControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { AlertTriangle, Bone, Focus, Mouse, Pause, Play, RotateCcw, SkipBack } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { CameraPresetCommand, ViewportShadingMode } from '../../types/scene'
import { ErrorBoundary } from '../ErrorBoundary'
import { t } from '../../utils/i18n'
import { SceneNodeRenderer } from './SceneNodeRenderer'
import { HumanScaleReference } from './HumanScaleReference'
import {
  computeObjectBoundingBox,
  computeObjectDimensions,
  computeTotalTriangles,
  getAllRegisteredObjects,
  getRegisteredObject,
  subscribeSceneRegistry
} from '../../utils/sceneRegistry'

const SelectionHelperBox: React.FC<{ targetId: string | null }> = ({ targetId }) => {
  const nodes = useEditorStore((s) => s.nodes)
  const [boxData, setBoxData] = useState<{
    center: [number, number, number]
    size: [number, number, number]
  } | null>(null)

  useEffect(() => {
    if (!targetId) {
      setBoxData(null)
      return
    }
    const measure = () => {
      const box = computeObjectBoundingBox(targetId)
      if (!box) {
        setBoxData(null)
        return
      }
      const center = new THREE.Vector3()
      const size = new THREE.Vector3()
      box.getCenter(center)
      box.getSize(size)
      setBoxData({
        center: [center.x, center.y, center.z],
        size: [size.x + 0.02, size.y + 0.02, size.z + 0.02]
      })
    }
    const timer = requestAnimationFrame(measure)
    const unsubscribe = subscribeSceneRegistry(measure)
    return () => {
      cancelAnimationFrame(timer)
      unsubscribe()
    }
  }, [targetId, nodes])

  if (!boxData) return null

  return (
    <mesh position={boxData.center} raycast={() => null}>
      <boxGeometry args={boxData.size} />
      <meshBasicMaterial color="#38bdf8" wireframe transparent opacity={0.35} />
    </mesh>
  )
}

const ViewportSceneContent: React.FC = () => {
  const rootIds = useEditorStore((s) => s.rootIds)
  const nodes = useEditorStore((s) => s.nodes)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const transformMode = useEditorStore((s) => s.transformMode)
  const showGrid = useEditorStore((s) => s.showGrid)
  const showHumanScale = useEditorStore((s) => s.showHumanScale)
  const cameraCommand = useEditorStore((s) => s.cameraCommand)
  const orbitNavigation = useEditorStore((s) => s.settings.orbitNavigation ?? 'standard')
  const updateNodeTransform = useEditorStore((s) => s.updateNodeTransform)
  const pushHistory = useEditorStore((s) => s.pushHistory)
  const { camera } = useThree()
  const setTotalTriangles = useEditorStore((s) => s.setTotalTriangles)

  const [isDraggingGizmo, setIsDraggingGizmo] = useState(false)
  const orbitRef = useRef<OrbitControlsImpl | null>(null)
  const lastHandledCameraNonceRef = useRef<number | null>(null)
  const primaryId = selectedIds[0] ?? null
  const primaryNode = primaryId ? nodes[primaryId] : null
  const [targetObj, setTargetObj] = useState<THREE.Object3D | undefined>(undefined)

  useEffect(() => {
    if (!primaryId || primaryNode?.locked || !primaryNode?.visible) {
      setTargetObj(undefined)
      return
    }
    const timer = requestAnimationFrame(() => {
      setTargetObj(getRegisteredObject(primaryId))
    })
    return () => cancelAnimationFrame(timer)
  }, [primaryId, primaryNode?.locked, primaryNode?.visible, nodes])

  useEffect(() => {
    const measure = () => {
      setTotalTriangles(computeTotalTriangles(nodes))
    }
    const timer = requestAnimationFrame(measure)
    const unsubscribe = subscribeSceneRegistry(measure)
    return () => {
      cancelAnimationFrame(timer)
      unsubscribe()
    }
  }, [nodes, setTotalTriangles])

  // Camera presets & Focus (F / 1 / 3 / 7)
  useEffect(() => {
    if (!cameraCommand) return
    if (cameraCommand.nonce === lastHandledCameraNonceRef.current) return
    lastHandledCameraNonceRef.current = cameraCommand.nonce
    const controls = orbitRef.current
    if (cameraCommand.type === 'reset') {
      camera.position.set(2.8, 2.2, 3.4)
      if (controls) {
        controls.target.set(0, 0.85, 0)
        controls.update()
      } else {
        camera.lookAt(0, 0.85, 0)
      }
      return
    }

    const box = new THREE.Box3()
    const currentPrimaryId = useEditorStore.getState().selectedIds[0] ?? null
    const selectedBox = currentPrimaryId ? computeObjectBoundingBox(currentPrimaryId) : null
    if (selectedBox && !selectedBox.isEmpty()) {
      box.copy(selectedBox)
    } else {
      for (const objId of getAllRegisteredObjects().keys()) {
        const objBox = computeObjectBoundingBox(objId)
        if (objBox && !objBox.isEmpty()) {
          box.union(objBox)
        }
      }
    }

    const center = new THREE.Vector3(0, 0.9, 0)
    let radius = 1.4
    if (!box.isEmpty()) {
      box.getCenter(center)
      const sphere = new THREE.Sphere()
      box.getBoundingSphere(sphere)
      radius = Math.max(0.35, sphere.radius)
    }

    const dist = radius * 2.65
    switch (cameraCommand.type) {
      case 'front':
        camera.position.set(center.x, center.y, center.z + dist)
        break
      case 'back':
        camera.position.set(center.x, center.y, center.z - dist)
        break
      case 'side':
        camera.position.set(center.x + dist, center.y, center.z)
        break
      case 'top':
        camera.position.set(center.x, center.y + dist * 1.1, center.z + 0.001)
        break
      case 'focus':
      default:
        camera.position.set(center.x + dist * 0.65, center.y + dist * 0.42, center.z + dist * 0.72)
        break
    }

    if (controls) {
      controls.target.copy(center)
      controls.update()
    } else {
      camera.lookAt(center)
    }
  }, [cameraCommand, camera])

  return (
    <>
      <color attach="background" args={['#1d222c']} />

      {/* Blender-style Automatic 3-Point Studio Lighting + Ambient Bounce */}
      <ambientLight intensity={0.45} />
      <hemisphereLight args={['#f1f5f9', '#475569', 1.1]} />
      <directionalLight
        position={[5, 8, 5]}
        intensity={2.4}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-near={0.5}
        shadow-camera-far={30}
        shadow-camera-left={-6}
        shadow-camera-right={6}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-5, 4, 4]} intensity={1.0} color="#dbeafe" />
      <directionalLight position={[0, 5, -6]} intensity={0.95} color="#e0f2fe" />

      <Environment resolution={256}>
        <group rotation={[-Math.PI / 3, 0, 1]}>
          <Lightformer form="rect" intensity={3.2} position={[0, 6, -4]} scale={[12, 5, 1]} color="#ffffff" />
          <Lightformer form="rect" intensity={2.0} position={[6, 3, 3]} scale={[8, 5, 1]} color="#e0f2fe" />
          <Lightformer form="rect" intensity={1.6} position={[-6, 2, 3]} scale={[8, 5, 1]} color="#f1f5f9" />
          <Lightformer form="ring" intensity={1.4} position={[0, 8, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[10, 10, 1]} color="#f8fafc" />
          <Lightformer form="rect" intensity={1.1} position={[0, -5, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[14, 14, 1]} color="#cbd5e1" />
        </group>
      </Environment>

      {/* Ground Shadow Receiver */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow raycast={() => null}>
        <planeGeometry args={[60, 60]} />
        <shadowMaterial transparent opacity={0.3} />
      </mesh>

      {showGrid && (
        <Grid
          args={[40, 40]}
          cellSize={1}
          cellThickness={0.6}
          cellColor="#2d3544"
          sectionSize={5}
          sectionThickness={1.2}
          sectionColor="#475569"
          fadeDistance={28}
          fadeStrength={1.2}
          position={[0, 0.001, 0]}
        />
      )}

      {showHumanScale && <HumanScaleReference />}

      {/* Scene Objects */}
      {rootIds.map((id) => (
        <SceneNodeRenderer key={id} nodeId={id} />
      ))}

      {/* Subtle Selection Bounding Box */}
      <SelectionHelperBox targetId={primaryNode?.visible ? primaryId : null} />

      {/* Transform Gizmo */}
      {targetObj && primaryId && primaryNode?.visible && !primaryNode?.locked && (
        <TransformControls
          object={targetObj}
          mode={transformMode}
          size={0.85}
          onMouseDown={() => {
            setIsDraggingGizmo(true)
            pushHistory()
          }}
          onMouseUp={() => {
            setIsDraggingGizmo(false)
            if (targetObj) {
              updateNodeTransform(primaryId, {
                position: [
                  Number(targetObj.position.x.toFixed(3)),
                  Number(targetObj.position.y.toFixed(3)),
                  Number(targetObj.position.z.toFixed(3))
                ],
                rotation: [
                  Number(targetObj.rotation.x.toFixed(4)),
                  Number(targetObj.rotation.y.toFixed(4)),
                  Number(targetObj.rotation.z.toFixed(4))
                ],
                scale: [
                  Number(targetObj.scale.x.toFixed(3)),
                  Number(targetObj.scale.y.toFixed(3)),
                  Number(targetObj.scale.z.toFixed(3))
                ]
              })
            }
          }}
        />
      )}

      <OrbitControls
        ref={orbitRef}
        makeDefault
        enabled={!isDraggingGizmo}
        enableDamping
        dampingFactor={0.08}
        screenSpacePanning
        zoomSpeed={1.1}
        minDistance={0.5}
        maxDistance={50}
        mouseButtons={
          orbitNavigation === 'blender'
            ? {
                LEFT: undefined,
                MIDDLE: THREE.MOUSE.ROTATE,
                RIGHT: THREE.MOUSE.PAN
              }
            : {
                LEFT: THREE.MOUSE.ROTATE,
                MIDDLE: THREE.MOUSE.DOLLY,
                RIGHT: THREE.MOUSE.PAN
              }
        }
      />
    </>
  )
}

export const Viewport3D: React.FC = () => {
  const selectNode = useEditorStore((s) => s.selectNode)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const nodes = useEditorStore((s) => s.nodes)
  const transformMode = useEditorStore((s) => s.transformMode)
  const shadingMode = useEditorStore((s) => s.shadingMode)
  const setShadingMode = useEditorStore((s) => s.setShadingMode)
  const triggerCameraCommand = useEditorStore((s) => s.triggerCameraCommand)
  const showSkeleton = useEditorStore((s) => s.showSkeleton)
  const toggleSkeleton = useEditorStore((s) => s.toggleSkeleton)
  const activeAnimationIndex = useEditorStore((s) => s.activeAnimationIndex)
  const setActiveAnimationIndex = useEditorStore((s) => s.setActiveAnimationIndex)
  const isAnimationPlaying = useEditorStore((s) => s.isAnimationPlaying)
  const setIsAnimationPlaying = useEditorStore((s) => s.setIsAnimationPlaying)
  const animationSpeed = useEditorStore((s) => s.animationSpeed)
  const setAnimationSpeed = useEditorStore((s) => s.setAnimationSpeed)
  const animationProgress = useEditorStore((s) => s.animationProgress)
  const setAnimationProgress = useEditorStore((s) => s.setAnimationProgress)
  const seekAnimationTime = useEditorStore((s) => s.seekAnimationTime)
  const settings = useEditorStore((s) => s.settings)
  const updateSettings = useEditorStore((s) => s.updateSettings)
  const lang = settings.language
  const orbitNav = settings.orbitNavigation ?? 'standard'

  const [dims, setDims] = useState<[number, number, number]>([0, 0, 0])
  const [contextLost, setContextLost] = useState(false)
  const [canvasKey, setCanvasKey] = useState(0)

  const riggedNode = Object.values(nodes).find(
    (n) => n.visible && (n.riggedSceneId || (n.boneCount ?? 0) > 0 || (n.animationClips?.length ?? 0) > 0)
  )
  const boneCount = riggedNode?.boneCount ?? 0
  const animationClips = riggedNode?.animationClips ?? []

  const primaryId = selectedIds[0] ?? null
  useEffect(() => {
    if (!primaryId) {
      setDims([0, 0, 0])
      return
    }
    const measure = () => {
      setDims(computeObjectDimensions(primaryId))
    }
    const timer = requestAnimationFrame(measure)
    const unsubscribe = subscribeSceneRegistry(measure)
    return () => {
      cancelAnimationFrame(timer)
      unsubscribe()
    }
  }, [primaryId, nodes])

  const shadingOptions: Array<{ id: ViewportShadingMode; label: string }> = [
    { id: 'pbr', label: 'PBR' },
    { id: 'clay', label: t(lang, 'Clay', 'Leire') },
    { id: 'albedo', label: 'Albedo' },
    { id: 'normal', label: 'Normal' },
    { id: 'wireframe', label: 'Wire' }
  ]

  const cameraButtons: Array<{ id: CameraPresetCommand; label: string; title: string }> = [
    { id: 'front', label: 'Front', title: t(lang, 'Front view (1)', 'Forfra (1)') },
    { id: 'side', label: 'Side', title: t(lang, 'Side view (3)', 'Fra siden (3)') },
    { id: 'top', label: 'Top', title: t(lang, 'Top view (7)', 'Ovenfra (7)') }
  ]

  return (
    <ErrorBoundary scope="viewport" language={lang}>
      <div className="relative flex-1 h-full bg-[#0d121c] overflow-hidden">
        <Canvas
          key={canvasKey}
          shadows
          dpr={[1, 2]}
          gl={{ preserveDrawingBuffer: true }}
          camera={{ position: [2.8, 2.2, 3.4], fov: 45, near: 0.05, far: 150 }}
          onCreated={({ gl }) => {
            const canvas = gl.domElement
            const onLost = (e: Event) => {
              e.preventDefault()
              setContextLost(true)
            }
            const onRestored = () => {
              setContextLost(false)
            }
            canvas.addEventListener('webglcontextlost', onLost, false)
            canvas.addEventListener('webglcontextrestored', onRestored, false)
          }}
          onPointerMissed={(e) => {
            if (e.type === 'click') {
              selectNode(null)
            }
          }}
        >
          <ViewportSceneContent />
        </Canvas>

        {contextLost && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-6">
            <div className="max-w-sm rounded-xl border border-amber-700/70 bg-slate-900 p-4 text-center space-y-3 shadow-2xl">
              <AlertTriangle className="w-6 h-6 text-amber-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-100">
                {t(lang, 'WebGL Context Lost', 'WebGL-kontekst tapt')}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {t(
                  lang,
                  'Your GPU driver reset or ran low on memory. Click below to restore the 3D viewport.',
                  'GPU-driveren nullstilte seg eller gikk tom for minne. Klikk under for å gjenopprette 3D-visningen.'
                )}
              </p>
              <button
                type="button"
                onClick={() => {
                  setContextLost(false)
                  setCanvasKey((k) => k + 1)
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t(lang, 'Restore 3D View', 'Gjenopprett 3D-visning')}
              </button>
            </div>
          </div>
        )}

        {/* Top-Right Floating Shading & Camera Bar */}
        <div className="absolute top-3 right-3 flex flex-wrap items-center justify-end gap-1.5 max-w-[55%]">
          <div className="flex items-center gap-0.5 bg-slate-900/85 backdrop-blur p-0.5 rounded-md border border-slate-700/80 shadow">
            {shadingOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setShadingMode(opt.id)}
                className={`px-2 py-1 rounded text-[10px] font-medium transition ${
                  shadingMode === opt.id
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 bg-slate-900/85 backdrop-blur p-0.5 rounded-md border border-slate-700/80 shadow">
            <button
              type="button"
              onClick={() => triggerCameraCommand('focus')}
              title={t(lang, 'Focus / Frame (F)', 'Fokuser (F)')}
              className="px-1.5 py-1 rounded text-[10px] text-slate-300 hover:text-white hover:bg-slate-800 flex items-center gap-1"
            >
              <Focus className="w-3 h-3" />
              <span className="hidden xl:inline">F</span>
            </button>
            {cameraButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => triggerCameraCommand(btn.id)}
                title={btn.title}
                className="px-1.5 py-1 rounded text-[10px] text-slate-300 hover:text-white hover:bg-slate-800"
              >
                {btn.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              updateSettings({
                orbitNavigation: orbitNav === 'standard' ? 'blender' : 'standard'
              })
            }
            title={t(
              lang,
              'Switch orbit mouse control (Standard LMB vs Blender MMB)',
              'Bytt kamerastyring (Standard venstreklikk vs Blender midtklikk)'
            )}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-slate-900/85 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white backdrop-blur shadow transition"
          >
            <Mouse className="w-3 h-3 text-sky-400" />
            <span>{orbitNav === 'blender' ? 'Blender MMB' : 'LMB Orbit'}</span>
          </button>
        </div>

        {/* Viewport HUD Overlay */}
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/75 backdrop-blur px-2.5 py-1 rounded border border-slate-800 max-w-[42%] overflow-hidden">
          <span className="font-medium text-sky-400 shrink-0">
            {transformMode === 'translate'
              ? t(lang, 'Move (W)', 'Flytt (W)')
              : transformMode === 'rotate'
              ? t(lang, 'Rotate (E)', 'Roter (E)')
              : t(lang, 'Scale (R)', 'Skaler (R)')}
          </span>
          <span className="text-slate-600 hidden md:inline">|</span>
          <span className="truncate hidden md:inline">
            {orbitNav === 'blender'
              ? t(lang, 'MMB: Orbit · RMB: Pan · Scroll: Zoom', 'Midtklikk: Roter · Høyre: Pan · Scroll: Zoom')
              : t(lang, 'LMB: Orbit · RMB: Pan · Scroll: Zoom', 'Venstre: Roter · Høyre: Pan · Scroll: Zoom')}
          </span>
          {selectedIds.length > 1 && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-amber-400 font-medium shrink-0">
                {selectedIds.length} {t(lang, 'selected', 'valgt')}
              </span>
            </>
          )}
        </div>

        {/* Bottom-Center Rig & Animation Player Bar */}
        {riggedNode && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 bg-slate-900/90 backdrop-blur border border-slate-700/80 rounded-lg px-2.5 py-1.5 shadow-xl text-[11px] text-slate-200">
            {boneCount > 0 && (
              <button
                type="button"
                onClick={toggleSkeleton}
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium transition ${
                  showSkeleton
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
                title={t(lang, 'Toggle skeleton bones overlay', 'Vis/skjul skjelettbein')}
              >
                <Bone className="w-3 h-3" />
                <span>{t(lang, 'Bones', 'Bein')} ({boneCount})</span>
              </button>
            )}

            {animationClips.length > 0 && (() => {
              const activeClipIdx = Math.min(activeAnimationIndex, animationClips.length - 1)
              const activeClip = animationClips[activeClipIdx]
              const clipDur = activeClip?.duration || 0
              const curSec = Math.max(0, Math.min(clipDur, animationProgress * clipDur))
              return (
                <>
                  <div className="h-4 w-px bg-slate-700" />
                  <button
                    type="button"
                    onClick={() => setIsAnimationPlaying(!isAnimationPlaying)}
                    className="p-1 rounded bg-sky-600 hover:bg-sky-500 text-white transition"
                    title={isAnimationPlaying ? t(lang, 'Pause', 'Pause') : t(lang, 'Play', 'Spill av')}
                  >
                    {isAnimationPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAnimationProgress(0)
                      seekAnimationTime(0)
                    }}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                    title={t(lang, 'Restart clip', 'Start klipp på nytt')}
                  >
                    <SkipBack className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.005}
                    value={Math.max(0, Math.min(1, animationProgress))}
                    onChange={(e) => {
                      const p = Number(e.target.value)
                      setAnimationProgress(p)
                      seekAnimationTime(p * clipDur)
                    }}
                    aria-label={t(lang, 'Animation timeline', 'Animasjonstidslinje')}
                    className="w-24 sm:w-32 h-1 accent-sky-400 cursor-pointer"
                  />
                  <span className="font-mono text-[9px] text-slate-400 tabular-nums shrink-0">
                    {curSec.toFixed(1)}s / {clipDur.toFixed(1)}s
                  </span>
                  <select
                    value={activeClipIdx}
                    onChange={(e) => setActiveAnimationIndex(Number(e.target.value))}
                    className="rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-[10px] text-slate-200 max-w-[140px]"
                  >
                    {animationClips.map((c, idx) => (
                      <option key={idx} value={idx}>
                        {c.name} ({c.duration.toFixed(1)}s)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setAnimationSpeed(animationSpeed === 1 ? 0.5 : animationSpeed === 0.5 ? 1.5 : 1)
                    }
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-slate-200"
                    title={t(lang, 'Playback speed', 'Avspillingshastighet')}
                  >
                    {animationSpeed}x
                  </button>
                </>
              )
            })()}
          </div>
        )}

        {/* Bottom Dimensions Overlay (cm & m, 1 unit = 1m) */}
        {primaryId && nodes[primaryId] && (
          <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 text-[11px] text-slate-200 bg-slate-900/80 backdrop-blur px-2.5 py-1 rounded border border-slate-800 font-mono">
            <span className="text-sky-400 font-sans font-medium">
              {t(lang, 'H', 'H')}: {dims[1].toFixed(2)} m ({Math.round(dims[1] * 100)} cm)
            </span>
            <span className="text-slate-600">|</span>
            <span>{t(lang, 'W', 'B')}: {dims[0].toFixed(2)} m</span>
            <span className="text-slate-600">|</span>
            <span>{t(lang, 'D', 'D')}: {dims[2].toFixed(2)} m</span>
          </div>
        )}
      </div>
    </ErrorBoundary>
  )
}
