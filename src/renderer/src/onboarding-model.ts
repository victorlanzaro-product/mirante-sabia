import type { ToolProvider } from '../../shared/tool-detection'
import { toolDescriptor } from '../../shared/tool-detection'
import type { WelcomeStage } from './first-run'

export type OnboardingStep = 'tool' | 'project' | 'team' | 'request'
/** `first`: primeira vez no app. `project`: projeto novo de quem já usa. */
export type OnboardingKind = 'first' | 'project'

export const ONBOARDING_LABELS: Record<OnboardingStep, string> = { tool: 'Ferramenta', project: 'Projeto', team: 'Time', request: 'Primeiro pedido' }

/** Sugestões fixas: não gastam IA antes de a pessoa enviar. */
export const FIRST_REQUESTS = [
  'Me explique como este projeto está organizado',
  'Faça uma melhoria pequena e segura, com teste',
  'Crie um teste para uma parte sem cobertura'
] as const

/** Em projeto novo de quem já usa, Ferramenta só entra no trilho quando nenhuma está pronta. */
export const onboardingSteps = (kind: OnboardingKind, current?: OnboardingStep): OnboardingStep[] =>
  kind === 'first' ? ['tool', 'project', 'team', 'request'] : current === 'tool' ? ['tool', 'team', 'request'] : ['team', 'request']

/**
 * A etapa vem do estado real, não de um contador: fechar e reabrir volta ao ponto certo e uma ferramenta
 * que caiu volta à primeira etapa. `confirmed` só segura a tela até a pessoa clicar em Continuar.
 */
export function onboardingStep(input: { toolReady: boolean; hasProject: boolean; prepared: boolean; confirmed: readonly OnboardingStep[]; review?: boolean }): OnboardingStep {
  const passed = (step: OnboardingStep) => input.confirmed.includes(step)
  if (!input.toolReady || (!passed('tool') && (input.review || !input.hasProject))) return 'tool'
  if (!input.hasProject || (input.review && !passed('project'))) return 'project'
  if (!input.prepared || (input.review && !passed('team'))) return 'team'
  return 'request'
}

export function onboardingKind(input: {
  stage: WelcomeStage | null
  hasProject: boolean
  prepared: boolean
  /** A pessoa já fez algum pedido neste projeto. */
  asked: boolean
  skipped: boolean
  /** O preparo deste projeto começou pela apresentação: segue até o primeiro pedido, mesmo se o app for fechado. */
  started: boolean
  review: boolean
}): OnboardingKind | null {
  if (input.review) return 'first'
  if (input.stage === null || input.skipped) return null
  if (input.stage === 'open') return input.asked && input.prepared ? null : 'first'
  if (!input.hasProject) return null
  return !input.prepared || (input.started && !input.asked) ? 'project' : null
}

/** Nome da ferramenta e do modelo. Sem modelo escolhido, diz isso em vez de adivinhar. */
export function modelLabel(provider: ToolProvider, model?: string): string {
  const name = toolDescriptor(provider).name
  return `${name} · ${model?.trim() || `modelo padrão do ${name}`}`
}

const SKIP_KEY = 'mirante-sabia:onboarding:pulado'
const STARTED_KEY = 'mirante-sabia:onboarding:comecado'
type SkipStorage = Pick<Storage, 'getItem' | 'setItem'>

function readIds(key: string, storage?: SkipStorage): string[] {
  try {
    const value: unknown = JSON.parse((storage ?? window.localStorage).getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch { return [] }
}

function writeIds(key: string, ids: readonly string[], storage?: SkipStorage): void {
  try { (storage ?? window.localStorage).setItem(key, JSON.stringify(ids)) } catch { /* sem armazenamento: vale só nesta janela */ }
}

export const readSkipped = (storage?: SkipStorage): string[] => readIds(SKIP_KEY, storage)
export const writeSkipped = (ids: readonly string[], storage?: SkipStorage): void => writeIds(SKIP_KEY, ids, storage)

/** Projetos preparados pela apresentação que ainda não tiveram o primeiro pedido. */
export const readStarted = (storage?: SkipStorage): string[] => readIds(STARTED_KEY, storage)
export const writeStarted = (ids: readonly string[], storage?: SkipStorage): void => writeIds(STARTED_KEY, ids, storage)
