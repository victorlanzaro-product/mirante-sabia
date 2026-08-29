import { contextBridge, ipcRenderer } from 'electron'
import type { MaestriBridge } from '../shared/bridge'

const bridge: MaestriBridge = {
  events: {
    list: (projectId) => ipcRenderer.invoke('maestri:events:list', projectId),
    subscribe: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, domainEvent: Parameters<typeof listener>[0]) => listener(domainEvent)
      ipcRenderer.on('maestri:event', handler)
      return () => ipcRenderer.removeListener('maestri:event', handler)
    }
  },
  commands: {
    bootstrap: () => ipcRenderer.invoke('maestri:commands:bootstrap'),
    configureProject: (input) => ipcRenderer.invoke('maestri:commands:configure-project', input),
    createAgent: (input) => ipcRenderer.invoke('maestri:commands:create-agent', input),
    createConnection: (input) => ipcRenderer.invoke('maestri:commands:create-connection', input),
    createTask: (input) => ipcRenderer.invoke('maestri:commands:create-task', input),
    sendMessage: (input) => ipcRenderer.invoke('maestri:commands:send-message', input),
    shareContext: (input) => ipcRenderer.invoke('maestri:commands:share-context', input),
    submitReview: (input) => ipcRenderer.invoke('maestri:commands:submit-review', input),
    decideApproval: (input) => ipcRenderer.invoke('maestri:commands:decide-approval', input),
    decidePlan: (input) => ipcRenderer.invoke('maestri:commands:decide-plan', input),
    compactMemory: (taskId) => ipcRenderer.invoke('maestri:commands:compact-memory', taskId),
    configurePolicy: (rules, limits) => ipcRenderer.invoke('maestri:commands:configure-policy', rules, limits),
    exportAudit: () => ipcRenderer.invoke('maestri:commands:export-audit')
  },
  workspace: {
    choose: () => ipcRenderer.invoke('maestri:workspace:choose'),
    current: () => ipcRenderer.invoke('maestri:workspace:current')
  },
  codex: {
    available: () => ipcRenderer.invoke('maestri:codex:available'),
    availability: () => ipcRenderer.invoke('maestri:codex:availability'),
    start: (taskId, prompt) => ipcRenderer.invoke('maestri:codex:start', taskId, prompt),
    resume: (taskId) => ipcRenderer.invoke('maestri:codex:resume', taskId),
    consult: (taskId, agentIds) => ipcRenderer.invoke('maestri:codex:consult', taskId, agentIds),
    startBatch: (items) => ipcRenderer.invoke('maestri:codex:start-batch', items),
    proposePlan: (goal) => ipcRenderer.invoke('maestri:codex:propose-plan', goal),
    run: (taskId, prompt) => ipcRenderer.invoke('maestri:codex:run', taskId, prompt),
    cancel: (runId) => ipcRenderer.invoke('maestri:codex:cancel', runId)
  }
}
contextBridge.exposeInMainWorld('maestri', bridge)
