import { Fragment, type ReactNode } from 'react'

/**
 * Markdown mínimo para texto de agente: negrito, código em linha ou em bloco, títulos, listas e quebras.
 * Tudo vira elemento React (o texto é escapado pelo React); nunca HTML bruto nem links.
 */
const INLINE = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g
const LIST_ITEM = /^\s*[-*]\s+(.*)$/
const ORDERED_ITEM = /^\s*(\d{1,3})[.)]\s+(.*)$/
/** Título vira destaque, não `h1`: a tela já tem a própria hierarquia para leitor de tela. */
const TITLE = /^#{1,6}\s+(.*?)\s*#*$/
const FENCE = /^\s*```/

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push(text.slice(last, match.index))
    out.push(match[1] !== undefined ? <strong key={match.index}>{inline(match[1])}</strong> : <code key={match.index}>{match[2]}</code>)
    last = match.index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function renderInlineMarkdown(text: string): ReactNode {
  const blocks: ReactNode[] = []
  let items: string[] = []
  let ordered: number | undefined
  let lines: string[] = []
  let code: string[] | undefined
  const flushLines = () => {
    if (!lines.length) return
    const content = lines.map((line, index) => <Fragment key={index}>{index > 0 && <br />}{inline(line)}</Fragment>)
    blocks.push(<span key={`t${blocks.length}`} className="md-text">{content}</span>)
    lines = []
  }
  const flushItems = () => {
    if (!items.length) return
    const content = items.map((item, index) => <li key={index}>{inline(item)}</li>)
    blocks.push(ordered === undefined ? <ul key={`l${blocks.length}`}>{content}</ul> : <ol key={`l${blocks.length}`} {...(ordered === 1 ? {} : { start: ordered })}>{content}</ol>)
    items = []
    ordered = undefined
  }
  const flushCode = () => {
    if (!code) return
    blocks.push(<pre key={`c${blocks.length}`} tabIndex={0}><code>{code.join('\n')}</code></pre>)
    code = undefined
  }
  for (const raw of text.split(/\r?\n/)) {
    if (FENCE.test(raw)) {
      if (code) flushCode()
      else { flushItems(); flushLines(); code = [] }
      continue
    }
    if (code) { code.push(raw); continue }
    const item = LIST_ITEM.exec(raw)
    const numbered = item ? null : ORDERED_ITEM.exec(raw)
    const title = item || numbered ? null : TITLE.exec(raw)
    if (item || numbered) {
      flushLines()
      if (items.length && (ordered === undefined) !== Boolean(item)) flushItems()
      if (numbered && !items.length) ordered = Number(numbered[1])
      items.push(item ? item[1] : numbered![2])
    } else if (title) { flushItems(); flushLines(); blocks.push(<strong key={`h${blocks.length}`} className="md-title">{inline(title[1])}</strong>) }
    else if (raw.trim()) { flushItems(); lines.push(raw.trim()) }
    else { flushItems(); flushLines() }
  }
  // Bloco de código sem fechamento ainda aparece: a resposta pode ter sido interrompida.
  flushCode(); flushItems(); flushLines()
  return blocks
}
