const SINGLE_VERIFICATION_COMMAND = /^[\w@.\/:=-]+(?: [\w@.\/:=-]+)*$/
const MAX_VERIFICATION_COMMANDS = 5
const MAX_VERIFICATION_LINE_LENGTH = 200
const MAX_VERIFICATION_TOTAL_LENGTH = 400

/**
 * Comandos de verificação que o agente escritor pode rodar sem perguntar
 * (ex.: `npm test` ou múltiplos comandos separados por `\n`, até 5).
 *
 * Só palavras simples separadas por um espaço por linha: sem encadear,
 * redirecionar, expandir variável nem usar curinga. Isso limita o texto
 * liberado, não o que o comando faz: `npm test` executa o código que o próprio
 * agente escreveu.
 */
export const parseVerificationCommands = (value: unknown): string[] => {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_VERIFICATION_TOTAL_LENGTH || value.includes('\r')) {
    return []
  }
  const lines = value.split('\n')
  if (lines.length === 0 || lines.length > MAX_VERIFICATION_COMMANDS) return []
  return lines.every((line) => line.length <= MAX_VERIFICATION_LINE_LENGTH && SINGLE_VERIFICATION_COMMAND.test(line)) ? lines : []
}

export const isVerificationCommand = (value: unknown): value is string =>
  parseVerificationCommands(value).length > 0
