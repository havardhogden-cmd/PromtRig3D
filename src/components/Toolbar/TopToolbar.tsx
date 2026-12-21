import React, { useState } from 'react'
import {
  ArrowLeft,
  BoxSelect,
  Combine,
  Copy,
  Download,
  FileDown,
  FolderOpen,
  Grid3X3,
  Maximize2,
  Move,
  Redo2,
  RotateCw,
  Save,
  Scissors,
  Settings,
  SquareSplitHorizontal,
  Trash2,
  Undo2,
  User
} from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { importModelFromBuffer } from '../../utils/importUtils'
import { t } from '../../utils/i18n'
import { LanguageToggle } from './LanguageToggle'

export const TopToolbar: React.FC = () => {
  const transformMode = useEditorStore((s) => s.transformMode)
  const setTransformMode = useEditorStore((s) => s.setTransformMode)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const showGrid = useEditorStore((s) => s.showGrid)
  const toggleGrid = useEditorStore((s) => s.toggleGrid)
  const showHumanScale = useEditorStore((s) => s.showHumanScale)
  const toggleHumanScale = useEditorStore((s) => s.toggleHumanScale)
  const wireframe = useEditorStore((s) => s.wireframe)
  const toggleWireframe = useEditorStore((s) => s.toggleWireframe)
  const past = useEditorStore((s) => s.past)
  const future = useEditorStore((s) => s.future)
  const undo = useEditorStore((s) => s.undo)
  const redo = useEditorStore((s) => s.redo)
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected)
  const deleteSelected = useEditorStore((s) => s.deleteSelected)
  const performCSG = useEditorStore((s) => s.performCSG)
  const serializeProject = useEditorStore((s) => s.serializeProject)
  const loadProject = useEditorStore((s) => s.loadProject)
  const importExternalModel = useEditorStore((s) => s.importExternalModel)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen)
  const addChatMessage = useEditorStore((s) => s.addChatMessage)
  const activeProjectName = useEditorStore((s) => s.activeProjectName)
  const hasUnsavedChanges = useEditorStore((s) => s.hasUnsavedChanges)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)
  const renameActiveProject = useEditorStore((s) => s.renameActiveProject)
  const closeProjectToHub = useEditorStore((s) => s.closeProjectToHub)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language

  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [draftName, setDraftName] = useState(activeProjectName)
  const canCSG = selectedIds.length === 2

  const handleSaveQuick = () => {
    saveCurrentProject()
    setStatusMsg(t(lang, 'Saved!', 'Lagret!'))
    setTimeout(() => setStatusMsg(null), 1800)
  }

  const handleSaveProjectFile = async () => {
    saveCurrentProject()
    const json = serializeProject()
    const safeFileName = `${(activeProjectName || 'project').replace(/[^a-zA-Z0-9_-]+/g, '_')}.prig.json`
    if (window.promptrig3d) {
      const res = await window.promptrig3d.saveProject(json, safeFileName)
      if (!res.canceled && res.filePath) {
        setStatusMsg('Saved to file!')
        setTimeout(() => setStatusMsg(null), 2000)
      }
    } else {
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = safeFileName
      a.click()
      URL.revokeObjectURL(url)
      setStatusMsg('Exported!')
      setTimeout(() => setStatusMsg(null), 2000)
    }
  }

  const handleBackToHub = () => {
    if (hasUnsavedChanges) {
      const leave = window.confirm(
        t(
          lang,
          `Project "${activeProjectName}" has unsaved changes. Return to Projects without saving?`,
          `Prosjektet "${activeProjectName}" har ulagrede endringer. Gå tilbake uten å lagre?`
        )
      )
      if (!leave) return
    }
    closeProjectToHub()
  }

  const handleOpenProject = async () => {
    if (window.promptrig3d) {
      const res = await window.promptrig3d.openProject()
      if (res.canceled) return
      if (res.content) {
        const loaded = loadProject(res.content)
        if (!loaded.success) {
          addChatMessage({ role: 'system', content: `Could not open project: ${loaded.error}` })
        }
      } else if (res.base64Data && res.filePath) {
        try {
          const binStr = atob(res.base64Data)
          const bytes = new Uint8Array(binStr.length)
          for (let i = 0; i < binStr.length; i++) {
            bytes[i] = binStr.charCodeAt(i)
          }
          const fileName = res.filePath.split(/[\\/]/).pop() ?? 'model.glb'
          const imported = await importModelFromBuffer(bytes.buffer as ArrayBuffer, fileName)
          importExternalModel(imported.rootNode, imported.childNodes)
          addChatMessage({ role: 'system', content: `Imported 3D model: ${fileName}` })
        } catch (err) {
          addChatMessage({
            role: 'system',
            content: `Could not import 3D model: ${err instanceof Error ? err.message : String(err)}`
          })
        }
      }
    } else {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.json,.glb,.gltf,.fbx'
      input.onchange = async () => {
        const file = input.files?.[0]
        if (!file) return
        if (file.name.toLowerCase().endsWith('.json')) {
          const text = await file.text()
          loadProject(text)
        } else {
          try {
            const buf = await file.arrayBuffer()
            const imported = await importModelFromBuffer(buf, file.name)
            importExternalModel(imported.rootNode, imported.childNodes)
          } catch (err) {
            addChatMessage({
              role: 'system',
              content: `Could not import 3D model: ${err instanceof Error ? err.message : String(err)}`
            })
          }
        }
      }
      input.click()
    }
  }

  const handleCSG = (op: 'union' | 'subtract' | 'intersect') => {
    const res = performCSG(op)
    if (!res.success && res.error) {
      addChatMessage({ role: 'system', content: `CSG error: ${res.error}` })
    }
  }

  return (
    <header className="h-11 bg-slate-900 border-b border-slate-800 px-2 flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
      {/* Left: Back to Hub, Project Name, Save & Export */}
      <div className="flex items-center gap-1 min-w-0 shrink-0">
        <button
          type="button"
          onClick={handleBackToHub}
          title={t(lang, 'Back to Home / Projects', 'Tilbake til prosjekter')}
          className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-200 border border-slate-700/80 text-xs font-medium transition shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t(lang, 'Projects', 'Prosjekter')}</span>
        </button>

        <div className="flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950/70 border border-slate-800 max-w-[170px] shrink-0">
          {editingName ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                renameActiveProject(draftName)
                setEditingName(false)
              }}
            >
              <input
                autoFocus
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => {
                  renameActiveProject(draftName)
                  setEditingName(false)
                }}
                className="w-28 bg-slate-900 border border-sky-500 rounded px-1 py-0.5 text-xs text-slate-100 focus:outline-none"
              />
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(activeProjectName)
                setEditingName(true)
              }}
              title="Click to rename project"
              className="text-xs font-semibold text-slate-200 hover:text-sky-300 truncate transition"
            >
              {activeProjectName}
            </button>
          )}
          {hasUnsavedChanges && (
            <span title="Unsaved changes" className="text-amber-400 font-bold text-sm leading-none">
              •
            </span>
          )}
        </div>

        <button
          onClick={handleSaveQuick}
          title={t(lang, 'Save project (Ctrl+S)', 'Lagre prosjekt (Ctrl+S)')}
          className="flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-200 hover:text-white bg-slate-800/60 hover:bg-slate-700 border border-slate-700/60 transition shrink-0"
        >
          <Save className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden md:inline">{statusMsg ?? t(lang, 'Save', 'Lagre')}</span>
        </button>

        <button
          onClick={handleSaveProjectFile}
          title={t(lang, 'Save to file (.prig.json)', 'Lagre til fil (.prig.json)')}
          className="flex items-center gap-1 px-1.5 py-1 rounded text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition shrink-0"
        >
          <FileDown className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">.prig.json</span>
        </button>

        <button
          onClick={handleOpenProject}
          title={t(lang, 'Open project (.prig.json) or import 3D model (.fbx, .glb, .gltf)', 'Åpne prosjekt (.prig.json) eller importer 3D-modell (.fbx, .glb, .gltf)')}
          className="flex items-center gap-1 px-1.5 py-1 rounded text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition shrink-0"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span className="hidden lg:inline">{t(lang, 'Open', 'Åpne')}</span>
        </button>

        <button
          onClick={() => setExportModalOpen(true, 'glb')}
          title={t(lang, 'Export game-ready .GLB', 'Eksporter spillklar .GLB')}
          className="flex items-center gap-1 px-2 py-1 ml-0.5 rounded text-[11px] font-medium bg-sky-600 hover:bg-sky-500 text-white shadow-sm transition shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>GLB</span>
        </button>

        <button
          onClick={() => setExportModalOpen(true, 'fbx')}
          title={t(lang, 'Export ASCII .FBX 7.4 (Blender / Unity)', 'Eksporter ASCII .FBX 7.4 (Blender / Unity)')}
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>FBX</span>
        </button>

        <button
          onClick={() => setExportModalOpen(true, 'obj')}
          title="Export .OBJ (Quads for Blender)"
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-emerald-700 hover:bg-emerald-600 text-white shadow-sm transition shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>OBJ</span>
        </button>
      </div>

      {/* Center: Transform, Undo/Redo, CSG */}
      <div className="flex items-center gap-1 shrink-0">
        <div className="flex items-center bg-slate-950/70 p-0.5 rounded border border-slate-800">
          <button
            onClick={() => setTransformMode('translate')}
            title={t(lang, 'Move (W)', 'Flytt (W)')}
            className={`p-1.5 rounded text-xs transition ${
              transformMode === 'translate'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setTransformMode('rotate')}
            title={t(lang, 'Rotate (E)', 'Roter (E)')}
            className={`p-1.5 rounded text-xs transition ${
              transformMode === 'rotate'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setTransformMode('scale')}
            title={t(lang, 'Scale (R)', 'Skaler (R)')}
            className={`p-1.5 rounded text-xs transition ${
              transformMode === 'scale'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-5 w-px bg-slate-800 mx-0.5" />

        <button
          onClick={duplicateSelected}
          disabled={selectedIds.length === 0}
          title={t(lang, 'Duplicate selected part (Shift+D)', 'Dupliser valgt del (Shift+D)')}
          className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={deleteSelected}
          disabled={selectedIds.length === 0}
          title={t(lang, 'Delete selected part (Delete)', 'Slett valgt del (Delete)')}
          className="p-1.5 rounded text-slate-300 hover:text-rose-400 hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>

        <div className="h-5 w-px bg-slate-800 mx-0.5" />

        <button
          onClick={undo}
          disabled={past.length === 0}
          title={t(lang, 'Undo (Ctrl+Z)', 'Angre (Ctrl+Z)')}
          className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={redo}
          disabled={future.length === 0}
          title={t(lang, 'Redo (Ctrl+Y)', 'Gjenta (Ctrl+Y)')}
          className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-35 disabled:pointer-events-none transition"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="h-5 w-px bg-slate-800 mx-0.5" />

        {/* CSG Boolean */}
        <div
          className="flex items-center bg-slate-950/70 p-0.5 rounded border border-slate-800"
          title={canCSG ? 'CSG Boolean tools' : 'Select 2 parts (Ctrl+Click) for CSG'}
        >
          <button
            onClick={() => handleCSG('union')}
            disabled={!canCSG}
            title="Union"
            className="flex items-center gap-1 px-1.5 py-1 rounded text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition"
          >
            <Combine className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Union</span>
          </button>
          <button
            onClick={() => handleCSG('subtract')}
            disabled={!canCSG}
            title="Subtract"
            className="flex items-center gap-1 px-1.5 py-1 rounded text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Subtract</span>
          </button>
          <button
            onClick={() => handleCSG('intersect')}
            disabled={!canCSG}
            title="Intersect"
            className="flex items-center gap-1 px-1.5 py-1 rounded text-[11px] text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition"
          >
            <SquareSplitHorizontal className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Intersect</span>
          </button>
        </div>
      </div>

      {/* Right: View Helpers & Settings */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={toggleGrid}
          title={t(lang, 'Grid (1 square = 1 meter)', 'Rutenett (1 rute = 1 meter)')}
          className={`p-1.5 rounded text-xs transition ${
            showGrid
              ? 'bg-slate-800 text-sky-400 border border-slate-700'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <Grid3X3 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={toggleHumanScale}
          title={t(lang, 'Human silhouette (1.80m scale reference)', 'Menneskesilhuett (1,80 m målestokk)')}
          className={`p-1.5 rounded text-xs transition ${
            showHumanScale
              ? 'bg-slate-800 text-sky-400 border border-slate-700'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <User className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={toggleWireframe}
          title={t(lang, 'Wireframe mode', 'Trådnett-modus (Wireframe)')}
          className={`p-1.5 rounded text-xs transition ${
            wireframe
              ? 'bg-slate-800 text-sky-400 border border-slate-700'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <BoxSelect className="w-3.5 h-3.5" />
        </button>

        <div className="h-5 w-px bg-slate-800 mx-0.5" />

        <LanguageToggle />
        <button
          onClick={() => setSettingsModalOpen(true)}
          title={t(lang, 'Settings (models, engine, and MCP server)', 'Innstillinger (modeller, motor og MCP-server)')}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 border border-slate-700 transition"
        >
          <Settings className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t(lang, 'Settings', 'Innstillinger')}</span>
        </button>
      </div>
    </header>
  )
}
