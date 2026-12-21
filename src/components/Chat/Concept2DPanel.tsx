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
  Concept2DPose,
  Concept2DStyle,
  downloadComfyOutput,
  interruptComfyJob,
  pollComfyJob,
  prepareVRAMForLocalJob,
  queueComfyWorkflow,
  uploadImageToComfyUI
} from '../../utils/comfyUIClient'
import { refreshAvailableModelsAndEngines } from '../../utils/modelDiscovery'
import { StepGuideCard } from '../Toolbar/StepGuideCard'
import { t } from '../../utils/i18n'

interface ConceptChatMsg {
  id: string
  role: 'user' | 'assistant'
  text: string
  mode?: 'new' | 'edit'
}

const NEW_QUICK_PROMPTS = [
  '1980s muscular military action hero, olive tactical vest, ammo belt, combat boots, serious face',
  'Weathered medieval knight in scratched steel plate armor, chainmail, leather straps',
  'Post-apocalyptic survivor wearing worn denim jeans, field jacket, backpack, boots',
  'Heavy weathered medieval wooden treasure chest with rusted iron bands, 3/4 view'
]

const EDIT_QUICK_CHIPS = [
  'gritty worn tactical military vest and ammo belt',
  'rugged scarred face, stubble beard, intense gaze',
  'dark olive combat pants and dusty leather boots',
  'more weathered textures and finer fabric detail'
]

