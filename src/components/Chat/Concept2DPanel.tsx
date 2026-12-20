import React, { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Eraser,
  Loader2,
  Send,
  Sparkles,
  Wand2
} from 'lucide-react'
import { useEditorStore } from '../../store/useEditorStore'
import { removeBackgroundLocally } from '../../utils/imageConceptClient'
import {
  buildBiRefNetWorkflow,
  buildZImageEditWorkflow,
  buildZImageWorkflow,
  downloadComfyOutput,
  freeComfyUIMemory,
  interruptComfyJob,
  pollComfyJob,
  queueComfyWorkflow,
  uploadImageToComfyUI
} from '../../utils/comfyUIClient'
import { refreshAvailableModelsAndEngines } from '../../utils/modelDiscovery'
import { StepGuideCard } from '../Toolbar/StepGuideCard'

interface ConceptChatMsg {
  id: string
  role: 'user' | 'assistant'
  text: string
  mode?: 'new' | 'edit'
}

const NEW_QUICK_PROMPTS = [
  'Medieval wooden treasure chest with iron bands, 3/4 view',
  'Stylized knight character in A-pose, full body, front view',
  'Stylized sci-fi armored helmet, front 3/4 view',
  'Compact friendly sci-fi scout robot in A-pose, full body'
]

const EDIT_QUICK_CHIPS = [
  'Make the cloak crimson red',
  'Golden trim on the armor',
  'Brighter stylized PBR lighting',
  'Remove floor shadow completely'
]

