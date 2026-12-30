import { DEFAULT_LANGUAGE, TEXTS, type Texts } from './idiomas/textos'
import { API_KEY_TOOL_LABEL, preferredReadyTool, TOOL_CATALOG, toolDescriptor, type ToolDetection, type ToolProvider } from '../../shared/tool-detection'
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
  /** Chave de API salva: conta como ferramenta pronta mesmo sem CLI. */
  apiKeyConfigured?: boolean
}

function rowFor(provider: ToolProvider, input: WelcomeInput, t: Texts['tools']): WelcomeToolRow {
  const tool = toolDescriptor(provider)
  const base = { provider, label: tool.name, ...(!providerCanImplement(provider) ? { capabilityNote: t.readOnly } : {}) }
  if (!input.desktop) return { ...base, status: 'desktop_only', detail: t.desktopOnly }
  const detection = input.detections?.find((item) => item.provider === provider)
  if (!detection) return { ...base, status: 'checking', detail: input.checking ? t.checking : t.unchecked }
  switch (detection.state) {
    case 'ready': return { ...base, status: 'ready', detail: t.ready(detection.version) }
    case 'missing': return { ...base, status: 'missing', detail: t.missing, command: tool.installCommand }
    case 'signed_out': return { ...base, status: 'signed_out', detail: t.signedOut, command: detection.loginCommand ?? tool.loginCommand }
    case 'incompatible': return { ...base, status: 'incompatible', detail: t.outdated(detection.executablePath), command: detection.updateCommand ?? tool.installCommand }
    case 'error': return { ...base, status: 'error', detail: t.failed }
  }
}

export function buildWelcome(input: WelcomeInput, texts: Texts = TEXTS[DEFAULT_LANGUAGE]): WelcomeModel {
  const tools = TOOL_CATALOG.map((tool) => rowFor(tool.provider, input, texts.tools))
  const ready = input.desktop && input.detections ? preferredReadyTool(input.detections) : undefined
  const apiKeyReady = Boolean(input.desktop && input.apiKeyConfigured)
  const hasReadyTool = Boolean(ready) || apiKeyReady
  const miranteTool = ready ? toolDescriptor(ready).name : apiKeyReady ? API_KEY_TOOL_LABEL : undefined
  return {
    tools,
    ...(miranteTool ? { miranteTool } : {}),
    hasReadyTool,
    hasProject: input.hasProject,
    setupComplete: hasReadyTool && input.hasProject,
    desktop: input.desktop
  }
}

/** Versão fictícia da demonstração: tudo resolvido, para mostrar a experiência completa. */
export function demoWelcome({ tools: t }: Texts = TEXTS[DEFAULT_LANGUAGE]): WelcomeModel {
  return {
    tools: TOOL_CATALOG.map((tool) => ({ provider: tool.provider, label: tool.name, status: 'ready' as const, detail: t.simulated, ...(!providerCanImplement(tool.provider) ? { capabilityNote: t.readOnly } : {}) })),
    miranteTool: TOOL_CATALOG[0].name,
    hasReadyTool: true,
    hasProject: true,
    setupComplete: true,
    desktop: true
  }
}

/** A primeira sugestão é sempre sem risco: o Mirante só lê o projeto. */
export const EXPLAIN_PROJECT_SUGGESTION = 'Me explique como este projeto está organizado.'
