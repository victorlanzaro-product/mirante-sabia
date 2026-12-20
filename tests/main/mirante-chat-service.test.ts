import { describe, expect, it } from 'vitest'
import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject, setAgentRuntime } from '../../src/main/command-service'
import { createMiranteChatService, type MiranteChatDeps } from '../../src/main/mirante-chat-service'
import { RuntimeRegistry } from '../../src/runtimes/registry'
import type { ProviderId, RunSpec, RuntimeAdapter, RuntimeAdapterOptions, RuntimeExit } from '../../src/runtimes/domain'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../src/shared/domain'
import type { MiranteChatEvent } from '../../src/shared/bridge'
import type { ToolDetection } from '../../src/shared/tool-detection'

/**
 * Ferramenta FALSA com respostas roteirizadas (fictícias). O CI nunca chama Claude Code
 * nem Codex: cada passo do roteiro diz o que a "ferramenta" escreve e como termina.
 */
type Step = {
  chunks?: Array<{ text: string; replace?: boolean }>
  exit?: Partial<RuntimeExit>
  /** Não termina sozinho: espera `cancel` (para testar "Parar"). */
  hang?: boolean
}

class ScriptedTool implements RuntimeAdapter {
  constructor(readonly provider: ProviderId, private readonly options: RuntimeAdapterOptions, private readonly script: Step[], private readonly log: RunSpec[]) {}
  private hanging?: RunSpec
  isAvailable() { return true }
  async checkAvailability() { return { available: true } }
  async start(spec: RunSpec) {
    this.log.push(spec)
    const step = this.script.shift() ?? { exit: { status: 'failed', error: 'roteiro acabou' } }
    queueMicrotask(() => {
      let sequence = 0
      for (const chunk of step.chunks ?? []) this.options.onText?.({ runId: spec.runId, text: chunk.text, ...(chunk.replace ? { replace: true } : {}), sequence: ++sequence })
      if (step.hang) { this.hanging = spec; return }
      this.options.onExit?.({ runId: spec.runId, taskId: spec.taskId, code: 0, status: 'succeeded', ...step.exit })
    })
    return { id: spec.runId, taskId: spec.taskId, provider: this.provider, status: 'running' as const, startedAt: '2026-01-01T00:00:00.000Z' }
  }
  async cancel(runId: string) {
    if (this.hanging?.runId !== runId) return
    this.hanging = undefined
    this.options.onExit?.({ runId, code: null, signal: 'SIGTERM', status: 'cancelled' })
  }
  async shutdown() {}
}

const ready = (provider: ToolDetection['provider']) => ({ provider, state: 'ready' as const, nextAction: 'Pronto.' })
const signedOut = (provider: ToolDetection['provider']) => ({ provider, state: 'signed_out' as const, nextAction: `Entre pelo ${provider} no terminal e verifique de novo.` })

async function setup(options: { script?: Step[]; detections?: Array<Pick<ToolDetection, 'provider' | 'state' | 'nextAction'>>; workspace?: string } = {}) {
  const bus = new EventBus(new MemoryEventRepository())
  await bootstrapProject(bus)
  if (options.workspace) await bus.publish({ id: 'ws', type: 'project.workspace.selected', projectId: LEGACY_PROJECT_ID, actorId: 'human', correlationId: 'ws', occurredAt: '2026-01-01T00:00:00.000Z', payload: { workspacePath: options.workspace } })
  const script = options.script ?? []
  const specs: RunSpec[] = []
  const registry = new RuntimeRegistry<RuntimeAdapter>()
  for (const provider of ['claude-code', 'codex-cli'] as const) registry.register({ provider, create: (adapterOptions) => new ScriptedTool(provider, adapterOptions, script, specs) })
  const notices: MiranteChatEvent[] = []
  let detections = options.detections ?? [ready('claude-code'), ready('codex-cli')]
  const deps: MiranteChatDeps = { bus, registry, neutralDir: async () => '/app/conversa-do-mirante', detectTools: async () => detections, notify: (event) => notices.push(event), detectionTtlMs: 0 }
  const service = createMiranteChatService(deps)
  const finished = () => new Promise<MiranteChatEvent>((resolve) => {
    const check = () => { const done = notices.find((event) => event.kind === 'finished'); if (done) { notices.splice(notices.indexOf(done), 1); resolve(done) } else setTimeout(check, 1) }
    check()
  })
  const state = async () => projectEvents(await bus.list(LEGACY_PROJECT_ID))
  const thread = async () => Object.values((await state()).messages).filter((message) => message.threadId === 'maestro').sort((a, b) => a.occurredAt.localeCompare(b.occurredAt))
  return { bus, service, specs, notices, finished, state, thread, setDetections: (value: typeof detections) => { detections = value } }
}

