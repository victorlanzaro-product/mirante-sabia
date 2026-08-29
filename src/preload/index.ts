import { contextBridge, ipcRenderer } from 'electron'
import type { MiranteBridge } from '../shared/bridge'

const bridge: MiranteBridge = {
  events: {
    list: (projectId) => ipcRenderer.invoke('mirante:events:list', projectId),
    subscribe: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, domainEvent: Parameters<typeof listener>[0]) => listener(domainEvent)
      ipcRenderer.on('mirante:event', handler)
      return () => ipcRenderer.removeListener('mirante:event', handler)
    }
  },
  commands: {
    bootstrap: () => ipcRenderer.invoke('mirante:commands:bootstrap'),
    configureProject: (input) => ipcRenderer.invoke('mirante:commands:configure-project', input),
    createAgent: (input) => ipcRenderer.invoke('mirante:commands:create-agent', input),
    createConnection: (input) => ipcRenderer.invoke('mirante:commands:create-connection', input),
    createTask: (input) => ipcRenderer.invoke('mirante:commands:create-task', input),
    sendMessage: (input) => ipcRenderer.invoke('mirante:commands:send-message', input),
    shareContext: (input) => ipcRenderer.invoke('mirante:commands:share-context', input),
    submitReview: (input) => ipcRenderer.invoke('mirante:commands:submit-review', input),
    decideApproval: (input) => ipcRenderer.invoke('mirante:commands:decide-approval', input),
    decidePlan: (input) => ipcRenderer.invoke('mirante:commands:decide-plan', input),
    compactMemory: (taskId) => ipcRenderer.invoke('mirante:commands:compact-memory', taskId),
    configurePolicy: (rules, limits) => ipcRenderer.invoke('mirante:commands:configure-policy', rules, limits),
    exportAudit: () => ipcRenderer.invoke('mirante:commands:export-audit')
  },
  workspace: {
    choose: () => ipcRenderer.invoke('mirante:workspace:choose'),
    current: () => ipcRenderer.invoke('mirante:workspace:current')
  },
  codex: {
    available: () => ipcRenderer.invoke('mirante:codex:available'),
    availability: () => ipcRenderer.invoke('mirante:codex:availability'),
    start: (taskId, prompt) => ipcRenderer.invoke('mirante:codex:start', taskId, prompt),
    resume: (taskId) => ipcRenderer.invoke('mirante:codex:resume', taskId),
    consult: (taskId, agentIds) => ipcRenderer.invoke('mirante:codex:consult', taskId, agentIds),
    startBatch: (items) => ipcRenderer.invoke('mirante:codex:start-batch', items),
    proposePlan: (goal) => ipcRenderer.invoke('mirante:codex:propose-plan', goal),
    run: (taskId, prompt) => ipcRenderer.invoke('mirante:codex:run', taskId, prompt),
    cancel: (runId) => ipcRenderer.invoke('mirante:codex:cancel', runId)
  }
}
contextBridge.exposeInMainWorld('mirante', bridge)
