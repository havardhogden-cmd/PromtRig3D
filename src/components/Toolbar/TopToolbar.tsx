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
import { parseProjectFileJson } from '../../utils/projectManager'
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
  const openProjectObject = useEditorStore((s) => s.openProjectObject)
  const importGlbBufferToScene = useEditorStore((s) => s.importGlbBufferToScene)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen)
  const showToast = useEditorStore((s) => s.showToast)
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
        setStatusMsg(t(lang, 'Saved to file!', 'Lagret til fil!'))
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
      setStatusMsg(t(lang, 'Exported!', 'Eksportert!'))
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

  const import3DBufferWithProjectSave = async (buffer: ArrayBuffer, rawFileName: string) => {
    const api = window.promptrig3d
    const safeName = rawFileName.replace(/[^a-zA-Z0-9._-]+/g, '_')
    let sourceModelFile: string | undefined
    let pbrDonorBuffer: ArrayBuffer | undefined
    if (activeProjectFolder && api?.saveProjectAsset) {
      try {
        const saveRes = await api.saveProjectAsset(activeProjectFolder, 'models', safeName, buffer)
        if (saveRes.success) sourceModelFile = `models/${safeName}`
      } catch {
        // Non-fatal
      }
      if (/\.fbx$/i.test(safeName) && api.listProjectAssets && api.readProjectAsset) {
        try {
          const assets = await api.listProjectAssets(activeProjectFolder)
          const donorName = assets.models.find(
            (f) => /\.glb$/i.test(f) && !/^(lod_|rigged_|anim_|direct3dv3_)/i.test(f)
          )
          if (donorName) {
            const donorRes = await api.readProjectAsset(activeProjectFolder, 'models', donorName)
            if (donorRes.success && donorRes.data) pbrDonorBuffer = donorRes.data
          }
        } catch {
          // Non-fatal
        }
      }
    }
    const res = await importGlbBufferToScene(buffer, safeName, {
      sourceModelFile,
      pbrDonorBuffer
    })
    if (!res.success) {
      throw new Error(res.error || t(lang, 'Could not import 3D model.', 'Kunne ikke importere 3D-modell.'))
    }
    saveCurrentProject()
    showToast(t(lang, `Imported ${rawFileName}`, `Importerte ${rawFileName}`), 'success')
  }

  const handleOpenProject = async () => {
    if (window.promptrig3d) {
      const res = await window.promptrig3d.openProject()
      if (res.canceled) return
      if (res.content) {
        const parsed = parseProjectFileJson(res.content)
        if (!parsed.project) {
          showToast(
            `${t(lang, 'Could not open project:', 'Kunne ikke åpne prosjekt:')} ${parsed.error}`,
            'error'
          )
          return
        }
        if (res.filePath) {
          const dir = res.filePath.replace(/[/\\][^/\\]+$/, '')
          if (dir) parsed.project.projectFolder = dir
        }
        openProjectObject(parsed.project)
      } else if (res.base64Data && res.filePath) {
        try {
          const binStr = atob(res.base64Data)
          const bytes = new Uint8Array(binStr.length)
          for (let i = 0; i < binStr.length; i++) {
            bytes[i] = binStr.charCodeAt(i)
          }
          const fileName = res.filePath.split(/[\\/]/).pop() ?? 'model.glb'
          await import3DBufferWithProjectSave(bytes.buffer as ArrayBuffer, fileName)
        } catch (err) {
          showToast(
            `${t(lang, 'Could not import 3D model:', 'Kunne ikke importere 3D-modell:')} ${
              err instanceof Error ? err.message : String(err)
            }`,
            'error'
          )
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
          const parsed = parseProjectFileJson(text)
          if (!parsed.project) {
            showToast(parsed.error || t(lang, 'Invalid project file.', 'Ugyldig prosjektfil.'), 'error')
            return
          }
          openProjectObject(parsed.project)
        } else {
          try {
            const buf = await file.arrayBuffer()
            await import3DBufferWithProjectSave(buf, file.name)
          } catch (err) {
            showToast(
              `${t(lang, 'Could not import 3D model:', 'Kunne ikke importere 3D-modell:')} ${
                err instanceof Error ? err.message : String(err)
              }`,
              'error'
            )
          }
        }
      }
      input.click()
    }
  }

  const handleCSG = (op: 'union' | 'subtract' | 'intersect') => {
    const res = performCSG(op)
    if (!res.success && res.error) {
      showToast(`${t(lang, 'CSG error:', 'CSG-feil:')} ${res.error}`, 'error')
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
              title={t(lang, 'Click to rename project', 'Klikk for å gi prosjektet nytt navn')}
              className="text-xs font-semibold text-slate-200 hover:text-sky-300 truncate transition"
            >
              {activeProjectName}
            </button>
          )}
          {hasUnsavedChanges && (
            <span title={t(lang, 'Unsaved changes', 'Ulagrede endringer')} className="text-amber-400 font-bold text-sm leading-none">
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
          title={t(lang, 'Export game-ready .GLB with full PBR (Recommended for Blender / Unity / Godot / Unreal)', 'Eksporter spillklar .GLB med full PBR (Anbefalt for Blender / Unity / Godot / Unreal)')}
          className="flex items-center gap-1 px-2 py-1 ml-0.5 rounded text-[11px] font-medium bg-sky-600 hover:bg-sky-500 text-white shadow-sm transition shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>GLB</span>
        </button>

        <button
          onClick={() => setExportModalOpen(true, 'fbx')}
          title={t(lang, 'Export legacy ASCII .FBX 7.4 (geometry only, no textures)', 'Eksporter eldre ASCII .FBX 7.4 (kun geometri, uten teksturer)')}
          className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>FBX</span>
        </button>

        <button
          onClick={() => setExportModalOpen(true, 'obj')}
          title={t(lang, 'Export .OBJ (geometry + UVs, no textures)', 'Eksporter .OBJ (geometri + UV, uten teksturer)')}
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
          title={
            canCSG
              ? t(lang, 'CSG Boolean tools', 'CSG Boolean-verktøy')
              : t(lang, 'Select 2 parts (Ctrl+Click) for CSG', 'Velg 2 deler (Ctrl+klikk) for CSG')
          }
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
