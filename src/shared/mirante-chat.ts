import { toolDescriptor, type ToolProvider } from './tool-detection'

/**
 * Protocolo da conversa com o Mirante.
 *
 * O Mirante conversa de verdade numa ferramenta de IA e nunca mexe na tela: quando quer
 * levar a pessoa a uma ação, termina a resposta com um bloco cercado `mirante-actions`
 * contendo JSON. O app valida o bloco contra uma lista fechada, descarta o que não
 * reconhece e mostra botões que só a pessoa aciona. O rótulo de cada botão é do app,
 * nunca do texto do modelo.
 */

/** Ids das sugestões de agente (o catálogo completo mora no renderer, em `agent-suggestions`). */
export const AGENT_SUGGESTION_IDS = ['desenvolvedor', 'revisor', 'testes', 'interface', 'documentacao'] as const
export type AgentSuggestionId = typeof AGENT_SUGGESTION_IDS[number]

export type MiranteAction =
  | { type: 'open_office' }
  | { type: 'create_agent'; suggestion?: AgentSuggestionId }
  | { type: 'propose_plan'; goal: string }
  /** Pedido pequeno: o Desenvolvedor faz direto, sem plano nem Revisor. Só com o clique da pessoa. */
  | { type: 'quick_task'; goal: string }
  | { type: 'open_settings' }
  /** Só o app oferece (ferramenta do Mirante caiu); o modelo não pode pedir. */
  | { type: 'switch_tool'; provider: ToolProvider }

export type MiranteActionType = MiranteAction['type']

/** Ações que o modelo pode propor. `switch_tool` fica de fora de propósito. */
export const MODEL_ACTION_TYPES: readonly MiranteActionType[] = ['open_office', 'create_agent', 'propose_plan', 'quick_task', 'open_settings']

export const ACTIONS_FENCE = 'mirante-actions'
export const MAX_ACTIONS = 4
export const MAX_GOAL_LENGTH = 500

/** Como a resposta terminou quando não terminou bem. Ausente: resposta completa. */
export type MiranteReplyOutcome = 'failed' | 'stopped'

/** Thread das mensagens da conversa com o Mirante no Event Log (sem tarefa). */
export const MIRANTE_THREAD_ID = 'maestro'
/** `taskId` das execuções de conversa: não é tarefa do quadro. */
export const MIRANTE_CONVERSATION_TASK_ID = 'conversation:maestro'

const record = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
const isSuggestionId = (value: unknown): value is AgentSuggestionId => typeof value === 'string' && (AGENT_SUGGESTION_IDS as readonly string[]).includes(value)
export const isToolProvider = (value: unknown): value is ToolProvider => value === 'claude-code' || value === 'codex-cli' || value === 'cursor-agent'

/** Uma ação válida, ou `undefined` para qualquer coisa desconhecida ou malformada. */
export function sanitizeMiranteAction(value: unknown, options: { allowSystem?: boolean } = {}): MiranteAction | undefined {
  const item = record(value)
  if (!item) return undefined
  switch (item.type) {
    case 'open_office': return { type: 'open_office' }
    case 'open_settings': return { type: 'open_settings' }
    case 'create_agent':
      if (item.suggestion === undefined || item.suggestion === null || item.suggestion === '') return { type: 'create_agent' }
      return isSuggestionId(item.suggestion) ? { type: 'create_agent', suggestion: item.suggestion } : { type: 'create_agent' }
    case 'quick_task':
    case 'propose_plan': {
      const goal = typeof item.goal === 'string' ? item.goal.replace(/\s+/g, ' ').trim() : ''
      return goal ? { type: item.type, goal: goal.slice(0, MAX_GOAL_LENGTH) } : undefined
    }
    case 'switch_tool':
      return options.allowSystem && isToolProvider(item.provider) ? { type: 'switch_tool', provider: item.provider } : undefined
    default: return undefined
  }
}

/** Lista limpa: só ações conhecidas, sem repetidas, no máximo `MAX_ACTIONS`. */
export function sanitizeMiranteActions(value: unknown, options: { allowSystem?: boolean } = {}): MiranteAction[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const actions: MiranteAction[] = []
  for (const raw of value) {
    const action = sanitizeMiranteAction(raw, options)
    if (!action) continue
    const key = JSON.stringify(action)
    if (seen.has(key)) continue
    seen.add(key)
    actions.push(action)
    if (actions.length === MAX_ACTIONS) break
  }
  return actions
}

