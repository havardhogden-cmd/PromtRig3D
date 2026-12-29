import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { autoUpdater } from 'electron-updater'
import path from 'node:path'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { PromptRig3DMcpServer, RendererBridge } from './mcpServer'
import { buildGpuVramReport, RawGpuProcessSample } from '../src/utils/vramGuard'
import {
  cancelLocal3DInstall,
  chooseLocal3DFolder,
  getConfiguredLocal3DDir,
  getLocal3DDiskFreeGb,
  getLocal3DEngineLogs,
  getLocal3DEngineStatus,
  getLocal3DStorageInfo,
  getManagedComfyPid,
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

let mainWindow: BrowserWindow | null = null
let mcpServer: PromptRig3DMcpServer | null = null
let staticServer: http.Server | null = null
let staticServerUrl: string | null = null
let isQuitting = false

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })
}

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
      const rawPath = (req.url ?? '/').split('?')[0]
      let reqPath = rawPath
      try {
        reqPath = decodeURIComponent(rawPath)
      } catch {
        res.writeHead(400)
        res.end('Bad request')
        return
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
      const onError = (err: Error) => reject(err)
      server.once('error', onError)
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', onError)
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
  const iconPath = path.join(__dirname, '../build/icon.ico')
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0b0f17',
    title: 'PromptRig3D',
    autoHideMenuBar: true,
    ...(fsSync.existsSync(iconPath) ? { icon: iconPath } : {}),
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
  } else if (!app.isPackaged && (process.env.ELECTRON_DEV === '1' || process.argv.includes('--dev'))) {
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
  if (!gotSingleInstanceLock) return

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
    try {
      if (!mainWindow) return { canceled: true }
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Save PromptRig3D Project',
        defaultPath: defaultName,
        filters: [{ name: 'PromptRig3D Project', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePath) return { canceled: true }
      await fs.writeFile(result.filePath, jsonContent, 'utf-8')
      return { canceled: false, filePath: result.filePath }
    } catch (err) {
      return { canceled: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  const getProjectsConfigPath = () => path.join(app.getPath('userData'), 'projects-config.json')

  const getDefaultProjectsDir = async (): Promise<{ path: string; isCustom: boolean }> => {
    try {
      const raw = await fs.readFile(getProjectsConfigPath(), 'utf-8')
      const parsed = JSON.parse(raw) as { defaultProjectsDir?: string }
      if (parsed.defaultProjectsDir && parsed.defaultProjectsDir.trim() && path.isAbsolute(parsed.defaultProjectsDir)) {
        const resolved = path.resolve(parsed.defaultProjectsDir.trim())
        await fs.mkdir(resolved, { recursive: true })
        return { path: resolved, isCustom: true }
      }
    } catch {
      // Fallback below
    }
    const fallback = path.join(app.getPath('documents'), 'PromptRig3D Projects')
    await fs.mkdir(fallback, { recursive: true }).catch(() => {})
    return { path: fallback, isCustom: false }
  }

  ipcMain.handle('projects:getDefaultFolder', () => getDefaultProjectsDir())

  ipcMain.handle('projects:chooseDefaultFolder', async () => {
    if (!mainWindow) return { canceled: true }
    const current = await getDefaultProjectsDir()
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Default Projects Folder',
      defaultPath: current.path,
      buttonLabel: 'Select Folder',
      properties: ['openDirectory', 'createDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return { canceled: true }
    const chosen = path.resolve(result.filePaths[0])
    await fs.mkdir(chosen, { recursive: true })
    await fs.writeFile(
      getProjectsConfigPath(),
      JSON.stringify({ defaultProjectsDir: chosen }, null, 2),
      'utf-8'
    )
    return { canceled: false, path: chosen, isCustom: true }
  })

  ipcMain.handle('dialog:openProject', async () => {
    try {
      if (!mainWindow) return { canceled: true }
      const defProj = await getDefaultProjectsDir()
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Open PromptRig3D Project or 3D Model',
        defaultPath: defProj.path,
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
    } catch (err) {
      return { canceled: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('dialog:chooseProjectFolder', async (_event, projectName?: string) => {
    if (!mainWindow) return { canceled: true }
    const defProj = await getDefaultProjectsDir()
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Project Folder Location',
      defaultPath: defProj.path,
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
    let projectFolder = path.join(parentDir, cleanFolder)
    let suffix = 2
    while (fsSync.existsSync(projectFolder)) {
      projectFolder = path.join(parentDir, `${cleanFolder}_${suffix}`)
      suffix++
    }
    await fs.mkdir(path.join(projectFolder, 'concepts'), { recursive: true })
    await fs.mkdir(path.join(projectFolder, 'models'), { recursive: true })
    await fs.mkdir(path.join(projectFolder, 'exports'), { recursive: true })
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
      const protectedDirs = [
        root,
        path.resolve(app.getPath('home')),
        path.resolve(app.getPath('documents')),
        path.resolve(app.getPath('desktop')),
        path.resolve(app.getPath('downloads')),
        path.resolve(app.getPath('userData')),
        path.resolve(app.getAppPath())
      ]
      if (
        protectedDirs.some((dir) => resolved.toLowerCase() === dir.toLowerCase()) ||
        resolved.length <= root.length + 2
      ) {
        return { success: false, error: 'Refusing to delete a protected or root directory.' }
      }
      const exists = await fs.access(resolved).then(() => true).catch(() => false)
      if (!exists) {
        return { success: true }
      }
      const hasMarker = await fs
        .access(path.join(resolved, 'project.prig.json'))
        .then(() => true)
        .catch(() => false)
      if (!hasMarker) {
        // Allow projects that were created but never saved: folder only holds our own subfolders.
        const entries = await fs.readdir(resolved).catch(() => ['?'])
        const ownEntries = new Set(['concepts', 'models', 'exports', 'project.prig.json'])
        if (entries.some((e) => !ownEntries.has(e))) {
          return { success: false, error: 'Refusing to delete folder without project.prig.json.' }
        }
      }
      await fs.rm(resolved, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 })
      const stillThere = await fs.access(resolved).then(() => true).catch(() => false)
      if (stillThere) {
        return { success: false, error: 'Folder could not be fully deleted (a file may be in use).' }
      }
      return { success: true }
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('project:openFolder', async (_event, folderPath: string) => {
    try {
      if (!folderPath || !path.isAbsolute(folderPath)) {
        return { success: false, error: 'Invalid or missing project folder path.' }
      }
      const stat = await fs.stat(folderPath).catch(() => null)
      if (!stat || !stat.isDirectory()) {
        return { success: false, error: 'Project folder does not exist.' }
      }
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
    'project:readAsset',
    async (
      _event,
      folderPath: string,
      subfolder: 'concepts' | 'models' | 'exports',
      filename: string
    ) => {
      try {
        if (!folderPath || !path.isAbsolute(folderPath)) {
          return { success: false, error: 'Invalid project folder path.' }
        }
        const safeSub = ['concepts', 'models', 'exports'].includes(subfolder)
          ? subfolder
          : 'models'
        const safeName = path.basename(filename)
        const filePath = path.join(folderPath, safeSub, safeName)
        const buf = await fs.readFile(filePath)
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
        return { success: true, data: ab }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  ipcMain.handle(
    'project:deleteAsset',
    async (
      _event,
      folderPath: string,
      subfolder: 'concepts' | 'models' | 'exports',
      filename: string
    ) => {
      try {
        if (!folderPath || !path.isAbsolute(folderPath)) {
          return { success: false, error: 'Invalid project folder path.' }
        }
        const safeSub = ['concepts', 'models', 'exports'].includes(subfolder)
          ? subfolder
          : 'models'
        const safeName = path.basename(filename)
        const filePath = path.join(folderPath, safeSub, safeName)
        await fs.rm(filePath, { force: true })
        return { success: true }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    }
  )

  ipcMain.handle('project:listAssets', async (_event, folderPath: string) => {
    const empty = { concepts: [] as string[], models: [] as string[], exports: [] as string[] }
    if (!folderPath || !path.isAbsolute(folderPath)) return empty
    const readDirSafe = async (sub: string) => {
      try {
        const dir = path.join(folderPath, sub)
        const entries = await fs.readdir(dir, { withFileTypes: true })
        const files = await Promise.all(
          entries
            .filter((e) => e.isFile())
            .map(async (e) => {
              const st = await fs.stat(path.join(dir, e.name)).catch(() => null)
              return { name: e.name, mtime: st?.mtimeMs ?? 0 }
            })
        )
        return files.sort((a, b) => b.mtime - a.mtime).map((f) => f.name)
      } catch {
        return []
      }
    }
    const [concepts, models, exports] = await Promise.all([
      readDirSafe('concepts'),
      readDirSafe('models'),
      readDirSafe('exports')
    ])
    return { concepts, models, exports }
  })

  ipcMain.handle(
    'dialog:exportBinaryFile',
    async (
      _event,
      data: ArrayBuffer,
      defaultName: string,
      extension: 'glb' | 'fbx' | 'obj',
      defaultDir?: string
    ) => {
      if (!mainWindow) return { canceled: true }
      const filterMap: Record<'glb' | 'fbx' | 'obj', { name: string; extensions: string[] }> = {
        glb: { name: 'GLB Binary 3D', extensions: ['glb'] },
        fbx: { name: 'Autodesk FBX 7.4', extensions: ['fbx'] },
        obj: { name: 'Wavefront OBJ', extensions: ['obj'] }
      }
      let initialPath = `${defaultName}.${extension}`
      if (defaultDir && path.isAbsolute(defaultDir)) {
        await fs.mkdir(defaultDir, { recursive: true }).catch(() => {})
        initialPath = path.join(defaultDir, `${defaultName}.${extension}`)
      }
      const result = await dialog.showSaveDialog(mainWindow, {
        title: `Export .${extension.toUpperCase()}`,
        defaultPath: initialPath,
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

  const getMcpConfigPath = () => path.join(app.getPath('userData'), 'mcp-config.json')
  const loadMcpConfig = async (): Promise<{ enabled: boolean; port: number }> => {
    try {
      const raw = await fs.readFile(getMcpConfigPath(), 'utf-8')
      const parsed = JSON.parse(raw) as { enabled?: boolean; port?: number }
      const port =
        typeof parsed.port === 'number' && Number.isFinite(parsed.port) && parsed.port > 0 && parsed.port < 65536
          ? Math.round(parsed.port)
          : 3845
      return { enabled: parsed.enabled === true, port }
    } catch {
      return { enabled: false, port: 3845 }
    }
  }
  const saveMcpConfig = async (enabled: boolean, port: number): Promise<void> => {
    await fs.writeFile(getMcpConfigPath(), JSON.stringify({ enabled, port }, null, 2), 'utf-8')
  }

  const initialMcp = await loadMcpConfig()
  mcpServer = new PromptRig3DMcpServer(rendererBridge)
  if (initialMcp.enabled) {
    await mcpServer.start(initialMcp.port)
  }

  ipcMain.handle('mcp:getStatus', () => {
    return mcpServer ? mcpServer.getStatus() : { running: false, port: initialMcp.port, host: '127.0.0.1' }
  })

  ipcMain.handle('mcp:setConfig', async (_event, enabled: boolean, port: number) => {
    const safePort =
      typeof port === 'number' && Number.isFinite(port) && port > 0 && port < 65536
        ? Math.round(port)
        : 3845
    await saveMcpConfig(enabled === true, safePort).catch(() => {})
    if (!mcpServer) return { running: false, port: safePort, host: '127.0.0.1' }
    if (!enabled) {
      await mcpServer.stop()
    } else {
      await mcpServer.restart(safePort)
    }
    return mcpServer.getStatus()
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
      diskFreeGb = await getLocal3DDiskFreeGb()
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

  ipcMain.handle('localEngine:getGpuVramReport', async () => {
    let gpuInfo: { name: string; totalMb: number; usedMb: number; freeMb: number } | null = null
    try {
      const { stdout } = await execFileAsync(
        'nvidia-smi',
        ['--query-gpu=name,memory.total,memory.used,memory.free', '--format=csv,noheader,nounits'],
        { timeout: 2500, windowsHide: true }
      )
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0)
      if (firstLine) {
        const [namePart, totalMbStr, usedMbStr, freeMbStr] = firstLine.split(',').map((s) => s.trim())
        const totalMb = Number(totalMbStr)
        const usedMb = Number(usedMbStr)
        const freeMb = Number(freeMbStr)
        if (namePart && Number.isFinite(totalMb) && totalMb > 0) {
          gpuInfo = {
            name: namePart,
            totalMb,
            usedMb: Number.isFinite(usedMb) ? usedMb : 0,
            freeMb: Number.isFinite(freeMb) ? freeMb : Math.max(0, totalMb - (Number.isFinite(usedMb) ? usedMb : 0))
          }
        }
      }
    } catch {
      gpuInfo = null
    }

    const samples: RawGpuProcessSample[] = []
    if (gpuInfo && process.platform === 'win32') {
      const psScript = [
        '$byPid = @{}',
        "$counters = (Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples",
        'foreach ($c in $counters) {',
        '  if ($c.CookedValue -lt 10485760) { continue }',
        "  $m = [regex]::Match($c.InstanceName, 'pid_(\\d+)')",
        '  if (-not $m.Success) { continue }',
        '  $procId = [int]$m.Groups[1].Value',
        '  if ($byPid.ContainsKey($procId)) { $byPid[$procId] += $c.CookedValue } else { $byPid[$procId] = $c.CookedValue }',
        '}',
        '$rows = foreach ($k in $byPid.Keys) {',
        '  $proc = Get-Process -Id $k -ErrorAction SilentlyContinue',
        '  if (-not $proc) { continue }',
        '  $exePath = ""',
        '  try { $exePath = $proc.Path } catch {}',
        '  [pscustomobject]@{ pid = [int]$k; processName = [string]$proc.ProcessName; exePath = [string]$exePath; windowTitle = [string]$proc.MainWindowTitle; vramMb = [math]::Round($byPid[$k] / 1MB, 1) }',
        '}',
        'ConvertTo-Json -InputObject @($rows) -Compress'
      ].join('; ')

      try {
        const { stdout } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', psScript],
          { timeout: 4500, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }
        )
        const trimmed = stdout.trim()
        if (trimmed) {
          const parsed = JSON.parse(trimmed) as unknown
          const arr = Array.isArray(parsed) ? parsed : [parsed]
          for (const item of arr) {
            if (!item || typeof item !== 'object') continue
            const rec = item as Partial<RawGpuProcessSample>
            if (typeof rec.pid === 'number' && typeof rec.vramMb === 'number') {
              samples.push({
                pid: rec.pid,
                processName: String(rec.processName || ''),
                exePath: rec.exePath ? String(rec.exePath) : undefined,
                windowTitle: rec.windowTitle ? String(rec.windowTitle) : undefined,
                vramMb: rec.vramMb
              })
            }
          }
        }
      } catch {
        // Non-fatal: still return GPU total/used/free
      }
    }

    const selfPids = [process.pid, ...app.getAppMetrics().map((m) => m.pid)]
    const managedPid = getManagedComfyPid()
    const configured = await getConfiguredLocal3DDir().catch(() => null)
    return buildGpuVramReport(gpuInfo, samples, selfPids, {
      pids: managedPid !== null ? [managedPid] : [],
      rootDir: configured?.path
    })
  })

  // Local 3D Engine & Model Pack Manager (ComfyUI)
  ipcMain.handle('local3d:getPacks', () => LOCAL_3D_PACKS)
  ipcMain.handle('local3d:getStorageInfo', () => getLocal3DStorageInfo())
  ipcMain.handle('local3d:openFolder', () => openLocal3DFolder())
  ipcMain.handle('local3d:chooseFolder', () => chooseLocal3DFolder(mainWindow))
  ipcMain.handle('local3d:getStatus', (_event, comfyuiUrl?: string) =>
    getLocal3DEngineStatus(comfyuiUrl)
  )
  ipcMain.handle('local3d:getLogs', () => getLocal3DEngineLogs())
  ipcMain.handle('local3d:startEngine', (_event, opts?: { comfyuiUrl?: string }) =>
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
  ipcMain.handle('app:uninstallSelf', async () => {
    if (!app.isPackaged) {
      return {
        success: false,
        error: 'Uninstall is only available in the installed Windows app (Setup .exe).'
      }
    }
    const exeDir = path.dirname(process.execPath)
    const uninstallerPath = path.join(exeDir, 'Uninstall PromptRig3D.exe')
    const exists = await fs.access(uninstallerPath).then(() => true).catch(() => false)
    if (!exists) {
      return {
        success: false,
        error: 'No installer uninstaller found here (portable version). You can simply delete the .exe file and local-3d-engine folder.'
      }
    }
    const child = spawn(uninstallerPath, [], {
      detached: true,
      stdio: 'ignore',
      cwd: exeDir
    })
    child.unref()
    setTimeout(() => {
      app.quit()
    }, 250)
    return { success: true }
  })

  await createWindow()

  // Auto-update support for packaged builds (active once publish feed / GitHub Releases is configured)
  if (app.isPackaged) {
    const sendUpdateStatus = (payload: {
      state: 'checking' | 'available' | 'downloading' | 'downloaded' | 'none' | 'error'
      version?: string
      percent?: number
      message?: string
    }) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:updateStatus', payload)
      }
    }
    try {
      autoUpdater.autoDownload = true
      autoUpdater.on('checking-for-update', () => {
        sendUpdateStatus({ state: 'checking' })
      })
      autoUpdater.on('update-available', (info) => {
        sendUpdateStatus({ state: 'available', version: info?.version })
      })
      autoUpdater.on('download-progress', (prog) => {
        sendUpdateStatus({
          state: 'downloading',
          percent: Math.round(prog?.percent ?? 0)
        })
      })
      autoUpdater.on('update-downloaded', (info) => {
        sendUpdateStatus({ state: 'downloaded', version: info?.version })
        // Automatically install silently and relaunch so the user never has to restart manually
        setTimeout(() => {
          void stopLocal3DEngine()
            .catch(() => {})
            .finally(() => {
              autoUpdater.quitAndInstall(true, true)
            })
        }, 1500)
      })
      autoUpdater.on('update-not-available', () => {
        sendUpdateStatus({ state: 'none' })
      })
      autoUpdater.on('error', () => {
        // Silent when offline or before a publish feed is configured
        sendUpdateStatus({ state: 'error' })
      })
      void autoUpdater.checkForUpdates().catch(() => {
        // Ignore update check failures on startup
      })
    } catch {
      // Ignore if app-update.yml is not present yet
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow()
    }
  })
})

app.on('before-quit', (event) => {
  if (!gotSingleInstanceLock) return
  if (isQuitting) return
  isQuitting = true
  event.preventDefault()
  const cleanupTasks: Array<Promise<unknown>> = [stopLocal3DEngine()]
  if (mcpServer) {
    cleanupTasks.push(mcpServer.stop())
    mcpServer = null
  }
  if (staticServer) {
    staticServer.close()
    staticServer = null
  }
  void Promise.allSettled(cleanupTasks).finally(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
