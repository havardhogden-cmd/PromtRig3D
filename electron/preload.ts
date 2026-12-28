import { contextBridge, ipcRenderer } from 'electron'

const bridgeApi = {
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

  saveProject: (jsonContent: string, defaultName?: string) =>
    ipcRenderer.invoke('dialog:saveProject', jsonContent, defaultName),

  openProject: () => ipcRenderer.invoke('dialog:openProject'),

  chooseProjectFolder: (projectName?: string) =>
    ipcRenderer.invoke('dialog:chooseProjectFolder', projectName),
  getDefaultProjectsFolder: () => ipcRenderer.invoke('projects:getDefaultFolder'),
  chooseDefaultProjectsFolder: () => ipcRenderer.invoke('projects:chooseDefaultFolder'),
  saveProjectToFolder: (folderPath: string, jsonContent: string) =>
    ipcRenderer.invoke('project:saveToFolder', folderPath, jsonContent),
  deleteProjectFolder: (folderPath: string) =>
    ipcRenderer.invoke('project:deleteFolder', folderPath),
  openProjectFolder: (folderPath: string) =>
    ipcRenderer.invoke('project:openFolder', folderPath),
  saveProjectAsset: (
    folderPath: string,
    subfolder: 'concepts' | 'models' | 'exports',
    filename: string,
    data: ArrayBuffer
  ) => ipcRenderer.invoke('project:saveAsset', folderPath, subfolder, filename, data),
  readProjectAsset: (
    folderPath: string,
    subfolder: 'concepts' | 'models' | 'exports',
    filename: string
  ) => ipcRenderer.invoke('project:readAsset', folderPath, subfolder, filename),
  deleteProjectAsset: (
    folderPath: string,
    subfolder: 'concepts' | 'models' | 'exports',
    filename: string
  ) => ipcRenderer.invoke('project:deleteAsset', folderPath, subfolder, filename),
  listProjectAssets: (folderPath: string) =>
    ipcRenderer.invoke('project:listAssets', folderPath),

  exportBinaryFile: (
    data: ArrayBuffer,
    defaultName: string,
    extension: 'glb' | 'fbx' | 'obj',
    defaultDir?: string
  ) => ipcRenderer.invoke('dialog:exportBinaryFile', data, defaultName, extension, defaultDir),

  getMcpStatus: () => ipcRenderer.invoke('mcp:getStatus'),

  setMcpConfig: (enabled: boolean, port: number) =>
    ipcRenderer.invoke('mcp:setConfig', enabled, port),

  onMcpGetSceneState: (callback: (requestId: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, requestId: string) => callback(requestId)
    ipcRenderer.on('mcp:getSceneState', handler)
    return () => ipcRenderer.removeListener('mcp:getSceneState', handler)
  },
  sendMcpSceneStateResponse: (requestId: string, state: unknown) => {
    ipcRenderer.send('mcp:getSceneState:response', requestId, state)
  },

  onMcpExecuteBuilder: (callback: (requestId: string, payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, requestId: string, payload: unknown) =>
      callback(requestId, payload)
    ipcRenderer.on('mcp:executeBuilder', handler)
    return () => ipcRenderer.removeListener('mcp:executeBuilder', handler)
  },
  sendMcpExecuteBuilderResponse: (requestId: string, result: unknown) => {
    ipcRenderer.send('mcp:executeBuilder:response', requestId, result)
  },

  onMcpTransformObject: (callback: (requestId: string, payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, requestId: string, payload: unknown) =>
      callback(requestId, payload)
    ipcRenderer.on('mcp:transformObject', handler)
    return () => ipcRenderer.removeListener('mcp:transformObject', handler)
  },
  sendMcpTransformObjectResponse: (requestId: string, result: unknown) => {
    ipcRenderer.send('mcp:transformObject:response', requestId, result)
  },

  onMcpExportModel: (callback: (requestId: string, payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, requestId: string, payload: unknown) =>
      callback(requestId, payload)
    ipcRenderer.on('mcp:exportModel', handler)
    return () => ipcRenderer.removeListener('mcp:exportModel', handler)
  },
  sendMcpExportModelResponse: (requestId: string, result: unknown) => {
    ipcRenderer.send('mcp:exportModel:response', requestId, result)
  },

  getSystemResources: () => ipcRenderer.invoke('localEngine:getSystemResources'),
  getGpuVramReport: () => ipcRenderer.invoke('localEngine:getGpuVramReport'),

  getLocal3DPacks: () => ipcRenderer.invoke('local3d:getPacks'),
  getLocal3DStorageInfo: () => ipcRenderer.invoke('local3d:getStorageInfo'),
  openLocal3DFolder: () => ipcRenderer.invoke('local3d:openFolder'),
  chooseLocal3DFolder: () => ipcRenderer.invoke('local3d:chooseFolder'),
  getLocal3DEngineStatus: (comfyuiUrl?: string) => ipcRenderer.invoke('local3d:getStatus', comfyuiUrl),
  getLocal3DEngineLogs: () => ipcRenderer.invoke('local3d:getLogs'),
  startLocal3DEngine: (opts?: { comfyuiUrl?: string }) =>
    ipcRenderer.invoke('local3d:startEngine', opts),
  stopLocal3DEngine: () => ipcRenderer.invoke('local3d:stopEngine'),
  installLocal3DPack: (packId: string) => ipcRenderer.invoke('local3d:installPack', packId),
  cancelLocal3DInstall: (packId: string) => ipcRenderer.invoke('local3d:cancelInstall', packId),
  uninstallLocal3DPack: (packId: string) => ipcRenderer.invoke('local3d:uninstallPack', packId),
  uninstallAllLocal3D: () => ipcRenderer.invoke('local3d:uninstallAll'),
  uninstallApp: () => ipcRenderer.invoke('app:uninstallSelf'),
  onUpdateStatus: (callback: (payload: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: unknown) => callback(payload)
    ipcRenderer.on('app:updateStatus', handler)
    return () => ipcRenderer.removeListener('app:updateStatus', handler)
  },
  onLocal3DProgress: (callback: (progress: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: unknown) => callback(progress)
    ipcRenderer.on('local3d:progress', handler)
    return () => ipcRenderer.removeListener('local3d:progress', handler)
  }
}

contextBridge.exposeInMainWorld('promptrig3d', bridgeApi)
