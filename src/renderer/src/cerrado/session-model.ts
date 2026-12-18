import type { Agent, Context, DomainEvent, Evidence, Execution, Message, Task } from '../../../shared/domain'
import { relativeTargetForExecution } from '../activity-path'
import { formatFailureReason } from '../failure-message'
import { diffLines, type DiffLine } from '../task-review-model'

/** Conversa, arquivos e código do Trabalho: funções puras sobre o que o Event Log já registrou. */
export interface FileDiff { path: string; added: number; removed: number; lines: DiffLine[] }

const PATH = /^diff --git a\/(.+?) b\/(.+)$/

/** Separa um `git diff` por arquivo e conta as linhas de cada um. */
export function filesFromDiff(content: string): FileDiff[] {
  const files: FileDiff[] = []
  for (const line of diffLines(content)) {
    const match = PATH.exec(line.text)
    if (match) { files.push({ path: match[2], added: 0, removed: 0, lines: [] }); continue }
    const file = files.at(-1)
    if (!file) continue
    file.lines.push(line)
    if (line.kind === 'added') file.added += 1
    if (line.kind === 'removed') file.removed += 1
  }
  return files
}

const isDiff = (item: Evidence) => item.id === `evidence:${item.executionId}:git-diff`

export function executionFiles(executionId: string, evidence: Evidence[]): FileDiff[] {
  return filesFromDiff(evidence.find((item) => item.executionId === executionId && isDiff(item))?.content ?? '')
}

export interface CommandRun { text: string; ok?: boolean }
export interface LastAction { label: string; since: string; ago: string }
export type TimelineItem =
  | { kind: 'message'; id: string; at: string; from: string; body: string }
  | { kind: 'work'; id: string; at: string; title: string; running: boolean; lastAction?: LastAction; error?: string; files: FileDiff[]; commands: CommandRun[] }
  | { kind: 'review_returned'; id: string; at: string; reviewerId: string; reviewerName?: string; devId: string; devName?: string; taskTitle?: string; notes: string; devWillReceive: string[]; devStatus: 'will_receive' | 'received' }

const ACTIVE: ReadonlyArray<Execution['status']> = ['queued', 'starting', 'running']

