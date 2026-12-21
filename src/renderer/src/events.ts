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

/** Modos de demonstração mostram dados fictícios no renderer em vez do Event Log local. */
export function isDemoSearch(search: string): boolean {
  const value = new URLSearchParams(search).get('demo')
  return value === '6' || value === '12' || value === 'ipe' || value === 'ocioso' || value === 'primeiro-uso' || value === 'integracao' || value === 't9-proposta' || value === 't9-escolha'
}