const FENCE_PATTERN = new RegExp('```[ \\t]*' + ACTIONS_FENCE + '[^\\n]*\\n([\\s\\S]*?)(?:```|$)', 'g')

/**
 * Separa o texto que a pessoa lê dos botões. Aceita o bloco em qualquer ponto (o modelo
 * deveria pô-lo no fim), usa o último e remove todos do texto. JSON inválido: sem botões.
 */
export function parseMiranteReply(raw: string): { text: string; actions: MiranteAction[] } {
  let actions: MiranteAction[] = []
  for (const match of raw.matchAll(FENCE_PATTERN)) {
    try {
      const parsed: unknown = JSON.parse(match[1])
      actions = sanitizeMiranteActions(Array.isArray(parsed) ? parsed : record(parsed)?.actions)
    } catch {
      actions = []
    }
  }
  const text = raw.replace(FENCE_PATTERN, '').trim()
  return { text, actions }
}

/**
 * Texto visível enquanto a resposta chega: esconde o bloco de ações, inclusive quando ele
 * ainda está pela metade (ex.: termina em "```mira").
 */
export function visibleReplyText(raw: string): string {
  const start = raw.search(new RegExp('```[ \\t]*' + ACTIONS_FENCE))
  if (start >= 0) return raw.slice(0, start).trimEnd()
  const marker = '```' + ACTIONS_FENCE
  // A partir da cerca inteira (```): uma crase solta no fim é texto comum.
  for (let length = Math.min(marker.length, raw.length); length >= 3; length -= 1) {
    if (raw.endsWith(marker.slice(0, length))) return raw.slice(0, raw.length - length).trimEnd()
  }
  return raw
}

/** Rótulo do botão. Nomes das sugestões vêm de quem desenha (o renderer conhece o catálogo). */
export function miranteActionLabel(action: MiranteAction, suggestionName?: (id: AgentSuggestionId) => string | undefined): string {
  switch (action.type) {
    case 'open_office': return 'Abrir o Escritório'
    case 'open_settings': return 'Abrir Configurações'
    case 'propose_plan': return 'Propor um plano'
    case 'quick_task': return 'Fazer no Rápido'
    case 'create_agent': {
      const name = action.suggestion ? suggestionName?.(action.suggestion) : undefined
      return name ? `Criar agente: ${name}` : 'Criar agente'
    }
    case 'switch_tool': return `Usar o ${toolDescriptor(action.provider).name}`
  }
}

/** Instrução do protocolo para o prompt do Mirante. */
export function actionProtocolInstructions(): string {
  return [
    'BOTÕES DE AÇÃO: você nunca mexe na tela. Quando fizer sentido levar a pessoa a uma ação, termine a resposta com UM bloco cercado assim, e nada depois dele:',
    '```' + ACTIONS_FENCE,
    '{"actions":[{"type":"create_agent","suggestion":"revisor"}]}',
    '```',
    'Tipos aceitos (qualquer outro é ignorado):',
    '- {"type":"open_office"}: abrir o Escritório, onde a pessoa vê o time trabalhando.',
    `- {"type":"create_agent"} ou {"type":"create_agent","suggestion":"<id>"}: abrir o formulário de novo agente, opcionalmente preenchido com uma sugestão. Ids: ${AGENT_SUGGESTION_IDS.join(', ')}.`,
    '- {"type":"propose_plan","goal":"<objetivo em uma frase>"}: preparar um plano de tarefas para o objetivo; a pessoa revisa antes de qualquer coisa rodar. Só com projeto aberto. Se a pessoa pediu uma mudança no projeto, inclua este botão já na primeira resposta: o app monta o plano sem outro clique.',
    '- {"type":"quick_task","goal":"<o pedido em uma frase>"}: o Desenvolvedor faz direto, sem plano e sem Revisor. Só para mudança claramente pequena (um texto, uma função simples, um ajuste localizado), e sempre junto de propose_plan com o mesmo objetivo, para a pessoa escolher.',
    '- {"type":"open_settings"}: abrir Configurações (ferramentas, agentes, autonomia).',
    `No máximo ${MAX_ACTIONS} ações. Sem ação útil, não inclua o bloco. Não descreva o bloco no texto; os botões aparecem sozinhos.`
  ].join('\n')
}
