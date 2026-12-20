import React, { useEffect, useState } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Environment, Grid, Lightformer, OrbitControls, TransformControls } from '@react-three/drei'
import { useEditorStore } from '../../store/useEditorStore'
import { SceneNodeRenderer } from './SceneNodeRenderer'
import { HumanScaleReference } from './HumanScaleReference'
import {
  computeObjectDimensions,
  computeTotalTriangles,
  getAllRegisteredObjects,
  getRegisteredObject
} from '../../utils/sceneRegistry'

let activeThreeContext: {
  gl: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.Camera
} | null = null

export async function captureMultiViewSnapshot(): Promise<string | null> {
  if (!activeThreeContext) return null
  const { gl, scene, camera } = activeThreeContext

  // Compute combined bounding box of user scene objects
  const combinedBox = new THREE.Box3()
  for (const obj of getAllRegisteredObjects().values()) {
    obj.updateWorldMatrix(true, true)
    combinedBox.expandByObject(obj)
  }

  const center = new THREE.Vector3(0, 0.8, 0)
  let radius = 1.6
  if (!combinedBox.isEmpty()) {
    combinedBox.getCenter(center)
    const sphere = new THREE.Sphere()
    combinedBox.getBoundingSphere(sphere)
    radius = Math.max(0.5, sphere.radius)
  }

  const dist = radius * 2.55
  const tileSize = 400
  const outCanvas = document.createElement('canvas')
  outCanvas.width = tileSize * 3
  outCanvas.height = tileSize
  const ctx = outCanvas.getContext('2d')
  if (!ctx) return null

  const views: Array<{ label: string; offset: [number, number, number] }> = [
    { label: '3/4 View', offset: [dist * 0.72, dist * 0.45, dist * 0.72] },
    { label: 'Side Profile', offset: [dist * 1.05, dist * 0.08, 0] },
    { label: 'Top View', offset: [0, dist * 1.15, dist * 0.18] }
  ]

  const glCanvas = gl.domElement
  const aspect = glCanvas.width / Math.max(1, glCanvas.height)
  const tempCam = new THREE.PerspectiveCamera(42, aspect, 0.05, 120)

  // Center-crop square region from WebGL canvas onto each 400x400 tile
  const srcSize = Math.min(glCanvas.width, glCanvas.height)
  const srcX = Math.floor((glCanvas.width - srcSize) / 2)
  const srcY = Math.floor((glCanvas.height - srcSize) / 2)

  for (let i = 0; i < views.length; i++) {
    const v = views[i]
    tempCam.position.set(center.x + v.offset[0], center.y + v.offset[1], center.z + v.offset[2])
    tempCam.lookAt(center)
    tempCam.updateMatrixWorld(true)

    gl.render(scene, tempCam)

    const destX = i * tileSize
    ctx.drawImage(glCanvas, srcX, srcY, srcSize, srcSize, destX, 0, tileSize, tileSize)

    // Divider border
    if (i > 0) {
      ctx.fillStyle = '#334155'
      ctx.fillRect(destX, 0, 2, tileSize)
    }

    // Label pill
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)'
    ctx.fillRect(destX + 10, 10, 118, 26)
    ctx.strokeStyle = '#38bdf8'
    ctx.lineWidth = 1
    ctx.strokeRect(destX + 10, 10, 118, 26)
    ctx.fillStyle = '#e2e8f0'
    ctx.font = 'bold 13px sans-serif'
    ctx.fillText(v.label, destX + 18, 28)
  }

  // Restore live viewport render immediately
  gl.render(scene, camera)

  return outCanvas.toDataURL('image/jpeg', 0.82)
}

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
    const obj = getRegisteredObject(targetId)
    if (!obj) {
      setBoxData(null)
      return
    }
    obj.updateWorldMatrix(true, true)
    const box = new THREE.Box3().setFromObject(obj)
    if (box.isEmpty()) {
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
  const updateNodeTransform = useEditorStore((s) => s.updateNodeTransform)
  const pushHistory = useEditorStore((s) => s.pushHistory)
  const setTotalTriangles = useEditorStore((s) => s.setTotalTriangles)

  const [isDraggingGizmo, setIsDraggingGizmo] = useState(false)
  const primaryId = selectedIds[0] ?? null
  const primaryNode = primaryId ? nodes[primaryId] : null
  const [targetObj, setTargetObj] = useState<THREE.Object3D | undefined>(undefined)

  useEffect(() => {
    if (!primaryId || primaryNode?.locked) {
      setTargetObj(undefined)
      return
    }
    const timer = requestAnimationFrame(() => {
      setTargetObj(getRegisteredObject(primaryId))
    })
    return () => cancelAnimationFrame(timer)
  }, [primaryId, primaryNode?.locked, nodes])

  const { gl, scene, camera } = useThree()

  useEffect(() => {
    activeThreeContext = { gl, scene, camera }
    return () => {
      activeThreeContext = null
    }
  }, [gl, scene, camera])

  useEffect(() => {
    const timer = requestAnimationFrame(() => {
      setTotalTriangles(computeTotalTriangles(nodes))
    })
    return () => cancelAnimationFrame(timer)
  }, [nodes, setTotalTriangles])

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
      <SelectionHelperBox targetId={primaryId} />

      {/* Transform Gizmo */}
      {targetObj && primaryId && !primaryNode?.locked && (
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
        makeDefault
        enabled={!isDraggingGizmo}
        enableDamping
        dampingFactor={0.08}
        screenSpacePanning
        zoomSpeed={1.1}
        minDistance={0.5}
        maxDistance={50}
        mouseButtons={{
          LEFT: undefined,
          MIDDLE: THREE.MOUSE.ROTATE,
          RIGHT: THREE.MOUSE.PAN
        }}
      />
    </>
  )
}

export const Viewport3D: React.FC = () => {
  const selectNode = useEditorStore((s) => s.selectNode)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const nodes = useEditorStore((s) => s.nodes)
  const transformMode = useEditorStore((s) => s.transformMode)
  const [dims, setDims] = useState<[number, number, number]>([0, 0, 0])

  const primaryId = selectedIds[0] ?? null
  useEffect(() => {
    if (!primaryId) {
      setDims([0, 0, 0])
      return
    }
    const timer = requestAnimationFrame(() => {
      setDims(computeObjectDimensions(primaryId))
    })
    return () => cancelAnimationFrame(timer)
  }, [primaryId, nodes])

  return (
    <div className="relative flex-1 h-full bg-[#0d121c] overflow-hidden">
      <Canvas
        shadows
        dpr={[1, 2]}
        gl={{ preserveDrawingBuffer: true }}
        camera={{ position: [2.8, 2.2, 3.4], fov: 45, near: 0.05, far: 150 }}
        onPointerMissed={(e) => {
          if (e.type === 'click') {
            selectNode(null)
          }
        }}
      >
        <ViewportSceneContent />
      </Canvas>

      {/* Viewport HUD Overlay */}
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 text-[11px] text-slate-400 bg-slate-900/75 backdrop-blur px-2.5 py-1 rounded border border-slate-800">
        <span className="font-medium text-sky-400">
          {transformMode === 'translate' ? 'Move (W)' : transformMode === 'rotate' ? 'Rotate (E)' : 'Scale (R)'}
        </span>
        <span className="text-slate-600">|</span>
        <span>Middle-click: Rotate · Shift+Middle/Right: Pan · Scroll: Zoom</span>
        <span className="text-slate-600">|</span>
        <span>Ctrl+Click: Multi-select (CSG)</span>
        {selectedIds.length > 1 && (
          <>
            <span className="text-slate-600">|</span>
            <span className="text-amber-400 font-medium">{selectedIds.length} selected</span>
          </>
        )}
      </div>

      {/* Bottom Dimensions Overlay (cm & m, 1 unit = 1m) */}
      {primaryId && nodes[primaryId] && (
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 text-[11px] text-slate-200 bg-slate-900/80 backdrop-blur px-2.5 py-1 rounded border border-slate-800 font-mono">
          <span className="text-sky-400 font-sans font-medium">Height: {Math.round(dims[1] * 100)} cm</span>
          <span className="text-slate-500">({dims[1].toFixed(2)} m)</span>
          <span className="text-slate-600">|</span>
          <span>Width: {Math.round(dims[0] * 100)} cm</span>
          <span className="text-slate-600">|</span>
          <span>Depth: {Math.round(dims[2] * 100)} cm</span>
        </div>
      )}
    </div>
  )
}