export const Concept2DPanel: React.FC = () => {
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const setReferenceImage = useEditorStore((s) => s.setReferenceImage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const settings = useEditorStore((s) => s.settings)
  const setSettingsModalOpen = useEditorStore((s) => s.setSettingsModalOpen)
  const activeLocalGpuJob = useEditorStore((s) => s.activeLocalGpuJob)
  const setActiveLocalGpuJob = useEditorStore((s) => s.setActiveLocalGpuJob)
  const setLastLocalComfyJobType = useEditorStore((s) => s.setLastLocalComfyJobType)
  const activeProjectFolder = useEditorStore((s) => s.activeProjectFolder)
  const saveCurrentProject = useEditorStore((s) => s.saveCurrentProject)

  const [messages, setMessages] = useState<ConceptChatMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Describe a 2D game asset to generate it locally with Z-Image-Turbo. Once an image is in the viewport, type edits here to refine the same image before sending it to 3D!'
    }
  ])
  const [prompt, setPrompt] = useState('')
  const [forceNew, setForceNew] = useState(false)
  const [editStrength, setEditStrength] = useState(0.68)
  const [seed, setSeed] = useState('')
  const [steps, setSteps] = useState(9)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isRemovingBg, setIsRemovingBg] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [errorText, setErrorText] = useState<string | null>(null)
  const [isPackInstalled, setIsPackInstalled] = useState<boolean | null>(null)
  const [isBiRefNetInstalled, setIsBiRefNetInstalled] = useState<boolean>(false)
  const [isEngineRunning, setIsEngineRunning] = useState(false)
  const [currentPromptId, setCurrentPromptId] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, statusText])

  const checkPackStatus = async () => {
    const api = window.promptrig3d ?? window.forge3d
    if (!api?.getLocal3DEngineStatus) return
    try {
      const status = await api.getLocal3DEngineStatus(settings.comfyuiUrl)
      setIsEngineRunning(status.running)
      setIsPackInstalled(status.installedPacks.some((p) => p.id === 'img2d-zimage'))
      setIsBiRefNetInstalled(status.installedPacks.some((p) => p.id === 'img2d-birefnet'))
    } catch {
      setIsPackInstalled(null)
    }
  }

  useEffect(() => {
    void checkPackStatus()
  }, [settings.comfyuiUrl])

  const saveImageToProjectFolder = async (dataUrl: string, filename: string) => {
    const api = window.promptrig3d ?? window.forge3d
    if (!activeProjectFolder || !api?.saveProjectAsset) return
    try {
      const res = await fetch(dataUrl)
      const buf = await res.arrayBuffer()
      await api.saveProjectAsset(activeProjectFolder, 'concepts', filename, buf)
    } catch {
      // Non-fatal
    }
  }

  const runBiRefNetCutout = async (sourceDataUrl: string, signal?: AbortSignal): Promise<string> => {
    const uploaded = await uploadImageToComfyUI(
      settings.comfyuiUrl,
      sourceDataUrl,
      `biref_in_${Date.now()}.png`,
      signal
    )
    const wf = buildBiRefNetWorkflow(uploaded.filename)
    const cid = `promptrig-biref-${Date.now()}`
    const pid = await queueComfyWorkflow(settings.comfyuiUrl, wf, cid, signal)
    const outputs = await pollComfyJob(
      settings.comfyuiUrl,
      pid,
      (p) => setStatusText(p.statusText || 'Running BiRefNet AI background removal...'),
      signal,
      cid
    )
    const out = outputs.find((o) => /\.(png|webp)$/i.test(o.filename)) ?? outputs[0]
    if (!out) throw new Error('BiRefNet returned no cutout image.')
    const { blob } = await downloadComfyOutput(settings.comfyuiUrl, out, signal)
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

  const isEditingMode = Boolean(referenceImage) && !forceNew

  const compositeOntoWhite = async (dataUrl: string): Promise<string> => {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to load image for editing.'))
      el.src = dataUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || 1024
    canvas.height = img.naturalHeight || 1024
    const ctx = canvas.getContext('2d')
    if (!ctx) return dataUrl
    ctx.fillStyle = '#9ca3af'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  }

  const handleSend = async (customText?: string) => {
    const cleanPrompt = (customText ?? prompt).trim()
    if (!cleanPrompt) {
      setErrorText(
        isEditingMode
          ? 'Describe the change you want to make to the current image.'
          : 'Describe the 3D object or character you want to create.'
      )
      return
    }
    if (activeLocalGpuJob) {
      setErrorText(`GPU is busy with "${activeLocalGpuJob.label}". Wait or cancel it first.`)
      return
    }

    const mode: 'new' | 'edit' = isEditingMode ? 'edit' : 'new'
    setMessages((prev) => [
      ...prev,
      { id: `u_${Date.now()}`, role: 'user', text: cleanPrompt, mode }
    ])
    if (!customText) setPrompt('')
    setErrorText(null)
    setIsGenerating(true)
    setStatusText(
      mode === 'edit' ? 'Editing current image with Z-Image-Turbo...' : 'Generating 2D concept...'
    )

    const abort = new AbortController()
    abortRef.current = abort

    try {
      const api = window.promptrig3d ?? window.forge3d
      if (api?.startLocal3DEngine && !isEngineRunning) {
        setStatusText('Starting local ComfyUI engine...')
        const startRes = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
        if (!startRes.success) {
          throw new Error(startRes.error || 'Could not start local ComfyUI engine.')
        }
        setIsEngineRunning(true)
        void refreshAvailableModelsAndEngines()
      }

      setActiveLocalGpuJob({
        source: 'comfy-2d',
        label: mode === 'edit' ? '2D Edit (Z-Image-Turbo)' : '2D Concept (Z-Image-Turbo)',
        startedAt: Date.now()
      })

      await freeComfyUIMemory(settings.comfyuiUrl)

      const parsedSeed = seed.trim() ? Number(seed.trim()) : undefined
      let workflow: Record<string, unknown>

      if (mode === 'edit' && referenceImage) {
        const flatWhite = await compositeOntoWhite(referenceImage)
        const uploaded = await uploadImageToComfyUI(
          settings.comfyuiUrl,
          flatWhite,
          `edit_src_${Date.now()}.png`,
          abort.signal
        )
        workflow = buildZImageEditWorkflow(uploaded.filename, cleanPrompt, {
          denoise: editStrength,
          steps,
          seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined
        })
      } else {
        workflow = buildZImageWorkflow(cleanPrompt, {
          seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined,
          steps
        })
      }

      const clientId = `promptrig-${Date.now()}`
      const promptId = await queueComfyWorkflow(settings.comfyuiUrl, workflow, clientId, abort.signal)
      setCurrentPromptId(promptId)

      const outputs = await pollComfyJob(
        settings.comfyuiUrl,
        promptId,
        (p) => {
          setStatusText(
            p.statusText ||
              (p.percent !== undefined ? `Working (${Math.round(p.percent)}%)...` : 'Working...')
          )
        },
        abort.signal,
        clientId
      )

      const imageOut = outputs.find((o) => /\.(png|jpg|jpeg|webp)$/i.test(o.filename)) ?? outputs[0]
      if (!imageOut) {
        throw new Error('ComfyUI finished, but returned no image output.')
      }

      const { blob } = await downloadComfyOutput(settings.comfyuiUrl, imageOut, abort.signal)
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('Could not read generated image.'))
        reader.onerror = () => reject(new Error('Failed to decode generated image.'))
        reader.readAsDataURL(blob)
      })

      const ts = Date.now()
      setReferenceImage(dataUrl)
      void saveImageToProjectFolder(dataUrl, `concept_${ts}_raw.png`)

      setStatusText(
        isBiRefNetInstalled
          ? 'Running BiRefNet AI background removal...'
          : 'Auto-removing outer background (safe mode)...'
      )

      let finalNote =
        mode === 'edit'
          ? 'Updated the image in the viewport! Keep chatting to refine it, or click Next: Generate 3D Mesh.'
          : 'New concept ready in the viewport! You can now chat to edit this same image, or move to Step 2.'

      try {
        const cutout = isBiRefNetInstalled
          ? await runBiRefNetCutout(dataUrl, abort.signal)
          : await removeBackgroundLocally(dataUrl, 38)
        setReferenceImage(cutout)
        void saveImageToProjectFolder(cutout, `concept_${ts}_cutout.png`)
        if (!isBiRefNetInstalled) {
          finalNote += ' (Tip: install BiRefNet in Settings for pro AI cutouts.)'
        }
      } catch {
        finalNote = 'Image saved. Click Remove BG if you want to cut out the background.'
      }

      saveCurrentProject()
      setLastLocalComfyJobType('comfy-2d')
      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: 'assistant', text: finalNote, mode }
      ])
      setStatusText('')
      if (forceNew) setForceNew(false)
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStatusText('Cancelled.')
      } else {
        setErrorText(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setIsGenerating(false)
      setCurrentPromptId(null)
      abortRef.current = null
      setActiveLocalGpuJob(null)
    }
  }

  const handleCancel = async () => {
    abortRef.current?.abort()
    if (currentPromptId) {
      await interruptComfyJob(settings.comfyuiUrl).catch(() => {})
    }
  }

  const handleRemoveBg = async () => {
    if (!referenceImage || isRemovingBg) return
    setIsRemovingBg(true)
    setErrorText(null)
    try {
      const cutout = isBiRefNetInstalled
        ? await runBiRefNetCutout(referenceImage)
        : await removeBackgroundLocally(referenceImage, 38)
      setReferenceImage(cutout)
      void saveImageToProjectFolder(cutout, `concept_${Date.now()}_cutout.png`)
      saveCurrentProject()
      setMessages((prev) => [
        ...prev,
        {
          id: `bg_${Date.now()}`,
          role: 'assistant',
          text: isBiRefNetInstalled
            ? 'Cleaned the background with BiRefNet AI!'
            : 'Ran basic background removal. Install BiRefNet AI (0.44 GB) in Settings for clean armor & shadow cutouts.'
        }
      ])
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err))
    } finally {
      setIsRemovingBg(false)
    }
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden p-3 gap-2.5">
      <div className="shrink-0">
        <StepGuideCard
          step={1}
          title="2D Concept Chat"
          description="Chat to generate or edit the image in the main viewport. Previous versions are saved in the bottom strip."
          statusLabel={referenceImage ? 'Image ready' : 'Start here'}
          ready={Boolean(referenceImage)}
          nextLabel="Next: Generate 3D Mesh"
          onNext={() => setPipelineStage('mesh_3d')}
        />
      </div>

      {/* Scrollable 2D AI chat log */}
      <div className="flex-1 min-h-0 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-lg px-2.5 py-2 text-[11px] leading-relaxed ${
              m.role === 'user'
                ? 'bg-sky-600/20 border border-sky-500/40 text-sky-100 ml-4'
                : 'bg-slate-900 border border-slate-800 text-slate-300 mr-2'
            }`}
          >
            {m.role === 'user' && m.mode && (
              <div className="text-[9px] font-semibold uppercase tracking-wide text-sky-300 mb-0.5">
                {m.mode === 'edit' ? 'Edit current image' : 'New image'}
              </div>
            )}
            {m.text}
          </div>
        ))}

        {isGenerating && (
          <div className="flex items-center gap-2 rounded-lg bg-sky-950/50 border border-sky-800/60 px-2.5 py-2 text-[10px] text-sky-200">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{statusText || 'Working on GPU...'}</span>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Quick actions & prompts */}
      <div className="shrink-0 space-y-2">
        {referenceImage && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isRemovingBg}
              onClick={() => void handleRemoveBg()}
              className="flex-1 py-1.5 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-medium flex items-center justify-center gap-1 disabled:opacity-50"
            >
              {isRemovingBg ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Eraser className="w-3 h-3 text-emerald-400" />
              )}
              {isBiRefNetInstalled ? 'BiRefNet Cutout' : 'Basic Cutout'}
            </button>
            <button
              type="button"
              onClick={() => setForceNew((v) => !v)}
              className={`px-2.5 py-1.5 rounded text-[10px] font-medium border transition flex items-center gap-1 ${
                forceNew
                  ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300'
              }`}
              title="Toggle between editing the current image and generating a brand new one"
            >
              {forceNew ? <Sparkles className="w-3 h-3" /> : <Wand2 className="w-3 h-3" />}
              {forceNew ? 'New Mode' : 'Edit Mode'}
            </button>
          </div>
        )}

        {!isBiRefNetInstalled && (
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="w-full py-1 px-2 rounded bg-amber-950/60 hover:bg-amber-900/60 border border-amber-700/60 text-amber-200 text-[10px] font-medium"
          >
            Install BiRefNet AI (0.44 GB) in Settings for clean cutouts
          </button>
        )}

        <div className="flex flex-wrap gap-1">
          {(isEditingMode ? EDIT_QUICK_CHIPS : NEW_QUICK_PROMPTS).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setPrompt(q)}
              className="text-[9px] px-1.5 py-0.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 transition truncate max-w-full"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Collapsible Advanced */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200"
          >
            {showAdvanced ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            Advanced
          </button>
          {showAdvanced && (
            <div className="mt-1.5 space-y-2 rounded bg-slate-950/80 border border-slate-800 p-2">
              {isEditingMode && (
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>Edit strength (denoise)</span>
                    <span className="font-mono">{editStrength.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={0.85}
                    step={0.05}
                    value={editStrength}
                    onChange={(e) => setEditStrength(Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400">Steps ({steps})</span>
                  <input
                    type="range"
                    min={4}
                    max={20}
                    value={steps}
                    onChange={(e) => setSteps(Number(e.target.value))}
                    className="w-full accent-sky-500"
                  />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-slate-400">Seed (optional)</span>
                  <input
                    type="text"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                    placeholder="Random"
                    className="w-full rounded bg-slate-900 border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        {errorText && (
          <div className="rounded bg-rose-950/60 border border-rose-800/70 px-2.5 py-1.5 text-[10px] text-rose-200">
            {errorText}
          </div>
        )}

        {/* Chat input */}
        <div className="flex gap-1.5 items-end">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (!isGenerating && isPackInstalled !== false) void handleSend()
              }
            }}
            rows={2}
            placeholder={
              isEditingMode
                ? 'Describe edit to this image (e.g. "red cloak, gold visor")...'
                : 'Describe a new 2D concept image...'
            }
            className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 resize-none"
          />
          {isGenerating ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="px-2.5 py-2.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-700/60 text-rose-200 text-[10px] font-medium shrink-0"
            >
              Stop
            </button>
          ) : (
            <button
              type="button"
              disabled={isPackInstalled === false}
              onClick={() => void handleSend()}
              className="px-3 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center shrink-0 transition"
              title={isEditingMode ? 'Edit current image' : 'Generate new image'}
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
