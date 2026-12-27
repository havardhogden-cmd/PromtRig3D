import React, { useRef, useState } from 'react'
import {
  Box,
  Clock,
  Edit3,
  FolderOpen,
  Image,
  ImagePlus,
  Plus,
  Settings,
  Trash2
} from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { getStepBadgeLabel, parseProjectFileJson } from '../../utils/projectManager'
import { t } from '../../utils/i18n'
import { LanguageToggle } from '../Toolbar/LanguageToggle'

export const ProjectHub: React.FC = () => {
  const localEngineHealth = useEditorStore((s) => s.localEngineHealth)
  const recentProjects = useEditorStore((s) => s.recentProjects)
  const createNewProject = useEditorStore((s) => s.createNewProject)
  const openProjectById = useEditorStore((s) => s.openProjectById)
  const openProjectObject = useEditorStore((s) => s.openProjectObject)
  const importGlbBufferToScene = useEditorStore((s) => s.importGlbBufferToScene)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)
  const showToast = useEditorStore((s) => s.showToast)
  const deleteProjectFromHub = useEditorStore((s) => s.deleteProjectFromHub)
  const renameProjectInHub = useEditorStore((s) => s.renameProjectInHub)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const openSettingsForProvider = useEditorStore((s) => s.openSettingsForProvider)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language

  const [projectName, setProjectName] = useState('New 3D Project')
  const [hubError, setHubError] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')

  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const handleImportImageStart = (file: File) => {
    if (!file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const api = window.promptrig3d
        if (!api?.chooseProjectFolder) {
          setHubError(
            t(
              lang,
              'Run inside the desktop app to choose a project folder.',
              'Kjør i skrivebordsappen for å velge en prosjektmappe.'
            )
          )
          return
        }
        const chosen = await api.chooseProjectFolder(projectName || 'New_3D_Project')
        if (chosen.canceled || !chosen.folderPath) return
        // Copy imported image into the project folder's concepts/ directory
        if (api.saveProjectAsset) {
          try {
            const resp = await fetch(reader.result)
            const buf = await resp.arrayBuffer()
            const safeExt = file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'png'
            await api.saveProjectAsset(chosen.folderPath, 'concepts', `imported_${Date.now()}.${safeExt}`, buf)
          } catch {
            // Non-fatal
          }
        }
        setHubError(null)
        createNewProject({
          name: projectName,
          projectFolder: chosen.folderPath,
          startStage: 'concept_2d',
          initialImage: reader.result
        })
      }
    }
    reader.readAsDataURL(file)
  }

  const handleOpenProjectFile = async () => {
    setHubError(null)
    const api = window.promptrig3d
    if (api) {
      const res = await api.openProject()
      if (res.canceled) return
      if (res.content) {
        const parsed = parseProjectFileJson(res.content)
        if (!parsed.project) {
          setHubError(parsed.error || t(lang, 'Invalid project file.', 'Ugyldig prosjektfil.'))
          return
        }
        if (res.filePath) {
          const dir = res.filePath.replace(/[/\\][^/\\]+$/, '')
          if (dir) parsed.project.projectFolder = dir
        }
        openProjectObject(parsed.project)
        return
      }
      if (res.base64Data && res.filePath) {
        try {
          const fileName = res.filePath.split(/[\\/]/).pop() ?? 'model.glb'
          const baseName = fileName.replace(/\.[^/.]+$/, '') || 'Imported_Model'
          const chosen = await api.chooseProjectFolder(baseName)
          if (chosen.canceled || !chosen.folderPath) return
          const binStr = atob(res.base64Data)
          const bytes = new Uint8Array(binStr.length)
          for (let i = 0; i < binStr.length; i++) {
            bytes[i] = binStr.charCodeAt(i)
          }
          const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_')
          let sourceModelFile: string | undefined
          if (api.saveProjectAsset) {
            const saveRes = await api.saveProjectAsset(
              chosen.folderPath,
              'models',
              safeName,
              bytes.buffer as ArrayBuffer
            )
            if (saveRes.success) sourceModelFile = `models/${safeName}`
          }
          createNewProject({
            name: baseName,
            projectFolder: chosen.folderPath,
            startStage: 'mesh_3d'
          })
          const imported = await importGlbBufferToScene(bytes.buffer as ArrayBuffer, safeName, {
            replaceScene: true,
            sourceModelFile
          })
          if (!imported.success) {
            showToast(imported.error || t(lang, 'Could not import 3D model.', 'Kunne ikke importere 3D-modell.'), 'error')
          } else {
            saveCurrentProject()
          }
        } catch (err) {
          setHubError(err instanceof Error ? err.message : String(err))
        }
        return
      }
      return
    }
    fileInputRef.current?.click()
  }

  const engineBadges = [
    {
      label: 'ComfyUI',
      ok: localEngineHealth.comfyui === 'online',
      tab: 'local3d' as const
    }
  ]

  return (
    <div className="w-screen h-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleImportImageStart(f)
          e.target.value = ''
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".prig.json,.json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          const text = await f.text()
          const parsed = parseProjectFileJson(text)
          if (!parsed.project) {
            setHubError(parsed.error || t(lang, 'Invalid project file.', 'Ugyldig prosjektfil.'))
          } else {
            openProjectObject(parsed.project)
          }
          e.target.value = ''
        }}
      />

      {/* Top Bar */}
      <header className="h-12 bg-slate-900 border-b border-slate-800 px-4 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center text-white font-bold text-xs shadow">
            PR
          </div>
          <div>
            <div className="font-semibold text-sm text-slate-100 leading-tight">PromptRig3D</div>
            <div className="text-[10px] text-slate-400">AI 3D Asset Studio</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden md:flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-md px-2 py-1">
            {engineBadges.map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={() => openSettingsForProvider(b.tab)}
                title={t(lang, `Configure ${b.label}`, `Konfigurer ${b.label}`)}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-800 text-[10px] text-slate-300 transition"
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    b.ok ? 'bg-emerald-400' : 'bg-slate-600'
                  }`}
                />
                <span>{b.label}</span>
              </button>
            ))}
          </div>

          <LanguageToggle />

          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>{t(lang, 'Settings', 'Innstillinger')}</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6">
        <div className="max-w-5xl mx-auto space-y-8">
          {/* New Project Section */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="text-lg font-semibold text-slate-100">
                  {t(lang, 'New Project', 'Nytt prosjekt')}
                </h1>
                <p className="text-xs text-slate-400">
                  {t(
                    lang,
                    'Choose a project name and how to start your workflow.',
                    'Velg prosjektnavn og hvordan du vil starte.'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-slate-400 shrink-0">
                  {t(lang, 'Project name:', 'Prosjektnavn:')}
                </label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="New 3D Project"
                  className="w-56 bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            {hubError && (
              <div className="p-2.5 rounded bg-rose-950/60 border border-rose-800/60 text-rose-200 text-xs">
                {hubError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={async () => {
                  const api = window.promptrig3d
                  if (!api?.chooseProjectFolder) {
                    setHubError(
                      t(
                        lang,
                        'Run inside the desktop app to choose a project folder.',
                        'Kjør i skrivebordsappen for å velge en prosjektmappe.'
                      )
                    )
                    return
                  }
                  const chosen = await api.chooseProjectFolder(projectName || 'New_3D_Project')
                  if (chosen.canceled || !chosen.folderPath) return
                  setHubError(null)
                  createNewProject({
                    name: projectName,
                    projectFolder: chosen.folderPath,
                    startStage: 'concept_2d'
                  })
                }}
                className="text-left p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-sky-500/70 hover:bg-slate-900/90 transition space-y-2 group"
              >
                <div className="w-9 h-9 rounded-lg bg-sky-600/20 border border-sky-500/40 flex items-center justify-center text-sky-400 group-hover:bg-sky-600/30">
                  <Image className="w-4 h-4" />
                </div>
                <div className="text-sm font-semibold text-slate-100">
                  {t(lang, 'Start with 2D Concept', 'Start med 2D-konsept')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t(
                    lang,
                    'Choose a project folder on disk and start at Step 1 (2D generation or import).',
                    'Velg prosjektmappe på disk og start på Steg 1 (2D-generering eller import).'
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const api = window.promptrig3d
                  if (!api?.chooseProjectFolder) {
                    setHubError(
                      t(
                        lang,
                        'Run inside the desktop app to choose a project folder.',
                        'Kjør i skrivebordsappen for å velge en prosjektmappe.'
                      )
                    )
                    return
                  }
                  const chosen = await api.chooseProjectFolder(projectName || 'New_3D_Project')
                  if (chosen.canceled || !chosen.folderPath) return
                  setHubError(null)
                  createNewProject({
                    name: projectName,
                    projectFolder: chosen.folderPath,
                    startStage: 'mesh_3d'
                  })
                }}
                className="text-left p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-indigo-500/70 hover:bg-slate-900/90 transition space-y-2 group"
              >
                <div className="w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 group-hover:bg-indigo-600/30">
                  <Box className="w-4 h-4" />
                </div>
                <div className="text-sm font-semibold text-slate-100">
                  {t(lang, 'Start at 3D Mesh', 'Start med 3D-modell')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t(
                    lang,
                    'Choose a project folder on disk and open Step 2 (Pixal3D / TRELLIS.2 PBR).',
                    'Velg prosjektmappe på disk og åpne Steg 2 (Pixal3D / TRELLIS.2 PBR).'
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="text-left p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/70 hover:bg-slate-900/90 transition space-y-2 group"
              >
                <div className="w-9 h-9 rounded-lg bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 group-hover:bg-emerald-600/30">
                  <ImagePlus className="w-4 h-4" />
                </div>
                <div className="text-sm font-semibold text-slate-100">
                  {t(lang, 'Import Reference Image', 'Importer referansebilde')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t(
                    lang,
                    'Choose an image from disk and start a new project on Step 1 with it loaded.',
                    'Velg et bilde fra disk og start et nytt prosjekt på Steg 1 med bildet klart.'
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleOpenProjectFile()}
                className="text-left p-4 rounded-xl bg-slate-900 border border-slate-800 hover:border-amber-500/70 hover:bg-slate-900/90 transition space-y-2 group"
              >
                <div className="w-9 h-9 rounded-lg bg-amber-600/20 border border-amber-500/40 flex items-center justify-center text-amber-400 group-hover:bg-amber-600/30">
                  <FolderOpen className="w-4 h-4" />
                </div>
                <div className="text-sm font-semibold text-slate-100">
                  {t(lang, 'Open Project File (.prig.json)', 'Åpne prosjektfil (.prig.json)')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t(
                    lang,
                    'Load a saved PromptRig3D project from disk.',
                    'Last inn et lagret PromptRig3D-prosjekt fra disk.'
                  )}
                </div>
              </button>
            </div>
          </section>

          {/* Recent Projects Section */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-400" />
                <span>{t(lang, `Recent Projects (${recentProjects.length})`, `Nylige prosjekter (${recentProjects.length})`)}</span>
              </h2>
            </div>

            {recentProjects.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 text-center space-y-2">
                <Plus className="w-6 h-6 text-slate-600 mx-auto" />
                <div className="text-xs text-slate-400">
                  {t(
                    lang,
                    'No saved projects yet. Choose one of the cards above to get started!',
                    'Ingen lagrede prosjekter ennå. Velg et av kortene over for å komme i gang!'
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {recentProjects.map((proj) => {
                  const isRenaming = renamingId === proj.id
                  const updatedStr = new Date(proj.updatedAt).toLocaleString('en-US', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                  return (
                    <div
                      key={proj.id}
                      className="rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-700 overflow-hidden flex flex-col transition"
                    >
                      <div
                        onClick={() => openProjectById(proj.id)}
                        className="h-32 bg-slate-950 flex items-center justify-center cursor-pointer relative overflow-hidden border-b border-slate-800"
                      >
                        {proj.thumbnail ? (
                          <img
                            src={proj.thumbnail}
                            alt={proj.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Box className="w-8 h-8 text-slate-700" />
                        )}
                        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-slate-900/90 border border-slate-700 text-[10px] font-medium text-sky-300">
                          {getStepBadgeLabel(proj.activeStep, lang)}
                        </span>
                      </div>

                      <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                        <div>
                          {isRenaming ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault()
                                renameProjectInHub(proj.id, renameValue)
                                setRenamingId(null)
                              }}
                              className="flex gap-1"
                            >
                              <input
                                autoFocus
                                type="text"
                                value={renameValue}
                                onChange={(e) => setRenameValue(e.target.value)}
                                onBlur={() => {
                                  if (renameValue.trim()) {
                                    renameProjectInHub(proj.id, renameValue)
                                  }
                                  setRenamingId(null)
                                }}
                                className="flex-1 bg-slate-950 border border-sky-500 rounded px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
                              />
                            </form>
                          ) : (
                            <div className="font-semibold text-xs text-slate-100 truncate">
                              {proj.name}
                            </div>
                          )}
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {t(lang, 'Last modified:', 'Sist endret:')} {updatedStr}
                          </div>
                          {proj.projectFolder && (
                            <div
                              className="text-[9px] text-slate-500 truncate mt-0.5 font-mono"
                              title={proj.projectFolder}
                            >
                              {proj.projectFolder}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => openProjectById(proj.id)}
                            className="flex-1 py-1 px-2 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium transition"
                          >
                            {t(lang, 'Open', 'Åpne')}
                          </button>
                          {proj.projectFolder && (
                            <button
                              type="button"
                              onClick={() => {
                                const api = window.promptrig3d
                                void api?.openProjectFolder(proj.projectFolder!)
                              }}
                              title={t(lang, 'Open project folder', 'Åpne prosjektmappe')}
                              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                            >
                              <FolderOpen className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(proj.id)
                              setRenameValue(proj.name)
                            }}
                            title={t(lang, 'Rename', 'Gi nytt navn')}
                            className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const warningMsg = proj.projectFolder
                                ? t(
                                    lang,
                                    `WARNING: Permanently delete project "${proj.name}" and its ENTIRE folder on disk?\n\n${proj.projectFolder}\n\nThis cannot be undone.`,
                                    `ADVARSEL: Slette prosjektet "${proj.name}" og HELE mappen permanent fra disken?\n\n${proj.projectFolder}\n\nDette kan ikke angres.`
                                  )
                                : t(
                                    lang,
                                    `WARNING: Permanently delete project "${proj.name}"? This cannot be undone.`,
                                    `ADVARSEL: Slette prosjektet "${proj.name}" permanent? Dette kan ikke angres.`
                                  )
                              if (window.confirm(warningMsg)) {
                                deleteProjectFromHub(proj.id)
                              }
                            }}
                            title={t(lang, 'Permanently delete project & folder', 'Slett prosjekt og mappe permanent')}
                            className="p-1.5 rounded bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 transition"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
