import type { StartQuickTaskResult } from '../../shared/bridge'

export function quickToggle(input: { hasDeveloper: boolean; demo: boolean; miranteSelected: boolean }) {
  return { visible: input.hasDeveloper && !input.demo && input.miranteSelected }
}

export async function sendQuick(start: () => Promise<StartQuickTaskResult>, reset: () => void) {
  const result = await start()
  reset()
  return result.started ? 'Tarefa criada. O Dev já começou.' : 'Tarefa criada, mas o Dev ainda não começou: ' + result.reason
}
