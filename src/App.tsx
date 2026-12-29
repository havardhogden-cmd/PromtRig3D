import React, { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { TopToolbar } from './components/Toolbar/TopToolbar'
import { PipelineBar } from './components/Toolbar/PipelineBar'
import { AIChatPanel } from './components/Chat/AIChatPanel'
import { Viewport3D } from './components/Viewport/Viewport3D'
import { Concept2DViewport } from './components/Viewport/Concept2DViewport'
import { OutlinerPanel } from './components/RightPanel/OutlinerPanel'
import { InspectorPanel } from './components/RightPanel/InspectorPanel'
import { StatusBar } from './components/StatusBar/StatusBar'
import { SettingsModal, preloadLocal3DSettings } from './components/Modals/SettingsModal'
import { ExportModal } from './components/Modals/ExportModal'
import { ProjectHub } from './components/Home/ProjectHub'
import { AppUpdateStatus, SplashPhase, StartupSplash } from './components/Home/StartupSplash'
import { useEditorStore } from './store/useEditorStore'
import { buildSceneSummary } from './utils/sceneRegistry'
import { arrayBufferToBase64, exportSceneToArrayBuffer } from './utils/exportUtils'
import { refreshAvailableModelsAndEngines } from './utils/modelDiscovery'

export const App: React.FC = () => {
  const setTransformMode = useEditorStore((s) => s.setTransformMode)
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected)
  const deleteSelected = useEditorStore((s) => s.deleteSelected)
  const undo = useEditorStore((s) => s.undo)
  const redo = useEditorStore((s) => s.redo)
  const setMcpStatus = useEditorStore((s) => s.setMcpStatus)
  const updateSettings = useEditorStore((s) => s.updateSettings)
  const toast = useEditorStore((s) => s.toast)
  const clearToast = useEditorStore((s) => s.clearToast)
  const activeProjectId = useEditorStore((s) => s.activeProjectId)
  const pipelineStage = useEditorStore((s) => s.pipelineStage)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)
  const triggerCameraCommand = useEditorStore((s) => s.triggerCameraCommand)
  const lang = useEditorStore((s) => s.settings.language)

  const [splashVisible, setSplashVisible] = useState(true)
  const [splashPhase, setSplashPhase] = useState<SplashPhase>('checking')
  const [splashDetail, setSplashDetail] = useState<string | undefined>(undefined)
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null)
  const didAutoStartRef = useRef(false)
  const mountedRef = useRef(true)

  const isUpdating =
    updateStatus?.state === 'available' ||
    updateStatus?.state === 'downloading' ||
    updateStatus?.state === 'downloaded'

  useEffect(() => {
    const api = window.promptrig3d
    if (!api?.onUpdateStatus) return
    return api.onUpdateStatus((payload) => {
      setUpdateStatus(payload)
      if (payload.state === 'downloaded') {
        useEditorStore
          .getState()
          .showToast(
            lang === 'no'
              ? `Oppdatering${payload.version ? ` v${payload.version}` : ''} klar — starter på nytt automatisk…`
              : `Update${payload.version ? ` v${payload.version}` : ''} ready — restarting automatically…`,
            'success'
          )
      }
    })
  }, [lang])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Auto-check engines and silently auto-start managed ComfyUI with startup splash screen
  useEffect(() => {
    if (didAutoStartRef.current) return
    didAutoStartRef.current = true
    const api = window.promptrig3d
    const finishReady = (delayMs = 450) => {
      if (!mountedRef.current) return
      setSplashPhase('ready')
      setSplashDetail(undefined)
      setTimeout(() => {
        if (mountedRef.current) setSplashVisible(false)
      }, delayMs)
    }

    if (!api?.getLocal3DEngineStatus || !api?.startLocal3DEngine) {
      void refreshAvailableModelsAndEngines().finally(() => finishReady(250))
      return
    }

    const comfyuiUrl = useEditorStore.getState().settings.comfyuiUrl
    void (async () => {
      try {
        setSplashPhase('checking')
        const status = await api.getLocal3DEngineStatus(comfyuiUrl)
        if (!mountedRef.current) return
        if (status.installed && !status.running) {
          setSplashPhase('starting')
          setSplashDetail(
            lang === 'no'
              ? 'Dette tar vanligvis 10–30 sekunder første gang…'
              : 'This usually takes 10–30 seconds on first launch…'
          )
          const startRes = await api.startLocal3DEngine({ comfyuiUrl })
          if (!mountedRef.current) return
          if (!startRes.success) {
            setSplashPhase('error')
            setSplashDetail(startRes.error || undefined)
            return
          }
        }
        setSplashPhase('loading_models')
        setSplashDetail(undefined)
        await Promise.all([
          refreshAvailableModelsAndEngines(),
          preloadLocal3DSettings(comfyuiUrl)
        ])
        finishReady(450)
      } catch (err) {
        if (!mountedRef.current) return
        setSplashPhase('error')
        setSplashDetail(err instanceof Error ? err.message : undefined)
      }
    })()
  }, [])

  // Global Blender-style keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }

      const key = e.key.toLowerCase()
      const ctrl = e.ctrlKey || e.metaKey

      if (ctrl && key === 's') {
        e.preventDefault()
        saveCurrentProject()
        return
      }

      if (ctrl && key === 'z') {
        e.preventDefault()
        if (e.shiftKey) {
          redo()
        } else {
          undo()
        }
        return
      }

      if (ctrl && key === 'y') {
        e.preventDefault()
        redo()
        return
      }

      if (e.shiftKey && key === 'd') {
        e.preventDefault()
        duplicateSelected()
        return
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        deleteSelected()
        return
      }

      if (!ctrl && !e.altKey) {
        if (key === 'w') {
          setTransformMode('translate')
        } else if (key === 'e') {
          setTransformMode('rotate')
        } else if (key === 'r') {
          setTransformMode('scale')
        } else if (useEditorStore.getState().pipelineStage !== 'concept_2d') {
          if (key === 'f') {
            triggerCameraCommand('focus')
          } else if (key === '1') {
            triggerCameraCommand('front')
          } else if (key === '3') {
            triggerCameraCommand('side')
          } else if (key === '7') {
            triggerCameraCommand('top')
          }
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setTransformMode, duplicateSelected, deleteSelected, undo, redo, saveCurrentProject, triggerCameraCommand])

  // Electron IPC bridge for MCP Server & REST API
  useEffect(() => {
    const api = window.promptrig3d
    if (!api) return

    api
      .getMcpStatus()
      .then((status) => {
        setMcpStatus(status)
        if (useEditorStore.getState().settings.mcpEnabled !== status.running) {
          updateSettings({ mcpEnabled: status.running, mcpPort: status.port })
        }
      })
      .catch(() => {})

    const offScene = api.onMcpGetSceneState((requestId) => {
      const state = useEditorStore.getState()
      api.sendMcpSceneStateResponse(requestId, buildSceneSummary(state.nodes, state.selectedIds))
    })

    const offExecute = api.onMcpExecuteBuilder((requestId, payload) => {
      const store = useEditorStore.getState()
      const res = store.applyAIBuilderResult(payload)
      const updated = useEditorStore.getState()
      if (res.success) {
        store.addChatMessage({
          role: 'system',
          content: `MCP agent updated the scene (${payload.action}).`
        })
      }
      api.sendMcpExecuteBuilderResponse(requestId, {
        success: res.success,
        error: res.error,
        summary: buildSceneSummary(updated.nodes, updated.selectedIds)
      })
    })

    const offTransform = api.onMcpTransformObject((requestId, payload) => {
      const store = useEditorStore.getState()
      const targetLower = payload.target.toLowerCase()
      const found =
        store.nodes[payload.target] ??
        Object.values(store.nodes).find((n) => n.name.toLowerCase() === targetLower)

      if (!found) {
        api.sendMcpTransformObjectResponse(requestId, {
          success: false,
          error: `Object "${payload.target}" not found in scene.`
        })
        return
      }

      store.updateNodeTransform(
        found.id,
        {
          ...(payload.position ? { position: payload.position } : {}),
          ...(payload.rotation ? { rotation: payload.rotation } : {}),
          ...(payload.scale ? { scale: payload.scale } : {})
        },
        true
      )

      const updated = useEditorStore.getState()
      api.sendMcpTransformObjectResponse(requestId, {
        success: true,
        summary: buildSceneSummary(updated.nodes, updated.selectedIds)
      })
    })

    const offExport = api.onMcpExportModel(async (requestId, payload) => {
      try {
        const state = useEditorStore.getState()
        const buffer = await exportSceneToArrayBuffer(
          state.nodes,
          state.rootIds,
          state.selectedIds,
          {
            format: 'glb',
            pivotBottomCenter: payload.pivotBottomCenter !== false,
            selectedOnly: payload.selectedOnly === true
          }
        )
        const base64Data = arrayBufferToBase64(buffer)
        api.sendMcpExportModelResponse(requestId, { success: true, base64Data })
      } catch (err) {
        api.sendMcpExportModelResponse(requestId, {
          success: false,
          error: err instanceof Error ? err.message : String(err)
        })
      }
    })

    return () => {
      offScene()
      offExecute()
      offTransform()
      offExport()
    }
  }, [setMcpStatus, updateSettings])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => {
      clearToast()
    }, 4500)
    return () => clearTimeout(timer)
  }, [toast, clearToast])

  const toastBanner = toast ? (
    <div
      className={`fixed bottom-9 right-4 z-[60] max-w-sm rounded-lg border px-3 py-2 text-xs shadow-2xl flex items-start gap-2 backdrop-blur ${
        toast.type === 'error'
          ? 'bg-rose-950/95 border-rose-700/80 text-rose-100'
          : toast.type === 'success'
          ? 'bg-emerald-950/95 border-emerald-700/80 text-emerald-100'
          : 'bg-slate-900/95 border-sky-700/80 text-slate-100'
      }`}
    >
      <span className="flex-1 leading-relaxed break-words">{toast.message}</span>
      <button
        type="button"
        onClick={clearToast}
        className="text-current opacity-70 hover:opacity-100 shrink-0 mt-0.5"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  ) : null

  if (!activeProjectId) {
    return (
      <>
        <ProjectHub />
        <SettingsModal />
        <StartupSplash
          visible={splashVisible || isUpdating}
          phase={splashPhase}
          detail={splashDetail}
          updateStatus={updateStatus}
          lang={lang}
          onSkip={() => setSplashVisible(false)}
        />
        {toastBanner}
      </>
    )
  }

  return (
    <div className="w-screen h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <TopToolbar />
      <PipelineBar />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <AIChatPanel />
        {pipelineStage === 'concept_2d' ? (
          <Concept2DViewport />
        ) : (
          <>
            <Viewport3D />
            <aside className="w-[300px] shrink-0 bg-slate-900 border-l border-slate-800 flex flex-col h-full min-h-0">
              <OutlinerPanel />
              <InspectorPanel />
            </aside>
          </>
        )}
      </div>

      <StatusBar />
      <SettingsModal />
      <ExportModal />
      <StartupSplash
        visible={splashVisible || isUpdating}
        phase={splashPhase}
        detail={splashDetail}
        updateStatus={updateStatus}
        lang={lang}
        onSkip={() => setSplashVisible(false)}
      />
      {toastBanner}
    </div>
  )
}

export default App
