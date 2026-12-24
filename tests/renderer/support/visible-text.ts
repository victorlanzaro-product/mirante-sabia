/** Palavras internas que a pessoa não precisa conhecer. Git, PR, commit, terminal e nomes de arquivo ou comando são aceitos. */
export const FORBIDDEN_UI_WORDS = ['workspace', 'worktree', 'provider', 'dispatch', 'gate', 'hook', 'squad', 'dag', 'operations center', 'context pack', 'handoff', 'circuit breaker', 'reviewer', 'timeout'] as const

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' }
const decode = (text: string) => text
  .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
  .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
  .replace(/&([a-z]+);/gi, (entity, name: string) => ENTITIES[name] ?? entity)

/** Texto que a pessoa lê ou ouve: conteúdo mais `aria-label`, `title` e `placeholder`. Ignora `<code>`, `<style>` e `<script>`. */
export function visibleText(html: string): string {
  const readable = html.replace(/<(code|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  const attributes = [...readable.matchAll(/<[a-z][^>]*>/gi)]
    .flatMap(([tag]) => [...tag.matchAll(/\s(?:aria-label|title|placeholder)="([^"]*)"/gi)].map((match) => match[1]))
  return decode([readable.replace(/<[^>]*>/g, ' '), ...attributes].join(' ')).replace(/\s+/g, ' ').trim()
}

/**
 * Trechos com palavra proibida, no singular ou no plural, para a falha do teste já dizer onde está.
 * O que está entre crases é nome técnico citado de propósito; `.worktreeinclude` é nome de arquivo.
 */
export function forbiddenWordsIn(text: string): string[] {
  const words = new RegExp(`(?<![\\p{L}\\d_-])(?:${FORBIDDEN_UI_WORDS.join('|')})(?:s|es)?(?![\\p{L}\\d_-])`, 'giu')
  const clean = text.replace(/`[^`]*`/g, ' ')
  return [...clean.matchAll(words)].map((match) => clean.slice(Math.max(0, match.index - 30), match.index + match[0].length + 30).trim())
}
