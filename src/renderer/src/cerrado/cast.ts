import type { Agent, DomainEvent } from '../../../shared/domain'
import type { UiState } from '../ui/state-meta'
import { officeRoster } from '../office-roster'
import { isOfficeAnimal, OFFICE_ANIMALS } from '../../../shared/animals'

const files = import.meta.glob<string>('../../assets/cerrado/*.png', { eager: true, import: 'default', query: '?url' })
const asset = (name: string) => files[`../../assets/cerrado/${name}.png`] ?? ''

/** Animais das mesas, na ordem do elenco aprovado. O Mirante é sempre o sabiá-laranjeira. */
export const ANIMALS = OFFICE_ANIMALS

/** Cinco poses geradas por ferramentas/sprites/gerar-sprites.mjs para os 11 animais e o Mirante. */
export const POSES = ['trabalhando', 'esperando', 'revisando', 'bloqueado', 'ocioso'] as const
export type AgentPose = (typeof POSES)[number]

/** Mapa único UiState -> pose da cena, cobrindo todos os estados de ui/state-meta.ts. */
export const poseForState: Record<UiState, AgentPose> = {
  running: 'trabalhando',
  reviewing: 'revisando',
  needs_you: 'esperando',
  delivery_ready: 'esperando',
  plan_pending: 'esperando',
  blocked: 'bloqueado',
  failed: 'bloqueado',
  no_signal: 'ocioso',
  idle: 'ocioso',
  unknown: 'ocioso'
}

export const spriteForPose = (animal: string, pose: AgentPose): string =>
  asset(pose === 'trabalhando' ? animal : `${animal}-${pose}`)

export interface CastMember { agentId: string; animal: string; sprite: string; mirante: boolean; seat: number }

export const sceneArt = {
  background: asset('cenario'),
  chair: asset('cadeira'),
  desk: (seat: number) => asset(`mesa-${seat % 6}`),
  /** Folha 128×64 com dois quadros de voo do sabiá (asas para cima e para baixo). */
  miranteFlight: asset('mirante-voando'),
  /** Galho de ipê amarelo onde o Mirante pousa no pódio. */
  perch: asset('poleiro-ipe')
}
/** Sabiá pousado: avatar do Mirante e pose "trabalhando" (orquestrando) na cena. */
export const miranteSprite = asset('mirante')

/**
 * Quem é quem na lista, na conversa e na cena. Só depende da ordem de criação no Event Log
 * (`officeRoster`): atenção e status nunca trocam animal nem mesa.
 */
export function castFor(events: DomainEvent[], agents: Agent[], projectId?: string): CastMember[] {
  const roster = officeRoster(events, projectId ? { projectId } : {})
  const known = new Set(agents.filter((agent) => agent.runtime !== 'human').map((agent) => agent.id))
  // Bicho escolhido pela pessoa vale; agentes antigos seguem a ordem das mesas.
  const chosen = new Map(agents.filter((agent) => isOfficeAnimal(agent.animal)).map((agent) => [agent.id, agent.animal as string]))
  const members: CastMember[] = []
  if (roster.miranteId && known.has(roster.miranteId)) members.push({ agentId: roster.miranteId, animal: 'mirante', sprite: miranteSprite, mirante: true, seat: 0 })
  for (const entry of roster.agents) {
    if (!known.has(entry.agentId)) continue
    const animal = chosen.get(entry.agentId) ?? ANIMALS[entry.seat % ANIMALS.length]
    members.push({ agentId: entry.agentId, animal, sprite: asset(animal), mirante: false, seat: entry.seat + 1 })
  }
  // Agente fora do elenco (papel antigo) ainda aparece na lista, nas mesas seguintes.
  const placed = new Set(members.map((member) => member.agentId))
  for (const id of known) if (!placed.has(id)) {
    const seat = Math.max(0, ...members.map((member) => member.seat)) + 1
    const animal = chosen.get(id) ?? ANIMALS[(seat - 1) % ANIMALS.length]
    members.push({ agentId: id, animal, sprite: asset(animal), mirante: false, seat })
  }
  return members
}
