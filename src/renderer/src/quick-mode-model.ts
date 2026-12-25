import type { Task } from '../../shared/domain'
import type { StartQuickTaskResult } from '../../shared/bridge'

/** Aviso sobre uma tarefa: só aparece enquanto o que ele diz continua verdade. */
export interface TaskNotice { text: string; taskId: string; while: readonly Task['status'][] }

export function quickToggle(input: { hasDeveloper: boolean; demo: boolean; miranteSelected: boolean }) {
  return { visible: input.hasDeveloper && !input.demo && input.miranteSelected }
}

export async function sendQuick(start: () => Promise<StartQuickTaskResult>, reset: () => void): Promise<TaskNotice> {
  const result = await start()
  reset()
  return result.started
    ? { text: 'Tarefa criada. O Desenvolvedor já começou.', taskId: result.taskId, while: ['queued', 'in_progress'] }
    : { text: 'Tarefa criada, mas o Desenvolvedor ainda não começou: ' + result.reason, taskId: result.taskId, while: ['queued', 'failed'] }
}

/** A tarefa pode ainda não ter chegado do log: nesse caso o aviso vale. */
export function noticeText(notice: TaskNotice | null, tasks: readonly Pick<Task, 'id' | 'status'>[]): string {
  if (!notice) return ''
  const status = tasks.find((task) => task.id === notice.taskId)?.status
  return !status || notice.while.includes(status) ? notice.text : ''
}
