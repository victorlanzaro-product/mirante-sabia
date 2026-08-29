import type { ExecutionUsage, Id } from '../shared/domain'

/**
 * Harness suportados. `codex-cli` e o unico implementado hoje; os demais existem
 * no contrato para que a orquestracao nunca precise de condicionais por provider.
 *
 * Valores sao persistidos em eventos e precisam permanecer estaveis: adicionar um
 * membro e compativel com replay, renomear ou remover nao e.
 */
export type ProviderId = 'codex-cli' | 'claude-code' | 'openai-compatible'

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
  /** Ausente significa o default configurado no provider. */
  model?: string
  /** Retoma uma sessao anterior do provider em vez de criar uma nova. */
  resumeSessionId?: string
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
  cwd: string
  onOutput?: (output: RuntimeOutput) => void
  onExit?: (exit: RuntimeExit) => void
  onLifecycle?: (event: RuntimeLifecycleEvent) => void
}

/**
 * Contrato-alvo do harness. O core nunca conhece argv, flags ou formato de
 * streaming de nenhum provider: tudo isso vive dentro do adapter.
 */
export interface RuntimeAdapter {
  readonly provider: ProviderId
  checkAvailability(cwd?: string): Promise<RuntimeAvailability>
  start(spec: RunSpec): Promise<RuntimeRun>
  cancel(runId: Id): Promise<void>
  shutdown(): Promise<void>
}

/**
 * Forma que o `CodexRuntime` atual satisfaz, antes do Marco 2 mover argv/JSONL
 * para dentro de um adapter de verdade.
 *
 * DEBITO TEMPORARIO — remover no Marco 2, quando `start(spec: RunSpec)` passar a
 * ser a unica assinatura. Existe para que o registry possa ser introduzido agora
 * sem alterar o comportamento do runtime.
 */
export interface TransitionalRuntimeAdapter {
  readonly provider: ProviderId
  isAvailable(cwd?: string): boolean
  checkAvailability(cwd?: string): Promise<RuntimeAvailability>
  start(taskId: Id, prompt: string, options?: TransitionalStartOptions): Promise<RuntimeRun>
  cancel(runId: Id): Promise<void>
  shutdown(): Promise<void>
}

export interface TransitionalStartOptions {
  cwd?: string
  timeoutMs?: number
  runId?: Id
  resumeThreadId?: string
  model?: string
  sandbox?: 'read-only' | 'workspace-write'
}

/**
 * O registry guarda fabricas, nao instancias: cada servico do Main constroi seu
 * adapter com o proprio wiring de callbacks.
 */
export interface RuntimeAdapterFactory<TAdapter = RuntimeAdapter> {
  readonly provider: ProviderId
  create(options: RuntimeAdapterOptions): TAdapter
}
