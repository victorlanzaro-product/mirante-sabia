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
// `pwd` vale como palavra inteira (nao e o comando `pwd` sozinho) e `pass` so como sufixo (DB_PASS), nunca `compass`/`bypass`.
const SENSITIVE_WORD = String.raw`(?:token(?!s|iz|is)|secret|passw(?:or)?d|(?<![a-z])pwd(?![a-z])|(?<=[_-])pass(?![a-z])|api[_-]?key|access[_-]?key|private[_-]?key|credential|(?<![a-z])o?auth(?:orization)?(?![a-z]))`
const SENSITIVE = new RegExp(SENSITIVE_WORD, 'i')
// So o ultimo trecho depois de um ponto conta (`config.password.length` nao e um nome sensivel).
// Testar o nome depois de casar um identificador generico mantem tudo linear: uma regex com `[\w.-]*?PALAVRA[\w-]*`
// e backtracking quadratico em linhas longas (`tokentokentoken...`).
const isSensitiveName = (name: string): boolean => SENSITIVE.test(name.slice(name.lastIndexOf('.') + 1))
const VALUE = String.raw`"[^"\n]*"|'[^'\n]*'|[^\s&"']+`
const VALUE_AT = new RegExp(VALUE, 'y')

/**
 * Procura `cabeca` (nome + separador) e so consome o valor quando `decide` aceita o nome. Quando recusa, o texto seguinte
 * continua sendo examinado (`x=y,token=abc` ainda redige o token) e cada caractere e visto uma vez: O(n).
 */
function rewrite(input: string, head: RegExp, decide: (match: RegExpExecArray) => ((value: string) => string | undefined) | undefined): string {
  head.lastIndex = 0
  let out = ''
  let position = 0
  for (let match = head.exec(input); match; match = head.exec(input)) {
    const end = match.index + match[0].length
    const build = decide(match)
    if (!build) continue
    VALUE_AT.lastIndex = end
    const value = VALUE_AT.exec(input)
    if (!value) continue
    const replacement = build(value[0])
    if (replacement === undefined) continue
    out += input.slice(position, match.index) + replacement
    position = end + value[0].length
    head.lastIndex = position
  }
  return out + input.slice(position)
}

