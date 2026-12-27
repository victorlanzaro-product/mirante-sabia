import { redact } from './redaction'

/**
 * Senha escrita em frase, em português ou inglês ("minha senha é x"). Vale só para o relato, que é prosa e vai a público:
 * no `redact()` compartilhado, estas regras estragariam diffs de código (`senha: string`) e marcariam segredo onde não há.
 * Na dúvida esconde, porque a pessoa vê o resultado antes de enviar e pode reescrever.
 */
const MASK = '[REDACTED]'
const NAME = String.raw`senhas?|palavras?[ -]passe|chaves?|tokens?|segredos?|credencia(?:l|is)|pin|passwords?|passwd|pwd|passcode|passphrase|secrets?|credentials?|(?:api|access|private|secret)[ _-]?keys?`
const LOGIN_AND = String.raw`(?:usu[aá]rio|login|e-?mail|user(?:name)?)[^\S\n]*(?:e|and|&|/|,|\+)[^\S\n]*(?:a[^\S\n]+)?`
// "senha do banco", "chave de API", "senha atual (do site)"
const qualifier = (prepositions: string): string => String.raw`(?:[^\S\n]+(?:(?:${prepositions})[^\S\n]+(?:(?:o|a|the|my|meu|minha)[^\S\n]+)?[\p{L}\d_-]+|que[^\S\n]+(?:eu[^\S\n]+)?\p{L}+|del[ea]s?|atual|nov[ao]|antig[ao]|corret[ao]|cert[ao]|tempor[aá]ri[ao]|provis[oó]ri[ao]|padr[aã]o|secret[ao]|privad[ao]|mestr[ae]|api|admin|root|wi-?fi)(?![\p{L}\d])){0,3}(?:[^\S\n]*\([^)\n]{1,40}\))?`
// "é", "agora é", "foi", "continua sendo", "is now". Só "é" puro aceita quase tudo; os outros são `loose` (ver `sentenceLength`).
const COPULA = String.raw`(?:(?<before>agora|hoje|ainda|sempre|já|atualmente|now|still|currently|always)[^\S\n]+)?(?:é|eh|era|será|sera|is|was|(?<loose>foi|continua|remains))(?:[^\S\n]+(?<after>agora|ainda|sendo|now|still|currently))?`
// Fecha o negrito ou itálico do rótulo: "**Senha:** x", "__Senha é__ x". Só com espaço depois; colado, já é o valor.
const CLOSES_EMPHASIS = String.raw`(?:[*_]{1,3}(?=\s))?`
const SEPARATOR = String.raw`(?<strong>[^\S\n]*(?:[^\S\n](?:${COPULA.replace(/\?<\w+>/g, '?:')})(?:[^\S\n]+(?:(?:[ao][^\S\n]+)?seguinte|est[ae]|ess[ae]|the following|this))?[^\S\n]*)?(?:[:：]=?|=>?|[-–—]>|→)[^\S\n]*${CLOSES_EMPHASIS}\s*)|[^\S\n]+(?<copula>${COPULA})${CLOSES_EMPHASIS}\s+|[^\S\n]+(?<bareE>e)[^\S\n]+|(?<beside>[^\S\n]+(?:[-–—][^\S\n]+)?)`
const VALUE = String.raw`(?<value>"[^"\n]+"|'[^'\n]+'|“[^”\n]+”|‘[^’\n]+’|«[^»\n]+»|${'`'}[^${'`'}\n]+${'`'}|\S+)`
const PHRASE = new RegExp(String.raw`(?<login>${LOGIN_AND})?(?<name>${NAME})(?<suffix>[_-][\w-]*|\d+)?["'*_”’»${'`'}]{0,3}${qualifier('d[aeo]s?|n[ao]s?|para|pra|of|for|to')}(?:${SEPARATOR})${VALUE}`, 'giu')

// "troquei a senha (de x) para y", "a senha foi mudada para y", "changed my password to y"
const CHANGED = String.raw`(?:troc|mud|alter|atualiz|reset|configur)(?:ei|ar|o|ou|amos|aram|ando|ad[ao])|troqu(?:ei|e|em)|(?:re)?defin(?:i|ir|iu|id[ao])|chang(?:e|ed|ing)|(?:re)?set|updat(?:e|ed|ing)|switch(?:ed|ing)?`
const CHANGE = new RegExp(String.raw`(?<![\p{L}\d])(?:(?:${CHANGED})(?:[^\S\n]+\p{L}+){0,3}?[^\S\n]+(?:${NAME})|(?:${NAME})(?:[^\S\n]+(?:já|foi|was|has|been|is|está|tinha|sido)){0,3}[^\S\n]+(?:${CHANGED}))(?![\p{L}\d])["'*_”’»]{0,3}${qualifier('d[aeo]s?|n[ao]s?|of|for').replace('{0,3}', '{0,3}?')}(?:[^\S\n]+(?:de|from)[^\S\n]+(?<old>\S+))?[^\S\n]+(?<to>para|pra|pro|por|como|to|as)(?:[^\S\n]*(?<strong>[:：]=?|=>?|[-–—]>|→)\s*|[^\S\n]+)${VALUE}`, 'giu')
// "troquei a senha, agora é y", "I changed my password and now it's y"
const NOW = new RegExp(String.raw`(?<![\p{L}\d])(?:${CHANGED})(?:[^\S\n]+\p{L}+){0,3}?[^\S\n]+(?:${NAME})(?![\p{L}\d])${qualifier('d[aeo]s?|n[ao]s?|of|for')}[^\S\n]*[,;.]?[^\S\n]+(?:(?:e|and)[^\S\n]+)?(?:agora|now)[^\S\n]+(?:(?:ela|it)[^\S\n]+)?(?:é|eh|is|it['’]s)(?:[^\S\n]*(?<strong>[:：])\s*|[^\S\n]+)${VALUE}`, 'giu')
// Rótulo sozinho na linha, em negrito ou como título, com o valor embaixo: "**Senha**\nx", "## Senha\nx"
const LABEL = new RegExp(String.raw`^[^\S\n]*(?:[-*+>][^\S\n]+)?(?:#{1,6}[^\S\n]+[*_]{0,3}|[*_]{1,3})(?:(?:minha|meu|nova|novo|my|new)[^\S\n]+)?(?:${NAME})${qualifier('d[aeo]s?|n[ao]s?|of|for')}[*_]{0,3}[^\S\n]*\n\s*${VALUE}`, 'gimu')

const QUOTED = /^["'“‘«`]/
/**
 * O que costuma vir depois de "a senha é…" sem ser a senha.
 * Limite conhecido: "minha senha é meu gato azul" passa, porque começa com uma palavra comum e está sem aspas.
 */
const NOT_A_VALUE = new Set((
  'a o as os um uma uns umas ao à às de da do das dos em no na nos nas para pra por pelo pela com sem que se quando onde como qual quem mas ou e é foi está já ainda só também muito mais menos bem meu minha seu sua este esta esse essa isso aquele aquela não nao nunca sempre '
  + 'obrigatória obrigatoria obrigatório obrigatorio inválida invalida inválido invalido válida valida válido valido errada errado incorreta incorreto correta correto certa certo fraca fraco forte curta curto longa longo grande pequena pequeno segura seguro igual diferente '
  + 'necessária necessaria necessário necessario opcional visível visivel pedida pedido exigida exigido recusada recusado rejeitada rejeitado aceita aceito salva salvo guardada guardado criada criado gerada gerado enviada enviado mostrada mostrado exibida exibido trocada trocado apagada apagado expirada expirado '
  + 'solicitada solicitado única unica único unico simples compartilhada compartilhado digitada digitado cortada cortado nova novo antiga antigo secreta secreto pública publica público publico privada privado temporária temporaria temporário temporario vazia vazio impossível impossivel difícil dificil fácil facil outra outro '
  + 'the an not never always too very my your his her this that in on at of for to with without when where and or but still already also only just being been '
  + 'ontem hoje depois antes trás dentro fora agora mesma mesmo mesmos mesmas escrita escrito vista visto feita feito exposta exposto aberta aberto descoberta descoberto embora parar direto direta pro pros pras aqui ali lá ativa ativo oculta oculto presente disponível disponivel legível legivel algo qualquer '
  + 'yesterday today revoked leaked now there here broken blank stuck lost forgotten reset working unknown exposed locked something another one '
  + 'required invalid valid wrong incorrect correct weak strong short long safe unsafe same different needed optional visible hidden shown saved stored asked requested rejected refused accepted created generated sent changed deleted expired missing empty new old public private impossible hard easy'
).split(' '))

const bare = (value: string): string => value.replace(/[.,;:!?)…]+$/, '').replace(/^["'“‘«`(*_]+|["'”’»`)*_]+$/g, '').replace(/[.,;:!?)…]+$/, '')
/** Tem cara de senha mesmo sem "é" nem ":" antes. */
const looksRandom = (value: string): boolean => /\d/.test(value) && value.length >= 4
const hasMix = (value: string): boolean => /[\d@#$%&*_+=!?^~]/.test(value) || /\p{Ll}\p{Lu}/u.test(value)

/** "senha: x": sem espaço nem número pode ser uma frase-senha, então some até o fim da frase. */
function strongLength(after: string, value: string, several: boolean): number {
  if (!several && (QUOTED.test(value) || hasMix(bare(value)))) return value.length
  return /^[^\n]*?(?=[.;!?,]?[^\S\n]*(?:\n|$)|[.;!?][^\S\n])/.exec(after)?.[0].length || value.length
}

/** "foi alterada", "continua aparecendo", "is still failing": conta o que houve com a senha, não qual ela é. */
const HAPPENING = /(?:[ai]d[ao]s?|ndo|ed|ing)$/i
const LEADS = /^(?:[ao]s?|uma?|meu|minha|the|an|my)$/i
const BREAKS = /^(?:e|mas|que|quando|se|porque|and|but|when|if|because|that)$/i
const telling = (word: string): boolean => looksRandom(word) || (/\p{L}/u.test(word) && /[@#$%&*+=!?^~]/.test(word))

/** "é a x", "é o meu cachorro x": some do artigo até a palavra com cara de senha, se houver uma na mesma frase. */
function ledLength(after: string, value: string): number {
  if (!LEADS.test(value)) return 0
  const words = [...after.slice(0, 300).split('\n')[0].matchAll(/\S+/g)].slice(1, 7)
  for (const found of words) {
    const word = bare(found[0])
    if (BREAKS.test(word) || /^(?:mesm[ao]|same|https?:.*|v?\d+(?:\.\d+)+)$/i.test(word)) return 0
    if (telling(word)) return found.index + found[0].length
    if (/[.,;:!?]$/.test(found[0])) return 0
  }
  return 0
}

/** Tamanho do valor depois de "é", "foi", "agora é"… ou 0 quando a frase só fala sobre a senha. */
function sentenceLength(after: string, value: string, loose: boolean): number {
  const word = bare(value)
  if (QUOTED.test(value) || hasMix(word)) return value.length
  if (NOT_A_VALUE.has(word.toLowerCase())) return ledLength(after, value)
  return loose && HAPPENING.test(word) ? 0 : value.length
}

const PURPOSE = /^(?:\p{L}*[aeiô]r(?:-\p{L}+)?|testes?|acesso|maiúsculas?|minúsculas?|see|get|fix|test|try|avoid|make|check|log|use|be|have|unlock|access|sign|enter|open|match|continue|proceed|login|lowercase|uppercase)$/iu
const COUNTED = /^\d+[^\S\n]+(?:caracteres|d[ií]gitos|letras|n[uú]meros|minutos|dias|vezes|characters|chars|digits|letters|minutes|days|times)/i

function maskChanges(input: string): string {
  let out = ''
  let position = 0
  for (const match of input.matchAll(CHANGE)) {
    if (match.index < position) continue
    const { old, to, strong, value } = match.groups as { old?: string; to: string; strong?: string; value: string }
    const start = match.index + match[0].length - value.length
    const after = input.slice(start, start + 300)
    const word = bare(value)
    let length = 0
    if (COUNTED.test(after)) length = 0
    else if (strong) length = strongLength(input.slice(start), value, false)
    else if (QUOTED.test(value) || telling(word)) length = value.length
    else if (NOT_A_VALUE.has(word.toLowerCase())) length = ledLength(after, value)
    // "por engano", "como teste": sem cara de senha, só "para" e "to" dizem qual é a nova.
    else if (/^(?:para|pra|to)$/i.test(to) && !PURPOSE.test(word)) length = value.length
    if (old && telling(bare(old))) {
      const at = input.lastIndexOf(old, start - to.length - old.length)
      out += input.slice(position, at) + MASK
      position = at + old.length
    }
    if (!length || !word || value.startsWith(MASK)) continue
    out += input.slice(position, start) + MASK
    position = start + input.slice(start, start + length).replace(/[.,;]+$/, '').length
  }
  return out + input.slice(position)
}

/** Esconde o valor no fim de cada trecho achado; `measure` diz quanto dele é segredo, ou 0. */
function maskValues(input: string, pattern: RegExp, measure: (after: string, value: string, strong: boolean) => number): string {
  let out = ''
  let position = 0
  for (const match of input.matchAll(pattern)) {
    const { value, strong } = match.groups as { value: string; strong?: string }
    const start = match.index + match[0].length - value.length
    const length = value.startsWith(MASK) || !bare(value) ? 0 : measure(input.slice(start), value, strong !== undefined)
    if (!length) continue
    out += input.slice(position, start) + MASK
    position = start + input.slice(start, start + length).replace(/[.,;]+$/, '').length
  }
  return out + input.slice(position)
}

const maskNow = (input: string): string => maskValues(input, NOW, (after, value, strong) =>
  strong ? strongLength(after, value, false) : sentenceLength(after.slice(0, 300), value, true))

/** Embaixo do rótulo pode vir uma frase: só some o que tem cara de senha ou está sozinho na linha. */
const maskLabels = (input: string): string => maskValues(input, LABEL, (after, value) => {
  const word = bare(value)
  if (QUOTED.test(value) || telling(word)) return value.length
  const alone = after.split('\n', 1)[0].trim() === value
  return alone && !NOT_A_VALUE.has(word.toLowerCase()) ? value.length : 0
})

function maskPhrases(input: string): string {
  let out = ''
  let position = 0
  PHRASE.lastIndex = 0
  for (let match = PHRASE.exec(input); match; match = PHRASE.exec(input)) {
    const { login, name, strong, copula, before, loose, after, bareE, value } = match.groups as Record<string, string | undefined> & { name: string; value: string }
    const nameAt = match.index + (login?.length ?? 0)
    const start = match.index + match[0].length - value.length
    // Se não for segredo, continua logo depois do nome: a mesma frase pode ter outro.
    PHRASE.lastIndex = nameAt + name.length
    const previous = input[nameAt - 1] ?? ''
    // `minhaSenha` conta; "desenha", "resenha" e "palavra-chave" não.
    if (/[\p{L}\d]/u.test(previous) && !(/\p{Ll}/u.test(previous) && /\p{Lu}/u.test(name[0]))) continue
    if (/palavras?[ -]$/i.test(input.slice(0, nameAt)) || value.startsWith('[REDACTED')) continue

    const word = bare(value)
    let length = 0
    if (strong !== undefined) length = strongLength(input.slice(start), value, Boolean(login) || /(?:s|ais)$/i.test(name))
    else if (copula) length = sentenceLength(input.slice(start, start + 300), value, Boolean(before ?? loose ?? after))
    else if (bareE) {
      // "Minha senha e batata" (sem acento) contra "digitei a senha e cliquei".
      const opens = /(?:^|[.!?,;:\n])[^\S\n]*(?:a[^\S\n]+|o[^\S\n]+)?(?:minha|meu)[^\S\n]+$/i.test(input.slice(0, nameAt))
      if (looksRandom(word) || (opens && !NOT_A_VALUE.has(word.toLowerCase()))) length = value.length
    } else if (QUOTED.test(value) || looksRandom(word)) length = value.length
    if (!length || !word) continue

    // A pontuação do fim da frase fica: não faz parte do que foi escondido.
    const hidden = input.slice(start, start + length).replace(/[.,;]+$/, '')
    out += input.slice(position, start) + MASK
    position = start + hidden.length
    PHRASE.lastIndex = position
  }
  return out + input.slice(position)
}

/** `normalize`: no Mac, texto colado pode trazer "é" em dois caracteres. */
export const redactReport = (text: string): string => maskPhrases(maskLabels(maskNow(maskChanges(redact(text.normalize('NFC'))))))
