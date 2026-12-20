import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import os from 'node:os'
import { ChildProcess, execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { Forge3DMcpServer, RendererBridge } from './mcpServer'
import {
  cancelLocal3DInstall,
  chooseLocal3DFolder,
  getLocal3DEngineLogs,
  getLocal3DEngineStatus,
  getLocal3DStorageInfo,
  installLocal3DPack,
  LOCAL_3D_PACKS,
  Local3DPackId,
  openLocal3DFolder,
  startLocal3DEngine,
  stopLocal3DEngine,
  uninstallAllLocal3D,
  uninstallLocal3DPack
} from './local3DEngineManager'

const execFileAsync = promisify(execFile)
const OLLAMA_API_BASE = 'http://127.0.0.1:11434'
let localOllamaChild: ChildProcess | null = null

let mainWindow: BrowserWindow | null = null
let mcpServer: Forge3DMcpServer | null = null
let staticServer: http.Server | null = null
let staticServerUrl: string | null = null

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2'
}

async function startStaticDistServer(): Promise<string> {
  if (staticServerUrl) return staticServerUrl
  const distDir = path.join(__dirname, '../dist')

  const server = http.createServer(async (req, res) => {
    try {
      const reqPath = (req.url ?? '/').split('?')[0]

      if (reqPath === '/api/proxy') {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type'
          })
          res.end()
          return
        }
        if (req.method === 'POST') {
          const chunks: Buffer[] = []
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          }
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
            url?: string
            method?: 'GET' | 'POST'
            headers?: Record<string, string>
            body?: unknown
          }
          const targetUrl = payload.url ?? ''
          if (!targetUrl.startsWith('https://') && !targetUrl.startsWith('http://')) {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Invalid proxy target URL' }))
            return
          }

          const method = payload.method === 'GET' ? 'GET' : 'POST'
          const controller = new AbortController()
          req.on('close', () => controller.abort())

          try {
            const upstream = await fetch(targetUrl, {
              method,
              headers: payload.headers ?? { 'Content-Type': 'application/json' },
              ...(method === 'POST' ? { body: JSON.stringify(payload.body ?? {}) } : {}),
              signal: controller.signal
            })

            const outHeaders: Record<string, string> = {
              'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
              'Access-Control-Allow-Origin': '*'
            }
            for (const h of [
              'x-ratelimit-remaining-requests',
              'x-ratelimit-limit-requests',
              'x-ratelimit-remaining-tokens'
            ]) {
              const val = upstream.headers.get(h)
              if (val) outHeaders[h] = val
            }

            res.writeHead(upstream.status, outHeaders)
            if (upstream.body) {
              const reader = upstream.body.getReader()
              while (true) {
                const { done, value } = await reader.read()
                if (done) break
                if (value) res.write(Buffer.from(value))
              }
            }
            res.end()
          } catch (proxyErr) {
            if (!res.headersSent) {
              res.writeHead(502, { 'Content-Type': 'application/json' })
              res.end(
                JSON.stringify({
                  error: {
                    message: proxyErr instanceof Error ? proxyErr.message : String(proxyErr)
                  }
                })
              )
            } else {
              res.end()
            }
          }
          return
        }
      }

      const safeRel = path.normalize(reqPath === '/' ? 'index.html' : reqPath).replace(/^(\.\.[/\\])+/, '')
      let filePath = path.join(distDir, safeRel)

      try {
        const stat = await fs.stat(filePath)
        if (stat.isDirectory()) {
          filePath = path.join(filePath, 'index.html')
        }
      } catch {
        filePath = path.join(distDir, 'index.html')
      }

      const data = await fs.readFile(filePath)
      const ext = path.extname(filePath).toLowerCase()
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream'
      })
      res.end(data)
    } catch {
      res.writeHead(404)
      res.end('Not found')
    }
  })

  const listenOnPort = (port: number) =>
    new Promise<number>((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address()
        resolve(typeof addr === 'object' && addr ? addr.port : port)
      })
    })

  let boundPort: number
  try {
    boundPort = await listenOnPort(3846)
  } catch {
    boundPort = await listenOnPort(0)
  }

  staticServer = server
  staticServerUrl = `http://127.0.0.1:${boundPort}`
  return staticServerUrl
}

