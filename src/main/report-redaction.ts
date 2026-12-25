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
const QUALIFIER = String.raw`(?:[^\S\n]+(?:(?:d[aeo]s?|n[ao]s?|para|pra|of|for|to)[^\S\n]+(?:(?:o|a|the|my|meu|minha)[^\S\n]+)?[\p{L}\d_-]+|que[^\S\n]+(?:eu[^\S\n]+)?\p{L}+|del[ea]s?|atual|nov[ao]|antig[ao]|corret[ao]|cert[ao]|tempor[aá]ri[ao]|provis[oó]ri[ao]|padr[aã]o|secret[ao]|privad[ao]|mestr[ae]|api|admin|root|wi-?fi)(?![\p{L}\d])){0,3}(?:[^\S\n]*\([^)\n]{1,40}\))?`
const COPULA = String.raw`é|eh|era|será|sera|is|was`
const SEPARATOR = String.raw`(?<strong>[^\S\n]*(?:[^\S\n](?:${COPULA}|foi)(?:[^\S\n]+(?:(?:[ao][^\S\n]+)?seguinte|est[ae]|ess[ae]|the following|this))?[^\S\n]*)?(?:[:：]=?|=>?|[-–—]>|→)\s*)|[^\S\n]+(?<copula>${COPULA})\s+|[^\S\n]+(?<bareE>e)[^\S\n]+|(?<beside>[^\S\n]+(?:[-–—][^\S\n]+)?)`
const VALUE = String.raw`(?<value>"[^"\n]+"|'[^'\n]+'|“[^”\n]+”|‘[^’\n]+’|«[^»\n]+»|${'`'}[^${'`'}\n]+${'`'}|\S+)`
const PHRASE = new RegExp(String.raw`(?<login>${LOGIN_AND})?(?<name>${NAME})(?<suffix>[_-][\w-]*|\d+)?["'*”’»${'`'}]{0,2}${QUALIFIER}(?:${SEPARATOR})${VALUE}`, 'giu')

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
  + 'required invalid valid wrong incorrect correct weak strong short long safe unsafe same different needed optional visible hidden shown saved stored asked requested rejected refused accepted created generated sent changed deleted expired missing empty new old public private impossible hard easy'
).split(' '))

const bare = (value: string): string => value.replace(/^["'“‘«`(]+|["'”’»`)]+$/g, '').replace(/[.,;:!?)…]+$/, '')
/** Tem cara de senha mesmo sem "é" nem ":" antes. */
const looksRandom = (value: string): boolean => /\d/.test(value) && value.length >= 4
const hasMix = (value: string): boolean => /[\d@#$%&*_+=!?^~]/.test(value) || /\p{Ll}\p{Lu}/u.test(value)

/** "senha: x": sem espaço nem número pode ser uma frase-senha, então some até o fim da frase. */
function strongLength(after: string, value: string, several: boolean): number {
  if (!several && (QUOTED.test(value) || hasMix(bare(value)))) return value.length
  return /^[^\n]*?(?=[.;!?,]?[^\S\n]*(?:\n|$)|[.;!?][^\S\n])/.exec(after)?.[0].length || value.length
}

function maskPhrases(input: string): string {
  let out = ''
  let position = 0
  PHRASE.lastIndex = 0
  for (let match = PHRASE.exec(input); match; match = PHRASE.exec(input)) {
    const { login, name, strong, copula, bareE, value } = match.groups as Record<string, string | undefined> & { name: string; value: string }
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
    else if (copula) length = QUOTED.test(value) || hasMix(word) || !NOT_A_VALUE.has(word.toLowerCase()) ? value.length : 0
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
export const redactReport = (text: string): string => maskPhrases(redact(text.normalize('NFC')))
