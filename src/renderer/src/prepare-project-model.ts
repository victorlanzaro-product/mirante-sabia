import type { PrepareProjectInput } from '../../shared/bridge'
import { autonomyModeForPolicy, type AutonomyMode } from '../../shared/mirante-intent'
import type { PolicyConfig, Project } from '../../shared/domain'
import { apiKeyIsReady, isConnectableProvider, preferredImplementableProvider, type ConnectableProvider, type ToolDetection } from '../../shared/tool-detection'
import { providerCanImplement } from '../../shared/provider-capabilities'

export interface PrepareProjectDraft {
  provider?: ConnectableProvider
  model: string
  verificationCommand: string
  autonomy: AutonomyMode
}

/** O projeto precisa do cartão enquanto faltar Dev ou o perfil da ferramenta que o Mirante usa. */
export function needsPreparation(input: {
  hasFolder: boolean
  hasDeveloper: boolean
  hasReviewer: boolean
  miranteProvider?: string
  profiles: Partial<Record<ConnectableProvider, string>>
}): boolean {
  if (!input.hasFolder) return false
  if (!input.hasDeveloper) return true
  const provider = input.miranteProvider
  if (provider === 'openai-compatible') return !input.profiles['openai-compatible']
  return provider === 'claude-code' || provider === 'codex-cli' || provider === 'cursor-agent' ? !input.profiles[provider] : true
}

export function declaredToolProfilesForProject(project?: Pick<Project, 'runtimeProfile' | 'runtimeProfiles'>): Partial<Record<ConnectableProvider, string>> {
  return {
    ...(project?.runtimeProfile ? { 'codex-cli': project.runtimeProfile } : {}),
    ...(project?.runtimeProfiles?.['codex-cli'] ? { 'codex-cli': project.runtimeProfiles['codex-cli'] } : {}),
    ...(project?.runtimeProfiles?.['claude-code'] ? { 'claude-code': project.runtimeProfiles['claude-code'] } : {}),
    ...(project?.runtimeProfiles?.['cursor-agent'] ? { 'cursor-agent': project.runtimeProfiles['cursor-agent'] } : {}),
    ...(project?.runtimeProfiles?.['openai-compatible'] ? { 'openai-compatible': project.runtimeProfiles['openai-compatible'] } : {})
  }
}

export function readyToolsForPrepare(detections: readonly ToolDetection[] | null, apiKeyConfigured = false): ConnectableProvider[] {
  const ready = (detections ?? []).filter((item) => item.state === 'ready').map((item) => item.provider as ConnectableProvider)
  return apiKeyIsReady(apiKeyConfigured) ? [...ready, 'openai-compatible'] : ready
}

export function initialPrepareDraft(input: {
  detections: readonly ToolDetection[] | null
  suggestedCommand?: string
  savedCommand?: string
  autonomy: AutonomyMode
  apiKeyConfigured?: boolean
}): PrepareProjectDraft {
  const provider = preferredImplementableProvider(input.detections, input.apiKeyConfigured)
  return {
    ...(provider ? { provider } : {}),
    model: '',
    verificationCommand: input.savedCommand?.trim() || input.suggestedCommand?.trim() || '',
    autonomy: input.autonomy
  }
}

/** Só o que a pessoa mexeu; o resto continua vindo dos padrões, que podem chegar depois. */
export type PrepareProjectEdits = Partial<PrepareProjectDraft>

type DraftDefaults = Parameters<typeof initialPrepareDraft>[0]

export function resolvePrepareDraft(edits: PrepareProjectEdits | undefined, defaults: DraftDefaults): PrepareProjectDraft {
  const base = initialPrepareDraft(defaults)
  if (!edits) return base
  return {
    ...base,
    ...(edits.provider !== undefined && providerCanImplement(edits.provider) && isConnectableProvider(edits.provider) ? { provider: edits.provider } : {}),
    ...(edits.model !== undefined ? { model: edits.model } : {}),
    ...(edits.verificationCommand !== undefined ? { verificationCommand: edits.verificationCommand } : {}),
    ...(edits.autonomy !== undefined ? { autonomy: edits.autonomy } : {})
  }
}

