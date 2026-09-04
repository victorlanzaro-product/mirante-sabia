import type { OfficeCommandKind } from './office-scene-model'

export const officeCommandShortcuts: Partial<Record<OfficeCommandKind, string>> = {
  inspect: 'i',
  send_instruction: 'm',
  assign_task: 'a',
  consult_agent: 'c'
}

export function nextOfficeAgentIndex(index: number, direction: -1 | 1, count: number): number {
  if (count <= 0) return -1
  return (index + direction + count) % count
}

export function officeCommandFromShortcut(key: string): OfficeCommandKind | undefined {
  const normalized = key.toLowerCase()
  return (Object.entries(officeCommandShortcuts).find(([, shortcut]) => shortcut === normalized)?.[0]) as OfficeCommandKind | undefined
}

const typingTags = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function officeCommandFromKeyboardEvent(key: string, tagName?: string): OfficeCommandKind | undefined {
  if (typingTags.has((tagName ?? '').toUpperCase())) return undefined
  return officeCommandFromShortcut(key)
}
