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
    createProject: (input) => ipcRenderer.invoke('mirante:commands:create-project', input),
    selectCodexPersonalProfile: (projectId) => ipcRenderer.invoke('mirante:commands:select-codex-personal', projectId),
    selectRuntimePersonalProfile: (provider, projectId) => ipcRenderer.invoke('mirante:commands:select-runtime-personal', provider, projectId),
    setAgentRuntime: (input) => ipcRenderer.invoke('mirante:commands:set-agent-runtime', input),
    createAgent: (input) => ipcRenderer.invoke('mirante:commands:create-agent', input),
    createConnection: (input) => ipcRenderer.invoke('mirante:commands:create-connection', input),
    createTask: (input) => ipcRenderer.invoke('mirante:commands:create-task', input),
    sendMessage: (input) => ipcRenderer.invoke('mirante:commands:send-message', input),
    shareContext: (input) => ipcRenderer.invoke('mirante:commands:share-context', input),
    submitReview: (input) => ipcRenderer.invoke('mirante:commands:submit-review', input),
    decideApproval: (input) => ipcRenderer.invoke('mirante:commands:decide-approval', input),
    decidePlan: (input) => ipcRenderer.invoke('mirante:commands:decide-plan', input),
    editPlan: (input) => ipcRenderer.invoke('mirante:commands:edit-plan', input),
    issueAgentInstruction: (input) => ipcRenderer.invoke('mirante:commands:issue-agent-instruction', input),
    recordMaestroIntent: (input) => ipcRenderer.invoke('mirante:commands:record-maestro-intent', input),
    compactMemory: (taskId, projectId) => ipcRenderer.invoke('mirante:commands:compact-memory', taskId, projectId),
    configurePolicy: (rules, limits, projectId) => ipcRenderer.invoke('mirante:commands:configure-policy', rules, limits, projectId),
    exportAudit: (projectId) => ipcRenderer.invoke('mirante:commands:export-audit', projectId)
  },
  workspace: {
    choose: (projectId) => ipcRenderer.invoke('mirante:workspace:choose', projectId),
    current: () => ipcRenderer.invoke('mirante:workspace:current')
  },
  codex: {
    available: () => ipcRenderer.invoke('mirante:runtime:available'),
    availability: () => ipcRenderer.invoke('mirante:runtime:availability'),
    providers: () => ipcRenderer.invoke('mirante:runtime:providers'),
    start: (taskId, prompt) => ipcRenderer.invoke('mirante:runtime:start', taskId, prompt),
    resume: (taskId) => ipcRenderer.invoke('mirante:runtime:resume', taskId),
    consult: (taskId, agentIds) => ipcRenderer.invoke('mirante:runtime:consult', taskId, agentIds),
    startBatch: (items) => ipcRenderer.invoke('mirante:runtime:start-batch', items),
    proposePlan: (goal) => ipcRenderer.invoke('mirante:runtime:propose-plan', goal),
    run: (taskId, prompt) => ipcRenderer.invoke('mirante:runtime:run', taskId, prompt),
    cancel: (runId) => ipcRenderer.invoke('mirante:runtime:cancel', runId)
  }
}
contextBridge.exposeInMainWorld('mirante', bridge)
