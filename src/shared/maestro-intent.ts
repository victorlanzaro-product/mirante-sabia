import type { PolicyAction, PolicyConfig, PolicyEffect } from './domain'

export type AutonomyMode = 'autonomous' | 'approval'

export type MaestroIntentKind =
  | 'set_autonomy'
  | 'edit_plan'
  | 'pause_flow'
  | 'shout'
  | 'status'
  | 'propose_plan'
  | 'note'

export interface MaestroIntentFacts {
  hasPendingPlan: boolean
  hasPendingApproval: boolean
  hasActiveExecution: boolean
  hasWorkspace: boolean
  hasTask: boolean
  selectedAgentRole?: 'maestro' | 'developer' | 'reviewer' | 'human'
}

export interface ResolvedMaestroIntent {
  kind: MaestroIntentKind
  autonomy?: AutonomyMode
  reply: string
}

export function normalizeIntentText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function autonomyRules(mode: AutonomyMode): Partial<Record<PolicyAction, PolicyEffect>> {
  const effect: PolicyEffect = mode === 'autonomous' ? 'allow' : 'ask'
  return { implementation: effect, batch_dispatch: effect, integration: effect, plan_apply: effect }
}

export function autonomyModeForPolicy(current?: Pick<PolicyConfig, 'rules'>): AutonomyMode {
  return current?.rules.implementation === 'allow' ? 'autonomous' : 'approval'
}

export function autonomyModeFromMessage(value: string): AutonomyMode | undefined {
  const text = normalizeIntentText(value)
  if (/(modo|agir|execut|rodar|operar).*(sozinh|autonom|automatic)/.test(text) || /^(sozinh|autonom|automatic)/.test(text)) return 'autonomous'
  if (/(modo|agir|execut|rodar|operar).*(aprov|confirm)/.test(text) || /(sempre|precis).*(aprov|confirm)/.test(text)) return 'approval'
  return undefined
}

export function formatSquadStatus(summary: { working: number; blocked: number; activeTasks: number }): string {
  return `${summary.working} em fluxo, ${summary.blocked} em atenção e ${summary.activeTasks} tarefas visíveis.`
}

export function resolveMaestroIntent(body: string, facts: MaestroIntentFacts): ResolvedMaestroIntent {
  const text = body.trim()
  const normalized = normalizeIntentText(text)
  const autonomy = autonomyModeFromMessage(text)
  if (autonomy) {
    return {
      kind: 'set_autonomy',
      autonomy,
      reply: autonomy === 'autonomous'
        ? 'Modo atualizado: o Maestro pode executar sozinho.'
        : 'Modo atualizado: o Maestro pedirá aprovação antes de avançar.'
    }
  }
  if (
    facts.hasPendingApproval &&
    (/(aprov|liber|reprov|recus)/.test(normalized) ||
      /(pedir|peca|solicitar|solicite).*(ajust)/.test(normalized) ||
      (/(ajust)/.test(normalized) && /entrega/.test(normalized)) ||
      (/(confirm)/.test(normalized) && !facts.hasPendingPlan))
  ) {
    return { kind: 'note', reply: 'O chat não aprova nem pede ajustes em entregas. Abra a revisão da entrega em "Precisa de você" para decidir.' }
  }
  if (facts.hasPendingPlan && /(apliqu|aplic|deleg|execut|confirm|rejeit|recus)/.test(normalized)) {
    return { kind: 'note', reply: 'O chat não aplica nem rejeita planos. Abra o plano em "Precisa de você" para revisar e decidir.' }
  }
  if (facts.hasPendingPlan && /(ajust|edit|mude|revis|corrig)/.test(normalized)) {
    return { kind: 'edit_plan', reply: 'Abri a proposta para edição. Os impactos aparecerão antes de salvar.' }
  }
  if (facts.hasPendingApproval && /(ajust)/.test(normalized)) {
    return { kind: 'note', reply: 'O chat não aprova nem pede ajustes em entregas. Abra a revisão da entrega em "Precisa de você" para decidir.' }
  }
  if (/(paus|pare|parar|cance|interrom)/.test(normalized) && facts.hasActiveExecution) {
    return { kind: 'pause_flow', reply: 'Execuções interrompidas com segurança. O histórico foi preservado.' }
  }
  if (/(grit|redire|prior|instruc|mude|alter)/.test(normalized) && facts.hasTask && facts.selectedAgentRole && facts.selectedAgentRole !== 'maestro' && facts.selectedAgentRole !== 'human') {
    return { kind: 'shout', reply: 'Grito enviado. O escritório vai mostrar a intervenção.' }
  }
  if (/(status|andamento|como esta|como vai|situacao|o que esta)/.test(normalized)) {
    return { kind: 'status', reply: 'Consultando o fluxo do squad.' }
  }
  if (/(planej|decompon|nova missao|missao|squad)/.test(normalized) || !facts.hasTask) {
    if (!facts.hasWorkspace) return { kind: 'propose_plan', reply: 'Entendi a missão. Escolha um workspace para eu gerar a proposta.' }
    if (facts.hasPendingPlan) return { kind: 'propose_plan', reply: 'Já existe uma proposta aguardando decisão. Abra o plano em "Precisa de você" para decidir ou peça para editar a proposta.' }
    return { kind: 'propose_plan', reply: 'Entendi a missão. Vou preparar uma proposta de squad e tarefas.' }
  }
  return { kind: 'note', reply: 'Instrução recebida. O Maestro vai considerar isso no próximo passo seguro.' }
}
