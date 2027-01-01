import type { ProviderId } from './domain'
import { providerCanImplement } from './provider-capabilities'

export type ToolProvider = Extract<ProviderId, 'codex-cli' | 'claude-code' | 'cursor-agent'>
/** CLI do catálogo ou a chave de API direta, que dispensa terminal. */
export type ConnectableProvider = ToolProvider | 'openai-compatible'
export const API_KEY_PROVIDER = 'openai-compatible' as const
export const API_KEY_TOOL_LABEL = 'OpenAI compatível'
export type ToolState = 'missing' | 'signed_out' | 'incompatible' | 'error' | 'ready'

/** Resultado da detecção de uma ferramenta; `nextAction` já vem em português e é acionável. */
export interface ToolDetection {
  provider: ToolProvider
  state: ToolState
  executablePath?: string
  version?: string
  /** ISO 8601 da última verificação. */
  checkedAt: string
  detail?: string
  /** Versão antiga: comando que atualiza a cópia em uso, conforme o jeito como ela foi instalada. */
  updateCommand?: string
  /** Comando de login com o caminho inteiro, quando o terminal da pessoa pode ainda não conhecer a pasta. */
  loginCommand?: string
  nextAction: string
}

/** O que cada ferramenta sabe fazer; a conversa do Mirante e a execução dos agentes consultam isto. */
export interface ToolCapabilities {
  /** Continua uma sessão anterior em vez de reenviar o histórico. */
  resumeSession: boolean
  /** Entrega a resposta aos poucos, enquanto é escrita. */
  streaming: boolean
  /** Roda sem poder gravar arquivos (o Mirante só usa ferramentas assim). */
  readOnlyMode: boolean
  /** Aceita escolher o modelo por execução. */
  modelSelection: boolean
}

/** Descrição de uma ferramenta conectável. Uma ferramenta nova entra aqui e ganha um adapter em `src/runtimes`. */
export interface ToolDescriptor {
  provider: ToolProvider
  /** Nome curto para frases ("Entre pelo Claude Code…"). */
  name: string
  /** Nome completo para listas e cabeçalhos. */
  label: string
  /** Executável procurado no PATH. */
  command: string
  /** Instalador oficial: não depende de Node nem de Homebrew e grava em `~/.local/bin`. */
  installCommand: string
  /** Pacote no npm, para atualizar quem instalou por lá. */
  npmPackage?: string
  loginCommand: string
  capabilities: ToolCapabilities
}

/** Ordem de preferência: quando mais de uma está pronta, o Mirante usa a primeira desta lista. */
export const TOOL_CATALOG: readonly ToolDescriptor[] = [
  {
    provider: 'claude-code',
    name: 'Claude Code',
    label: 'Claude Code',
    command: 'claude',
    installCommand: 'curl -fsSL https://claude.ai/install.sh | bash',
    npmPackage: '@anthropic-ai/claude-code',
    loginCommand: 'claude auth login',
    capabilities: { resumeSession: true, streaming: true, readOnlyMode: true, modelSelection: true }
  },
  {
    provider: 'codex-cli',
    name: 'Codex',
    label: 'Codex CLI',
    command: 'codex',
    installCommand: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
    npmPackage: '@openai/codex',
    loginCommand: 'codex login',
    capabilities: { resumeSession: true, streaming: true, readOnlyMode: true, modelSelection: true }
  },
  {
    provider: 'cursor-agent',
    name: 'Cursor',
    label: 'Cursor CLI',
    command: 'agent',
    installCommand: 'curl https://cursor.com/install -fsSL | bash',
    loginCommand: 'agent login',
    capabilities: { resumeSession: true, streaming: true, readOnlyMode: true, modelSelection: true }
  }
]

export function toolDescriptor(provider: ToolProvider): ToolDescriptor {
  const found = TOOL_CATALOG.find((tool) => tool.provider === provider)
  if (!found) throw new Error(`Ferramenta desconhecida: ${provider}`)
  return found
}

/** Primeira ferramenta pronta, na ordem de preferência do catálogo. */
export function preferredReadyTool(detections: readonly Pick<ToolDetection, 'provider' | 'state'>[]): ToolProvider | undefined {
  return TOOL_CATALOG.find((tool) => detections.some((detection) => detection.provider === tool.provider && detection.state === 'ready'))?.provider
}

/** Chave salva no cofre local. */
export function apiKeyIsReady(status: { configured?: boolean } | boolean | null | undefined): boolean {
  return typeof status === 'boolean' ? status : Boolean(status?.configured)
}

/** A etapa Ferramenta e o uso sem CLI exigem chave salva e conexão testada. */
export function apiKeyCountsAsReadyTool(input: { configured?: boolean; tested?: boolean } | null | undefined): boolean {
  return Boolean(input?.configured && input?.tested)
}

/**
 * Há ferramenta com a qual o time pode editar: CLI pronta (exceto Cursor) ou chave de API salva.
 * Cursor sozinho não conta, porque só conversa e lê.
 */
export function hasReadyImplementableTool(
  detections: readonly Pick<ToolDetection, 'provider' | 'state'>[] | null | undefined,
  apiKeyConfigured = false
): boolean {
  if (apiKeyIsReady(apiKeyConfigured)) return true
  return Boolean(detections?.some((item) => item.state === 'ready' && providerCanImplement(item.provider)))
}

/** CLI pronta que pode editar; se não houver, a chave de API. Cursor não entra nesta escolha. */
export function preferredImplementableProvider(
  detections: readonly Pick<ToolDetection, 'provider' | 'state'>[] | null | undefined,
  apiKeyConfigured = false
): ConnectableProvider | undefined {
  const cli = detections ? preferredReadyTool(detections.filter((item) => providerCanImplement(item.provider))) : undefined
  if (cli) return cli
  return apiKeyIsReady(apiKeyConfigured) ? API_KEY_PROVIDER : undefined
}

export function isConnectableProvider(value: unknown): value is ConnectableProvider {
  return value === 'claude-code' || value === 'codex-cli' || value === 'cursor-agent' || value === 'openai-compatible'
}

export function connectableToolLabel(provider: ConnectableProvider): string {
  return provider === API_KEY_PROVIDER ? API_KEY_TOOL_LABEL : toolDescriptor(provider).name
}

/** Como a pessoa entra na ferramenta, numa frase acionável. */
export function signInHint(provider: ToolProvider): string {
  const tool = toolDescriptor(provider)
  return `Entre pelo ${tool.name} no terminal (${tool.loginCommand}) e verifique de novo.`
}
