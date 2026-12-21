import { preferredReadyTool, TOOL_CATALOG, toolDescriptor, type ToolDetection, type ToolProvider } from '../../shared/tool-detection'
import { providerCanImplement } from '../../shared/provider-capabilities'

export type WelcomeToolStatus = 'ready' | 'missing' | 'signed_out' | 'incompatible' | 'error' | 'checking' | 'desktop_only'

export interface WelcomeToolRow {
  provider: ToolProvider
  label: string
  status: WelcomeToolStatus
  /** O que a pessoa lê ao lado do nome. */
  detail: string
  /** Comando para resolver (instalar, entrar ou atualizar), quando houver. */
  command?: string
  capabilityNote?: string
}

export interface WelcomeModel {
  tools: WelcomeToolRow[]
  /** Ferramenta que o Mirante vai usar para pensar. */
  miranteTool?: string
  hasReadyTool: boolean
  hasProject: boolean
  /** Ferramenta pronta e pasta escolhida: dá para começar a trabalhar. */
  setupComplete: boolean
  /** Fora do app desktop não há como detectar ferramentas nem escolher pasta. */
  desktop: boolean
}

export interface WelcomeInput {
  detections: readonly ToolDetection[] | null
  checking: boolean
  hasProject: boolean
  desktop: boolean
}

function rowFor(provider: ToolProvider, input: WelcomeInput): WelcomeToolRow {
  const tool = toolDescriptor(provider)
  const base = { provider, label: tool.name, ...(!providerCanImplement(provider) ? { capabilityNote: 'Só conversa e leitura por enquanto.' } : {}) }
  if (!input.desktop) return { ...base, status: 'desktop_only', detail: 'dá para verificar no app desktop' }
  const detection = input.detections?.find((item) => item.provider === provider)
  if (!detection) return { ...base, status: 'checking', detail: input.checking ? 'verificando…' : 'ainda não verificado' }
  switch (detection.state) {
    case 'ready': return { ...base, status: 'ready', detail: detection.version ? `pronto (${detection.version})` : 'pronto' }
    case 'missing': return { ...base, status: 'missing', detail: 'não encontrei no computador', command: tool.installCommand }
    case 'signed_out': return { ...base, status: 'signed_out', detail: 'falta entrar com a sua conta', command: tool.loginCommand }
    case 'incompatible': return { ...base, status: 'incompatible', detail: 'versão antiga; atualize', command: tool.installCommand }
    case 'error': return { ...base, status: 'error', detail: detection.nextAction }
  }
}

export function buildWelcome(input: WelcomeInput): WelcomeModel {
  const tools = TOOL_CATALOG.map((tool) => rowFor(tool.provider, input))
  const ready = input.desktop && input.detections ? preferredReadyTool(input.detections) : undefined
  const hasReadyTool = Boolean(ready)
  return {
    tools,
    ...(ready ? { miranteTool: toolDescriptor(ready).name } : {}),
    hasReadyTool,
    hasProject: input.hasProject,
    setupComplete: hasReadyTool && input.hasProject,
    desktop: input.desktop
  }
}

/** Versão fictícia da demonstração: tudo resolvido, para mostrar a experiência completa. */
export function demoWelcome(): WelcomeModel {
  return {
    tools: TOOL_CATALOG.map((tool) => ({ provider: tool.provider, label: tool.name, status: 'ready' as const, detail: 'pronto (simulado)', ...(!providerCanImplement(tool.provider) ? { capabilityNote: 'Só conversa e leitura por enquanto.' } : {}) })),
    miranteTool: TOOL_CATALOG[0].name,
    hasReadyTool: true,
    hasProject: true,
    setupComplete: true,
    desktop: true
  }
}

/** A primeira sugestão é sempre sem risco: o Mirante só lê o projeto. */
export const EXPLAIN_PROJECT_SUGGESTION = 'Me explique como este projeto está organizado.'
