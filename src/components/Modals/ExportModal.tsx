import React, { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { exportSceneToArrayBuffer } from '../../utils/exportUtils'
import { t } from '../../utils/i18n'

export const ExportModal: React.FC = () => {
  const open = useEditorStore((s) => s.exportModalOpen)
  const defaultFormat = useEditorStore((s) => s.exportDefaultFormat)
  const setOpen = useEditorStore((s) => s.setExportModalOpen)
  const nodes = useEditorStore((s) => s.nodes)
  const rootIds = useEditorStore((s) => s.rootIds)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const showToast = useEditorStore((s) => s.showToast)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const lang = useEditorStore((s) => s.settings.language)

  const [format, setFormat] = useState<'glb' | 'fbx' | 'obj'>(defaultFormat)
  const [pivotBottomCenter, setPivotBottomCenter] = useState(true)
  const [selectedOnly, setSelectedOnly] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setFormat(defaultFormat)
    }
  }, [open, defaultFormat])

  if (!open) return null

  const defaultName =
    selectedOnly && selectedIds[0] && nodes[selectedIds[0]]
      ? nodes[selectedIds[0]].name
      : rootIds[0] && nodes[rootIds[0]]
      ? nodes[rootIds[0]].name
      : 'promptrig3d_model'

  const handleExport = async () => {
    setExporting(true)
    setError(null)
    try {
      const buffer = await exportSceneToArrayBuffer(nodes, rootIds, selectedIds, {
        format,
        pivotBottomCenter,
        selectedOnly
      })

      if (window.promptrig3d) {
        const defaultDir = activeProjectFolder ? `${activeProjectFolder}\\exports` : undefined
        const res = await window.promptrig3d.exportBinaryFile(buffer, defaultName, format, defaultDir)
        if (res.error) {
          setError(res.error)
        } else if (!res.canceled) {
          showToast(
            t(lang, `Exported model to: ${res.filePath}`, `Eksporterte modell til: ${res.filePath}`),
            'success'
          )
          setOpen(false)
        }
      } else {
        const blob = new Blob([buffer], {
          type: format === 'glb' ? 'model/gltf-binary' : 'text/plain'
        })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${defaultName}.${format}`
        a.click()
        URL.revokeObjectURL(url)
        setOpen(false)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">
            {t(lang, 'Export 3D Model', 'Eksporter 3D-modell')}
          </h2>
          <button
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <div className="space-y-1.5">
            <label className="block font-medium text-slate-300">
              {t(lang, 'Export Format', 'Eksportformat')}
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                onClick={() => setFormat('glb')}
                className={`py-2 px-2.5 rounded border text-left transition relative ${
                  format === 'glb'
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold">.GLB</span>
                  <span className="text-[8px] font-semibold px-1 py-0.5 rounded bg-emerald-600/30 border border-emerald-500/50 text-emerald-300">
                    {t(lang, 'Best', 'Anbefalt')}
                  </span>
                </div>
                <div className="text-[9px] text-slate-400 mt-0.5">
                  Blender / Unity / Godot · PBR
                </div>
              </button>
              <button
                onClick={() => setFormat('fbx')}
                className={`py-2 px-2.5 rounded border text-left transition ${
                  format === 'fbx'
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="font-semibold">.FBX</div>
                <div className="text-[9px] text-slate-400 mt-0.5">
                  {t(lang, 'ASCII (Geometry only)', 'ASCII (Kun geometri)')}
                </div>
              </button>
              <button
                onClick={() => setFormat('obj')}
                className={`py-2 px-2.5 rounded border text-left transition ${
                  format === 'obj'
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="font-semibold">.OBJ</div>
                <div className="text-[9px] text-slate-400 mt-0.5">
                  {t(lang, 'Geometry + UVs', 'Geometri + UV')}
                </div>
              </button>
            </div>
            {format === 'fbx' && (
              <div className="p-2 rounded bg-amber-950/40 border border-amber-700/60 text-amber-200 text-[10px] leading-relaxed">
                {t(
                  lang,
                  'Note: ASCII FBX 7.4 does not embed PBR textures and is not supported by Blender’s built-in FBX importer. Use .GLB for Blender, Unreal, Godot, and full PBR textures.',
                  'Merk: ASCII FBX 7.4 inkluderer ikke PBR-teksturer og støttes ikke av Blenders innebygde FBX-importør. Bruk .GLB for Blender, Unreal, Godot og fulle PBR-teksturer.'
                )}
              </div>
            )}
            {format === 'obj' && (
              <div className="p-2 rounded bg-slate-950/70 border border-slate-700/70 text-slate-300 text-[10px] leading-relaxed">
                {t(
                  lang,
                  'Exports geometry and UV coordinates (merges coplanar triangle pairs into quads). PBR texture images are not included — use .GLB for full materials.',
                  'Eksporterer geometri og UV-koordinater (slår sammen koplanare triangelpar til quads). PBR-teksturbilder følger ikke med — bruk .GLB for fulle materialer.'
                )}
              </div>
            )}
          </div>

          <div className="space-y-2.5 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={pivotBottomCenter}
                onChange={(e) => setPivotBottomCenter(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 bg-slate-900 text-sky-500"
              />
              <div>
                <div className="text-slate-200 font-medium">
                  {t(lang, 'Set pivot point to bottom-center (0, 0, 0)', 'Sett pivot-punkt nederst i midten (0, 0, 0)')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t(
                    lang,
                    'Places the bottom of the model exactly at the origin before export (ideal for game engines).',
                    'Plasserer bunnen av modellen nøyaktig i origo før eksport (ideelt for spillmotorer).'
                  )}
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedOnly}
                disabled={selectedIds.length === 0}
                onChange={(e) => setSelectedOnly(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-sky-500 disabled:opacity-40"
              />
              <span className={selectedIds.length === 0 ? 'text-slate-500' : 'text-slate-200'}>
                {t(
                  lang,
                  `Export selected object only (${selectedIds.length} selected)`,
                  `Eksporter kun valgt objekt (${selectedIds.length} valgt)`
                )}
              </span>
            </label>
          </div>

          {error && (
            <div className="p-2 rounded bg-rose-950/60 border border-rose-800 text-rose-300 text-[11px]">
              {error}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/60 flex justify-end gap-2">
          <button
            onClick={() => setOpen(false)}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
          >
            {t(lang, 'Cancel', 'Avbryt')}
          </button>
          <button
            onClick={handleExport}
            disabled={exporting || rootIds.length === 0}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-medium text-white transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {exporting
                ? t(lang, 'Exporting...', 'Eksporterer...')
                : t(lang, `Export .${format.toUpperCase()}`, `Eksporter .${format.toUpperCase()}`)}
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}