export function durationText(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

function workTitle(execution: Execution, now: number): string {
  if (execution.status === 'queued' || execution.status === 'starting') return 'Iniciando'
  if (!execution.startedAt) return execution.status === 'failed' ? 'Falhou' : 'Trabalho registrado'
  const end = execution.finishedAt ? Date.parse(execution.finishedAt) : now
  const spent = durationText(end - Date.parse(execution.startedAt))
  if (execution.status === 'running') return `Trabalhando há ${spent}`
  if (!execution.finishedAt) return 'Trabalho encerrado'
  return execution.status === 'succeeded' ? `Trabalhou por ${spent}` : `${execution.status === 'cancelled' ? 'Cancelado' : execution.status === 'timed_out' ? 'Expirou' : 'Falhou'} após ${spent}`
}

/** Um comando só ganha ✓ com evidência de término `ok` no log; senão aparece sem marca. */
function commandsOf(execution: Execution, events: DomainEvent[], evidence: Evidence[]): CommandRun[] {
  const commands = new Map<string, CommandRun>()
  for (const item of evidence) if (item.executionId === execution.id && item.command && !isDiff(item)) commands.set(item.command, { text: item.command, ...(item.status ? { ok: item.status === 'ok' } : {}) })
  for (const event of events) {
    if (event.type !== 'execution.activity') continue
    const payload = event.payload as { executionId?: string; tool?: string; target?: string; command?: string; kind?: string; status?: string }
    if (payload.executionId !== execution.id || payload.tool !== 'shell' || !payload.target) continue
    // Eventos novos trazem o comando completo; os antigos, só o alvo curto.
    const text = payload.command ?? payload.target
    const current = commands.get(text) ?? { text }
    if (payload.kind === 'tool_finished' && payload.status) current.ok = payload.status === 'ok'
    commands.set(text, current)
  }
  return [...commands.values()]
}

/** Linha do tempo só do agente pedido: mensagens dele ou para ele e o trabalho de cada execução. */
/** Históricos antigos guardaram linhas de protocolo da CLI como mensagem; elas não são fala. */
const isProtocolLine = (body: string) => /^\s*\{\s*"type"\s*:\s*"/.test(body)

const contextLabel: Record<Context['kind'], string> = {
  operator_instruction: 'Orientação do operador',
  consultation_summary: 'Análise do squad',
  implementation_summary: 'Resumo anterior',
  review_feedback: 'Parecer do Reviewer',
  decision: 'Decisão',
  memory_summary: 'Memória condensada'
}

/**
 * Espelha `assembleAgentPrompt`: mostra o contexto e o inbox que o Dev recebe na tentativa seguinte.
 * Com `until`, devolve só o que existia naquela devolução (devolução já refeita); o parecer da própria
 * devolução (`ownExecutionId`) entra mesmo sendo publicado logo depois de `review.completed`.
 */
function devHandoffItems(taskId: string, devId: string, notes: string, contexts: Context[], messages: Message[], agentName: (id: string) => string, until?: { at: string; ownExecutionId?: string }): string[] {
  const own = (context: Context) => context.kind === 'review_feedback' && until?.ownExecutionId !== undefined && context.executionId === until.ownExecutionId
  const allContexts = contexts
    .filter((context) => context.taskId === taskId && context.audienceIds.includes(devId) && (!until || context.createdAt <= until.at || own(context)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const latestMemory = allContexts.filter((context) => context.kind === 'memory_summary').at(-1)
  const effectiveContexts = latestMemory
    ? [latestMemory, ...allContexts.filter((context) => context.kind !== 'memory_summary' && (context.createdAt > latestMemory.createdAt || own(context)))]
    : allContexts
  const items = effectiveContexts.map((context) => `${contextLabel[context.kind]}: ${context.content}`)
  if (notes && !effectiveContexts.some((context) => context.kind === 'review_feedback' && context.content === notes)) {
    items.push(`${contextLabel.review_feedback}: ${notes}`)
  }
  const inbox = messages
    .filter((message) => message.taskId === taskId && message.to === devId && message.executionId === undefined
      && (!latestMemory || message.occurredAt > latestMemory.createdAt) && (!until || message.occurredAt <= until.at))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  for (const message of inbox) items.push(`Mensagem de ${agentName(message.from)}: ${message.body}`)
  return items
}

function formatActivityLabel(kind: string | undefined, tool: string | undefined, rawTarget: string | undefined, execution: Execution): string {
  const target = rawTarget ? relativeTargetForExecution(rawTarget, execution) : ''
  if (kind === 'thinking') return target ? `Pensando: ${target}` : 'Pensando'
  const finished = kind === 'tool_finished'
  const verb = tool === 'read' ? (finished ? 'Leu' : 'Lendo')
    : tool === 'edit' ? (finished ? 'Editou' : 'Editando')
      : tool === 'shell' ? (finished ? 'Executou' : 'Executando')
        : tool === 'search' ? (finished ? 'Buscou' : 'Buscando')
          : tool === 'web' ? (finished ? 'Consultou' : 'Consultando')
            : ''
  if (verb && target) return `${verb} ${target}`
  return target || verb || 'Atividade registrada'
}

/** Última ação real de uma execução em andamento e há quanto tempo ocorreu; nunca estima progresso. */
function lastActionOf(execution: Execution, events: DomainEvent[], now: number, agent?: Agent): LastAction | undefined {
  if (!ACTIVE.includes(execution.status)) return undefined
  const lastEvent = [...events].reverse().find((event) =>
    event.type === 'execution.activity' && (event.payload as { executionId?: string }).executionId === execution.id
  )
  if (lastEvent) {
    const payload = lastEvent.payload as { kind?: string; tool?: string; target?: string; command?: string }
    const since = lastEvent.occurredAt
    const parsed = Date.parse(since)
    const rawTarget = payload.tool === 'shell' ? (payload.command ?? payload.target) : payload.target
    return {
      label: formatActivityLabel(payload.kind, payload.tool, rawTarget, execution),
      since,
      ago: Number.isNaN(parsed) ? 'agora' : durationText(now - parsed)
    }
  }
  const current = agent?.currentActivity
  if (current && current.executionId === execution.id) {
    const parsed = Date.parse(current.since)
    const rawTarget = current.tool === 'shell' ? (current.command ?? current.target) : current.target
    return {
      label: formatActivityLabel(current.kind, current.tool, rawTarget, execution),
      since: current.since,
      ago: Number.isNaN(parsed) ? 'agora' : durationText(now - parsed)
    }
  }
  return undefined
}

export function timelineFor(agentId: string, input: {
  messages: Message[]; executions: Execution[]; events: DomainEvent[]; evidence: Evidence[]; now: number
  contexts?: Context[]; tasks?: Task[]; agents?: Agent[]
}): TimelineItem[] {
  const items: TimelineItem[] = []
  const agentById = new Map((input.agents ?? []).map((agent) => [agent.id, agent]))
  const taskById = new Map((input.tasks ?? []).map((task) => [task.id, task]))
  const agentName = (id: string) => id === 'human' ? 'Você' : agentById.get(id)?.name ?? id
  const returnedMessageKeys = new Set<string>()
  // Só a última devolução de cada tarefa ainda pode estar pendente; as anteriores já foram refeitas.
  const lastReturnIndex = new Map<string, number>()
  input.events.forEach((event, index) => {
    const payload = event.payload as { taskId?: string; approved?: boolean }
    if (event.type === 'review.completed' && payload.approved === false && payload.taskId) lastReturnIndex.set(payload.taskId, index)
  })

  for (const [eventIndex, event] of input.events.entries()) {
    if (event.type !== 'review.completed') continue
    const payload = event.payload as { taskId?: string; approved?: boolean; notes?: string; reviewExecutionId?: string; subjectExecutionId?: string }
    if (payload.approved !== false || !payload.taskId) continue
    const reviewerId = event.actorId
    const task = taskById.get(payload.taskId)
    const subjectExec = payload.subjectExecutionId ? input.executions.find((item) => item.id === payload.subjectExecutionId) : undefined
    const relatedMsg = payload.reviewExecutionId ? input.messages.find((item) => item.executionId === payload.reviewExecutionId && item.from === reviewerId) : undefined
    const devId = task?.assigneeId ?? subjectExec?.agentId ?? relatedMsg?.to ?? ''
    if (agentId !== reviewerId && agentId !== devId) continue
    const notes = typeof payload.notes === 'string' && payload.notes.trim() ? payload.notes.trim() : 'Revisão devolvida sem parecer registrado.'
    if (payload.reviewExecutionId) returnedMessageKeys.add(`${payload.reviewExecutionId}:${reviewerId}:${devId}`)
    const reworked = devId !== '' && input.events.slice(eventIndex + 1).some((later) => {
      if (later.type !== 'execution.created') return false
      const created = (later.payload as { execution?: Execution }).execution
      return created !== undefined && created.taskId === payload.taskId && created.agentId === devId
    })
    const pending = lastReturnIndex.get(payload.taskId) === eventIndex && !reworked && task?.status !== 'completed'
    items.push({
      kind: 'review_returned',
      id: `review-returned:${event.id}`,
      at: event.occurredAt,
      reviewerId,
      ...(agentById.get(reviewerId)?.name ? { reviewerName: agentById.get(reviewerId)!.name } : {}),
      devId,
      ...(devId && agentById.get(devId)?.name ? { devName: agentById.get(devId)!.name } : {}),
      ...(task?.title ? { taskTitle: task.title } : {}),
      notes,
      devStatus: pending ? 'will_receive' : 'received',
      devWillReceive: devId
        ? devHandoffItems(payload.taskId, devId, notes, input.contexts ?? [], input.messages, agentName, pending ? undefined : { at: event.occurredAt, ...(payload.reviewExecutionId ? { ownExecutionId: payload.reviewExecutionId } : {}) })
        : [`${contextLabel.review_feedback}: ${notes}`]
    })
  }

  for (const message of input.messages) {
    if (message.executionId && returnedMessageKeys.has(`${message.executionId}:${message.from}:${message.to}`)) continue
    if ((message.from === agentId || message.to === agentId) && !isProtocolLine(message.body)) items.push({ kind: 'message', id: message.id, at: message.occurredAt, from: message.from, body: message.body })
  }
  for (const execution of input.executions) {
    // Cada resposta da conversa do Mirante já aparece como mensagem; não vira cartão de trabalho.
    if (execution.agentId !== agentId || execution.kind === 'conversation') continue
    const lastAction = lastActionOf(execution, input.events, input.now, agentById.get(agentId))
    items.push({
      kind: 'work', id: execution.id, at: execution.finishedAt ?? execution.startedAt ?? '', title: workTitle(execution, input.now), running: ACTIVE.includes(execution.status),
      ...(lastAction ? { lastAction } : {}),
      ...(execution.error ? { error: formatFailureReason(execution.error) } : {}), files: executionFiles(execution.id, input.evidence), commands: commandsOf(execution, input.events, input.evidence)
    })
  }
  return items.sort((a, b) => a.at.localeCompare(b.at))
}

export interface ChangedFile extends FileDiff { executionId: string; agentId: string }

/** Último diff registrado de cada arquivo do projeto. Não lê o disco: é o que os agentes alteraram. */
export function changedFiles(executions: Execution[], evidence: Evidence[]): ChangedFile[] {
  const byPath = new Map<string, ChangedFile>()
  const ordered = [...executions].sort((a, b) => (a.finishedAt ?? a.startedAt ?? '').localeCompare(b.finishedAt ?? b.startedAt ?? ''))
  for (const execution of ordered) for (const file of executionFiles(execution.id, evidence)) byPath.set(file.path, { ...file, executionId: execution.id, agentId: execution.agentId })
  return [...byPath.values()]
}

export interface TreeNode { name: string; path: string; file?: ChangedFile; children: TreeNode[] }

/** Árvore de pastas: pastas antes de arquivos, cada grupo em ordem alfabética. */
export function fileTree(files: ChangedFile[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [] }
  for (const file of files) {
    let node = root
    const parts = file.path.split('/')
    parts.forEach((name, index) => {
      const path = parts.slice(0, index + 1).join('/')
      let child = node.children.find((item) => item.name === name)
      if (!child) { child = { name, path, children: [] }; node.children.push(child) }
      if (index === parts.length - 1) child.file = file
      node = child
    })
  }
  const sort = (node: TreeNode) => { node.children.sort((a, b) => Number(Boolean(a.file)) - Number(Boolean(b.file)) || a.name.localeCompare(b.name)); node.children.forEach(sort) }
  sort(root)
  return root.children
}
