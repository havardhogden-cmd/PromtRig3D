import { contextBridge, ipcRenderer } from 'electron'

const bridgeApi = {
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

  saveProject: (jsonContent: string, defaultName?: string) =>
    ipcRenderer.invoke('dialog:saveProject', jsonContent, defaultName),

  openProject: () => ipcRenderer.invoke('dialog:openProject'),

  chooseProjectFolder: (projectName?: string) =>
    ipcRenderer.invoke('dialog:chooseProjectFolder', projectName),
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

  exportBinaryFile: (data: ArrayBuffer, defaultName: string, extension: 'glb' | 'fbx' | 'obj') =>
    ipcRenderer.invoke('dialog:exportBinaryFile', data, defaultName, extension),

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

  checkLocalEngineStatus: () => ipcRenderer.invoke('localEngine:checkStatus'),
  installLocalEngine: () => ipcRenderer.invoke('localEngine:installAndStart'),
  pullLocalModel: (modelTag: string) => ipcRenderer.invoke('localEngine:pullModel', modelTag),
  createCustom3DModelProfile: (baseModel?: string) =>
    ipcRenderer.invoke('localEngine:createCustom3DModelProfile', baseModel),
  onLocalEngineProgress: (callback: (progress: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: unknown) => callback(progress)
    ipcRenderer.on('localEngine:progress', handler)
    return () => ipcRenderer.removeListener('localEngine:progress', handler)
  },
  getSystemResources: () => ipcRenderer.invoke('localEngine:getSystemResources'),
  getLoadedLocalModels: () => ipcRenderer.invoke('localEngine:getLoadedModels'),
  unloadLocalModel: (modelTag: string) => ipcRenderer.invoke('localEngine:unloadModel', modelTag),
  stopLocalEngine: () => ipcRenderer.invoke('localEngine:stopEngine'),
  getLocalModelStoragePath: () => ipcRenderer.invoke('localEngine:getModelStoragePath'),
  openLocalModelFolder: () => ipcRenderer.invoke('localEngine:openModelFolder'),
  chooseLocalModelFolder: () => ipcRenderer.invoke('localEngine:chooseModelFolder'),
  deleteLocalModel: (modelTag: string) => ipcRenderer.invoke('localEngine:deleteModel', modelTag),

  getLocal3DPacks: () => ipcRenderer.invoke('local3d:getPacks'),
  getLocal3DStorageInfo: () => ipcRenderer.invoke('local3d:getStorageInfo'),
  openLocal3DFolder: () => ipcRenderer.invoke('local3d:openFolder'),
  chooseLocal3DFolder: () => ipcRenderer.invoke('local3d:chooseFolder'),
  getLocal3DEngineStatus: (comfyuiUrl?: string) => ipcRenderer.invoke('local3d:getStatus', comfyuiUrl),
  getLocal3DEngineLogs: () => ipcRenderer.invoke('local3d:getLogs'),
  startLocal3DEngine: (opts?: { comfyuiUrl?: string; ejectOllama?: boolean; ollamaUrl?: string }) =>
    ipcRenderer.invoke('local3d:startEngine', opts),
  stopLocal3DEngine: () => ipcRenderer.invoke('local3d:stopEngine'),
  installLocal3DPack: (packId: string) => ipcRenderer.invoke('local3d:installPack', packId),
  cancelLocal3DInstall: (packId: string) => ipcRenderer.invoke('local3d:cancelInstall', packId),
  uninstallLocal3DPack: (packId: string) => ipcRenderer.invoke('local3d:uninstallPack', packId),
  uninstallAllLocal3D: () => ipcRenderer.invoke('local3d:uninstallAll'),
  onLocal3DProgress: (callback: (progress: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: unknown) => callback(progress)
    ipcRenderer.on('local3d:progress', handler)
    return () => ipcRenderer.removeListener('local3d:progress', handler)
  }
}

contextBridge.exposeInMainWorld('promptrig3d', bridgeApi)
contextBridge.exposeInMainWorld('forge3d', bridgeApi)
