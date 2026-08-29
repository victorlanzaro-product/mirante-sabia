import { useEffect } from 'react'
import { projectId, useAppStore } from './store'
import type { DomainEvent } from '../../shared/domain'

/** The renderer receives state changes exclusively through the event stream. */
export function useEventStream() {
  const apply = useAppStore((state) => state.apply)
  const hydrate = useAppStore((state) => state.hydrate)
  useEffect(() => {
    if (!window.mirante) return
    let active = true
    let hydrating = true
    const pending: DomainEvent[] = []
    const unsubscribe = window.mirante.events.subscribe((event) => {
      if (hydrating) pending.push(event)
      else apply(event)
    })
    void window.mirante.commands.bootstrap()
      .then(() => window.mirante!.events.list(projectId))
      .then((events) => {
        if (!active) return
        hydrate([...events, ...pending])
        pending.length = 0
        hydrating = false
      })
      .catch(() => {
        if (!active) return
        hydrating = false
        pending.splice(0).forEach(apply)
      })
    return () => { active = false; unsubscribe() }
  }, [apply, hydrate])
}