// NOME=valor, export NOME=valor, `const apiKey = "literal"`. Com espaco em volta do `=` so vale literal entre aspas:
// `token == x`, `passwordField = input`, `const token = getToken()` e `password: string` nao sao segredo.
const ASSIGNMENT_HEAD = /(?<![\w.-])([\w.-]+)([ \t]*)(=)([ \t]*)(?!=|\/\/)/g
const redactAssignments = (input: string): string => rewrite(input, ASSIGNMENT_HEAD, (match) => {
  const [, name, before, , after] = match
  if (!isSensitiveName(name) || name === 'PWD') return undefined // PWD=/pasta e variavel de ambiente comum, nao senha
  const spaced = before !== '' || after !== ''
  return (value) => spaced && !/^(?:"[^"\n]+"|'[^'\n]+')$/.test(value) ? undefined : `${name}${before}=${after}[REDACTED]`
})
// NOME: valor / "nome": valor. Em diff de codigo (`password: string`) isso e tipo, nao segredo; ver redactColon.
const COLON_HEAD = /(?<![\w.-])(["']?)([\w.-]+)\1(:[ \t]*)(?!\/\/)(?!(?:Bearer|Basic|Digest|Token)\s)/gi
const CODE_TYPE = /^(?:string|number|boolean|any|unknown|never|void|null|undefined|true|false|object|bigint|symbol)(?:\[\])?$/
const looksLikeCode = (value: string): boolean => CODE_TYPE.test(value)
  || /^process\.env\b/.test(value)
  || /^\w+(?:\.\w+)*\(/.test(value) // z.string(), getToken()
  || /^[A-Za-z_]\w*</.test(value) // Record<...>, Array<...>
  || /^[a-z][a-z0-9]*[A-Z]\w*$/.test(value) // camelCase: nome de variavel
const looksLikeSecretLiteral = (value: string): boolean => /^["']/.test(value)
  || (value.length >= 16 && !/\s/.test(value) && /[A-Za-z]/.test(value) && /\d/.test(value))
// Cabecalhos HTTP sabidamente secretos. Um hifen no nome nao basta: `--token-color: red`, `token-bucket: 5` e
// `password-policy: strict` sao codigo comum.
const SECRET_HEADER = /^(?:x-[\w-]*(?:api-?key|auth-?token|access-?token|security-?token|csrf-?token|xsrf-?token|secret|password)|api-key|proxy-authorization)$/i
const redactColon = (name: string, quote: string, separator: string, value: string): string | undefined => {
  if (value.startsWith('[REDACTED')) return undefined
  const bare = value.replace(/[;,)}\]]+$/, '')
  const always = /^authorization$/i.test(name)
  if (!always && looksLikeCode(bare)) return undefined
  const configStyle = quote !== '' || /^[A-Z][A-Z0-9_]*$/.test(name) || SECRET_HEADER.test(name)
  return always || configStyle || looksLikeSecretLiteral(value) ? `${quote}${name}${quote}${separator}[REDACTED]` : undefined
}
const redactColons = (input: string): string => rewrite(input, COLON_HEAD, (match) => {
  const [, quote, name, separator] = match
  return isSensitiveName(name) ? (value) => redactColon(name, quote, separator, value) : undefined
})
// --nome valor, --nome=valor
const FLAG_HEAD = /(?<![\w-])(--[\w-]+)(=|[ \t]+)(?!-)/g
const redactFlags = (input: string): string => rewrite(input, FLAG_HEAD, (match) => {
  const [, name, separator] = match
  return isSensitiveName(name.slice(2)) ? () => `${name}${separator}[REDACTED]` : undefined
})
// Bearer xxx / "xxx" / 'xxx'
const BEARER = new RegExp(String.raw`\bBearer\s+(?:${VALUE})`, 'gi')
// Authorization: Basic xxx / Digest xxx / Token xxx (Bearer ja tem regra propria)
const AUTH_HEADER = new RegExp(String.raw`\b(authorization\s*[:=]\s*(?:Basic|Digest|Token|Bearer))\s+(?:${VALUE})`, 'gi')
// Cookie: a=b; c=d / Set-Cookie: ... ate o fim da linha (ou da aspa que fecha o cabecalho). `cookie: string` e tipo, nao cookie.
const COOKIE = /(?<![\w-])((?:set-)?cookie["']?[ \t]*:[ \t]*["']?)([^\r\n"']+)/gi
const redactCookie = (match: string, head: string, value: string): string => looksLikeCode(value.trim().replace(/[;,)}\]]+$/, '')) || value.startsWith('[REDACTED') ? match : `${head}[REDACTED]`
// URL com credenciais: scheme://usuario:senha@host ou scheme://:senha@host
const URL_CREDENTIALS = /(?<![\w+.-])([a-z][a-z0-9+.-]*:\/\/)([^:@\s/"']*):([^@\s/"']+)@/gi
// Bloco de chave privada PEM, inclusive truncado (sem END: vai ate o fim do texto).
const PEM_PRIVATE_KEY = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|$)/g
// Formatos de credencial inequivocos, redigidos mesmo sem nome de variavel por perto.
const KNOWN_TOKEN_FORMATS: ReadonlyArray<[RegExp, string]> = [
  [/(?<![\w])gh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_TOKEN]'],
  [/(?<![\w])github_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED_TOKEN]'],
  [/(?<![\w])(?:AKIA|ASIA)[0-9A-Z]{16}(?![\w])/g, '[REDACTED_API_KEY]'],
  [/(?<![\w])xox[abprs]-[A-Za-z0-9-]{10,}/g, '[REDACTED_TOKEN]'],
  [/(?<![\w])AIza[0-9A-Za-z_-]{35}/g, '[REDACTED_API_KEY]'],
  [/(?<![\w])npm_[A-Za-z0-9]{36}(?![\w])/g, '[REDACTED_TOKEN]'],
  [/(?<![\w-])eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+/g, '[REDACTED_TOKEN]']
]

export const redact = (value: string): string => {
  let out = value.replace(PEM_PRIVATE_KEY, '[REDACTED_PRIVATE_KEY]')
  for (const [pattern, label] of KNOWN_TOKEN_FORMATS) out = out.replace(pattern, label)
  out = out
    .replace(/mirante_hook_[a-f0-9]{64}/g, '[REDACTED_TOKEN]')
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_API_KEY]')
    .replace(URL_CREDENTIALS, '$1$2:[REDACTED]@')
    .replace(BEARER, 'Bearer [REDACTED]')
    .replace(AUTH_HEADER, '$1 [REDACTED]')
    .replace(COOKIE, redactCookie)
  return redactColons(redactAssignments(redactFlags(out)))
}

export const text = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback

/** Corta mantendo o inicio: o comeco do output do provider e o que tem contexto. */
export const bounded = (value: string, max = 8_000): string => value.length > max ? `${value.slice(0, max)}…` : value

/** Sempre redige antes de cortar: cortar antes pode deixar metade de um segredo sem casa. */
export const redactBounded = (value: string, max = 8_000): string => bounded(redact(value), max)

export const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
