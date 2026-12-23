import { useEffect, useState } from 'react'
import { useAppStore } from './store'
import { LEGACY_PROJECT_ID, type DomainEvent } from '../../shared/domain'

/** The renderer receives state changes exclusively through the event stream. */
export function useEventStream() {
  const [error, setError] = useState<string>()
  const apply = useAppStore((state) => state.apply)
  const hydrate = useAppStore((state) => state.hydrate)
  useEffect(() => {
    // Demo fictícia (?demo=6|12) é hidratada pelo App; o log real não pode sobrescrevê-la.
    if (!window.mirante || isDemoSearch(window.location.search)) return
    let active = true
    let visibleId: string | undefined
    const pending: DomainEvent[] = []
    const unsubscribe = window.mirante.events.subscribe((event) => {
      if (!visibleId) pending.push(event)
      else if ((event.projectId ?? LEGACY_PROJECT_ID) === visibleId) apply(event)
    })
    void window.mirante.commands.bootstrap()
      .then(() => Promise.all([window.mirante!.projects.list(), window.mirante!.events.list()]))
      .then(([{ active: project }, events]) => {
        if (!active) return
        visibleId = project.id
        hydrate([...events, ...pending].filter(event => (event.projectId ?? LEGACY_PROJECT_ID) === visibleId))
        pending.length = 0
      })
      .catch(() => {
        if (active) setError('Não foi possível carregar o projeto. Reabra o Mirante para tentar novamente.')
      })
    return () => { active = false; unsubscribe() }
  }, [apply, hydrate])
  return error
}

export type DemoMode = '6' | '12' | 'ipe' | 'ocioso' | 'primeiro-uso' | 'integracao' | 't9-proposta' | 't9-escolha'

const DEMO_MODES = new Set<string>(['6', '12', 'ipe', 'ocioso', 'primeiro-uso', 'integracao', 't9-proposta', 't9-escolha'])

/** Modos de demonstração mostram dados fictícios no renderer em vez do Event Log local. */
export function isDemoSearch(search: string): boolean {
  const value = new URLSearchParams(search).get('demo')
  return value !== null && DEMO_MODES.has(value)
}

/**
 * Resolve o modo de demonstração ativo.
 * No navegador (sem bridge Electron `window.mirante`) e sem `?demo=...` explícito,
 * abre a demonstração `ipe` por padrão. No Electron, exige `?demo=...` explícito.
 */
export function resolveDemoMode(search: string, hasBridge: boolean): DemoMode | '' {
  const params = new URLSearchParams(search)
  const value = params.get('demo')
  if (value !== null && DEMO_MODES.has(value)) return value as DemoMode
  if (!hasBridge && !params.has('demo')) return 'ipe'
  return ''
}

/** Seleção inicial de agente/tarefa para cada demonstração, evitando estado incoerente na primeira pintura. */
export function initialDemoSelection(demoMode: DemoMode | ''): { agentId?: string; taskId?: string } {
  if (demoMode === 'primeiro-uso') return { agentId: '', taskId: '' }
  if (demoMode === 't9-proposta' || demoMode === 't9-escolha') return { agentId: 'maestro' }
  if (demoMode === 'integracao') return { agentId: 'ipe-agent-2', taskId: 'ipe-done-0' }
  if (demoMode === 'ipe') return { agentId: 'ipe-agent-1', taskId: 'ipe-delivery' }
  if (demoMode === '6' || demoMode === '12') return { taskId: 'demo-task-1' }
  return {}
}