/** Compara o rascunho novo com o anterior e guarda só os campos que mudaram. */
export function recordPrepareEdit(edits: PrepareProjectEdits | undefined, previous: PrepareProjectDraft, next: PrepareProjectDraft): PrepareProjectEdits {
  const result: PrepareProjectEdits = { ...edits }
  if (next.provider !== previous.provider && next.provider !== undefined) result.provider = next.provider
  if (next.model !== previous.model) result.model = next.model
  if (next.verificationCommand !== previous.verificationCommand) result.verificationCommand = next.verificationCommand
  if (next.autonomy !== previous.autonomy) result.autonomy = next.autonomy
  return result
}

export function buildPrepareInput(draft: PrepareProjectDraft, projectId: string): PrepareProjectInput | undefined {
  if (!draft.provider || !providerCanImplement(draft.provider)) return undefined
  return { projectId, provider: draft.provider, model: draft.model.trim(), verificationCommand: draft.verificationCommand.trim(), autonomy: draft.autonomy }
}

/** 'checking': ainda não verificou; 'none': terminou (ou falhou) sem nenhuma pronta. */
export function toolAvailability(input: { detections: readonly ToolDetection[] | null; toolsFailed: boolean; apiKeyConfigured?: boolean }): 'checking' | 'ready' | 'none' {
  if (apiKeyIsReady(input.apiKeyConfigured)) return 'ready'
  if (input.detections === null) return input.toolsFailed ? 'none' : 'checking'
  return input.detections.some((item) => item.state === 'ready') ? 'ready' : 'none'
}

/** Estado por projeto: editar ou falhar num projeto nunca toca nos outros. */
export function withProjectEntry<T>(all: Readonly<Record<string, T>>, projectId: string, value: T): Record<string, T> {
  return { ...all, [projectId]: value }
}

export function withoutProjectEntry<T>(all: Readonly<Record<string, T>>, projectId: string): Record<string, T> {
  const { [projectId]: _removed, ...rest } = all
  return rest
}

export type PrepareEntry = { card: boolean; button: 'right' | 'office' | null }

/** Onde o "Preparar projeto" aparece: o cartão só no centro, com o Mirante selecionado; nos outros casos, um botão que leva até ele. */
export function prepareEntry(input: { unprepared: boolean; demo: boolean; mode: 'ade' | 'office'; miranteSelected: boolean }): PrepareEntry {
  if (!input.unprepared || input.demo) return { card: false, button: null }
  if (input.mode === 'office') return { card: false, button: 'office' }
  return input.miranteSelected ? { card: true, button: null } : { card: false, button: 'right' }
}

/** Modo que o cartão mostra sem a pessoa mexer: o da política já gravada neste projeto; sem política, pedir aprovação. */
export function defaultPrepareAutonomy(policy: Pick<PolicyConfig, 'rules'> | undefined): AutonomyMode {
  return policy ? autonomyModeForPolicy(policy) : 'approval'
}

/** O texto do erro que manda a pessoa para o cartão. */
export const mentionsPrepareCard = (text: string | undefined): boolean => Boolean(text && text.includes('em "Preparar projeto"'))

/**
 * Para onde a conversa rola. Projeto preparado: sempre ao fim, como antes. Com o cartão no alto: só vai a ele quando a
 * conversa acaba de abrir ou chega um erro novo que o cita; mensagem nova e digitação não mexem na rolagem.
 */
export function chatScroll(input: { cardShown: boolean; opened: boolean; profileErrors: number; previousProfileErrors: number }): 'card' | 'end' | 'keep' {
  if (!input.cardShown) return 'end'
  return input.opened || input.profileErrors > input.previousProfileErrors ? 'card' : 'keep'
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const draftKey = (projectId: string) => 'mirante:prepare:' + projectId

export function readPrepareEdits(projectId: string, storage?: DraftStorage): PrepareProjectEdits | undefined {
  try {
    const raw = (storage ?? window.sessionStorage).getItem(draftKey(projectId))
    if (!raw) return
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return
    for (const [key, field] of Object.entries(value)) {
      if (typeof field !== 'string' || !['model', 'provider', 'verificationCommand', 'autonomy'].includes(key)) return
      if (key === 'provider' && !isConnectableProvider(field)) return
      if (key === 'autonomy' && field !== 'autonomous' && field !== 'approval') return
    }
    return value
  } catch { return undefined }
}

export function savePrepareEdits(projectId: string, edits?: PrepareProjectEdits, storage?: DraftStorage) {
  try {
    const session = storage ?? window.sessionStorage
    if (edits) session.setItem(draftKey(projectId), JSON.stringify(edits))
    else session.removeItem(draftKey(projectId))
  } catch { /* A edição continua em memória quando a sessão não aceita gravações. */ }
}
