import { randomUUID } from 'node:crypto'
import type { EventBus } from '../core/event-bus'
import type { PermissionDecision, PermissionRequest } from '../shared/domain'
import type { PermissionAnswer, PermissionAsk } from './permission-gateway'
import { projectScope } from './project-context'
import { redactBounded, text } from './redaction'

interface Owner { projectId: string; taskId: string; agentId: string; hold(held: boolean): void }
type Decision = PermissionDecision | 'expired'
const deny = (message = 'Permissão recusada.'): PermissionAnswer => ({ behavior: 'deny', message })
const closed = () => new Error('Este pedido não está mais aberto.')
const visible = (raw: string) => redactBounded(raw, 4000).replace(/[\p{Cc}\p{Cf}]/gu, c =>
  c === '\n' || c === '\t' ? c : '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))

function describe({ runId, tool, input }: PermissionAsk, owner: Owner): PermissionRequest {
  const raw = tool === 'Bash' ? text(input.command) : ''
  const command = visible(raw)
  const target = visible(text(input.file_path) || text(input.url) || text(input.path))
  const description = visible(text(input.description))
  const canAlwaysAllow = Boolean(raw.trim()) && raw.length <= 4000 && raw === command
  return {
    id: randomUUID(), projectId: owner.projectId, taskId: owner.taskId, agentId: owner.agentId, executionId: runId,
    tool: visible(tool), ...(command ? { command } : {}), ...(target ? { target } : {}), ...(description ? { description } : {}),
    canAlwaysAllow, status: 'pending', requestedAt: new Date().toISOString(),
    ...(!canAlwaysAllow ? { warning: raw ? 'O comando foi cortado, mascarado ou contém caracteres invisíveis.' : 'Só é possível guardar comandos Bash completos.' } : {})
  }
}

export function createPermissionRequests(bus: EventBus) {
  const runs = new Map<string, Owner & { count: number; controller: AbortController }>()
  const pending = new Map<string, { request: PermissionRequest; finish(decision: Decision, message?: string): Promise<void> }>()
  // Serializa alterações da lista para duas decisões simultâneas não perderem comandos.
  let writes = Promise.resolve()
  function change(projectId: string, command: string, add: boolean, signal?: AbortSignal) {
    const operation = writes.then(async () => {
      const { projection, emit } = projectScope(bus, projectId)
      const project = (await projection(bus)).projects[projectId]
      const commands = new Set(project.allowedCommands)
      if (signal?.aborted) throw closed()
      if (add) commands.add(command)
      else commands.delete(command)
      await emit(bus, 'project.allowed_commands.changed', 'human', { commands: [...commands] }, projectId)
    })
    writes = operation.catch(() => {})
    return operation
  }
  async function ask(input: PermissionAsk, connection: AbortSignal): Promise<PermissionAnswer> {
    const owner = runs.get(input.runId)
    if (!owner || owner.count >= 20 || connection.aborted) return deny()
    const signal = AbortSignal.any([connection, owner.controller.signal])
    if (++owner.count === 1) owner.hold(true)
    try {
      const request = describe(input, owner)
      const { projectId, id, command, canAlwaysAllow } = request
      const { emit, projection } = projectScope(bus, projectId)
      const project = (await projection(bus)).projects[projectId]
      if (signal.aborted) return deny()
      if (canAlwaysAllow && command && project.allowedCommands?.includes(command)) return { behavior: 'allow' }
      await emit(bus, 'permission.requested', owner.agentId, { request }, input.runId)
      return await new Promise<PermissionAnswer>(resolve => {
        const expire = () => { void finish('expired').catch(() => {}) }
        const timer = setTimeout(() => { void finish('expired', 'Ninguém respondeu a tempo.').catch(() => {}) }, 3600000)
        async function finish(decision: Decision, message?: string) {
          if (!pending.delete(id)) throw closed()
          clearTimeout(timer)
          signal.removeEventListener('abort', expire)
          try {
            if (signal.aborted) decision = 'expired'
            if (decision === 'allow_always' && command) await change(projectId, command, true, signal)
            if (signal.aborted) decision = 'expired'
            await emit(bus, 'permission.decided', decision === 'expired' ? 'system' : 'human', { requestId: id, decision }, input.runId)
            resolve(!signal.aborted && (decision === 'allow_once' || decision === 'allow_always') ? { behavior: 'allow' } : deny(message))
          } catch (error) {
            resolve(deny())
            throw error
          }
        }
        pending.set(id, { request, finish })
        signal.addEventListener('abort', expire, { once: true })
        if (signal.aborted) expire()
      })
    } finally {
      if (--owner.count === 0) owner.hold(false)
    }
  }
  function close(runId: string) {
    runs.get(runId)?.controller.abort()
    runs.delete(runId)
  }
  return {
    ask, close,
    register(runId: string, owner: Owner) {
      close(runId)
      runs.set(runId, { ...owner, count: 0, controller: new AbortController() })
    },
    async decide(input: { projectId: string; requestId: string; decision: PermissionDecision }) {
      const item = pending.get(input.requestId)
      if (!item || item.request.projectId !== input.projectId) throw closed()
      if (!['allow_once', 'allow_always', 'deny'].includes(input.decision) ||
          (input.decision === 'allow_always' && !item.request.canAlwaysAllow)) throw Error('Esta permissão não pode ser guardada.')
      await item.finish(input.decision)
    },
    remove: (input: { projectId: string; command: string }) => change(input.projectId, input.command, false)
  }
}
