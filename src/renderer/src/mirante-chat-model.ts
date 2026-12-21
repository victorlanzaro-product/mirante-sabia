import type { MiranteChatEvent } from '../../shared/bridge'
import type { Message } from '../../shared/domain'
import { parseMiranteReply, visibleReplyText, type MiranteAction } from '../../shared/mirante-chat'

/** Resposta do Mirante sendo escrita agora. Some quando termina; a mensagem final vem do Event Log. */
export interface MiranteLive {
  projectId: string
  turnId: string
  /** Texto bruto acumulado (pode conter o começo do bloco de ações). */
  raw: string
}

/** Mensagem da conversa como a tela mostra (Event Log ou, sem ponte, só nesta janela). */
export type MiranteChatMessage = Pick<Message, 'id' | 'from' | 'body' | 'occurredAt' | 'actions' | 'outcome' | 'failureReason'>

export function applyMiranteChatEvent(live: MiranteLive | null, event: MiranteChatEvent, projectId: string | undefined): MiranteLive | null {
  if (!projectId || event.projectId !== projectId) return live
  if (event.kind === 'started') return { projectId, turnId: event.turnId, raw: '' }
  if (event.kind === 'finished') return live?.turnId === event.turnId ? null : live
  const base = live?.turnId === event.turnId ? live : { projectId, turnId: event.turnId, raw: '' }
  return { ...base, raw: event.replace ? event.text : base.raw + event.text }
}

/** Texto visível enquanto a resposta chega; vazio significa "pensando". */
export const liveText = (live: MiranteLive | null): string => live ? visibleReplyText(live.raw).trim() : ''

/**
 * O que o leitor de tela anuncia quando a resposta termina (nunca durante): uma vez só,
 * com o texto final, para não ler palavra por palavra.
 */
export function miranteAnnouncement(status: 'succeeded' | 'failed' | 'stopped', message?: MiranteChatMessage): string {
  if (status === 'stopped') return 'Resposta do Mirante interrompida.'
  if (status === 'failed') return `A resposta do Mirante falhou${message?.failureReason ? `: ${message.failureReason}` : '.'}`
  const body = message?.body.trim()
  const text = body ? (body.length > 600 ? `${body.slice(0, 599)}…` : body) : ''
  const buttons = message?.actions?.length ? ` ${message.actions.length === 1 ? 'Há 1 botão de ação.' : `Há ${message.actions.length} botões de ação.`}` : ''
  return `O Mirante respondeu${text ? `: ${text}` : '.'}${buttons}`
}

/** Só a última resposta do Mirante, quando falhou ou foi interrompida, ganha "Tentar de novo". */
export function retryableMessageId(messages: readonly MiranteChatMessage[]): string | undefined {
  const last = messages.at(-1)
  return last && last.from !== 'human' && last.outcome ? last.id : undefined
}

/**
 * Resposta roteirizada e fictícia da demonstração (sem ponte, nada é gravado). Mostra
 * o texto chegando aos poucos e os botões de ação, como no app desktop.
 */
export function demoMiranteReply(body: string, facts: { agentCount: number }): { text: string; actions: MiranteAction[] } {
  const normalized = body.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const fence = (actions: MiranteAction[]) => '\n```mirante-actions\n' + JSON.stringify({ actions }) + '\n```'
  let raw: string
  if (facts.agentCount === 0) {
    raw = 'Para o trabalho andar, preciso de pelo menos um agente no squad. Sugiro começar por um desenvolvedor; depois dá para chamar um revisor.' + fence([{ type: 'create_agent', suggestion: 'desenvolvedor' }, { type: 'create_agent', suggestion: 'revisor' }])
  } else if (/livre|quem|equipe|squad|agente/.test(normalized)) {
    raw = `Nesta demonstração há ${facts.agentCount} ${facts.agentCount === 1 ? 'agente' : 'agentes'} no squad. Dá para ver quem está livre e quem está trabalhando no Escritório.` + fence([{ type: 'open_office' }])
  } else if (/plan|tarefa|falta|objetivo|melhoria|quero|criar|fazer/.test(normalized)) {
    raw = `Posso transformar isso num plano de tarefas para o squad. Você revisa antes de qualquer coisa rodar.` + fence([{ type: 'propose_plan', goal: body.trim().slice(0, 200) }])
  } else {
    raw = 'Sou o Mirante: organizo o trabalho, divido em tarefas e distribuo para os agentes. Me conte o que você quer fazer no projeto.'
  }
  return parseMiranteReply(raw)
}

/** Divide o texto em pedaços pequenos para simular a escrita aos poucos na demonstração. */
export const demoChunks = (text: string): string[] => text.match(/\S+\s*/g) ?? []

export const NO_BRIDGE_REPLY = 'Conversar com o Mirante requer o app desktop: é lá que ele usa uma ferramenta instalada no seu computador (Claude Code, Codex ou Cursor CLI). Nesta versão web, abra a demonstração para ver como a conversa funciona.'

/** Relógio da demonstração: parte de `base` e só avança, para mensagens novas nunca aparecerem acima das antigas. */
export function createStampClock(base: number, now: () => number = Date.now): () => string {
  const start = now()
  let last = base - 1
  return () => {
    last = Math.max(last + 1, base + Math.max(0, now() - start))
    return new Date(last).toISOString()
  }
}
