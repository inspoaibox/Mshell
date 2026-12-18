import { contextBridge, ipcRenderer } from 'electron'

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // SSH operations
  ssh: {
    protectInput: (id: string, token: string, enabled: boolean) => ipcRenderer.invoke('ssh:protectInput', id, token, enabled),
    connect: (id: string, options: any) => ipcRenderer.invoke('ssh:connect', id, options),
    disconnect: (id: string) => ipcRenderer.invoke('ssh:disconnect', id),
    write: (id: string, data: string, sensitive = false) => ipcRenderer.send('ssh:write', id, data, sensitive),
    executeCommand: (id: string, command: string, timeout?: number) =>
      ipcRenderer.invoke('ssh:executeCommand', id, command, timeout),
    getCurrentDirectory: (id: string) => ipcRenderer.invoke('ssh:getCurrentDirectory', id),
    completePath: (id: string, input: string, cwd?: string) => ipcRenderer.invoke('ssh:completePath', id, input, cwd),
    resize: (id: string, cols: number, rows: number) =>
      ipcRenderer.send('ssh:resize', id, cols, rows),
    getConnection: (id: string) => ipcRenderer.invoke('ssh:getConnection', id),
    getAllConnections: () => ipcRenderer.invoke('ssh:getAllConnections'),
    cancelReconnect: (id: string) => ipcRenderer.invoke('ssh:cancelReconnect', id),
    setReconnectConfig: (id: string, maxAttempts: number, interval: number) =>
      ipcRenderer.invoke('ssh:setReconnectConfig', id, maxAttempts, interval),
    testProxy: (proxyConfig: any) => ipcRenderer.invoke('ssh:testProxy', proxyConfig),
    testProxyJump: (proxyJumpConfig: any, underlyingProxy?: any, target?: { host: string; port: number }) =>
      ipcRenderer.invoke('ssh:testProxyJump', proxyJumpConfig, underlyingProxy, target),
    // 返回取消订阅函数，防止内存泄漏
    onData: (callback: (id: string, data: string) => void) => {
      const listener = (_event: any, id: string, data: string) => callback(id, data)
      ipcRenderer.on('ssh:data', listener)
      return () => ipcRenderer.removeListener('ssh:data', listener)
    },
    onError: (callback: (id: string, error: string) => void) => {
      const listener = (_event: any, id: string, error: string) => callback(id, error)
      ipcRenderer.on('ssh:error', listener)
      return () => ipcRenderer.removeListener('ssh:error', listener)
    },
    onClose: (callback: (id: string, details?: any) => void) => {
      const listener = (_event: any, id: string, details?: any) => callback(id, details)
      ipcRenderer.on('ssh:close', listener)
      return () => ipcRenderer.removeListener('ssh:close', listener)
    },
    onReconnecting: (callback: (id: string, attempt: number, maxAttempts: number) => void) => {
      const listener = (_event: any, id: string, attempt: number, maxAttempts: number) =>
        callback(id, attempt, maxAttempts)
      ipcRenderer.on('ssh:reconnecting', listener)
      return () => ipcRenderer.removeListener('ssh:reconnecting', listener)
    },
    onReconnected: (callback: (id: string) => void) => {
      const listener = (_event: any, id: string) => callback(id)
      ipcRenderer.on('ssh:reconnected', listener)
      return () => ipcRenderer.removeListener('ssh:reconnected', listener)
    },
    onReconnectFailed: (callback: (id: string, reason: string) => void) => {
      const listener = (_event: any, id: string, reason: string) => callback(id, reason)
      ipcRenderer.on('ssh:reconnect-failed', listener)
      return () => ipcRenderer.removeListener('ssh:reconnect-failed', listener)
    }
  },

  // Session operations
  session: {
    getAll: () => ipcRenderer.invoke('session:getAll'),
    search: (query: string) => ipcRenderer.invoke('session:search', query),
    get: (id: string) => ipcRenderer.invoke('session:get', id),
    create: (config: any) => ipcRenderer.invoke('session:create', config),
    update: (id: string, updates: any) => ipcRenderer.invoke('session:update', id, updates),
    updateOrder: (id: string, action: import('../src/types/session').SessionOrderAction) =>
      ipcRenderer.invoke('session:updateOrder', id, action),
    delete: (id: string) => ipcRenderer.invoke('session:delete', id),
    export: (filePath: string) => ipcRenderer.invoke('session:export', filePath),
    import: (filePath: string) => ipcRenderer.invoke('session:import', filePath),
    createGroup: (name: string, description?: string) =>
      ipcRenderer.invoke('session:createGroup', name, description),
    getAllGroups: () => ipcRenderer.invoke('session:getAllGroups'),
    updateGroupOrder: (groupId: string, action: import('../src/types/session').SessionGroupOrderAction) =>
      ipcRenderer.invoke('session:updateGroupOrder', groupId, action),
    addToGroup: (sessionId: string, groupId: string) =>
      ipcRenderer.invoke('session:addToGroup', sessionId, groupId),
    renameGroup: (groupId: string, newName: string) =>
      ipcRenderer.invoke('session:renameGroup', groupId, newName),
    deleteGroup: (groupId: string) => ipcRenderer.invoke('session:deleteGroup', groupId)
  },

  // SFTP operations
  sftp: {
    connect: (connectionId: string, options: any) =>
      ipcRenderer.invoke('sftp:connect', connectionId, options),
    init: (connectionId: string) => ipcRenderer.invoke('sftp:init', connectionId),
    listDirectory: (connectionId: string, path: string) =>
      ipcRenderer.invoke('sftp:listDirectory', connectionId, path),
    uploadFile: (
      connectionId: string,
      localPath: string,
      remotePath: string,
      options?: { resumeFromExisting?: boolean; taskId?: string }
    ) => ipcRenderer.invoke('sftp:uploadFile', connectionId, localPath, remotePath, options),
    downloadFile: (
      connectionId: string,
      remotePath: string,
      localPath: string,
      options?: { resumeFromExisting?: boolean; taskId?: string }
    ) => ipcRenderer.invoke('sftp:downloadFile', connectionId, remotePath, localPath, options),
    createDirectory: (connectionId: string, path: string) =>
      ipcRenderer.invoke('sftp:createDirectory', connectionId, path),
    deleteFile: (connectionId: string, path: string) =>
      ipcRenderer.invoke('sftp:deleteFile', connectionId, path),
    renameFile: (connectionId: string, oldPath: string, newPath: string) =>
      ipcRenderer.invoke('sftp:renameFile', connectionId, oldPath, newPath),
    changePermissions: (connectionId: string, path: string, mode: number) =>
      ipcRenderer.invoke('sftp:changePermissions', connectionId, path, mode),
    getAllTasks: () => ipcRenderer.invoke('sftp:getAllTasks'),
    cancelTask: (taskId: string) => ipcRenderer.invoke('sftp:cancelTask', taskId),
    uploadFiles: (
      connectionId: string,
      files: Array<{
        localPath: string
        remotePath: string
        taskId?: string
        resumeFromExisting?: boolean
      }>
    ) => ipcRenderer.invoke('sftp:uploadFiles', connectionId, files),
    downloadFiles: (
      connectionId: string,
      files: Array<{
        remotePath: string
        localPath: string
        taskId?: string
        resumeFromExisting?: boolean
      }>
    ) => ipcRenderer.invoke('sftp:downloadFiles', connectionId, files),
    deleteFiles: (connectionId: string, filePaths: string[]) =>
      ipcRenderer.invoke('sftp:deleteFiles', connectionId, filePaths),
    deleteDirectories: (connectionId: string, dirPaths: string[]) =>
      ipcRenderer.invoke('sftp:deleteDirectories', connectionId, dirPaths),
    pauseTransfer: (taskId: string) => ipcRenderer.invoke('sftp:pauseTransfer', taskId),
    resumeTransfer: (connectionId: string, taskId: string) =>
      ipcRenderer.invoke('sftp:resumeTransfer', connectionId, taskId),
    getIncompleteTransfers: (connectionId?: string) =>
      ipcRenderer.invoke('sftp:getIncompleteTransfers', connectionId),
    getTransferRecord: (taskId: string) => ipcRenderer.invoke('sftp:getTransferRecord', taskId),
    getAllTransferRecords: () => ipcRenderer.invoke('sftp:getAllTransferRecords'),
    deleteTransferRecord: (taskId: string) =>
      ipcRenderer.invoke('sftp:deleteTransferRecord', taskId),
    cleanupCompletedRecords: () => ipcRenderer.invoke('sftp:cleanupCompletedRecords'),
    readFile: (connectionId: string, filePath: string) =>
      ipcRenderer.invoke('sftp:readFile', connectionId, filePath),
    readFileBuffer: (connectionId: string, filePath: string) =>
      ipcRenderer.invoke('sftp:readFileBuffer', connectionId, filePath),
    readFilePreview: (connectionId: string, filePath: string, maxBytes: number) =>
      ipcRenderer.invoke('sftp:readFilePreview', connectionId, filePath, maxBytes),
    realpath: (connectionId: string, path: string) =>
      ipcRenderer.invoke('sftp:realpath', connectionId, path),
    writeFile: (connectionId: string, filePath: string, content: string) =>
      ipcRenderer.invoke('sftp:writeFile', connectionId, filePath, content),
    createFile: (connectionId: string, filePath: string) =>
      ipcRenderer.invoke('sftp:createFile', connectionId, filePath),
    copyFile: (connectionId: string, sourcePath: string, targetPath: string) =>
      ipcRenderer.invoke('sftp:copyFile', connectionId, sourcePath, targetPath),
    chmod: (connectionId: string, path: string, mode: number) =>
      ipcRenderer.invoke('sftp:chmod', connectionId, path, mode),
    startDrag: (connectionId: string, remotePath: string, fileName: string) =>
      ipcRenderer.invoke('sftp:startDrag', connectionId, remotePath, fileName),
    compress: (connectionId: string, sourcePath: string, archivePath: string) =>
      ipcRenderer.invoke('sftp:compress', connectionId, sourcePath, archivePath),
    compressMultiple: (connectionId: string, sourcePaths: string[], archivePath: string) =>
      ipcRenderer.invoke('sftp:compressMultiple', connectionId, sourcePaths, archivePath),
    extract: (connectionId: string, archivePath: string, targetDir: string) =>
      ipcRenderer.invoke('sftp:extract', connectionId, archivePath, targetDir),
    onProgress: (callback: (taskId: string, progress: any) => void) => {
      const listener = (_event: any, taskId: string, progress: any) => callback(taskId, progress)
      ipcRenderer.on('sftp:progress', listener)
      return () => ipcRenderer.removeListener('sftp:progress', listener)
    },
    onStarted: (callback: (taskId: string, record: any) => void) => {
      const listener = (_event: any, taskId: string, record: any) => callback(taskId, record)
      ipcRenderer.on('sftp:started', listener)
      return () => ipcRenderer.removeListener('sftp:started', listener)
    },
    onComplete: (callback: (taskId: string) => void) => {
      const listener = (_event: any, taskId: string) => callback(taskId)
      ipcRenderer.on('sftp:complete', listener)
      return () => ipcRenderer.removeListener('sftp:complete', listener)
    },
    onError: (callback: (taskId: string, error: string) => void) => {
      const listener = (_event: any, taskId: string, error: string) => callback(taskId, error)
      ipcRenderer.on('sftp:error', listener)
      return () => ipcRenderer.removeListener('sftp:error', listener)
    },
    onPaused: (callback: (taskId: string) => void) => {
      const listener = (_event: any, taskId: string) => callback(taskId)
      ipcRenderer.on('sftp:paused', listener)
      return () => ipcRenderer.removeListener('sftp:paused', listener)
    },
    onCancelled: (callback: (taskId: string) => void) => {
      const listener = (_event: any, taskId: string) => callback(taskId)
      ipcRenderer.on('sftp:cancelled', listener)
      return () => ipcRenderer.removeListener('sftp:cancelled', listener)
    }
  },

  // Settings operations
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (updates: any) => ipcRenderer.invoke('settings:update', updates),
    reset: () => ipcRenderer.invoke('settings:reset'),
    onChange: (callback: (settings: any) => void) => {
      const listener = (_event: any, settings: any) => callback(settings)
      ipcRenderer.on('settings:changed', listener)
      return () => ipcRenderer.removeListener('settings:changed', listener)
    }
  },

  // 本机 Agent/MCP 安全接入服务
  mcp: {
    getStatus: () => ipcRenderer.invoke('mcp:getStatus'),
    getConfig: () => ipcRenderer.invoke('mcp:getConfig'),
    start: () => ipcRenderer.invoke('mcp:start'),
    stop: () => ipcRenderer.invoke('mcp:stop'),
    setWriteEnabled: (enabled: boolean) => ipcRenderer.invoke('mcp:setWriteEnabled', enabled),
    setPermissionMode: (
      mode: 'query' | 'confirm' | 'execute',
      options?: { durationMinutes?: number }
    ) => ipcRenderer.invoke('mcp:setPermissionMode', mode, options),
    resolveApproval: (approvalId: string, approved: boolean, options?: unknown) =>
      ipcRenderer.invoke('mcp:resolveApproval', approvalId, approved, options),
    setPort: (port: number) => ipcRenderer.invoke('mcp:setPort', port),
    setProtectSecrets: (enabled: boolean) => ipcRenderer.invoke('mcp:setProtectSecrets', enabled),
    testConnection: () => ipcRenderer.invoke('mcp:testConnection'),
    getActivity: () => ipcRenderer.invoke('mcp:getActivity'),
    clearActivity: () => ipcRenderer.invoke('mcp:clearActivity'),
    getClients: () => ipcRenderer.invoke('mcp:getClients'),
    getClientSnippets: () => ipcRenderer.invoke('mcp:getClientSnippets'),
    writeClientConfig: (client: 'claude' | 'codex' | 'cursor', options?: { dryRun?: boolean }) =>
      ipcRenderer.invoke('mcp:writeClientConfig', client, options),
    onActivity: (callback: (entry: any) => void) => {
      const listener = (_event: any, entry: any) => callback(entry)
      ipcRenderer.on('mcp:activity', listener)
      return () => ipcRenderer.removeListener('mcp:activity', listener)
    },
    onStatusChange: (callback: (status: any) => void) => {
      const listener = (_event: any, status: any) => callback(status)
      ipcRenderer.on('mcp:status', listener)
      return () => ipcRenderer.removeListener('mcp:status', listener)
    },
    onApprovalRequest: (callback: (request: any) => void) => {
      const listener = (_event: any, request: any) => callback(request)
      ipcRenderer.on('mcp:approval-request', listener)
      return () => ipcRenderer.removeListener('mcp:approval-request', listener)
    },
    onApprovalClosed: (callback: (event: any) => void) => {
      const listener = (_event: any, event: any) => callback(event)
      ipcRenderer.on('mcp:approval-closed', listener)
      return () => ipcRenderer.removeListener('mcp:approval-closed', listener)
    },
    regenerateToken: () => ipcRenderer.invoke('mcp:regenerateToken')
  },

  // Log operations
  logs: {
    get: (filter?: any) => ipcRenderer.invoke('log:getLogs', filter),
    clear: () => ipcRenderer.invoke('log:clearLogs'),
    enableSession: (sessionId: string) => ipcRenderer.invoke('log:enableSessionLogging', sessionId),
    disableSession: (sessionId: string) =>
      ipcRenderer.invoke('log:disableSessionLogging', sessionId)
  },

  // Known hosts operations
  knownHosts: {
    verify: (host: string, port: number, keyType: string, key: string) =>
      ipcRenderer.invoke('ssh:verifyHost', host, port, keyType, key),
    add: (host: string, port: number, keyType: string, key: string) =>
      ipcRenderer.invoke('ssh:addHost', host, port, keyType, key),
    getAll: () => ipcRenderer.invoke('ssh:getKnownHosts'),
    remove: (host: string, port: number) => ipcRenderer.invoke('ssh:removeHost', host, port)
  },

  // Shortcut events
  onShortcut: (event: string, callback: (...args: any[]) => void) => {
    const listener = (_event: any, ...args: any[]) => callback(...args)
    ipcRenderer.on(`shortcut:${event}`, listener)
    return () => ipcRenderer.removeListener(`shortcut:${event}`, listener)
  },

  // Dialog operations
  dialog: {
    openFile: (options?: any) => ipcRenderer.invoke('dialog:openFile', options),
    openFiles: (options?: any) => ipcRenderer.invoke('dialog:openFiles', options),
    saveFile: (options?: any) => ipcRenderer.invoke('dialog:saveFile', options),
    openDirectory: (options?: any) => ipcRenderer.invoke('dialog:openDirectory', options),
    showContextMenu: (menuItems: any[]) => ipcRenderer.invoke('dialog:showContextMenu', menuItems)
  },

  terminalBackground: {
    selectImage: () => ipcRenderer.invoke('terminalBackground:selectImage')
  },

  // Local file system operations
  fs: {
    readDirectory: (dirPath: string) => ipcRenderer.invoke('fs:readDirectory', dirPath),
    createDirectory: (dirPath: string) => ipcRenderer.invoke('fs:createDirectory', dirPath),
    deleteFile: (filePath: string) => ipcRenderer.invoke('fs:deleteFile', filePath),
    rename: (oldPath: string, newPath: string) => ipcRenderer.invoke('fs:rename', oldPath, newPath),
    stat: (filePath: string) => ipcRenderer.invoke('fs:stat', filePath),
    listDrives: () => ipcRenderer.invoke('fs:listDrives'),
    writeFile: (filePath: string, content: string) =>
      ipcRenderer.invoke('fs:writeFile', filePath, content),
    compress: (sourcePath: string, archivePath: string) =>
      ipcRenderer.invoke('fs:compress', sourcePath, archivePath),
    compressMultiple: (sourcePaths: string[], archivePath: string) =>
      ipcRenderer.invoke('fs:compressMultiple', sourcePaths, archivePath),
    extract: (archivePath: string, targetDir: string) =>
      ipcRenderer.invoke('fs:extract', archivePath, targetDir)
  },

  // Docker operations
  docker: {
    getOverview: (connectionId: string) => ipcRenderer.invoke('docker:getOverview', connectionId),
    install: (connectionId: string) => ipcRenderer.invoke('docker:install', connectionId),
    cleanupUnused: (connectionId: string) =>
      ipcRenderer.invoke('docker:cleanupUnused', connectionId),
    containerAction: (connectionId: string, action: string, containerId: string, options?: any) =>
      ipcRenderer.invoke('docker:containerAction', connectionId, action, containerId, options),
    containerBatchAction: (
      connectionId: string,
      action: string,
      containerIds: string[],
      options?: any
    ) =>
      ipcRenderer.invoke('docker:containerBatchAction', connectionId, action, containerIds, options)
  },

  // Fail2Ban operations
  fail2ban: {
    getOverview: (connectionId: string) => ipcRenderer.invoke('fail2ban:getOverview', connectionId),
    install: (connectionId: string) => ipcRenderer.invoke('fail2ban:install', connectionId),
    enableSshd: (connectionId: string, config: unknown) =>
      ipcRenderer.invoke('fail2ban:enableSshd', connectionId, config),
    disableSshd: (connectionId: string) => ipcRenderer.invoke('fail2ban:disableSshd', connectionId),
    unban: (connectionId: string, jail: string, ip: string) =>
      ipcRenderer.invoke('fail2ban:unban', connectionId, jail, ip)
  },

  // Port forward operations
  portForward: {
    getAll: (sessionId: string) => ipcRenderer.invoke('portForward:getAll', sessionId),
    add: (sessionId: string, connectionId: string, config: any) =>
      ipcRenderer.invoke('portForward:add', sessionId, connectionId, config),
    start: (sessionId: string, connectionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:start', sessionId, connectionId, forwardId),
    stop: (sessionId: string, connectionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:stop', sessionId, connectionId, forwardId),
    delete: (sessionId: string, connectionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:delete', sessionId, connectionId, forwardId),
    update: (forwardId: string, updates: any) =>
      ipcRenderer.invoke('portForward:update', forwardId, updates),
    getTrafficStats: (forwardId: string) =>
      ipcRenderer.invoke('portForward:getTrafficStats', forwardId),
    getAllTrafficStats: () => ipcRenderer.invoke('portForward:getAllTrafficStats'),
    resetTrafficStats: (forwardId: string) =>
      ipcRenderer.invoke('portForward:resetTrafficStats', forwardId),
    getSystemPersistencePlan: (sessionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:getSystemPersistencePlan', sessionId, forwardId),
    getSystemPersistenceStatus: (sessionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:getSystemPersistenceStatus', sessionId, forwardId),
    installSystemPersistence: (sessionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:installSystemPersistence', sessionId, forwardId),
    uninstallSystemPersistence: (sessionId: string, forwardId: string) =>
      ipcRenderer.invoke('portForward:uninstallSystemPersistence', sessionId, forwardId),
    createTemplate: (data: any) => ipcRenderer.invoke('portForward:createTemplate', data),
    getAllTemplates: () => ipcRenderer.invoke('portForward:getAllTemplates'),
    getTemplate: (id: string) => ipcRenderer.invoke('portForward:getTemplate', id),
    updateTemplate: (id: string, updates: any) =>
      ipcRenderer.invoke('portForward:updateTemplate', id, updates),
    deleteTemplate: (id: string) => ipcRenderer.invoke('portForward:deleteTemplate', id),
    getTemplatesByTag: (tag: string) => ipcRenderer.invoke('portForward:getTemplatesByTag', tag),
    searchTemplates: (query: string) => ipcRenderer.invoke('portForward:searchTemplates', query),
    createFromTemplate: (templateId: string, sessionId: string) =>
      ipcRenderer.invoke('portForward:createFromTemplate', templateId, sessionId),
    autoStart: (sessionId: string, connectionId: string) =>
      ipcRenderer.invoke('portForward:autoStart', sessionId, connectionId)
  },

  // Snippet operations
  snippet: {
    getAll: () => ipcRenderer.invoke('snippet:getAll'),
    get: (id: string) => ipcRenderer.invoke('snippet:get', id),
    create: (data: any) => ipcRenderer.invoke('snippet:create', data),
    update: (id: string, updates: any) => ipcRenderer.invoke('snippet:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('snippet:delete', id),
    incrementUsage: (id: string) => ipcRenderer.invoke('snippet:incrementUsage', id),
    setPinned: (id: string, pinned: boolean) => ipcRenderer.invoke('snippet:setPinned', id, pinned),
    getByCategory: (category: string) => ipcRenderer.invoke('snippet:getByCategory', category),
    getByTag: (tag: string) => ipcRenderer.invoke('snippet:getByTag', tag),
    search: (query: string) => ipcRenderer.invoke('snippet:search', query),
    searchByShortcut: (prefix: string) => ipcRenderer.invoke('snippet:searchByShortcut', prefix),
    getByShortcut: (shortcut: string) => ipcRenderer.invoke('snippet:getByShortcut', shortcut),
    getAllWithShortcut: () => ipcRenderer.invoke('snippet:getAllWithShortcut'),
    export: (filePath: string) => ipcRenderer.invoke('snippet:export', filePath),
    import: (filePath: string) => ipcRenderer.invoke('snippet:import', filePath),
    replaceVariables: (command: string, values: Record<string, string>) =>
      ipcRenderer.invoke('snippet:replaceVariables', command, values),
    extractVariables: (command: string) => ipcRenderer.invoke('snippet:extractVariables', command),
    getPredefinedVariables: () => ipcRenderer.invoke('snippet:getPredefinedVariables')
  },

  // Command History operations
  commandHistory: {
    add: (data: any) => ipcRenderer.invoke('commandHistory:add', data),
    getAll: (limit?: number) => ipcRenderer.invoke('commandHistory:getAll', limit),
    getPanelData: (limit?: number, mostUsedLimit?: number) =>
      ipcRenderer.invoke('commandHistory:getPanelData', limit, mostUsedLimit),
    getBySession: (sessionId: string) =>
      ipcRenderer.invoke('commandHistory:getBySession', sessionId),
    search: (query: string, sessionId?: string) =>
      ipcRenderer.invoke('commandHistory:search', query, sessionId),
    getFavorites: () => ipcRenderer.invoke('commandHistory:getFavorites'),
    toggleFavorite: (id: string) => ipcRenderer.invoke('commandHistory:toggleFavorite', id),
    getMostUsed: (limit?: number) => ipcRenderer.invoke('commandHistory:getMostUsed', limit),
    getRecentUnique: (limit?: number) =>
      ipcRenderer.invoke('commandHistory:getRecentUnique', limit),
    onChanged: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('commandHistory:changed', listener)
      return () => ipcRenderer.removeListener('commandHistory:changed', listener)
    },
    getToday: () => ipcRenderer.invoke('commandHistory:getToday'),
    getByTimeRange: (startDate: string, endDate: string) =>
      ipcRenderer.invoke('commandHistory:getByTimeRange', startDate, endDate),
    export: (filePath: string) => ipcRenderer.invoke('commandHistory:export', filePath),
    clearSession: (sessionId: string) =>
      ipcRenderer.invoke('commandHistory:clearSession', sessionId),
    clearAll: (keepFavorites?: boolean) =>
      ipcRenderer.invoke('commandHistory:clearAll', keepFavorites),
    getStatistics: () => ipcRenderer.invoke('commandHistory:getStatistics'),
    delete: (id: string) => ipcRenderer.invoke('commandHistory:delete', id)
  },

  // Connection Statistics operations
  connectionStats: {
    start: (sessionId: string, sessionName: string) =>
      ipcRenderer.invoke('connectionStats:start', sessionId, sessionName),
    end: (sessionId: string) => ipcRenderer.invoke('connectionStats:end', sessionId),
    updateTraffic: (sessionId: string, bytesIn: number, bytesOut: number) =>
      ipcRenderer.invoke('connectionStats:updateTraffic', sessionId, bytesIn, bytesOut),
    incrementCommand: (sessionId: string) =>
      ipcRenderer.invoke('connectionStats:incrementCommand', sessionId),
    getBySession: (sessionId: string) =>
      ipcRenderer.invoke('connectionStats:getBySession', sessionId),
    getAll: () => ipcRenderer.invoke('connectionStats:getAll'),
    getTotalDuration: (sessionId?: string) =>
      ipcRenderer.invoke('connectionStats:getTotalDuration', sessionId),
    getTotalTraffic: (sessionId?: string) =>
      ipcRenderer.invoke('connectionStats:getTotalTraffic', sessionId),
    getAverageDuration: (sessionId?: string) =>
      ipcRenderer.invoke('connectionStats:getAverageDuration', sessionId),
    getRecent: (limit?: number) => ipcRenderer.invoke('connectionStats:getRecent', limit),
    getToday: () => ipcRenderer.invoke('connectionStats:getToday'),
    getWeek: () => ipcRenderer.invoke('connectionStats:getWeek'),
    getMonth: () => ipcRenderer.invoke('connectionStats:getMonth'),
    getSummary: () => ipcRenderer.invoke('connectionStats:getSummary'),
    cleanup: () => ipcRenderer.invoke('connectionStats:cleanup')
  },

  // Session Template operations
  sessionTemplate: {
    getAll: () => ipcRenderer.invoke('sessionTemplate:getAll'),
    get: (id: string) => ipcRenderer.invoke('sessionTemplate:get', id),
    create: (data: any) => ipcRenderer.invoke('sessionTemplate:create', data),
    update: (id: string, updates: any) => ipcRenderer.invoke('sessionTemplate:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('sessionTemplate:delete', id),
    getByTag: (tag: string) => ipcRenderer.invoke('sessionTemplate:getByTag', tag),
    getByProvider: (provider: string) =>
      ipcRenderer.invoke('sessionTemplate:getByProvider', provider),
    search: (query: string) => ipcRenderer.invoke('sessionTemplate:search', query),
    getAllTags: () => ipcRenderer.invoke('sessionTemplate:getAllTags'),
    getAllProviders: () => ipcRenderer.invoke('sessionTemplate:getAllProviders'),
    createSession: (templateId: string, overrides?: any) =>
      ipcRenderer.invoke('sessionTemplate:createSession', templateId, overrides),
    export: (filePath: string, templateIds?: string[]) =>
      ipcRenderer.invoke('sessionTemplate:export', filePath, templateIds),
    import: (filePath: string) => ipcRenderer.invoke('sessionTemplate:import', filePath),
    duplicate: (id: string, newName?: string) =>
      ipcRenderer.invoke('sessionTemplate:duplicate', id, newName)
  },

  // Backup operations
  backup: {
    getConfig: () => ipcRenderer.invoke('backup:getConfig'),
    updateConfig: (updates: any) => ipcRenderer.invoke('backup:updateConfig', updates),
    create: (password: string, filePath?: string) =>
      ipcRenderer.invoke('backup:create', password, filePath),
    restore: (filePath: string, password: string) =>
      ipcRenderer.invoke('backup:restore', filePath, password),
    apply: (backupData: any, options: any) =>
      ipcRenderer.invoke('backup:apply', backupData, options),
    list: () => ipcRenderer.invoke('backup:list'),
    delete: (filePath: string) => ipcRenderer.invoke('backup:delete', filePath),
    selectSavePath: (defaultPath?: string) =>
      ipcRenderer.invoke('backup:selectSavePath', defaultPath),
    selectOpenPath: () => ipcRenderer.invoke('backup:selectOpenPath'),
    selectDirectory: () => ipcRenderer.invoke('backup:selectDirectory')
  },

  // Log operations
  log: {
    getLogs: (filter?: any) => ipcRenderer.invoke('log:getLogs', filter),
    clearLogs: () => ipcRenderer.invoke('log:clearLogs'),
    enableSessionLogging: (sessionId: string) =>
      ipcRenderer.invoke('log:enableSessionLogging', sessionId),
    disableSessionLogging: (sessionId: string) =>
      ipcRenderer.invoke('log:disableSessionLogging', sessionId)
  },

  // App info
  app: {
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
    getDownloadsPath: () => ipcRenderer.invoke('app:getDownloadsPath'),
    setToolDockOpen: (open: boolean, width?: number) =>
      ipcRenderer.invoke('toolDock:setOpen', open, width)
  },

  // Server Monitor operations
  firewall: {
    inspect: (id: string) => ipcRenderer.invoke('firewall:inspect', id),
    apply: (id: string, action: unknown, context: unknown) => ipcRenderer.invoke('firewall:apply', id, action, context),
    confirm: (id: string, token: string) => ipcRenderer.invoke('firewall:confirm', id, token),
    onChanged: (callback: (id: string) => void) => {
      const listener = (_event: unknown, id: string) => callback(id)
      ipcRenderer.on('firewall:changed', listener)
      return () => ipcRenderer.removeListener('firewall:changed', listener)
    }
  },

  ports: {
    inspect: (id: string) => ipcRenderer.invoke('ports:inspect', id),
    close: (id: string, request: unknown) => ipcRenderer.invoke('ports:close', id, request)
  },
  serverMonitor: {
    start: (sessionId: string, config?: any) =>
      ipcRenderer.invoke('serverMonitor:start', sessionId, config),
    stop: (sessionId: string) => ipcRenderer.invoke('serverMonitor:stop', sessionId),
    getMetrics: (sessionId: string) => ipcRenderer.invoke('serverMonitor:getMetrics', sessionId),
    refresh: (sessionId: string) => ipcRenderer.invoke('serverMonitor:refresh', sessionId),
    getMonitoredSessions: () => ipcRenderer.invoke('serverMonitor:getMonitoredSessions'),
    updateConfig: (sessionId: string, config: any) =>
      ipcRenderer.invoke('serverMonitor:updateConfig', sessionId, config),
    getSecurity: (sessionId: string) => ipcRenderer.invoke('serverMonitor:security', sessionId),
    getSecurityDetails: (sessionId: string) =>
      ipcRenderer.invoke('serverMonitor:securityDetails', sessionId),
    onMetrics: (callback: (sessionId: string, metrics: any) => void) => {
      const listener = (_event: any, sessionId: string, metrics: any) =>
        callback(sessionId, metrics)
      ipcRenderer.on('serverMonitor:metrics', listener)
      return () => ipcRenderer.removeListener('serverMonitor:metrics', listener)
    },
    onError: (callback: (sessionId: string, error: any) => void) => {
      const listener = (_event: any, sessionId: string, error: any) => callback(sessionId, error)
      ipcRenderer.on('serverMonitor:error', listener)
      return () => ipcRenderer.removeListener('serverMonitor:error', listener)
    }
  },

  // SSH Key operations
  sshKey: {
    getAll: () => ipcRenderer.invoke('sshKey:getAll'),
    get: (id: string) => ipcRenderer.invoke('sshKey:get', id),
    generate: (options: any) => ipcRenderer.invoke('sshKey:generate', options),
    add: (keyData: any) => ipcRenderer.invoke('sshKey:add', keyData),
    import: (name: string, privateKeyPath: string, passphrase?: string) =>
      ipcRenderer.invoke('sshKey:import', name, privateKeyPath, passphrase),
    importBatch: (files: string[]) => ipcRenderer.invoke('sshKey:importBatch', files),
    export: (id: string, exportPath: string) => ipcRenderer.invoke('sshKey:export', id, exportPath),
    update: (id: string, updates: any) => ipcRenderer.invoke('sshKey:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('sshKey:delete', id),
    readPrivateKey: (id: string) => ipcRenderer.invoke('sshKey:readPrivateKey', id),
    getStatistics: () => ipcRenderer.invoke('sshKey:getStatistics'),
    selectPrivateKeyFile: () => ipcRenderer.invoke('sshKey:selectPrivateKeyFile'),
    selectPrivateKeyFiles: () => ipcRenderer.invoke('sshKey:selectPrivateKeyFiles'),
    selectExportPath: (defaultName: string) =>
      ipcRenderer.invoke('sshKey:selectExportPath', defaultName)
  },

  // Audit Log operations
  auditLog: {
    getAll: () => ipcRenderer.invoke('auditLog:getAll'),
    get: (id: string) => ipcRenderer.invoke('auditLog:get', id),
    query: (filter: any) => ipcRenderer.invoke('auditLog:filter', filter),
    filter: (filter: any) => ipcRenderer.invoke('auditLog:filter', filter),
    getByTimeRange: (startDate: string, endDate: string) =>
      ipcRenderer.invoke('auditLog:getByTimeRange', startDate, endDate),
    getByLevel: (level: string) => ipcRenderer.invoke('auditLog:getByLevel', level),
    getByAction: (action: string) => ipcRenderer.invoke('auditLog:getByAction', action),
    getBySession: (sessionId: string) => ipcRenderer.invoke('auditLog:getBySession', sessionId),
    getBySuccess: (success: boolean) => ipcRenderer.invoke('auditLog:getBySuccess', success),
    getStatistics: (startDate?: string, endDate?: string) =>
      ipcRenderer.invoke('auditLog:getStatistics', startDate, endDate),
    getToday: () => ipcRenderer.invoke('auditLog:getToday'),
    getWeek: () => ipcRenderer.invoke('auditLog:getWeek'),
    getMonth: () => ipcRenderer.invoke('auditLog:getMonth'),
    export: (filter?: any) => ipcRenderer.invoke('auditLog:export', filter),
    exportToCSV: (filter?: any) => ipcRenderer.invoke('auditLog:exportToCSV', filter),
    clear: () => ipcRenderer.invoke('auditLog:clearAll'),
    clearAll: () => ipcRenderer.invoke('auditLog:clearAll'),
    delete: (id: string) => ipcRenderer.invoke('auditLog:delete', id)
  },

  // Session Lock operations
  sessionLock: {
    getConfig: () => ipcRenderer.invoke('sessionLock:getConfig'),
    updateConfig: (updates: any) => ipcRenderer.invoke('sessionLock:updateConfig', updates),
    setPassword: (password: string) => ipcRenderer.invoke('sessionLock:setPassword', password),
    verifyPassword: (password: string) =>
      ipcRenderer.invoke('sessionLock:verifyPassword', password),
    hasPassword: () => ipcRenderer.invoke('sessionLock:hasPassword'),
    removePassword: () => ipcRenderer.invoke('sessionLock:removePassword'),
    lock: () => ipcRenderer.invoke('sessionLock:lock'),
    unlock: (password?: string) => ipcRenderer.invoke('sessionLock:unlock', password),
    isLocked: () => ipcRenderer.invoke('sessionLock:isLocked'),
    updateActivity: () => ipcRenderer.invoke('sessionLock:updateActivity'),
    getStatus: () => ipcRenderer.invoke('sessionLock:getStatus'),
    onLocked: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('session:locked', listener)
      return () => ipcRenderer.removeListener('session:locked', listener)
    },
    onUnlocked: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('session:unlocked', listener)
      return () => ipcRenderer.removeListener('session:unlocked', listener)
    }
  },

  // Task Scheduler operations
  taskScheduler: {
    getAll: () => ipcRenderer.invoke('taskScheduler:getAll'),
    get: (id: string) => ipcRenderer.invoke('taskScheduler:get', id),
    create: (data: any) => ipcRenderer.invoke('taskScheduler:create', data),
    update: (id: string, updates: any) => ipcRenderer.invoke('taskScheduler:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('taskScheduler:delete', id),
    enable: (id: string) => ipcRenderer.invoke('taskScheduler:enable', id),
    disable: (id: string) => ipcRenderer.invoke('taskScheduler:disable', id),
    execute: (id: string) => ipcRenderer.invoke('taskScheduler:execute', id),
    getExecutions: (taskId: string, limit?: number) =>
      ipcRenderer.invoke('taskScheduler:getExecutions', taskId, limit),
    getAllExecutions: () => ipcRenderer.invoke('taskScheduler:getAllExecutions'),
    clearExecutions: (taskId: string) =>
      ipcRenderer.invoke('taskScheduler:clearExecutions', taskId),
    search: (query: string) => ipcRenderer.invoke('taskScheduler:search', query),
    getByTag: (tag: string) => ipcRenderer.invoke('taskScheduler:getByTag', tag),
    getStatistics: () => ipcRenderer.invoke('taskScheduler:getStatistics'),
    onTaskStarted: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('taskScheduler:task-started', listener)
      return () => ipcRenderer.removeListener('taskScheduler:task-started', listener)
    },
    onTaskCompleted: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('taskScheduler:task-completed', listener)
      return () => ipcRenderer.removeListener('taskScheduler:task-completed', listener)
    },
    onTaskFailed: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('taskScheduler:task-failed', listener)
      return () => ipcRenderer.removeListener('taskScheduler:task-failed', listener)
    },
    onTaskNotify: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('taskScheduler:task-notify', listener)
      return () => ipcRenderer.removeListener('taskScheduler:task-notify', listener)
    }
  },

  // Workflow operations
  workflow: {
    getAll: () => ipcRenderer.invoke('workflow:getAll'),
    get: (id: string) => ipcRenderer.invoke('workflow:get', id),
    create: (data: any) => ipcRenderer.invoke('workflow:create', data),
    update: (id: string, updates: any) => ipcRenderer.invoke('workflow:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('workflow:delete', id),
    execute: (id: string, variables?: any) => ipcRenderer.invoke('workflow:execute', id, variables),
    getExecutions: (workflowId: string, limit?: number) =>
      ipcRenderer.invoke('workflow:getExecutions', workflowId, limit),
    search: (query: string) => ipcRenderer.invoke('workflow:search', query),
    getByTag: (tag: string) => ipcRenderer.invoke('workflow:getByTag', tag),
    getStatistics: () => ipcRenderer.invoke('workflow:getStatistics'),
    onStarted: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('workflow:started', listener)
      return () => ipcRenderer.removeListener('workflow:started', listener)
    },
    onCompleted: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('workflow:completed', listener)
      return () => ipcRenderer.removeListener('workflow:completed', listener)
    },
    onFailed: (callback: (data: any) => void) => {
      const listener = (_event: any, data: any) => callback(data)
      ipcRenderer.on('workflow:failed', listener)
      return () => ipcRenderer.removeListener('workflow:failed', listener)
    }
  },

  // AI operations
  ai: {
    // 渠道管理
    addChannel: (data: any) => ipcRenderer.invoke('ai:addChannel', data),
    updateChannel: (id: string, updates: any) =>
      ipcRenderer.invoke('ai:updateChannel', id, updates),
    deleteChannel: (id: string) => ipcRenderer.invoke('ai:deleteChannel', id),
    verifyChannel: (id: string) => ipcRenderer.invoke('ai:verifyChannel', id),
    getAllChannels: () => ipcRenderer.invoke('ai:getAllChannels'),

    // 模型管理
    fetchModels: (channelId: string) => ipcRenderer.invoke('ai:fetchModels', channelId),
    addModel: (data: any) => ipcRenderer.invoke('ai:addModel', data),
    deleteModel: (id: string) => ipcRenderer.invoke('ai:deleteModel', id),
    getAllModels: () => ipcRenderer.invoke('ai:getAllModels'),
    setDefaultModel: (modelId: string) => ipcRenderer.invoke('ai:setDefaultModel', modelId),

    // AI 请求
    request: (action: string, content: string, language?: string) =>
      ipcRenderer.invoke('ai:request', action, content, language),
    requestWithModel: (action: string, content: string, modelId: string, language?: string) =>
      ipcRenderer.invoke('ai:requestWithModel', action, content, modelId, language),
    cancelRequest: (requestId: string) => ipcRenderer.invoke('ai:cancelRequest', requestId),

    // 配置管理
    updateConfig: (updates: any) => ipcRenderer.invoke('ai:updateConfig', updates),
    getConfig: () => ipcRenderer.invoke('ai:getConfig'),

    // 事件监听
    onProgress: (callback: (requestId: string, progress: number) => void) => {
      const listener = (_event: any, requestId: string, progress: number) =>
        callback(requestId, progress)
      ipcRenderer.on('ai:progress', listener)
      return () => ipcRenderer.removeListener('ai:progress', listener)
    },
    onStreamChunk: (callback: (requestId: string, chunk: string) => void) => {
      const listener = (_event: any, requestId: string, chunk: string) => callback(requestId, chunk)
      ipcRenderer.on('ai:stream-chunk', listener)
      return () => {
        ipcRenderer.removeListener('ai:stream-chunk', listener)
      }
    },
    onComplete: (callback: (requestId: string, response: string) => void) => {
      const listener = (_event: any, requestId: string, response: string) =>
        callback(requestId, response)
      ipcRenderer.on('ai:complete', listener)
      return () => ipcRenderer.removeListener('ai:complete', listener)
    },
    onError: (callback: (requestId: string, error: string) => void) => {
      const listener = (_event: any, requestId: string, error: string) => callback(requestId, error)
      ipcRenderer.on('ai:error', listener)
      return () => ipcRenderer.removeListener('ai:error', listener)
    },
    onCancelled: (callback: (requestId: string) => void) => {
      const listener = (_event: any, requestId: string) => callback(requestId)
      ipcRenderer.on('ai:cancelled', listener)
      return () => ipcRenderer.removeListener('ai:cancelled', listener)
    },

    // 聊天历史管理（全局）
    getChatHistory: () => ipcRenderer.invoke('ai:getChatHistory'),
    saveChatHistory: (messages: any[]) => ipcRenderer.invoke('ai:saveChatHistory', messages),
    clearChatHistory: () => ipcRenderer.invoke('ai:clearChatHistory'),

    // 聊天历史管理（终端）
    getTerminalChatHistory: (connectionId: string) =>
      ipcRenderer.invoke('ai:getTerminalChatHistory', connectionId),
    saveTerminalChatHistory: (connectionId: string, messages: any[]) =>
      ipcRenderer.invoke('ai:saveTerminalChatHistory', connectionId, messages),
    clearTerminalChatHistory: (connectionId: string) =>
      ipcRenderer.invoke('ai:clearTerminalChatHistory', connectionId)
  },

  // RDP operations
  rdp: {
    connect: (config: any) => ipcRenderer.invoke('rdp:connect', config),
    disconnect: (connectionId: string) => ipcRenderer.invoke('rdp:disconnect', connectionId),
    getStatus: (connectionId: string) => ipcRenderer.invoke('rdp:getStatus', connectionId),
    getAllConnections: () => ipcRenderer.invoke('rdp:getAllConnections'),
    onConnected: (callback: (connectionId: string) => void) => {
      const listener = (_event: any, connectionId: string) => callback(connectionId)
      ipcRenderer.on('rdp:connected', listener)
      return () => ipcRenderer.removeListener('rdp:connected', listener)
    },
    onDisconnected: (callback: (connectionId: string, code: number | null) => void) => {
      const listener = (_event: any, connectionId: string, code: number | null) =>
        callback(connectionId, code)
      ipcRenderer.on('rdp:disconnected', listener)
      return () => ipcRenderer.removeListener('rdp:disconnected', listener)
    },
    onError: (callback: (connectionId: string, error: string) => void) => {
      const listener = (_event: any, connectionId: string, error: string) =>
        callback(connectionId, error)
      ipcRenderer.on('rdp:error', listener)
      return () => ipcRenderer.removeListener('rdp:error', listener)
    }
  },

  // VNC operations
  vnc: {
    connect: (config: any) => ipcRenderer.invoke('vnc:connect', config),
    disconnect: (connectionId: string) => ipcRenderer.invoke('vnc:disconnect', connectionId),
    getStatus: (connectionId: string) => ipcRenderer.invoke('vnc:getStatus', connectionId),
    getAllConnections: () => ipcRenderer.invoke('vnc:getAllConnections'),
    onConnected: (callback: (connectionId: string) => void) => {
      const listener = (_event: any, connectionId: string) => callback(connectionId)
      ipcRenderer.on('vnc:connected', listener)
      return () => ipcRenderer.removeListener('vnc:connected', listener)
    },
    onDisconnected: (callback: (connectionId: string) => void) => {
      const listener = (_event: any, connectionId: string) => callback(connectionId)
      ipcRenderer.on('vnc:disconnected', listener)
      return () => ipcRenderer.removeListener('vnc:disconnected', listener)
    },
    onError: (callback: (connectionId: string, error: string) => void) => {
      const listener = (_event: any, connectionId: string, error: string) =>
        callback(connectionId, error)
      ipcRenderer.on('vnc:error', listener)
      return () => ipcRenderer.removeListener('vnc:error', listener)
    }
  },

  // IPMI / Redfish operations
  ipmi: {
    connect: (config: any) => ipcRenderer.invoke('ipmi:connect', config),
    getInfo: (connectionId: string) => ipcRenderer.invoke('ipmi:getInfo', connectionId),
    power: (connectionId: string, action: string) =>
      ipcRenderer.invoke('ipmi:power', connectionId, action),
    disconnect: (connectionId: string) => ipcRenderer.invoke('ipmi:disconnect', connectionId),
    getStatus: (connectionId: string) => ipcRenderer.invoke('ipmi:getStatus', connectionId)
  },

  // Update operations
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    getVersion: () => ipcRenderer.invoke('update:getVersion'),
    onChecking: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('update:checking', listener)
      return () => ipcRenderer.removeListener('update:checking', listener)
    },
    onAvailable: (callback: (info: any) => void) => {
      const listener = (_event: any, info: any) => callback(info)
      ipcRenderer.on('update:available', listener)
      return () => ipcRenderer.removeListener('update:available', listener)
    },
    onNotAvailable: (callback: (info: any) => void) => {
      const listener = (_event: any, info: any) => callback(info)
      ipcRenderer.on('update:not-available', listener)
      return () => ipcRenderer.removeListener('update:not-available', listener)
    },
    onProgress: (callback: (progress: any) => void) => {
      const listener = (_event: any, progress: any) => callback(progress)
      ipcRenderer.on('update:progress', listener)
      return () => ipcRenderer.removeListener('update:progress', listener)
    },
    onDownloaded: (callback: (info: any) => void) => {
      const listener = (_event: any, info: any) => callback(info)
      ipcRenderer.on('update:downloaded', listener)
      return () => ipcRenderer.removeListener('update:downloaded', listener)
    },
    onError: (callback: (error: any) => void) => {
      const listener = (_event: any, error: any) => callback(error)
      ipcRenderer.on('update:error', listener)
      return () => ipcRenderer.removeListener('update:error', listener)
    }
  },

  // Sync operations
  sync: {
    getConfig: () => ipcRenderer.invoke('sync:getConfig'),
    updateConfig: (updates: any) => ipcRenderer.invoke('sync:updateConfig', updates),
    setEncryptionPassword: (password: string) =>
      ipcRenderer.invoke('sync:setEncryptionPassword', password),
    verifyGitHubToken: (token: string) => ipcRenderer.invoke('sync:verifyGitHubToken', token),
    findExistingGist: (token: string) => ipcRenderer.invoke('sync:findExistingGist', token),
    uploadToGitHub: () => ipcRenderer.invoke('sync:uploadToGitHub'),
    downloadFromGitHub: () => ipcRenderer.invoke('sync:downloadFromGitHub'),
    disconnectGitHub: () => ipcRenderer.invoke('sync:disconnectGitHub'),
    verifyGitLabToken: (token: string, instanceUrl?: string) =>
      ipcRenderer.invoke('sync:verifyGitLabToken', token, instanceUrl),
    findExistingSnippet: (token: string, instanceUrl?: string) =>
      ipcRenderer.invoke('sync:findExistingSnippet', token, instanceUrl),
    uploadToGitLab: () => ipcRenderer.invoke('sync:uploadToGitLab'),
    downloadFromGitLab: () => ipcRenderer.invoke('sync:downloadFromGitLab'),
    disconnectGitLab: () => ipcRenderer.invoke('sync:disconnectGitLab'),
    sync: (options?: { allowMassDelete?: boolean }) => ipcRenderer.invoke('sync:sync', options),
    getStatus: () => ipcRenderer.invoke('sync:getStatus')
  },

  // Quick Command operations
  quickCommand: {
    getAll: () => ipcRenderer.invoke('quickCommand:getAll'),
    get: (id: string) => ipcRenderer.invoke('quickCommand:get', id),
    create: (data: any) => ipcRenderer.invoke('quickCommand:create', data),
    update: (id: string, updates: any) => ipcRenderer.invoke('quickCommand:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('quickCommand:delete', id),
    incrementUsage: (id: string) => ipcRenderer.invoke('quickCommand:incrementUsage', id),
    getByCategory: (category: string) => ipcRenderer.invoke('quickCommand:getByCategory', category),
    search: (query: string) => ipcRenderer.invoke('quickCommand:search', query),
    getAllCategories: () => ipcRenderer.invoke('quickCommand:getAllCategories'),
    getAllTags: () => ipcRenderer.invoke('quickCommand:getAllTags'),
    getRecent: (limit?: number) => ipcRenderer.invoke('quickCommand:getRecent', limit),
    getFrequent: (limit?: number) => ipcRenderer.invoke('quickCommand:getFrequent', limit),
    export: (filePath: string) => ipcRenderer.invoke('quickCommand:export', filePath),
    import: (filePath: string) => ipcRenderer.invoke('quickCommand:import', filePath)
  },

  // Lazy Script operations
  lazyScript: {
    deploy: (id: string, token: string, fileName: string, content: string, copyTo?: string) => ipcRenderer.invoke('lazyScript:deploy', id, token, fileName, content, copyTo),
    cancelDeployment: (token: string) => ipcRenderer.invoke('lazyScript:cancelDeployment', token),
    onChanged: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('lazyScript:changed', listener)
      return () => ipcRenderer.removeListener('lazyScript:changed', listener)
    },
    getAll: () => ipcRenderer.invoke('lazyScript:getAll'),
    get: (id: string) => ipcRenderer.invoke('lazyScript:get', id),
    create: (data: any) => ipcRenderer.invoke('lazyScript:create', data),
    update: (id: string, updates: any) => ipcRenderer.invoke('lazyScript:update', id, updates),
    delete: (id: string) => ipcRenderer.invoke('lazyScript:delete', id),
    incrementUsage: (id: string) => ipcRenderer.invoke('lazyScript:incrementUsage', id),
    getByCategory: (category: string) => ipcRenderer.invoke('lazyScript:getByCategory', category),
    getByTag: (tag: string) => ipcRenderer.invoke('lazyScript:getByTag', tag),
    search: (query: string) => ipcRenderer.invoke('lazyScript:search', query),
    getAllCategories: () => ipcRenderer.invoke('lazyScript:getAllCategories'),
    extractVariables: (content: string) =>
      ipcRenderer.invoke('lazyScript:extractVariables', content),
    render: (content: string, values: Record<string, string>) =>
      ipcRenderer.invoke('lazyScript:render', content, values),
    export: (filePath: string) => ipcRenderer.invoke('lazyScript:export', filePath),
    import: (filePath: string) => ipcRenderer.invoke('lazyScript:import', filePath)
  }
})

