import type { ProjectSummary } from '../../shared/bridge'
import type { ProjectBadgeColor } from '../../shared/domain'

/** Cores da faixa: matizes da paleta Cerrado, escolhidas pelo id para o projeto manter a cor entre aberturas. */
export const PROJECT_COLORS = ['var(--cerrado-mint-300)', 'var(--cerrado-amber-200)', 'var(--cerrado-violet-300)', 'var(--cerrado-rose-300)', 'var(--cerrado-slate-200)'] as const

export const PROJECT_BADGE_SWATCHES: ReadonlyArray<{ id: ProjectBadgeColor; label: string; token: string }> = [
  { id: 'mint', label: 'Menta', token: 'var(--cerrado-mint-300)' },
  { id: 'amber', label: 'Âmbar', token: 'var(--cerrado-amber-200)' },
  { id: 'violet', label: 'Violeta', token: 'var(--cerrado-violet-300)' },
  { id: 'rose', label: 'Rosa', token: 'var(--cerrado-rose-300)' },
  { id: 'slate', label: 'Ardósia', token: 'var(--cerrado-slate-200)' },
  { id: 'teal', label: 'Verde Cerrado', token: 'var(--cerrado-teal-700)' }
]

export function projectColor(projectId: string, badgeColor?: ProjectBadgeColor): string {
  if (badgeColor) {
    const match = PROJECT_BADGE_SWATCHES.find((item) => item.id === badgeColor)
    if (match) return match.token
  }
  let hash = 0
  for (const char of projectId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return PROJECT_COLORS[hash % PROJECT_COLORS.length]
}

export function projectMarkInk(badgeColor?: ProjectBadgeColor): string {
  return badgeColor === 'teal' ? 'var(--cerrado-white)' : 'var(--cerrado-night-900)'
}

/** Inicial do projeto para o quadradinho da faixa; nome vazio vira "?". */
export function projectInitial(name: string): string {
  const letter = [...name.trim()].find((char) => /\p{L}|\p{N}/u.test(char))
  return letter ? letter.toLocaleUpperCase('pt-BR') : '?'
}

/** Texto exibido no marcador do projeto: usa a sigla configurada (1–3 letras) ou a inicial do nome. */
export function projectMarkText(name: string, shortCode?: string): string {
  const code = shortCode?.trim()
  if (code) return code.toLocaleUpperCase('pt-BR').slice(0, 3)
  return projectInitial(name)
}

export interface ShortcutKey { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }

/**
 * ⌘1–9 (Ctrl no Windows e no Linux) leva ao projeto daquela posição na faixa.
 * Devolve o índice (0–8) ou undefined quando a tecla não é o atalho.
 */
export function projectShortcutIndex(event: ShortcutKey, isMac: boolean): number | undefined {
  const modifier = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey
  if (!modifier || event.altKey || event.shiftKey) return undefined
  if (!/^[1-9]$/.test(event.key)) return undefined
  return Number(event.key) - 1
}

export function shortcutLabel(index: number, isMac: boolean): string | undefined {
  if (index < 0 || index > 8) return undefined
  return isMac ? `⌘${index + 1}` : `Ctrl+${index + 1}`
}

/** Texto curto de estado do projeto, para leitor de tela e dica de foco. */
export function projectStatusText(summary: Pick<ProjectSummary, 'working' | 'needsYou'>): string {
  const parts: string[] = []
  if (summary.needsYou) parts.push(summary.needsYou === 1 ? '1 pedido esperando você' : `${summary.needsYou} pedidos esperando você`)
  if (summary.working) parts.push(summary.working === 1 ? '1 agente trabalhando' : `${summary.working} agentes trabalhando`)
  return parts.length ? parts.join(', ') : 'sem atividade'
}

/**
 * Faixa do modo demonstração: o projeto da demo mais dois projetos fictícios, para mostrar a troca
 * e o estado de quem está fora de foco. Dados fictícios; nada é aberto nem gravado.
 */
export function demoProjectStrip(current: ProjectSummary | undefined): ProjectSummary[] {
  const at = '2026-12-16T09:00:00.000Z'
  const fictitious = (id: string, name: string, working: number, needsYou: number): ProjectSummary => ({
    project: { id, name, goal: 'Projeto fictício da demonstração', status: 'active', createdAt: at, workspacePath: `/demo/${id}` }, working, needsYou
  })
  return [
    ...(current ? [current] : []),
    fictitious('demo-loja-ipe', 'Loja Ipê (fictícia)', 2, 0),
    fictitious('demo-padaria', 'Site da Padaria (fictício)', 0, 1)
  ]
}
