import type { DomainEvent, Evidence, Execution, Message } from '../../../shared/domain'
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
export type TimelineItem =
  | { kind: 'message'; id: string; at: string; from: string; body: string }
  | { kind: 'work'; id: string; at: string; title: string; running: boolean; error?: string; files: FileDiff[]; commands: CommandRun[] }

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

export function timelineFor(agentId: string, input: { messages: Message[]; executions: Execution[]; events: DomainEvent[]; evidence: Evidence[]; now: number }): TimelineItem[] {
  const items: TimelineItem[] = []
  for (const message of input.messages) if ((message.from === agentId || message.to === agentId) && !isProtocolLine(message.body)) items.push({ kind: 'message', id: message.id, at: message.occurredAt, from: message.from, body: message.body })
  for (const execution of input.executions) {
    if (execution.agentId !== agentId) continue
    items.push({
      kind: 'work', id: execution.id, at: execution.finishedAt ?? execution.startedAt ?? '', title: workTitle(execution, input.now), running: ACTIVE.includes(execution.status),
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