const pendingRequests = new Map<
  string,
  {
    resolve: (value: unknown) => void
    reject: (reason?: unknown) => void
    timer: NodeJS.Timeout
  }
>()

let reqCounter = 0

function requestFromRenderer<T>(channel: string, payload?: unknown, timeoutMs = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      reject(new Error('Main window is not available'))
      return
    }
    const requestId = `req_${++reqCounter}_${Date.now()}`
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId)
      reject(new Error(`Renderer IPC timeout for ${channel}`))
    }, timeoutMs)

    pendingRequests.set(requestId, {
      resolve: resolve as (v: unknown) => void,
      reject,
      timer
    })

    if (payload !== undefined) {
      mainWindow.webContents.send(channel, requestId, payload)
    } else {
      mainWindow.webContents.send(channel, requestId)
    }
  })
}

function registerIpcResponse(responseChannel: string) {
  ipcMain.on(responseChannel, (_event, requestId: string, data: unknown) => {
    const pending = pendingRequests.get(requestId)
    if (!pending) return
    clearTimeout(pending.timer)
    pendingRequests.delete(requestId)
    pending.resolve(data)
  })
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0b0f17',
    title: 'PromptRig3D',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else if (!app.isPackaged && process.env.ELECTRON_DEV === '1') {
    await mainWindow.loadURL('http://localhost:5173')
  } else {
    const url = await startStaticDistServer()
    await mainWindow.loadURL(url)
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

const rendererBridge: RendererBridge = {
  getSceneState: () => requestFromRenderer('mcp:getSceneState'),
  executeBuilder: (payload) => requestFromRenderer('mcp:executeBuilder', payload),
  transformObject: (payload) => requestFromRenderer('mcp:transformObject', payload),
  exportModel: (payload) => requestFromRenderer('mcp:exportModel', payload, 30000)
}

app.whenReady().then(async () => {
  registerIpcResponse('mcp:getSceneState:response')
  registerIpcResponse('mcp:executeBuilder:response')
  registerIpcResponse('mcp:transformObject:response')
  registerIpcResponse('mcp:exportModel:response')

  ipcMain.handle('shell:openExternal', async (_event, url: string) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url)
    }
  })

  ipcMain.handle('dialog:saveProject', async (_event, jsonContent: string, defaultName = 'project.promptrig3d.json') => {
    if (!mainWindow) return { canceled: true }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Save PromptRig3D Project',
      defaultPath: defaultName,
      filters: [{ name: 'PromptRig3D Project', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return { canceled: true }
    await fs.writeFile(result.filePath, jsonContent, 'utf-8')
    return { canceled: false, filePath: result.filePath }
  })

  ipcMain.handle('dialog:openProject', async () => {
    if (!mainWindow) return { canceled: true }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Open PromptRig3D Project or 3D Model',
      properties: ['openFile'],
      filters: [
        { name: 'Project & 3D Models', extensions: ['json', 'glb', 'gltf', 'fbx'] },
        { name: 'PromptRig3D Project', extensions: ['json'] },
        { name: '3D Models (.glb, .gltf, .fbx)', extensions: ['glb', 'gltf', 'fbx'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return { canceled: true }
    const filePath = result.filePaths[0]
    const ext = path.extname(filePath).toLowerCase()
    if (ext === '.json') {
      const content = await fs.readFile(filePath, 'utf-8')
      return { canceled: false, content, filePath }
    }
    const buf = await fs.readFile(filePath)
    return { canceled: false, base64Data: buf.toString('base64'), filePath }
  })

  ipcMain.handle('dialog:chooseProjectFolder', async (_event, projectName?: string) => {
    if (!mainWindow) return { canceled: true }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Project Folder Location',
      buttonLabel: 'Select Folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return { canceled: true }
    const parentDir = result.filePaths[0]
    const cleanFolder = (projectName || 'PromptRig3D_Project')
      .trim()
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 64) || 'PromptRig3D_Project'
    const projectFolder = path.join(parentDir, cleanFolder)
    await fs.mkdir(projectFolder, { recursive: true })
    return { canceled: false, folderPath: projectFolder }
  })

  ipcMain.handle('project:saveToFolder', async (_event, folderPath: string, jsonContent: string) => {
    try {
      if (!folderPath || !path.isAbsolute(folderPath)) {
        return { success: false, error: 'Invalid project folder path.' }
      }
      await fs.mkdir(folderPath, { recursive: true })
      const filePath = path.join(folderPath, 'project.prig.json')
      await fs.writeFile(filePath, jsonContent, 'utf-8')
      return { success: true, filePath }
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('project:deleteFolder', async (_event, folderPath: string) => {
    try {
      if (!folderPath || !path.isAbsolute(folderPath)) {
        return { success: false, error: 'Invalid project folder path.' }
      }
      const resolved = path.resolve(folderPath)
      const root = path.parse(resolved).root
      const home = path.resolve(app.getPath('home'))
      if (resolved === root || resolved === home || resolved.length <= root.length + 2) {
        return { success: false, error: 'Refusing to delete a root or home directory.' }
      }
      await fs.rm(resolved, { recursive: true, force: true })
      return { success: true }
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('project:openFolder', async (_event, folderPath: string) => {
    try {
      if (!folderPath) return { success: false, error: 'No project folder set.' }
      const err = await shell.openPath(folderPath)
      return err ? { success: false, error: err } : { success: true }
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle(
    'project:saveAsset',
    async (
      _event,
      folderPath: string,
      subfolder: 'concepts' | 'models' | 'exports',
      filename: string,
      data: ArrayBuffer
    ) => {
      try {
        if (!folderPath || !path.isAbsolute(folderPath)) {
          return { success: false, error: 'Invalid project folder path.' }
        }
        const safeSub = ['concepts', 'models', 'exports'].includes(subfolder)
          ? subfolder
          : 'exports'
        const safeName = path.basename(filename).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        const targetDir = path.join(folderPath, safeSub)
        await fs.mkdir(targetDir, { recursive: true })
        const filePath = path.join(targetDir, safeName)
        await fs.writeFile(filePath, Buffer.from(data))
        return { success: true, filePath }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  ipcMain.handle(
    'dialog:exportBinaryFile',
    async (_event, data: ArrayBuffer, defaultName: string, extension: 'glb' | 'fbx' | 'obj') => {
      if (!mainWindow) return { canceled: true }
      const filterMap: Record<'glb' | 'fbx' | 'obj', { name: string; extensions: string[] }> = {
        glb: { name: 'GLB Binary 3D', extensions: ['glb'] },
        fbx: { name: 'Autodesk FBX 7.4', extensions: ['fbx'] },
        obj: { name: 'Wavefront OBJ', extensions: ['obj'] }
      }
      const result = await dialog.showSaveDialog(mainWindow, {
        title: `Export .${extension.toUpperCase()}`,
        defaultPath: `${defaultName}.${extension}`,
        filters: [filterMap[extension]]
      })
      if (result.canceled || !result.filePath) return { canceled: true }
      try {
        await fs.writeFile(result.filePath, Buffer.from(data))
        return { canceled: false, filePath: result.filePath }
      } catch (err) {
        return { canceled: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  mcpServer = new Forge3DMcpServer(rendererBridge)
  await mcpServer.start(3845)

  ipcMain.handle('mcp:getStatus', () => {
    return mcpServer ? mcpServer.getStatus() : { running: false, port: 3845, host: '127.0.0.1' }
  })

  ipcMain.handle('mcp:setConfig', async (_event, enabled: boolean, port: number) => {
    if (!mcpServer) return { running: false, port, host: '127.0.0.1' }
    if (!enabled) {
      await mcpServer.stop()
    } else {
      await mcpServer.restart(port)
    }
    return mcpServer.getStatus()
  })

  const sendLocalProgress = (payload: {
    type: 'engine' | 'pull' | 'profile'
    modelTag?: string
    status: string
    percent?: number
    completed?: number
    total?: number
  }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('localEngine:progress', payload)
    }
  }

  const getLocalOllamaBinary = async (): Promise<string | null> => {
    const binName = process.platform === 'win32' ? 'ollama.exe' : 'ollama'
    const userDataBin = path.join(app.getPath('userData'), 'ollama', binName)
    if (fsSync.existsSync(userDataBin)) return userDataBin

    try {
      const cmd = process.platform === 'win32' ? 'where' : 'which'
      const { stdout } = await execFileAsync(cmd, ['ollama'], { timeout: 2500 })
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim()
      if (firstLine && fsSync.existsSync(firstLine)) return firstLine
    } catch {
      // Not on PATH
    }
    return null
  }

  const checkOllamaTags = async (): Promise<{ running: boolean; models: string[] }> => {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 2000)
      const res = await fetch(`${OLLAMA_API_BASE}/api/tags`, { signal: controller.signal })
      clearTimeout(timer)
      if (!res.ok) return { running: false, models: [] }
      const json = (await res.json()) as { models?: Array<{ name?: string }> }
      return {
        running: true,
        models: (json.models ?? []).map((m) => m.name ?? '').filter(Boolean)
      }
    } catch {
      return { running: false, models: [] }
    }
  }

  const downloadFileWithRedirects = (
    url: string,
    destPath: string,
    onChunk: (received: number, total: number) => void,
    redirectDepth = 0
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      if (redirectDepth > 6) {
        reject(new Error('Too many redirects while downloading local engine.'))
        return
      }
      const client = url.startsWith('https://') ? https : http
      const req = client.get(
        url,
        { headers: { 'User-Agent': 'PromptRig3D-LocalEngine' } },
        (res) => {
          if (
            res.statusCode &&
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location
          ) {
            res.resume()
            void downloadFileWithRedirects(
              res.headers.location,
              destPath,
              onChunk,
              redirectDepth + 1
            ).then(resolve, reject)
            return
          }
          if (!res.statusCode || res.statusCode >= 400) {
            res.resume()
            reject(new Error(`Download failed with HTTP ${res.statusCode ?? 'unknown'}`))
            return
          }
          const total = Number(res.headers['content-length'] ?? 0)
          let received = 0
          const fileStream = fsSync.createWriteStream(destPath)
          res.on('data', (chunk: Buffer) => {
            received += chunk.length
            onChunk(received, total)
          })
          res.pipe(fileStream)
          fileStream.on('finish', () => {
            fileStream.close(() => resolve())
          })
          fileStream.on('error', reject)
        }
      )
      req.on('error', reject)
    })

  const ensureEngineRunning = async (): Promise<{
    success: boolean
    running: boolean
    error?: string
  }> => {
    const status = await checkOllamaTags()
    if (status.running) return { success: true, running: true }

    let binPath = await getLocalOllamaBinary()
    if (!binPath) {
      if (process.platform !== 'win32') {
        return {
          success: false,
          running: false,
          error: 'Automatic engine installation is currently only supported on Windows. Please install Ollama manually.'
        }
      }
      const engineDir = path.join(app.getPath('userData'), 'ollama')
      await fs.mkdir(engineDir, { recursive: true })
      const zipPath = path.join(engineDir, 'ollama-windows-amd64.zip')
      sendLocalProgress({
        type: 'engine',
        status: 'Downloading local Ollama engine...',
        percent: 5
      })
      await downloadFileWithRedirects(
        'https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip',
        zipPath,
        (received, total) => {
          const pct = total > 0 ? Math.min(85, Math.round((received / total) * 85)) : 25
          sendLocalProgress({
            type: 'engine',
            status: 'Downloading local Ollama engine...',
            percent: pct,
            completed: received,
            total
          })
        }
      )
      sendLocalProgress({
        type: 'engine',
        status: 'Extracting local Ollama engine...',
        percent: 90
      })
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${engineDir.replace(/'/g, "''")}' -Force`
        ],
        { timeout: 120000 }
      )
      await fs.unlink(zipPath).catch(() => {})
      binPath = path.join(engineDir, 'ollama.exe')
      if (!fsSync.existsSync(binPath)) {
        return {
          success: false,
          running: false,
          error: 'ollama.exe was not found after extraction.'
        }
      }
    }

    const modelDirInfo = await (async () => {
      const cfgPath = path.join(app.getPath('userData'), 'local-ai-config.json')
      try {
        const raw = await fs.readFile(cfgPath, 'utf-8')
        const parsed = JSON.parse(raw) as { modelsDir?: string }
        if (parsed.modelsDir && parsed.modelsDir.trim()) {
          await fs.mkdir(parsed.modelsDir, { recursive: true })
          return parsed.modelsDir
        }
      } catch {
        // Use default
      }
      const def = path.join(app.getPath('userData'), 'local-ai-models')
      await fs.mkdir(def, { recursive: true })
      return def
    })()

    sendLocalProgress({
      type: 'engine',
      status: 'Starting local AI engine in the background...',
      percent: 95
    })
    const child = spawn(binPath, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        OLLAMA_HOST: '127.0.0.1:11434',
        OLLAMA_MODELS: modelDirInfo
      }
    })
    localOllamaChild = child
    child.on('exit', () => {
      if (localOllamaChild === child) localOllamaChild = null
    })
    child.unref()

    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 500))
      const check = await checkOllamaTags()
      if (check.running) {
        sendLocalProgress({ type: 'engine', status: 'Local AI engine ready!', percent: 100 })
        return { success: true, running: true }
      }
    }

    return {
      success: false,
      running: false,
      error: 'Local Ollama engine started, but did not respond on 127.0.0.1:11434 within 15 seconds.'
    }
  }

  ipcMain.handle('localEngine:checkStatus', async () => {
    const [tags, binPath] = await Promise.all([checkOllamaTags(), getLocalOllamaBinary()])
    return {
      running: tags.running,
      installed: Boolean(binPath) || tags.running,
      endpoint: `${OLLAMA_API_BASE}/v1`,
      models: tags.models,
      binaryPath: binPath ?? undefined
    }
  })

  ipcMain.handle('localEngine:installAndStart', async () => {
    try {
      return await ensureEngineRunning()
    } catch (err) {
      return {
        success: false,
        running: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle('localEngine:pullModel', async (_event, modelTag: string) => {
    try {
      const engine = await ensureEngineRunning()
      if (!engine.running) {
        return { success: false, error: engine.error || 'Could not start local engine.' }
      }

      sendLocalProgress({
        type: 'pull',
        modelTag,
        status: `Starting download of ${modelTag}...`,
        percent: 0
      })

      const res = await fetch(`${OLLAMA_API_BASE}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelTag, stream: true })
      })

      if (!res.ok || !res.body) {
        return {
          success: false,
          error: `Download of ${modelTag} failed (HTTP ${res.status}).`
        }
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed) continue
          try {
            const evt = JSON.parse(trimmed) as {
              status?: string
              completed?: number
              total?: number
              error?: string
            }
            if (evt.error) {
              return { success: false, error: evt.error }
            }
            const pct =
              typeof evt.total === 'number' && evt.total > 0 && typeof evt.completed === 'number'
                ? Math.min(100, Math.round((evt.completed / evt.total) * 100))
                : evt.status === 'success'
                  ? 100
                  : undefined
            sendLocalProgress({
              type: 'pull',
              modelTag,
              status: evt.status ?? 'Downloading...',
              percent: pct,
              completed: evt.completed,
              total: evt.total
            })
          } catch {
            // Ignore partial JSON lines
          }
        }
      }

      sendLocalProgress({
        type: 'pull',
        modelTag,
        status: `${modelTag} download complete!`,
        percent: 100
      })
      return { success: true, modelTag }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle('localEngine:createCustom3DModelProfile', async (_event, baseModel?: string) => {
    try {
      const engine = await ensureEngineRunning()
      if (!engine.running) {
        return { success: false, error: engine.error || 'Local engine is not running.' }
      }

      const fromModel = baseModel?.trim() || 'qwen3-vl:8b'
      const targetModel = 'promptrig3d-agent:latest'
      sendLocalProgress({
        type: 'profile',
        modelTag: targetModel,
        status: `Creating ${targetModel} from ${fromModel}...`,
        percent: 50
      })

      const systemPrompt =
        'You are PromptRig3D Agent, a local 3D Game Artist for game engines. ' +
        '1 unit = 1 meter = 100 cm. Always reply with only one valid JSON object containing blueprint, message, action, parameters, and builderCode. ' +
        'Use helpers.createRootedTrunk, helpers.organicCurve, helpers.extrudeProfile, helpers.roundedBox, helpers.latheProfile, helpers.placeOnTop, and helpers.applyCavityShading for clean, seamless 3D models without hidden geometry.'

      const res = await fetch(`${OLLAMA_API_BASE}/api/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: targetModel,
          name: targetModel,
          from: fromModel,
          system: systemPrompt,
          parameters: {
            num_ctx: 32768,
            temperature: 0.2
          },
          stream: false
        })
      })

      if (!res.ok) {
        const errText = await res.text()
        return {
          success: false,
          error: `Could not create ${targetModel} (HTTP ${res.status}): ${errText}`
        }
      }

      sendLocalProgress({
        type: 'profile',
        modelTag: targetModel,
        status: `${targetModel} is ready (num_ctx: 32768)!`,
        percent: 100
      })
      return { success: true, modelName: targetModel }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle('localEngine:getSystemResources', async () => {
    const totalBytes = os.totalmem()
    const freeBytes = os.freemem()
    const ramTotalGb = Number((totalBytes / 1024 ** 3).toFixed(1))
    const ramFreeGb = Number((freeBytes / 1024 ** 3).toFixed(1))
    const ramUsedGb = Number(Math.max(0, ramTotalGb - ramFreeGb).toFixed(1))

    let gpu: { name: string; vramTotalGb: number; vramUsedGb: number } | null = null
    try {
      const { stdout } = await execFileAsync(
        'nvidia-smi',
        ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'],
        { timeout: 2500, windowsHide: true }
      )
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0)
      if (firstLine) {
        const [namePart, totalMbStr, usedMbStr] = firstLine.split(',').map((s) => s.trim())
        const totalMb = Number(totalMbStr)
        const usedMb = Number(usedMbStr)
        if (namePart && Number.isFinite(totalMb) && totalMb > 0) {
          gpu = {
            name: namePart,
            vramTotalGb: Number((totalMb / 1024).toFixed(1)),
            vramUsedGb: Number(((Number.isFinite(usedMb) ? usedMb : 0) / 1024).toFixed(1))
          }
        }
      }
    } catch {
      gpu = null
    }

    let diskFreeGb: number | null = null
    try {
      const cfgPath = path.join(app.getPath('userData'), 'local-ai-config.json')
      let targetDir = path.join(app.getPath('userData'), 'local-ai-models')
      try {
        const raw = await fs.readFile(cfgPath, 'utf-8')
        const parsed = JSON.parse(raw) as { modelsDir?: string }
        if (parsed.modelsDir && parsed.modelsDir.trim()) targetDir = parsed.modelsDir
      } catch {
        // Use default
      }
      await fs.mkdir(targetDir, { recursive: true })
      const stat = await fs.statfs(targetDir)
      diskFreeGb = Number(((stat.bavail * stat.bsize) / 1024 ** 3).toFixed(1))
    } catch {
      diskFreeGb = null
    }

    return {
      ramTotalGb,
      ramUsedGb,
      ramFreeGb,
      gpu,
      diskFreeGb
    }
  })

  ipcMain.handle('localEngine:getLoadedModels', async () => {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 2000)
      const res = await fetch(`${OLLAMA_API_BASE}/api/ps`, { signal: controller.signal })
      clearTimeout(timer)
      if (!res.ok) return []
      const json = (await res.json()) as {
        models?: Array<{ name?: string; model?: string; size?: number; size_vram?: number }>
      }
      return (json.models ?? []).map((m) => ({
        name: m.name || m.model || 'unknown',
        sizeGb: Number((((m.size ?? 0) as number) / 1024 ** 3).toFixed(2)),
        sizeVramGb: Number((((m.size_vram ?? 0) as number) / 1024 ** 3).toFixed(2))
      }))
    } catch {
      return []
    }
  })

  ipcMain.handle('localEngine:unloadModel', async (_event, modelTag: string) => {
    try {
      const res = await fetch(`${OLLAMA_API_BASE}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelTag, keep_alive: 0 })
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        return {
          success: false,
          error: `Could not unload ${modelTag} from memory (HTTP ${res.status}): ${text}`
        }
      }
      return { success: true }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  ipcMain.handle('localEngine:stopEngine', async () => {
    try {
      if (!localOllamaChild || !localOllamaChild.pid) {
        return { success: true, stopped: false }
      }
      const pid = localOllamaChild.pid
      if (process.platform === 'win32') {
        await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          timeout: 4000,
          windowsHide: true
        }).catch(() => {
          localOllamaChild?.kill()
        })
      } else {
        localOllamaChild.kill('SIGTERM')
      }
      localOllamaChild = null
      return { success: true, stopped: true }
    } catch (err) {
      return {
        success: false,
        stopped: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  const getActiveLocalModelDirInfo = async (): Promise<{ path: string; isCustom: boolean }> => {
    const cfgPath = path.join(app.getPath('userData'), 'local-ai-config.json')
    try {
      const raw = await fs.readFile(cfgPath, 'utf-8')
      const parsed = JSON.parse(raw) as { modelsDir?: string }
      if (parsed.modelsDir && parsed.modelsDir.trim()) {
        await fs.mkdir(parsed.modelsDir, { recursive: true })
        return { path: parsed.modelsDir, isCustom: true }
      }
    } catch {
      // Fallback to default
    }
    const defDir = path.join(app.getPath('userData'), 'local-ai-models')
    await fs.mkdir(defDir, { recursive: true })
    return { path: defDir, isCustom: false }
  }

  const computeDirSizeBytes = async (dirPath: string): Promise<number> => {
    let total = 0
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true })
      for (const entry of entries) {
        const full = path.join(dirPath, entry.name)
        if (entry.isDirectory()) {
          total += await computeDirSizeBytes(full)
        } else if (entry.isFile()) {
          const st = await fs.stat(full).catch(() => null)
          if (st) total += st.size
        }
      }
    } catch {
      // Ignore inaccessible dirs
    }
    return total
  }

  ipcMain.handle('localEngine:getModelStoragePath', async () => {
    const info = await getActiveLocalModelDirInfo()
    const bytes = await computeDirSizeBytes(info.path)
    return {
      path: info.path,
      usedGb: Number((bytes / 1024 ** 3).toFixed(2)),
      isCustom: info.isCustom
    }
  })

  ipcMain.handle('localEngine:openModelFolder', async () => {
    try {
      const info = await getActiveLocalModelDirInfo()
      const errMsg = await shell.openPath(info.path)
      if (errMsg) return { success: false, error: errMsg }
      return { success: true }
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('localEngine:chooseModelFolder', async () => {
    if (!mainWindow) return { canceled: true }
    const current = await getActiveLocalModelDirInfo()
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose storage folder for local AI models',
      defaultPath: current.path,
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true }
    }
    const chosen = result.filePaths[0]
    await fs.mkdir(chosen, { recursive: true })
    const cfgPath = path.join(app.getPath('userData'), 'local-ai-config.json')
    await fs.writeFile(cfgPath, JSON.stringify({ modelsDir: chosen }, null, 2), 'utf-8')
    const bytes = await computeDirSizeBytes(chosen)

    // Restart managed Ollama child if running so OLLAMA_MODELS takes effect immediately
    let restartRequired = false
    if (localOllamaChild && localOllamaChild.pid) {
      const pid = localOllamaChild.pid
      if (process.platform === 'win32') {
        await execFileAsync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          timeout: 4000,
          windowsHide: true
        }).catch(() => localOllamaChild?.kill())
      } else {
        localOllamaChild.kill('SIGTERM')
      }
      localOllamaChild = null
      await ensureEngineRunning().catch(() => {
        restartRequired = true
      })
    } else {
      const tags = await checkOllamaTags()
      if (tags.running) {
        restartRequired = true
      }
    }

    return {
      canceled: false,
      path: chosen,
      usedGb: Number((bytes / 1024 ** 3).toFixed(2)),
      restartRequired
    }
  })

  ipcMain.handle('localEngine:deleteModel', async (_event, modelTag: string) => {
    try {
      // 1. Unload from VRAM/RAM first if currently loaded
      await fetch(`${OLLAMA_API_BASE}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelTag, keep_alive: 0 })
      }).catch(() => {})

      // 2. Delete model from Ollama storage
      const res = await fetch(`${OLLAMA_API_BASE}/api/delete`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: modelTag })
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        return {
          success: false,
          error: `Could not delete ${modelTag} (HTTP ${res.status}): ${text}`
        }
      }

      // 3. If a base Vision model was deleted and no base Vision models remain, clean up promptrig3d-agent:latest too
      if (modelTag !== 'promptrig3d-agent:latest') {
        const tagsAfter = await checkOllamaTags()
        const hasBaseVision = tagsAfter.models.some(
          (m) => m.startsWith('qwen3-vl') || m.startsWith('gemma4')
        )
        if (!hasBaseVision && tagsAfter.models.includes('promptrig3d-agent:latest')) {
          await fetch(`${OLLAMA_API_BASE}/api/delete`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'promptrig3d-agent:latest' })
          }).catch(() => {})
        }
      }

      return { success: true }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err)
      }
    }
  })

  // Phase 2: Local 3D Engine & Model Pack Manager (ComfyUI)
  ipcMain.handle('local3d:getPacks', () => LOCAL_3D_PACKS)
  ipcMain.handle('local3d:getStorageInfo', () => getLocal3DStorageInfo())
  ipcMain.handle('local3d:openFolder', () => openLocal3DFolder())
  ipcMain.handle('local3d:chooseFolder', () => chooseLocal3DFolder(mainWindow))
  ipcMain.handle('local3d:getStatus', (_event, comfyuiUrl?: string) =>
    getLocal3DEngineStatus(comfyuiUrl)
  )
  ipcMain.handle('local3d:getLogs', () => getLocal3DEngineLogs())
  ipcMain.handle(
    'local3d:startEngine',
    (_event, opts?: { comfyuiUrl?: string; ejectOllama?: boolean; ollamaUrl?: string }) =>
      startLocal3DEngine(opts)
  )
  ipcMain.handle('local3d:stopEngine', () => stopLocal3DEngine())
  ipcMain.handle('local3d:installPack', (_event, packId: Local3DPackId) =>
    installLocal3DPack(packId, mainWindow)
  )
  ipcMain.handle('local3d:cancelInstall', (_event, packId: Local3DPackId) =>
    cancelLocal3DInstall(packId)
  )
  ipcMain.handle('local3d:uninstallPack', (_event, packId: Local3DPackId) =>
    uninstallLocal3DPack(packId)
  )
  ipcMain.handle('local3d:uninstallAll', () => uninstallAllLocal3D())

  await createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow()
    }
  })
})

app.on('before-quit', () => {
  void stopLocal3DEngine()
})

app.on('window-all-closed', async () => {
  if (mcpServer) {
    await mcpServer.stop()
  }
  if (staticServer) {
    staticServer.close()
    staticServer = null
  }
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
