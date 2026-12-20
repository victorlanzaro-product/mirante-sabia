import type { ExecutionUsage, Id, ProviderId } from '../shared/domain'
import type { UsageLimit } from './usage-limit'

// `ProviderId` mora no dominio compartilhado porque e valor persistido em
// evento, nao detalhe do harness.
export type { ProviderId } from '../shared/domain'

export type RuntimeStatus =
  | 'queued'
  | 'starting'
  | 'running'
  | 'succeeded'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out'

export interface RuntimeRun {
  id: Id
  taskId: Id
  status: RuntimeStatus
  /** Ausente nos runs criados antes do harness multi-provider. */
  provider?: ProviderId
  startedAt?: string
  finishedAt?: string
  pid?: number
  code?: number | null
  signal?: NodeJS.Signals | null
  error?: string
}

/**
 * Telemetria de uso. Todo campo e opcional por decisao: quando o provider nao
 * reporta um numero, o campo permanece ausente e a UI mostra "desconhecido".
 * Nunca estime custo.
 *
 * Reaproveita os nomes de `ExecutionUsage` (em vez do `costUsd` do plano) para
 * manter compatibilidade estrutural com os eventos ja persistidos.
 */
export type RuntimeUsage = Pick<ExecutionUsage, 'inputTokens' | 'cachedInputTokens' | 'outputTokens' | 'estimatedCostUsd'>

/**
 * Descricao completa de uma execucao, independente de provider.
 *
 * INVARIANTE DE SEGURANCA: `RunSpec` e serializavel e pode ser persistido, logado
 * e exportado na auditoria. Por isso nao carrega credenciais, headers nem
 * environment. Segredos sao resolvidos no Main e entregues ao adapter na sua
 * construcao (`RuntimeAdapterOptions`), nunca por execucao e nunca no event log.
 */
export interface RunSpec {
  runId: Id
  taskId: Id
  provider: ProviderId
  prompt: string
  cwd: string
  /** Escritores usam `workspace-write`; revisores sao intencionalmente `read-only`. */
  mode: 'read-only' | 'workspace-write'
  timeoutMs: number
  /** Único comando que o escritor pode rodar sem perguntar. Ausente: nenhum. */
  verificationCommand?: string
  /** Ausente significa o default configurado no provider. */
  model?: string
  /** Retoma uma sessao anterior do provider em vez de criar uma nova. */
  resumeSessionId?: string
  /**
   * Pede o texto da resposta aos poucos, enquanto e escrito (conversa do Mirante).
   * Quem nao precisa (execucoes de agentes) deixa ausente e o argv nao muda.
   */
  streamText?: boolean
}

/**
 * Texto da resposta do agente, normalizado entre providers. `replace` marca o
 * inicio de uma nova mensagem: quem acumula descarta o texto anterior. Assim o
 * texto acumulado termina igual a `RuntimeExit.finalMessage` (a ultima mensagem).
 */
export interface RuntimeText {
  runId: Id
  text: string
  replace?: boolean
  sequence: number
}

export type RuntimeOutput = {
  runId: Id
  stream: 'stdout' | 'stderr'
  text: string
  sequence?: number
  parsed?: unknown
  parseError?: string
  truncated?: boolean
}

export type RuntimeExit = {
  runId: Id
  taskId?: Id
  code: number | null
  signal?: NodeJS.Signals | null
  status?: Exclude<RuntimeStatus, 'queued' | 'starting' | 'running' | 'completed'>
  startedAt?: string
  finishedAt?: string
  error?: string
  /** Identidade de sessao do provider, quando ele fornece uma. Habilita resume. */
  providerThreadId?: string
  outputBytes?: number
  outputLines?: number
  usage?: RuntimeUsage
  finalMessage?: string
  usageLimit?: UsageLimit
}

/**
 * Evento normalizado do runtime. Qualquer provider fala este vocabulario; a
 * orquestracao nunca ve JSONL, SSE ou o formato nativo de ninguem.
 *
 * Uso do provider viaja em `RuntimeExit.usage`; atividade de ferramenta usa
 * um callback normalizado separado, sem expor os streams nativos ao core.
 */
export type RuntimeEvent = RuntimeLifecycleEvent | { type: 'activity'; activity: RuntimeActivity }

export type RuntimeActivity = {
  runId: Id
  kind: 'tool_started' | 'tool_finished' | 'thinking' | 'message'
  tool: 'shell' | 'edit' | 'read' | 'search' | 'web' | 'other'
  target: string
  /** Comando completo (ferramenta shell), ainda sem redação; o Main redige e limita. */
  command?: string
  exitCode?: number
  status?: 'ok' | 'error'
  sequence: number
}

export type RuntimeLifecycleEvent =
  | { type: 'starting' | 'running'; run: RuntimeRun }
  | { type: 'output'; output: RuntimeOutput }
  | { type: 'finished'; result: RuntimeExit }

export interface RuntimeAvailability {
  available: boolean
  version?: string
  error?: string
}

/**
 * Wiring que o Main entrega ao adapter na construcao. E aqui que credenciais
 * entram, quando um provider precisar delas: fora do `RunSpec` e fora do evento.
 */
export interface RuntimeAdapterOptions {
  permissionHook?: (runId: Id) => { url: string; token: string } | undefined
  cwd: string
  onOutput?: (output: RuntimeOutput) => void
  onExit?: (exit: RuntimeExit) => void
  onLifecycle?: (event: RuntimeLifecycleEvent) => void
  onActivity?: (activity: RuntimeActivity) => void
  onText?: (text: RuntimeText) => void
}

/**
 * Contrato-alvo do harness. O core nunca conhece argv, flags ou formato de
 * streaming de nenhum provider: tudo isso vive dentro do adapter.
 */
export interface RuntimeAdapter {
  holdTimeout?(runId: Id, held: boolean): void
  readonly provider: ProviderId
  /** Sonda rapida e sincrona, usada nas pre-condicoes de dispatch. */
  isAvailable(cwd?: string): boolean
  checkAvailability(cwd?: string): Promise<RuntimeAvailability>
  start(spec: RunSpec): Promise<RuntimeRun>
  cancel(runId: Id): Promise<void>
  shutdown(): Promise<void>
}

/**
 * O registry guarda fabricas, nao instancias: cada servico do Main constroi seu
 * adapter com o proprio wiring de callbacks.
 */
export interface RuntimeAdapterFactory<TAdapter = RuntimeAdapter> {
  readonly provider: ProviderId
  create(options: RuntimeAdapterOptions): TAdapter
}
