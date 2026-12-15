import { Fragment, type ReactNode } from 'react'

/**
 * Markdown mínimo para texto de agente: negrito, código em linha, listas simples e quebras.
 * Tudo vira elemento React (o texto é escapado pelo React); nunca HTML bruto nem links.
 */
const INLINE = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g
const LIST_ITEM = /^\s*[-*]\s+(.*)$/

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push(text.slice(last, match.index))
    out.push(match[1] !== undefined ? <strong key={match.index}>{match[1]}</strong> : <code key={match.index}>{match[2]}</code>)
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function renderInlineMarkdown(text: string): ReactNode {
  const blocks: ReactNode[] = []
  let items: string[] = []
  let lines: string[] = []
  const flushLines = () => {
    if (!lines.length) return
    blocks.push(<Fragment key={`t${blocks.length}`}>{lines.map((line, index) => <Fragment key={index}>{index > 0 && <br />}{inline(line)}</Fragment>)}</Fragment>)
    lines = []
  }
  const flushItems = () => {
    if (!items.length) return
    blocks.push(<ul key={`l${blocks.length}`}>{items.map((item, index) => <li key={index}>{inline(item)}</li>)}</ul>)
    items = []
  }
  for (const raw of text.split(/\r?\n/)) {
    const item = LIST_ITEM.exec(raw)
    if (item) { flushLines(); items.push(item[1]) }
    else if (raw.trim()) { flushItems(); lines.push(raw.trim()) }
    else { flushItems(); flushLines() }
  }
  flushItems(); flushLines()
  return blocks
}
