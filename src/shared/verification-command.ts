/**
 * Comando único que o agente escritor pode rodar sem perguntar (ex.: `npm test`).
 *
 * Só palavras simples separadas por um espaço: sem encadear, redirecionar,
 * expandir variável nem usar curinga. Isso limita o texto liberado, não o que o
 * comando faz: `npm test` executa o código que o próprio agente escreveu.
 */
export const isVerificationCommand = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && /^[\w@.\/:=-]+(?: [\w@.\/:=-]+)*$/.test(value) && !value.includes('\n')