export const Concept2DPanel: React.FC = () => {
  const referenceImage = useEditorStore((s) => s.referenceImage)
  const pushConcept2DImage = useEditorStore((s) => s.pushConcept2DImage)
  const setPipelineStage = useEditorStore((s) => s.setPipelineStage)
  const settings = useEditorStore((s) => s.settings)
  const lang = settings.language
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
  const [imageStyle, setImageStyle] = useState<Concept2DStyle>('realistic')
  const [imagePose, setImagePose] = useState<Concept2DPose>('t-pose')
  const [basePromptMemory, setBasePromptMemory] = useState('')
  const [editMode, setEditMode] = useState(false)
  const [editStrength, setEditStrength] = useState(0.8)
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
    const api = window.promptrig3d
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

  const isEditingMode = Boolean(referenceImage) && editMode

  const compositeOntoNeutralGray = async (dataUrl: string): Promise<string> => {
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
      const api = window.promptrig3d
      if (api?.startLocal3DEngine && !isEngineRunning) {
        setStatusText(t(lang, 'Starting local ComfyUI engine...', 'Starter lokal ComfyUI-motor...'))
        const startRes = await api.startLocal3DEngine({ comfyuiUrl: settings.comfyuiUrl })
        if (!startRes.success) {
          throw new Error(startRes.error || 'Could not start local ComfyUI engine.')
        }
        setIsEngineRunning(true)
        void refreshAvailableModelsAndEngines()
      }

      // Only unload VRAM when switching from a different model (keeps Z-Image-Turbo hot during edits!)
      await prepareVRAMForLocalJob({
        jobType: 'comfy-2d',
        comfyuiUrl: settings.comfyuiUrl,
        onStatus: (txt) => setStatusText(txt)
      })

      setActiveLocalGpuJob({
        source: 'comfy-2d',
        label: mode === 'edit' ? '2D Edit (Z-Image-Turbo)' : '2D Concept (Z-Image-Turbo)',
        startedAt: Date.now()
      })

      const parsedSeed = seed.trim() ? Number(seed.trim()) : undefined
      let workflow: Record<string, unknown>

      if (mode === 'edit' && referenceImage) {
        // Keep the original character description so Z-Image-Turbo doesn't forget what it's editing,
        // and strip conflicting old pose words when the user requests a new pose.
        const mentionsPose = /\b(t[\s-]?pose|a[\s-]?pose)\b/i.test(cleanPrompt)
        const cleanedBase = mentionsPose
          ? basePromptMemory.replace(/\b(strict\s+|clean\s+|relaxed\s+)?(t[\s-]?pose|a[\s-]?pose)\b/gi, '').trim()
          : basePromptMemory
        const combinedPrompt = cleanedBase ? `${cleanedBase}, ${cleanPrompt}` : cleanPrompt
        setBasePromptMemory(combinedPrompt)
        const flatGray = await compositeOntoNeutralGray(referenceImage)
        const uploaded = await uploadImageToComfyUI(
          settings.comfyuiUrl,
          flatGray,
          `edit_src_${Date.now()}.png`,
          abort.signal
        )
        workflow = buildZImageEditWorkflow(uploaded.filename, combinedPrompt, {
          denoise: mentionsPose ? Math.max(editStrength, 0.9) : editStrength,
          steps,
          style: imageStyle,
          pose: imagePose,
          seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined
        })
      } else {
        setBasePromptMemory(cleanPrompt)
        workflow = buildZImageWorkflow(cleanPrompt, {
          seed: Number.isFinite(parsedSeed) ? parsedSeed : undefined,
          steps,
          style: imageStyle,
          pose: imagePose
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
      void saveImageToProjectFolder(dataUrl, `concept_${ts}_raw.png`)

      setStatusText(
        isBiRefNetInstalled
          ? t(lang, 'Running BiRefNet AI background removal...', 'Kjører BiRefNet AI-bakgrunnsfjerning...')
          : t(lang, 'Auto-removing outer background (safe mode)...', 'Fjerner bakgrunn (enkel modus)...')
      )

      let finalNote =
        mode === 'edit'
          ? t(
              lang,
              'Updated the image! Tip: switch to "New" for a fresh anatomy/pose redesign.',
              'Bildet er oppdatert! Tips: velg «Nytt» for å lage helt ny kropp/stil.'
            )
          : t(
              lang,
              'New concept ready! Tip: stay in "New" to roll a fresh design, or switch to "Edit" to tweak details.',
              'Nytt konsept klart! Tips: bli i «Nytt» for å prøve nye variasjoner, eller velg «Rediger» for små justeringer.'
            )

      try {
        const cutout = isBiRefNetInstalled
          ? await runBiRefNetCutout(dataUrl, abort.signal)
          : await removeBackgroundLocally(dataUrl, 38)
        // Push only the final cutout into the Versions strip (raw is still saved in concepts/)
        pushConcept2DImage(cutout)
        void saveImageToProjectFolder(cutout, `concept_${ts}_cutout.png`)
        if (!isBiRefNetInstalled) {
          finalNote += ' (Tip: install BiRefNet in Settings for pro AI cutouts.)'
        }
      } catch {
        pushConcept2DImage(dataUrl)
        finalNote = 'Image saved. Click Remove BG if you want to cut out the background.'
      }

      saveCurrentProject()
      setLastLocalComfyJobType('comfy-2d')
      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: 'assistant', text: finalNote, mode }
      ])
      setStatusText('')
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
      pushConcept2DImage(cutout)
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
          title={t(lang, '2D Concept Chat', '2D Konsept-chat')}
          description={t(
            lang,
            'Import your own 2D image, or optionally install Z-Image-Turbo to generate and edit images locally. Versions are saved in the bottom strip.',
            'Importer et eget 2D-bilde, eller installer valgfrie Z-Image-Turbo for å generere/redigere lokalt. Versjoner lagres i stripen nederst.'
          )}
          statusLabel={referenceImage ? t(lang, 'Image ready', 'Bilde klart') : t(lang, 'Start here', 'Start her')}
          ready={Boolean(referenceImage)}
          nextLabel={t(lang, 'Next: Generate 3D Mesh', 'Neste: Lag 3D-modell')}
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
                {m.mode === 'edit'
                  ? t(lang, 'Edit current image', 'Rediger nåværende bilde')
                  : t(lang, 'New image', 'Nytt bilde')}
              </div>
            )}
            {m.id === 'welcome'
              ? t(
                  lang,
                  'Describe a 2D game asset (in English) to generate it locally with Z-Image-Turbo. Once an image is in the viewport, type edits here to refine it before sending to 3D!',
                  'Importer ditt eget 2D-bilde til høyre, eller bruk valgfrie Z-Image-Turbo her (kun engelsk tekst) for å generere og redigere bilder før du går til 3D!'
                )
              : m.text}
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
        {/* Style & Pose Selectors */}
        <div className="space-y-1">
          <div className="grid grid-cols-4 gap-1">
            {([
              { id: 'realistic', label: t(lang, 'Realistic', 'Realistisk') },
              { id: 'dark', label: t(lang, 'Gritty', 'Mørk/Rå') },
              { id: 'stylized', label: t(lang, 'Stylized', 'Stilisert') },
              { id: 'raw', label: t(lang, 'Raw', 'Fri') }
            ] as Array<{ id: Concept2DStyle; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setImageStyle(opt.id)}
                className={`py-1 px-1 rounded text-[10px] font-semibold border transition ${
                  imageStyle === opt.id
                    ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {([
              { id: 't-pose', label: 'T-Pose' },
              { id: 'a-pose', label: 'A-Pose' },
              { id: 'free', label: t(lang, 'Free / Prop', 'Fri / Objekt') }
            ] as Array<{ id: Concept2DPose; label: string }>).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setImagePose(opt.id)}
                className={`py-1 px-1 rounded text-[10px] font-semibold border transition ${
                  imagePose === opt.id
                    ? 'bg-emerald-600/25 border-emerald-500 text-emerald-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={
                  opt.id === 't-pose'
                    ? t(lang, 'Strict T-pose (best for rigging — use "New" mode!)', 'Streng T-pose (best for rigging — bruk «Nytt»-modus!)')
                    : opt.id === 'a-pose'
                    ? t(lang, 'Natural A-pose (great for characters)', 'Naturlig A-pose (flott for karakterer)')
                    : t(lang, 'No pose forced (best for props, chests, weapons)', 'Ingen tvunget positur (best for objekter/våpen)')
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {referenceImage && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isRemovingBg}
              onClick={() => void handleRemoveBg()}
              className="py-1.5 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-medium flex items-center justify-center gap-1 disabled:opacity-50"
            >
              {isRemovingBg ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Eraser className="w-3 h-3 text-emerald-400" />
              )}
              {isBiRefNetInstalled
                ? t(lang, 'Cutout', 'Utklipp')
                : t(lang, 'Basic BG', 'Enkelt')}
            </button>
            <div className="flex-1 grid grid-cols-2 bg-slate-950 p-0.5 rounded border border-slate-800">
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className={`py-1 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition ${
                  !editMode ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
                title={t(lang, 'Generate a completely new image from your description', 'Lag et helt nytt bilde fra teksten din')}
              >
                <Sparkles className="w-3 h-3" />
                {t(lang, 'New', 'Nytt')}
              </button>
              <button
                type="button"
                onClick={() => setEditMode(true)}
                className={`py-1 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition ${
                  editMode ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
                title={t(lang, 'Modify the current image (keeps pose/layout)', 'Endre nåværende bilde (beholder positur)')}
              >
                <Wand2 className="w-3 h-3" />
                {t(lang, 'Edit', 'Rediger')}
              </button>
            </div>
          </div>
        )}

        {!isBiRefNetInstalled && (
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="w-full py-1 px-2 rounded bg-amber-950/60 hover:bg-amber-900/60 border border-amber-700/60 text-amber-200 text-[10px] font-medium"
          >
            {t(
              lang,
              'Install BiRefNet AI (0.44 GB) in Settings for clean cutouts',
              'Installer BiRefNet AI (0,44 GB) i Innstillinger for rene utklipp'
            )}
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
            {t(lang, 'Advanced', 'Avansert')}
          </button>
          {showAdvanced && (
            <div className="mt-1.5 space-y-2 rounded bg-slate-950/80 border border-slate-800 p-2">
              {isEditingMode && (
                <label className="block space-y-0.5">
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>{t(lang, 'Edit strength (denoise)', 'Endringsstyrke (denoise)')}</span>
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
                  <span className="text-[10px] text-slate-400">{t(lang, 'Steps', 'Steg')} ({steps})</span>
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
                  <span className="text-[10px] text-slate-400">{t(lang, 'Seed (optional)', 'Seed (valgfritt)')}</span>
                  <input
                    type="text"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value)}
                    placeholder={t(lang, 'Random', 'Tilfeldig')}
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

        {isPackInstalled === false && (
          <div className="rounded-lg border border-sky-800/70 bg-sky-950/40 p-2.5 space-y-1.5">
            <p className="text-[10px] text-sky-100 leading-relaxed">
              {t(
                lang,
                'Z-Image-Turbo (2D generator) is optional and not installed. You can drag & drop or import your own 2D image in the viewport — or install it in Settings.',
                'Z-Image-Turbo (2D-generator) er valgfri og ikke installert ennå. Du kan dra inn eller importere eget 2D-bilde — eller installere den i Innstillinger.'
              )}
            </p>
            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="w-full py-1.5 px-2.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-semibold transition"
            >
              {t(lang, 'Open Settings to Install Z-Image-Turbo', 'Åpne Innstillinger for å installere Z-Image-Turbo')}
            </button>
          </div>
        )}

        {editMode && referenceImage && (
          <p className="text-[9px] text-slate-400 px-0.5 leading-snug">
            {t(
              lang,
              'Edit mode keeps the current silhouette (best for textures/face/gear). For T-pose or new pose, select T-Pose + New.',
              'Rediger beholder nåværende positur (best for farge/ansikt/utstyr). For T-pose eller ny positur: velg T-Pose + Nytt.'
            )}
          </p>
        )}

        {isPackInstalled === true && (
          <p className="text-[9px] text-amber-300/90 px-0.5">
            {t(
              lang,
              'Note: I only understand English prompts.',
              'Obs: Modellen forstår kun engelsk (I only understand English).'
            )}
          </p>
        )}

        {/* Chat input */}
        <div className="flex gap-1.5 items-end">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={isPackInstalled === false}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                if (!isGenerating && isPackInstalled === true) void handleSend()
              }
            }}
            rows={2}
            placeholder={
              isPackInstalled === false
                ? t(
                    lang,
                    'Install optional Z-Image-Turbo in Settings to use chat, or import an image →',
                    'Installer valgfrie Z-Image-Turbo i Innstillinger for å bruke chat, eller importer bilde →'
                  )
                : isEditingMode
                ? 'I only understand English — describe edit (e.g. "red cloak, gold visor")...'
                : 'I only understand English — describe a new 2D concept image...'
            }
            className="flex-1 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-2 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 resize-none disabled:opacity-50"
          />
          {isGenerating ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="px-2.5 py-2.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 border border-rose-700/60 text-rose-200 text-[10px] font-medium shrink-0"
            >
              {t(lang, 'Stop', 'Stopp')}
            </button>
          ) : (
            <button
              type="button"
              disabled={isPackInstalled !== true}
              onClick={() => void handleSend()}
              className="px-3 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 text-white text-[11px] font-semibold flex items-center justify-center shrink-0 transition"
              title={
                isPackInstalled !== true
                  ? t(lang, 'Install Z-Image-Turbo in Settings first', 'Installer Z-Image-Turbo i Innstillinger først')
                  : isEditingMode
                  ? t(lang, 'Edit current image', 'Rediger nåværende bilde')
                  : t(lang, 'Generate new image', 'Generer nytt bilde')
              }
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
