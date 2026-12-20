import { useEditorStore } from '../store/useEditorStore'

let inFlightDiscovery: Promise<void> | null = null

async function fetchWithTimeout(url: string, timeoutMs = 4000): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Checks only local GPU engines (ComfyUI and optional Effigy).
 * Zero cloud requests, zero Ollama requests.
 */
export async function refreshAvailableModelsAndEngines(): Promise<void> {
  if (inFlightDiscovery) return inFlightDiscovery

  inFlightDiscovery = (async () => {
    const store = useEditorStore.getState()
    const { settings } = store
    store.setModelSyncStatus({ isSyncingModels: true })

    try {
      const comfyBase = (settings.comfyuiUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '')
      let comfyOnline = false
      try {
        const res = await fetchWithTimeout(`${comfyBase}/system_stats`, 3500)
        comfyOnline = res.ok
      } catch {
        comfyOnline = false
      }

      const effigyBase = (settings.effigyUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '')
      let effigyOnline = false
      try {
        const res = await fetchWithTimeout(`${effigyBase}/health`, 2500)
        effigyOnline = res.ok
      } catch {
        try {
          const resRoot = await fetchWithTimeout(`${effigyBase}/`, 2500)
          effigyOnline = resRoot.ok
        } catch {
          effigyOnline = false
        }
      }

      useEditorStore.getState().setLocalEngineHealth({
        comfyui: comfyOnline ? 'online' : 'offline',
        effigy: effigyOnline ? 'online' : 'offline'
      })
    } finally {
      useEditorStore.getState().setModelSyncStatus({
        isSyncingModels: false,
        lastModelSyncTime: Date.now()
      })
      inFlightDiscovery = null
    }
  })()

  return inFlightDiscovery
}
