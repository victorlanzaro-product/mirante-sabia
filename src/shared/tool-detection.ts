import type { ProviderId } from './domain'
import { detectHostPlatform, isWindowsHost } from './host-platform'

export type ToolProvider = Extract<ProviderId, 'codex-cli' | 'claude-code' | 'cursor-agent'>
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
  /** Instalador oficial no Mac e no Linux: não depende de Node nem de Homebrew e grava em `~/.local/bin`. */
  installCommand: string
  /** Instalador oficial no Windows, conferido na documentação do fornecedor. */
  windowsInstallCommand: string
  /** Pacote no npm, para atualizar quem instalou por lá. */
  npmPackage?: string
  loginCommand: string
  capabilities: ToolCapabilities
}

/** Instalador oficial atual do Cursor CLI. Trocar aqui muda o comando mostrado no Mac e no Windows. */
export const CURSOR_INSTALL_COMMAND = 'curl -fsSL https://x.ai/cli/unified/install.sh | bash'
export const CURSOR_WINDOWS_INSTALL_COMMAND = 'irm https://x.ai/cli/unified/install.ps1 | iex'

/** Ordem de preferência: quando mais de uma está pronta, o Mirante usa a primeira desta lista. */
export const TOOL_CATALOG: readonly ToolDescriptor[] = [
  {
    provider: 'claude-code',
    name: 'Claude Code',
    label: 'Claude Code',
    command: 'claude',
    installCommand: 'curl -fsSL https://claude.ai/install.sh | bash',
    windowsInstallCommand: 'irm https://claude.ai/install.ps1 | iex',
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
    windowsInstallCommand: 'powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"',
    npmPackage: '@openai/codex',
    loginCommand: 'codex login',
    capabilities: { resumeSession: true, streaming: true, readOnlyMode: true, modelSelection: true }
  },
  {
    provider: 'cursor-agent',
    name: 'Cursor',
    label: 'Cursor CLI',
    command: 'agent',
    installCommand: CURSOR_INSTALL_COMMAND,
    windowsInstallCommand: CURSOR_WINDOWS_INSTALL_COMMAND,
    loginCommand: 'agent login',
    capabilities: { resumeSession: true, streaming: true, readOnlyMode: true, modelSelection: true }
  }
]

export function toolDescriptor(provider: ToolProvider): ToolDescriptor {
  const found = TOOL_CATALOG.find((tool) => tool.provider === provider)
  if (!found) throw new Error(`Ferramenta desconhecida: ${provider}`)
  return found
}

/** Comando oficial de instalação para o sistema em uso. */
export function toolInstallCommand(provider: ToolProvider, platform = detectHostPlatform()): string {
  const tool = toolDescriptor(provider)
  return isWindowsHost(platform) ? tool.windowsInstallCommand : tool.installCommand
}

/** Primeira ferramenta pronta, na ordem de preferência do catálogo. */
export function preferredReadyTool(detections: readonly Pick<ToolDetection, 'provider' | 'state'>[]): ToolProvider | undefined {
  return TOOL_CATALOG.find((tool) => detections.some((detection) => detection.provider === tool.provider && detection.state === 'ready'))?.provider
}

/** Como a pessoa entra na ferramenta, numa frase acionável. */
export function signInHint(provider: ToolProvider): string {
  const tool = toolDescriptor(provider)
  return `Entre pelo ${tool.name} no terminal (${tool.loginCommand}) e clique em Conferir de novo.`
}
