import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, Eraser, ImagePlus, Loader2, Trash2, Upload } from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { removeBackgroundLocally } from '../../utils/imageConceptClient'
import {
  buildBiRefNetWorkflow,
  downloadComfyOutput,
  pollComfyJob,
  queueComfyWorkflow,
  uploadImageToComfyUI
} from '../../utils/comfyUIClient'
import { t } from '../../utils/i18n'

export const Concept2DViewport: React.FC = () => {
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const setReferenceImage = useEditorStore((s) => s.setReferenceImage)
  const pushConcept2DImage = useEditorStore((s) => s.pushConcept2DImage)
  const concept2DHistory = useEditorStore((s) => s.concept2DHistory)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [isRemovingBg, setIsRemovingBg] = useState(false)
  const [hasBiRefNet, setHasBiRefNet] = useState(false)

  useEffect(() => {
    const api = window.promptrig3d
    if (!api?.getLocal3DEngineStatus) return
    void api
      .getLocal3DEngineStatus(settings.comfyuiUrl)
      .then((s) => {
        setHasBiRefNet(s.installedPacks.some((p) => p.id === 'img2d-birefnet'))
      })
      .catch(() => {})
  }, [settings.comfyuiUrl])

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

  const handleFile = (file: File) => {
    if (!file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result
        pushConcept2DImage(dataUrl)
        const safeExt = file.name.split('.').pop()?.replace(/[^a-z0-9]/gi, '') || 'png'
        void saveConceptAsset(dataUrl, `imported_${Date.now()}.${safeExt}`)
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
    setIsRemovingBg(true)
    try {
      const cutout = hasBiRefNet
        ? await runBiRefNetCutout(referenceImage)
        : await removeBackgroundLocally(referenceImage, 38)
      pushConcept2DImage(cutout)
      void saveConceptAsset(cutout, `concept_${Date.now()}_cutout.png`)
      saveCurrentProject()
    } catch {
      try {
        const fallback = await removeBackgroundLocally(referenceImage, 38)
        pushConcept2DImage(fallback)
        void saveConceptAsset(fallback, `concept_${Date.now()}_cutout.png`)
        saveCurrentProject()
      } catch {
        // Ignore
      }
    } finally {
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

      {/* Bottom version history strip when multiple versions exist */}
      {concept2DHistory.length > 1 && (
        <div className="shrink-0 border-t border-slate-800/80 bg-slate-900/70 px-4 py-2 flex items-center gap-2 overflow-x-auto">
          <span className="text-[10px] font-medium text-slate-400 shrink-0 pr-1">
            {t(lang, 'Versions:', 'Versjoner:')}
          </span>
          {concept2DHistory.map((img, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setReferenceImage(img)}
              className={`h-12 w-12 shrink-0 rounded-md overflow-hidden border transition bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] bg-[length:10px_10px] ${
                referenceImage === img
                  ? 'border-sky-500 ring-2 ring-sky-500/40'
                  : 'border-slate-700 hover:border-slate-500'
              }`}
              title={`${t(lang, 'Version', 'Versjon')} ${i + 1}`}
            >
              <img src={img} alt={`Version ${i + 1}`} className="w-full h-full object-contain" />
            </button>
          ))}
        </div>
      )}
    </main>
  )
}
