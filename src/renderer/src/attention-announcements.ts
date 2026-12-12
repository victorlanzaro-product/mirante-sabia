export function attentionAnnouncement(previous: Set<string> | null, current: Array<{ id: string; name: string }>): { ids: Set<string>; text: string } {
  const ids = new Set(current.map((item) => item.id))
  if (!previous) return { ids, text: '' }
  const added = current.filter((item) => !previous.has(item.id))
  return { ids, text: added.length ? `${added.map((item) => item.name).join(', ')} precisa de você.` : '' }
}
