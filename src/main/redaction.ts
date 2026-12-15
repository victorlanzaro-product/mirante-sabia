/**
 * Saneamento de texto que atravessa a fronteira do runtime.
 *
 * Output de provider entra no event log, que e append-only: um segredo que passa
 * daqui nao pode mais ser removido. Por isso a redacao acontece antes do Event
 * Bus, nunca na leitura.
 *
 * `audit-service.ts` usa este mesmo `redact()` para o bundle exportado (fonte unica);
 * a auditoria so acrescenta a redacao por nome de chave de objeto.
 */
// Nome sensivel: contem token/secret/password/api key/etc. como parte do nome (MY_TOKEN, AWS_SECRET_ACCESS_KEY,
// OPENAI_API_KEY). `tokenizer`, `tokens` (contagem) e `author` ficam de fora; `auth` so vale como palavra inteira.
const SENSITIVE_WORD = String.raw`(?:token(?!s|iz|is)|secret|passw(?:or)?d|api[_-]?key|access[_-]?key|private[_-]?key|credential|(?<![a-z])o?auth(?:orization)?(?![a-z]))`
const NAME = String.raw`[\w.-]*?${SENSITIVE_WORD}[\w-]*`
const VALUE = String.raw`"[^"\n]*"|'[^'\n]*'|[^\s&"']+`
// NOME=valor, export NOME=valor
const ASSIGNMENT = new RegExp(String.raw`(?<![\w.-])(${NAME})(=)(?!\/\/)(?:${VALUE})`, 'gi')
// NOME: valor / "nome": valor. Em diff de codigo (`password: string`) isso e tipo, nao segredo; ver redactColon.
const COLON = new RegExp(String.raw`(?<![\w.-])(["']?)(${NAME})\1(:[ \t]*)(?!\/\/)(?!(?:Bearer|Basic|Digest)\s)(${VALUE})`, 'gi')
const CODE_TYPE = /^(?:string|number|boolean|any|unknown|never|void|null|undefined|true|false|object|bigint|symbol)(?:\[\])?$/
const looksLikeCode = (value: string): boolean => CODE_TYPE.test(value)
  || /^process\.env\b/.test(value)
  || /^\w+(?:\.\w+)*\(/.test(value) // z.string(), getToken()
  || /^[A-Za-z_]\w*</.test(value) // Record<...>, Array<...>
  || /^[a-z][a-z0-9]*[A-Z]\w*$/.test(value) // camelCase: nome de variavel
const looksLikeSecretLiteral = (value: string): boolean => /^["']/.test(value)
  || (value.length >= 16 && !/\s/.test(value) && /[A-Za-z]/.test(value) && /\d/.test(value))
const redactColon = (match: string, quote: string, name: string, separator: string, value: string): string => {
  if (value.startsWith('[REDACTED')) return match
  const bare = value.replace(/[;,)}\]]+$/, '')
  const always = /^authorization$/i.test(name)
  if (!always && looksLikeCode(bare)) return match
  const configStyle = quote !== '' || /^[A-Z][A-Z0-9_]*$/.test(name) || /-/.test(name)
  return always || configStyle || looksLikeSecretLiteral(value) ? `${quote}${name}${quote}${separator}[REDACTED]` : match
}
// --nome valor, --nome=valor
const FLAG = new RegExp(String.raw`(?<![\w-])(--[\w-]*?${SENSITIVE_WORD}[\w-]*)(=|[ \t]+)(?!-)(?:${VALUE})`, 'gi')
// Bearer xxx / "xxx" / 'xxx'
const BEARER = new RegExp(String.raw`\bBearer\s+(?:${VALUE})`, 'gi')
// Authorization: Basic xxx / Digest xxx / Token xxx (Bearer ja tem regra propria)
const AUTH_HEADER = new RegExp(String.raw`\b(authorization\s*[:=]\s*(?:Basic|Digest|Token|Bearer))\s+(?:${VALUE})`, 'gi')
// URL com credenciais: scheme://usuario:senha@host ou scheme://:senha@host
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]*:\/\/)([^:@\s/"']*):([^@\s/"']+)@/gi

export const redact = (value: string): string => value
  .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_API_KEY]')
  .replace(URL_CREDENTIALS, '$1$2:[REDACTED]@')
  .replace(BEARER, 'Bearer [REDACTED]')
  .replace(AUTH_HEADER, '$1 [REDACTED]')
  .replace(FLAG, '$1$2[REDACTED]')
  .replace(ASSIGNMENT, '$1$2[REDACTED]')
  .replace(COLON, redactColon)

export const text = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback

/** Corta mantendo o inicio: o comeco do output do provider e o que tem contexto. */
export const bounded = (value: string, max = 8_000): string => value.length > max ? `${value.slice(0, max)}…` : value

/** Sempre redige antes de cortar: cortar antes pode deixar metade de um segredo sem casa. */
export const redactBounded = (value: string, max = 8_000): string => bounded(redact(value), max)

export const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
