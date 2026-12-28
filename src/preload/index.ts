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
    selectCodexPersonalProfile: (projectId) => ipcRenderer.invoke('mirante:commands:select-codex-personal', projectId),
    decidePermission: input => ipcRenderer.invoke('mirante:commands:decide-permission', input),
    removeAllowedCommand: input => ipcRenderer.invoke('mirante:commands:remove-allowed-command', input),
    openPullRequestPage: ({ executionId }) => ipcRenderer.invoke('mirante:shell:open-pull-request', { executionId }),
    listEditors: () => ipcRenderer.invoke('mirante:commands:list-editors'),
    openFolder: (input) => ipcRenderer.invoke('mirante:commands:open-folder', input),
    previewPullRequest: input => ipcRenderer.invoke('mirante:commands:preview-pull-request', input),
    openPullRequest: input => ipcRenderer.invoke('mirante:commands:open-pull-request', input),
    refreshPullRequest: input => ipcRenderer.invoke('mirante:commands:refresh-pull-request', input),
    startCiFix: input => ipcRenderer.invoke('mirante:runtime:start-ci-fix', input),
    setProjectModels: input => ipcRenderer.invoke('mirante:commands:set-project-models', input),
    setVerificationCommand: (command, projectId) => ipcRenderer.invoke('mirante:commands:set-verification-command', command, projectId),
    selectRuntimePersonalProfile: (provider, projectId) => ipcRenderer.invoke('mirante:commands:select-runtime-personal', provider, projectId),
    setAgentRuntime: (input) => ipcRenderer.invoke('mirante:commands:set-agent-runtime', input),
    configureAgent: (input) => ipcRenderer.invoke('mirante:commands:configure-agent', input),
    createAgent: (input) => ipcRenderer.invoke('mirante:commands:create-agent', input),
    prepareProject: (input) => ipcRenderer.invoke('mirante:commands:prepare-project', input),
    createConnection: (input) => ipcRenderer.invoke('mirante:commands:create-connection', input),
    createTask: (input) => ipcRenderer.invoke('mirante:commands:create-task', input),
    startQuickTask: (input) => ipcRenderer.invoke('mirante:runtime:start-quick', input),
    retryAfterLimit: (input) => ipcRenderer.invoke('mirante:runtime:retry-after-limit', input),
    sendMessage: (input) => ipcRenderer.invoke('mirante:commands:send-message', input),
    shareContext: (input) => ipcRenderer.invoke('mirante:commands:share-context', input),
    submitReview: (input) => ipcRenderer.invoke('mirante:commands:submit-review', input),
    decideApproval: (input) => ipcRenderer.invoke('mirante:commands:decide-approval', input),
    previewIntegration: (input) => ipcRenderer.invoke('mirante:commands:preview-integration', input),
    integrateExecution: (input) => ipcRenderer.invoke('mirante:commands:integrate-execution', input),
    decidePlan: (input) => ipcRenderer.invoke('mirante:commands:decide-plan', input),
    editPlan: (input) => ipcRenderer.invoke('mirante:commands:edit-plan', input),
    issueAgentInstruction: (input) => ipcRenderer.invoke('mirante:commands:issue-agent-instruction', input),
    compactMemory: (taskId, projectId) => ipcRenderer.invoke('mirante:commands:compact-memory', taskId, projectId),
    configurePolicy: (rules, limits, projectId) => ipcRenderer.invoke('mirante:commands:configure-policy', rules, limits, projectId),
    exportAudit: (projectId) => ipcRenderer.invoke('mirante:commands:export-audit', projectId),
    getWorktreeSettings: (projectId) => ipcRenderer.invoke('mirante:commands:get-worktree-settings', projectId),
    saveWorktreeInclude: (entries, projectId) => ipcRenderer.invoke('mirante:commands:save-worktree-include', entries, projectId),
    cleanupWorktrees: (projectId) => ipcRenderer.invoke('mirante:commands:cleanup-worktrees', projectId),
    listWorkFolders: (input) => ipcRenderer.invoke('mirante:commands:list-work-folders', input),
    removeWorkFolder: (input) => ipcRenderer.invoke('mirante:commands:remove-work-folder', input),
    getNotificationPreferences: () => ipcRenderer.invoke('mirante:commands:get-notification-preferences'),
    setNotificationPreferences: (patch) => ipcRenderer.invoke('mirante:commands:set-notification-preferences', patch),
    getApiKeyStatus: () => ipcRenderer.invoke('mirante:commands:get-api-key-status'),
    configureApiKey: (input) => ipcRenderer.invoke('mirante:commands:configure-api-key', input),
    clearApiKey: () => ipcRenderer.invoke('mirante:commands:clear-api-key'),
    testApiKey: () => ipcRenderer.invoke('mirante:commands:test-api-key')
  },
  projects: {
    list: () => ipcRenderer.invoke('mirante:projects:list'),
    choose: () => ipcRenderer.invoke('mirante:projects:choose'),
    resume: (id) => ipcRenderer.invoke('mirante:projects:resume', id),
    close: (id) => ipcRenderer.invoke('mirante:projects:close', id),
    inspect: () => ipcRenderer.invoke('mirante:projects:inspect'),
    chooseCloneParent: () => ipcRenderer.invoke('mirante:projects:choose-clone-parent'),
    startClone: (input) => ipcRenderer.invoke('mirante:projects:start-clone', input),
    cancelClone: (input) => ipcRenderer.invoke('mirante:projects:cancel-clone', input),
    onCloneProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: Parameters<typeof listener>[0]) => listener(progress)
      ipcRenderer.on('mirante:projects:clone-progress', handler)
      return () => ipcRenderer.removeListener('mirante:projects:clone-progress', handler)
    },
    onChanged: (listener) => {
      const handler = () => listener()
      ipcRenderer.on('mirante:projects:changed', handler)
      return () => ipcRenderer.removeListener('mirante:projects:changed', handler)
    }
  },
  workspace: {
    choose: (projectId) => ipcRenderer.invoke('mirante:workspace:choose', projectId),
    current: () => ipcRenderer.invoke('mirante:workspace:current')
  },
  terminal: {
    worktrees: () => ipcRenderer.invoke('mirante:terminal:worktrees'),
    open: (input) => ipcRenderer.invoke('mirante:terminal:open', input),
    sessions: () => ipcRenderer.invoke('mirante:terminal:sessions'),
    canContinue: (executionId) => ipcRenderer.invoke('mirante:terminal:can-continue', executionId),
    input: (input) => ipcRenderer.invoke('mirante:terminal:input', input),
    resize: (sessionId, cols, rows) => ipcRenderer.invoke('mirante:terminal:resize', sessionId, cols, rows),
    close: (sessionId) => ipcRenderer.invoke('mirante:terminal:close', sessionId),
    status: (sessionId) => ipcRenderer.invoke('mirante:terminal:status', sessionId),
    subscribe: (sessionId, listener) => {
      const handler = (_event: Electron.IpcRendererEvent, id: string, data: string) => { if (id === sessionId) listener(data) }
      ipcRenderer.on('mirante:terminal:data', handler)
      void ipcRenderer.invoke('mirante:terminal:subscribe', sessionId)
      return () => ipcRenderer.removeListener('mirante:terminal:data', handler)
    }
  },
  chat: {
    send: (input) => ipcRenderer.invoke('mirante:chat:send', input),
    retry: (projectId) => ipcRenderer.invoke('mirante:chat:retry', projectId),
    stop: (projectId) => ipcRenderer.invoke('mirante:chat:stop', projectId),
    current: (projectId) => ipcRenderer.invoke('mirante:chat:current', projectId),
    onEvent: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, chatEvent: Parameters<typeof listener>[0]) => listener(chatEvent)
      ipcRenderer.on('mirante:chat:event', handler)
      return () => ipcRenderer.removeListener('mirante:chat:event', handler)
    }
  },
  tools: {
    detect: () => ipcRenderer.invoke('mirante:runtime:detect-tools'),
    recheck: () => ipcRenderer.invoke('mirante:runtime:recheck-tools')
  },
  privacy: {
    deleteHistory: (projectId) => ipcRenderer.invoke('mirante:privacy:delete-history', projectId),
    oldCopies: () => ipcRenderer.invoke('mirante:privacy:old-copies'),
    openDataFolder: () => ipcRenderer.invoke('mirante:privacy:open-data-folder'),
    openRules: (provider) => ipcRenderer.invoke('mirante:privacy:open-rules', provider)
  },
  feedback: {
    prepare: (input) => ipcRenderer.invoke('mirante:feedback:prepare', input),
    open: (id) => ipcRenderer.invoke('mirante:feedback:open', id)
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
    startPlan: (planId) => ipcRenderer.invoke('mirante:runtime:start-plan', planId),
    run: (taskId, prompt) => ipcRenderer.invoke('mirante:runtime:run', taskId, prompt),
    cancel: (runId) => ipcRenderer.invoke('mirante:runtime:cancel', runId)
  }
}
contextBridge.exposeInMainWorld('mirante', bridge)
