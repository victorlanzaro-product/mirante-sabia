// Adaptado de stablyai/orca (MIT, © 2026 Lovecast Inc.), arquivo src/shared/git/remotes/git-clone-failure-message.ts.
import { redactBounded } from './redaction'

const PRIVATE_REPOSITORY = 'Não consegui acessar este projeto. Se ele for privado, entre no GitHub com "gh auth login" no terminal e tente de novo.'
const NETWORK = 'Sem conexão com o GitHub agora.'
const SSH_HOST = 'Este computador ainda não conhece o servidor do GitHub por ssh. Use o endereço https ou conecte uma vez pelo terminal.'

/** Traduz erros do Git sem devolver o endereço remoto nem qualquer credencial. */
export function getGitCloneFailureMessage(stderr: string): string {
  const lower = stderr.toLowerCase()
  if (/repository not found|could not read username|terminal prompts disabled|authentication failed|permission denied \(publickey\)/i.test(stderr)) return PRIVATE_REPOSITORY
  if (/host key verification failed/i.test(stderr)) return SSH_HOST
  if (/could not resolve host|unable to access|failed to connect|connection timed out|network is unreachable/i.test(stderr)) return NETWORK

  const lastFatal = stderr.split(/\r?\n/).filter((line) => /^fatal:/i.test(line.trim())).at(-1)
  if (!lastFatal) return 'Não foi possível baixar o projeto.'
  const safe = redactBounded(lastFatal, 400)
    .replace(/https?:\/\/[^\s'"<>]+/gi, '[endereço removido]')
    .replace(/ssh:\/\/[^\s'"<>]+/gi, '[endereço removido]')
    .replace(/git@github\.com:[^\s'"<>]+/gi, '[endereço removido]')
    .trim()
  return safe ? `Não foi possível baixar o projeto. ${safe}` : 'Não foi possível baixar o projeto.'
}
