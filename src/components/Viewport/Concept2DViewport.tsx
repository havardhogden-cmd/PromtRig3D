import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, Eraser, ImagePlus, Loader2, Trash2, Upload, X } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { getConceptImageKey } from '../../utils/projectManager'
import { removeBackgroundLocally } from '../../utils/imageConceptClient'
import {
  buildBiRefNetWorkflow,
  downloadComfyOutput,
  pollComfyJob,
  prepareVRAMForLocalJob,
  queueComfyWorkflow,
  uploadImageToComfyUI
} from '../../utils/comfyUIClient'
import { refreshAvailableModelsAndEngines } from '../../utils/modelDiscovery'
import { t } from '../../utils/i18n'

export const Concept2DViewport: React.FC = () => {
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const setReferenceImage = useEditorStore((s) => s.setReferenceImage)
  const pushConcept2DImage = useEditorStore((s) => s.pushConcept2DImage)
  const removeConcept2DImage = useEditorStore((s) => s.removeConcept2DImage)
  const pruneOtherConcept2DImages = useEditorStore((s) => s.pruneOtherConcept2DImages)
  const concept2DHistory = useEditorStore((s) => s.concept2DHistory)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)
  const settingsModalOpen = useEditorStore((s) => s.settingsModalOpen)
  const activeLocalGpuJob = useEditorStore((s) => s.activeLocalGpuJob)
  const setActiveLocalGpuJob = useEditorStore((s) => s.setActiveLocalGpuJob)
  const showToast = useEditorStore((s) => s.showToast)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [isRemovingBg, setIsRemovingBg] = useState(false)
  const [hasBiRefNet, setHasBiRefNet] = useState(false)
  const [engineRunning, setEngineRunning] = useState(false)

  useEffect(() => {
    if (settingsModalOpen) return
    const api = window.promptrig3d
    if (!api?.getLocal3DEngineStatus) return
    void api
      .getLocal3DEngineStatus(settings.comfyuiUrl)
      .then((s) => {
        setHasBiRefNet(s.installedPacks.some((p) => p.id === 'img2d-birefnet'))
        setEngineRunning(s.running)
      })
      .catch(() => {})
  }, [settings.comfyuiUrl, settingsModalOpen])

  const saveConceptAsset = async (dataUrl: string, filename: string) => {
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.saveProjectAsset) return
    try {
      const res = await fetch(dataUrl)
      const buf = await res.arrayBuffer()
      await api.saveProjectAsset(activeProjectFolder, 'concepts', filename, buf)
    } catch {
      // Non-fatal
    }
  }

  const deleteConceptFilesFromDisk = async (filenames: string[]) => {
    const api = window.promptrig3d
    if (!activeProjectFolder || !api?.deleteProjectAsset || filenames.length === 0) return
    for (const file of filenames) {
      await api.deleteProjectAsset(activeProjectFolder, 'concepts', file).catch(() => {})
    }
  }

  const handleDeleteVersion = (img: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const files = removeConcept2DImage(img)
    void deleteConceptFilesFromDisk(files)
    saveCurrentProject()
    showToast(t(lang, 'Removed 2D image version.', 'Fjernet 2D-bildeversjon.'), 'info')
  }

  const handleKeepOnlyActive = () => {
    const files = pruneOtherConcept2DImages()
    void deleteConceptFilesFromDisk(files)
    saveCurrentProject()
    showToast(t(lang, 'Removed other 2D versions.', 'Fjernet øvrige 2D-versjoner.'), 'info')
  }

  const handleFile = (file: File) => {
    if (!file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result
        const safeExt = file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'png'
        const savedName = `imported_${Date.now()}.${safeExt}`
        pushConcept2DImage(dataUrl, [savedName])
        void saveConceptAsset(dataUrl, savedName)
        saveCurrentProject()
      }
    }
    reader.readAsDataURL(file)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) {
          e.preventDefault()
          handleFile(file)
          return
        }
      }
    }
  }

  const runBiRefNetCutout = async (sourceDataUrl: string): Promise<string> => {
    const uploaded = await uploadImageToComfyUI(
      settings.comfyuiUrl,
      sourceDataUrl,
      `biref_vp_${Date.now()}.png`
    )
    const wf = buildBiRefNetWorkflow(uploaded.filename)
    const cid = `promptrig-biref-vp-${Date.now()}`
    const pid = await queueComfyWorkflow(settings.comfyuiUrl, wf, cid)
    const outputs = await pollComfyJob(settings.comfyuiUrl, pid, undefined, undefined, cid)
    const out = outputs.find((o) => /\.(png|webp)$/i.test(o.filename)) ?? outputs[0]
    if (!out) throw new Error('BiRefNet returned no cutout image.')
    const { blob } = await downloadComfyOutput(settings.comfyuiUrl, out)
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () =>
        typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('Could not read BiRefNet output.'))
      reader.onerror = () => reject(new Error('Failed to decode BiRefNet output.'))
      reader.readAsDataURL(blob)
    })
  }

  const handleRemoveBg = async () => {
    if (!referenceImage || isRemovingBg) return
    if (hasBiRefNet && activeLocalGpuJob) {
      showToast(
        t(
          lang,
          `GPU is busy with "${activeLocalGpuJob.label}".`,
          `GPU er opptatt med "${activeLocalGpuJob.label}".`
        ),
        'error'
      )
      return
    }
    setIsRemovingBg(true)
    let lockedGpu = false
    try {
      let cutout: string
      if (hasBiRefNet) {
        const api = window.promptrig3d
        if (api?.startLocal3DEngine && !engineRunning) {
          const startRes = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
          if (!startRes.success) {
            throw new Error(startRes.error || t(lang, 'Could not start ComfyUI.', 'Kunne ikke starte ComfyUI.'))
          }
          setEngineRunning(true)
          void refreshAvailableModelsAndEngines()
        }
        await prepareVRAMForLocalJob({
          jobType: 'comfy-2d',
          comfyuiUrl: settings.comfyuiUrl
        })
        setActiveLocalGpuJob({
          source: 'comfy-2d',
          label: 'BiRefNet Cutout',
          startedAt: Date.now()
        })
        lockedGpu = true
        cutout = await runBiRefNetCutout(referenceImage)
      } else {
        cutout = await removeBackgroundLocally(referenceImage, 38)
      }
      const cutoutName = `concept_${Date.now()}_cutout.png`
      pushConcept2DImage(cutout, [cutoutName])
      void saveConceptAsset(cutout, cutoutName)
      saveCurrentProject()
    } catch (err) {
      try {
        const fallback = await removeBackgroundLocally(referenceImage, 38)
        const cutoutName = `concept_${Date.now()}_cutout.png`
        pushConcept2DImage(fallback, [cutoutName])
        void saveConceptAsset(fallback, cutoutName)
        saveCurrentProject()
        showToast(
          t(
            lang,
            `BiRefNet unavailable — used basic cutout instead (${err instanceof Error ? err.message : String(err)})`,
            `BiRefNet utilgjengelig — brukte enkel utklipp i stedet (${err instanceof Error ? err.message : String(err)})`
          ),
          'info'
        )
      } catch (fallbackErr) {
        showToast(
          `${t(lang, 'Background removal failed:', 'Bakgrunnsfjerning feilet:')} ${
            fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
          }`,
          'error'
        )
      }
    } finally {
      if (lockedGpu) {
        setActiveLocalGpuJob(null)
      }
      setIsRemovingBg(false)
    }
  }

  return (
    <main
      className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-950 relative overflow-hidden"
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      onPaste={handlePaste}
      tabIndex={0}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleFile(f)
          e.target.value = ''
        }}
      />

      {/* Subtle top overlay toolbar inside 2D viewport */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto px-2.5 py-1 rounded-md bg-slate-900/90 border border-slate-700/80 text-[11px] text-slate-300 backdrop-blur flex items-center gap-2">
          <ImagePlus className="w-3.5 h-3.5 text-sky-400" />
          <span className="font-medium text-slate-100">
            {t(lang, '2D Concept Viewport', '2D Konseptvisning')}
          </span>
          <span className="text-slate-500 hidden sm:inline">
            · {t(lang, 'Drag & drop image or Ctrl+V', 'Dra og slipp bilde eller Ctrl+V')}
          </span>
        </div>

        {referenceImage && (
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              disabled={isRemovingBg}
              onClick={() => void handleRemoveBg()}
              className="px-2.5 py-1 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium flex items-center gap-1.5 backdrop-blur transition disabled:opacity-50"
              title={hasBiRefNet ? 'BiRefNet AI Cutout' : 'Basic Flood-Fill Cutout'}
            >
              {isRemovingBg ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              ) : (
                <Eraser className="w-3.5 h-3.5 text-emerald-400" />
              )}
              {hasBiRefNet
                ? t(lang, 'BiRefNet Cutout', 'BiRefNet-utklipp')
                : t(lang, 'Remove BG', 'Fjern bakgrunn')}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium flex items-center gap-1.5 backdrop-blur transition"
            >
              <Upload className="w-3.5 h-3.5" />
              {t(lang, 'Import', 'Importer')}
            </button>
            <button
              type="button"
              onClick={() => setReferenceImage(null)}
              className="px-2.5 py-1 rounded-md bg-slate-900/90 hover:bg-rose-950/90 border border-slate-700 hover:border-rose-700/70 text-slate-300 hover:text-rose-200 text-[11px] font-medium flex items-center gap-1.5 backdrop-blur transition"
              title={t(lang, 'Clear image and start fresh', 'Fjern bilde og start på nytt')}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t(lang, 'Clear', 'Tøm')}
            </button>
            <button
              type="button"
              onClick={() => setPipelineStage('mesh_3d')}
              className="px-3 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold flex items-center gap-1.5 shadow transition"
            >
              {t(lang, 'Next: 3D Mesh', 'Neste: 3D-modell')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main full-viewport 2D canvas area */}
      <div className="flex-1 flex items-center justify-center p-8 min-h-0">
        {referenceImage ? (
          <div className="relative max-w-full max-h-full rounded-xl overflow-hidden border border-slate-800 shadow-2xl bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] bg-[length:24px_24px] flex items-center justify-center">
            <img
              src={referenceImage}
              alt="2D Concept"
              className="max-w-[calc(100vw-430px)] max-h-[calc(100vh-210px)] w-auto h-auto object-contain select-none"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full max-w-lg aspect-square max-h-[65vh] rounded-2xl border-2 border-dashed border-slate-700 hover:border-sky-500/70 bg-slate-900/40 hover:bg-slate-900/60 transition flex flex-col items-center justify-center gap-3 p-6 text-center cursor-pointer"
          >
            <div className="w-14 h-14 rounded-2xl bg-sky-600/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <ImagePlus className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-200">
                {t(lang, 'No 2D concept image yet', 'Ingen 2D-konseptbilde ennå')}
              </p>
              <p className="text-xs text-slate-400 max-w-xs">
                {t(
                  lang,
                  'Drag & drop an image here, click to import, press Ctrl+V, or use optional Z-Image-Turbo on the left.',
                  'Dra og slipp et bilde hit, klikk for å importere, trykk Ctrl+V, eller bruk valgfrie Z-Image-Turbo til venstre.'
                )}
              </p>
            </div>
          </button>
        )}
      </div>

      {/* Bottom version history strip */}
      {concept2DHistory.length > 0 && (
        <div className="shrink-0 border-t border-slate-800/80 bg-slate-900/70 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          <span className="text-[10px] font-medium text-slate-400 shrink-0 pr-1">
            {t(lang, `Versions (${concept2DHistory.length}):`, `Versjoner (${concept2DHistory.length}):`)}
          </span>
          {concept2DHistory.map((img, i) => (
            <div
              key={`${getConceptImageKey(img)}_${i}`}
              className="relative group shrink-0 pt-1 pr-1"
            >
              <button
                type="button"
                onClick={() => setReferenceImage(img)}
                className={`h-12 w-12 block rounded-md overflow-hidden border transition bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] bg-[length:10px_10px] ${
                  referenceImage === img
                    ? 'border-sky-500 ring-2 ring-sky-500/40'
                    : 'border-slate-700 hover:border-slate-500'
                }`}
                title={`${t(lang, 'Version', 'Versjon')} ${i + 1}`}
              >
                <img src={img} alt={`Version ${i + 1}`} className="w-full h-full object-contain" />
              </button>
              <button
                type="button"
                onClick={(e) => handleDeleteVersion(img, e)}
                title={t(lang, 'Delete this image', 'Slett dette bildet')}
                aria-label={t(lang, 'Delete version', 'Slett versjon')}
                className="absolute top-0 right-0 w-4 h-4 rounded-full bg-slate-900/95 hover:bg-rose-600 border border-slate-600 hover:border-rose-400 text-slate-300 hover:text-white flex items-center justify-center shadow transition opacity-85 group-hover:opacity-100"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}
          {concept2DHistory.length > 1 && referenceImage && (
            <button
              type="button"
              onClick={handleKeepOnlyActive}
              className="ml-auto shrink-0 px-2 py-1 rounded-md bg-slate-800/80 hover:bg-rose-950/80 border border-slate-700 hover:border-rose-700/70 text-[10px] font-medium text-slate-300 hover:text-rose-200 transition flex items-center gap-1"
              title={t(lang, 'Keep only the selected image and delete the rest', 'Behold kun valgt bilde og slett resten')}
            >
              <Trash2 className="w-3 h-3" />
              {t(lang, 'Clear others', 'Fjern andre')}
            </button>
          )}
        </div>
      )}
    </main>
  )
}