// Type definitions for the exposed API
export interface ElectronAPI {
  ssh: {
    connect: (
      id: string,
      options: any
    ) => Promise<{
      success: boolean
      error?: string
      userMessage?: string
      code?: string
      details?: any
    }>
    disconnect: (id: string) => Promise<void>
    write: (id: string, data: string) => void
    executeCommand: (
      id: string,
      command: string,
      timeout?: number
    ) => Promise<{ success: boolean; data?: string; error?: string }>
    resize: (id: string, cols: number, rows: number) => void
    getConnection: (id: string) => Promise<any>
    getAllConnections: () => Promise<any[]>
    onData: (callback: (id: string, data: string) => void) => void
    onError: (callback: (id: string, error: string) => void) => void
    onClose: (callback: (id: string, details?: any) => void) => void
  }
  session: {
    getAll: () => Promise<any[]>
    get: (id: string) => Promise<any>
    create: (config: any) => Promise<any>
    update: (id: string, updates: any) => Promise<void>
    delete: (id: string) => Promise<void>
    export: (filePath: string) => Promise<void>
    import: (filePath: string) => Promise<any[]>
  }
  sftp: {
    connect: (
      connectionId: string,
      options: any
    ) => Promise<{
      success: boolean
      error?: string
      userMessage?: string
      code?: string
      details?: any
    }>
    init: (connectionId: string) => Promise<void>
    listDirectory: (connectionId: string, path: string) => Promise<any[]>
    uploadFile: (
      connectionId: string,
      localPath: string,
      remotePath: string,
      options?: { resumeFromExisting?: boolean; taskId?: string }
    ) => Promise<{ success: boolean; taskId?: string; error?: string }>
    downloadFile: (
      connectionId: string,
      remotePath: string,
      localPath: string,
      options?: { resumeFromExisting?: boolean; taskId?: string }
    ) => Promise<{ success: boolean; taskId?: string; error?: string }>
    onStarted: (callback: (taskId: string, record: any) => void) => () => void
    onProgress: (callback: (taskId: string, progress: any) => void) => () => void
  }
  settings: {
    get: () => Promise<any>
    update: (updates: any) => Promise<void>
    reset: () => Promise<void>
    onChange: (callback: (settings: any) => void) => () => void
  }
  terminalBackground: {
    selectImage: () => Promise<{
      success: boolean
      data?: { source: 'local'; image: string; fileName: string } | null
      error?: string
    }>
  }
  app: {
    getVersion: () => Promise<string>
    getDownloadsPath: () => Promise<string>
    setToolDockOpen: (
      open: boolean,
      width?: number
    ) => Promise<{ success: boolean; error?: string }>
  }
}