const fence = (json: string) => '```mirante-actions\n' + json + '\n```'

describe('conversa de verdade com o Mirante (ferramenta falsa)', () => {
  it('responde aos poucos, grava as duas mensagens e mostra os botões validados', async () => {
    const t = await setup({ script: [{ chunks: [{ text: '', replace: true }, { text: 'Você ainda não tem agentes. ' }, { text: 'Crie um para começar.' }], exit: { providerThreadId: 'sessao-ficticia-1', finalMessage: `Você ainda não tem agentes. Crie um para começar.\n${fence('{"actions":[{"type":"create_agent","suggestion":"desenvolvedor"},{"type":"apagar_tudo"}]}')}`, usage: { inputTokens: 10, outputTokens: 5 } } }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'Oi, por onde começo?' })
    await expect(t.finished()).resolves.toMatchObject({ status: 'succeeded' })
    expect(t.notices.filter((event) => event.kind === 'text').map((event) => event.kind === 'text' && event.text).join('')).toBe('Você ainda não tem agentes. Crie um para começar.')
    const messages = await t.thread()
    expect(messages.map(({ from, to, body }) => ({ from, to, body }))).toEqual([
      { from: 'human', to: 'maestro', body: 'Oi, por onde começo?' },
      { from: 'maestro', to: 'human', body: 'Você ainda não tem agentes. Crie um para começar.' }
    ])
    expect(messages[1].actions).toEqual([{ type: 'create_agent', suggestion: 'desenvolvedor' }])
    const execution = Object.values((await t.state()).executions).find((item) => item.kind === 'conversation')
    expect(execution).toMatchObject({ status: 'succeeded', provider: 'claude-code', providerThreadId: 'sessao-ficticia-1', usage: { inputTokens: 10, outputTokens: 5 } })
  })

  it('roda sempre somente leitura, sem projeto numa pasta neutra, com as instruções e o estado atual', async () => {
    const t = await setup({ script: [{ exit: { finalMessage: 'Olá!' } }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'quem está livre?' })
    await t.finished()
    const [spec] = t.specs
    expect(spec).toMatchObject({ mode: 'read-only', cwd: '/app/conversa-do-mirante', streamText: true, provider: 'claude-code' })
    expect(spec.resumeSessionId).toBeUndefined()
    expect(spec.prompt).toContain('Você é o Mirante')
    expect(spec.prompt).toContain('português do Brasil')
    expect(spec.prompt).toContain('Nenhum projeto aberto')
    expect(spec.prompt).toContain('Agentes: nenhum ainda')
    expect(spec.prompt).toContain('Modo de autonomia: pedir aprovação')
    expect(spec.prompt).toContain('mirante-actions')
    expect(spec.prompt.endsWith('MENSAGEM DA PESSOA:\nquem está livre?')).toBe(true)
  })

  it('com projeto aberto roda na pasta dele e lista os agentes', async () => {
    const t = await setup({ script: [{ exit: { finalMessage: 'Ok.' } }], workspace: process.cwd() })
    await t.bus.publish({ id: 'a1', type: 'agent.created', projectId: LEGACY_PROJECT_ID, actorId: 'human', correlationId: 'a1', occurredAt: '2026-01-01T00:00:01.000Z', payload: { agent: { id: 'ag-1', projectId: LEGACY_PROJECT_ID, name: 'Onça Dev (fictícia)', role: 'developer', runtime: 'codex-cli', status: 'idle', mission: 'Implementa telas de exemplo.' } } })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'quem está livre?' })
    await t.finished()
    expect(t.specs[0].cwd).toBe(process.cwd())
    expect(t.specs[0].mode).toBe('read-only')
    expect(t.specs[0].prompt).toContain('Onça Dev (fictícia) · executa tarefas · Codex · livre · instruções: Implementa telas de exemplo.')
  })

  it('retoma a sessão da ferramenta na mensagem seguinte e manda só o estado atualizado', async () => {
    const t = await setup({ script: [{ exit: { finalMessage: 'Primeira.', providerThreadId: 'sessao-a' } }, { exit: { finalMessage: 'Segunda.', providerThreadId: 'sessao-a' } }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'um' })
    await t.finished()
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'dois' })
    await t.finished()
    expect(t.specs[1].resumeSessionId).toBe('sessao-a')
    expect(t.specs[1].prompt).not.toContain('Você é o Mirante')
    expect(t.specs[1].prompt).toContain('ESTADO ATUAL')
  })

  it('se a retomada falhar, recomeça levando as últimas mensagens como contexto', async () => {
    const t = await setup({ script: [
      { exit: { finalMessage: 'Primeira resposta.', providerThreadId: 'sessao-velha' } },
      { exit: { status: 'failed', code: 1, error: 'session not found' } },
      { exit: { finalMessage: 'Voltei.', providerThreadId: 'sessao-nova' } }
    ] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'primeira pergunta' })
    await t.finished()
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'segunda pergunta' })
    await expect(t.finished()).resolves.toMatchObject({ status: 'succeeded' })
    expect(t.specs[1].resumeSessionId).toBe('sessao-velha')
    expect(t.specs[2].resumeSessionId).toBeUndefined()
    expect(t.specs[2].prompt).toContain('CONVERSA ANTERIOR')
    expect(t.specs[2].prompt).toContain('Pessoa: primeira pergunta')
    expect(t.specs[2].prompt).toContain('Mirante: Primeira resposta.')
    expect(t.specs[2].prompt).not.toContain('Pessoa: segunda pergunta')
    expect((await t.thread()).at(-1)?.body).toBe('Voltei.')
  })

  it('falha no meio: guarda o texto já escrito, marca a falha com motivo simples e deixa tentar de novo', async () => {
    const t = await setup({ script: [
      { chunks: [{ text: 'Estou olhando o proj' }], exit: { status: 'failed', code: 1, error: 'stream disconnected: ECONNRESET' } },
      { exit: { finalMessage: 'Agora foi.' } }
    ] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'o que falta?' })
    await expect(t.finished()).resolves.toMatchObject({ status: 'failed' })
    const failed = (await t.thread()).at(-1)
    expect(failed).toMatchObject({ from: 'maestro', body: 'Estou olhando o proj', outcome: 'failed', failureReason: 'O Claude Code parou de responder no meio do caminho.' })
    await t.service.retry({ projectId: LEGACY_PROJECT_ID })
    await expect(t.finished()).resolves.toMatchObject({ status: 'succeeded' })
    const messages = await t.thread()
    expect(messages.filter((message) => message.from === 'human')).toHaveLength(1)
    expect(messages.at(-1)?.body).toBe('Agora foi.')
    expect(t.specs[1].prompt).toContain('o que falta?')
  })

  it('"Parar" cancela a execução e guarda o que já tinha sido escrito', async () => {
    const t = await setup({ script: [{ chunks: [{ text: 'Começando a respo' }], hang: true }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'explique tudo' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(t.service.current(LEGACY_PROJECT_ID)?.text).toBe('Começando a respo')
    await t.service.stop({ projectId: LEGACY_PROJECT_ID })
    await expect(t.finished()).resolves.toMatchObject({ status: 'stopped' })
    expect((await t.thread()).at(-1)).toMatchObject({ body: 'Começando a respo', outcome: 'stopped' })
    const execution = Object.values((await t.state()).executions).find((item) => item.kind === 'conversation')
    expect(execution?.status).toBe('cancelled')
    expect(t.service.current(LEGACY_PROJECT_ID)).toBeUndefined()
  })

  it('não aceita uma segunda mensagem enquanto responde', async () => {
    const t = await setup({ script: [{ hang: true }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'um' })
    await expect(t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'dois' })).rejects.toThrow('ainda está respondendo')
    await t.service.stop({ projectId: LEGACY_PROJECT_ID })
    await t.finished()
  })

  it('usa a primeira ferramenta pronta do catálogo e grava a escolha no Mirante', async () => {
    const t = await setup({ script: [{ exit: { finalMessage: 'Oi.' } }], detections: [signedOut('claude-code'), ready('codex-cli')] })
    expect((await t.state()).agents.maestro.runtime).toBe('codex-cli')
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'oi' })
    await t.finished()
    expect(t.specs[0].provider).toBe('codex-cli')
    const t2 = await setup({ script: [{ exit: { finalMessage: 'Oi.' } }] })
    await t2.service.send({ projectId: LEGACY_PROJECT_ID, body: 'oi' })
    await t2.finished()
    expect(t2.specs[0].provider).toBe('claude-code')
    expect((await t2.state()).agents.maestro.runtime).toBe('claude-code')
  })

  it('respeita a ferramenta escolhida em Configurações e, se ela caiu, avisa e oferece trocar sem trocar sozinha', async () => {
    const t = await setup({ detections: [signedOut('claude-code'), ready('codex-cli')] })
    await setAgentRuntime(t.bus, { agentId: 'maestro', provider: 'claude-code', projectId: LEGACY_PROJECT_ID })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'oi' })
    await expect(t.finished()).resolves.toMatchObject({ status: 'failed' })
    expect(t.specs).toHaveLength(0)
    const reply = (await t.thread()).at(-1)
    expect(reply).toMatchObject({ outcome: 'failed', actions: [{ type: 'switch_tool', provider: 'codex-cli' }] })
    expect(reply?.failureReason).toContain('Claude Code não está pronto')
    expect((await t.state()).agents.maestro.runtime).toBe('claude-code')
  })

  it('ferramenta que cai no meio da resposta oferece a outra pronta', async () => {
    const t = await setup({ script: [{ exit: { status: 'failed', code: 1, error: 'Not logged in · Please run /login' } }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'oi' })
    t.setDetections([signedOut('claude-code'), ready('codex-cli')])
    await t.finished()
    const reply = (await t.thread()).at(-1)
    expect(reply?.failureReason).toContain('O Claude Code pediu login de novo.')
    expect(reply?.actions).toEqual([{ type: 'switch_tool', provider: 'codex-cli' }])
  })

  it('dá motivo específico só quando o runtime informou limite estruturado', async () => {
    const t = await setup({ script: [{ exit: { status: 'failed', code: 1, error: 'fixture error', usageLimit: { provider: 'claude-code', resetsAt: '2030-01-01T15:00:00.000Z', message: 'O Claude Code atingiu um limite de uso.' } } }, { exit: { status: 'failed', code: 1, error: 'fixture error', usageLimit: { provider: 'claude-code', message: 'O Claude Code atingiu um limite de uso.' } } }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'primeiro' })
    await t.finished()
    expect((await t.thread()).at(-1)?.failureReason).toContain('atingiu o limite de uso. Volta às')
    await t.service.retry({ projectId: LEGACY_PROJECT_ID })
    await t.finished()
    expect((await t.thread()).at(-1)?.failureReason).toBe('O Claude Code atingiu o limite de uso e não disse quando volta.')
  })

  it('não confunde 429, overloaded ou texto vago com limite de plano', async () => {
    for (const error of ['429', 'overloaded', 'rate limit reached']) {
      const t = await setup({ script: [{ exit: { status: 'failed', code: 1, error } }] })
      await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'tente' })
      await t.finished()
      expect((await t.thread()).at(-1)?.failureReason).not.toContain('limite de uso')
      if (error === '429' || error === 'overloaded') expect((await t.thread()).at(-1)?.failureReason).toContain('está sobrecarregado agora')
      else expect((await t.thread()).at(-1)?.failureReason).toBe('O Claude Code parou de responder no meio do caminho.')
    }
  })

  it('a conversa fica no projeto em que foi feita', async () => {
    const t = await setup({ script: [{ exit: { finalMessage: 'Oi.' } }] })
    await t.service.send({ projectId: LEGACY_PROJECT_ID, body: 'oi' })
    await t.finished()
    const other: DomainEvent[] = await t.bus.list('outro-projeto')
    expect(other.filter((event) => event.type === 'message.sent')).toHaveLength(0)
    await expect(t.service.send({ projectId: 'outro-projeto', body: 'oi' })).rejects.toThrow('Project does not exist')
  })
})
