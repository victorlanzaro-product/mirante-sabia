export type ParsedCloneUrl =
  | { ok: true; host: 'github.com'; owner: string; repo: string; canonical: string; transport: 'https' | 'ssh' }
  | { ok: false; reason: 'empty' | 'dash' | 'transport' | 'credentials' | 'host' | 'shape' | 'length' }

export const CLONE_URL_ERRORS: Record<Exclude<ParsedCloneUrl, { ok: true }>['reason'], string> = {
  empty: 'Digite o endereço do projeto.',
  dash: 'A URL não pode começar com "-".',
  transport: 'Só aceito endereços do GitHub no formato https ou ssh.',
  credentials: 'Tire usuário, senha ou token do endereço. O app nunca guarda isso.',
  host: 'Por enquanto só baixo projetos do github.com.',
  shape: 'Use um endereço como https://github.com/dono/projeto.',
  length: 'O endereço é longo demais ou tem espaços no meio.'
}

const SAFE_PART = /^[A-Za-z0-9_.-]{1,100}$/

function cloneParts(path: string): { owner: string; repo: string } | undefined {
  const match = path.match(/^\/([^/]+)\/([^/]+)\/?$/)
  if (!match) return undefined
  const [, owner, rawRepo] = match
  if (!SAFE_PART.test(owner) || !SAFE_PART.test(rawRepo)) return undefined
  if (owner.startsWith('-') || rawRepo.startsWith('-') || owner.includes('..') || rawRepo.includes('..')) return undefined
  if (rawRepo.toLowerCase().endsWith('.git.git')) return undefined
  const repo = rawRepo.toLowerCase().endsWith('.git') ? rawRepo.slice(0, -4) : rawRepo
  if (!repo) return undefined
  return { owner, repo }
}

/** Aceita somente os dois formatos GitHub listados e reconstrói o remoto a partir das partes validadas. */
export function parseCloneUrl(raw: string): ParsedCloneUrl {
  if (typeof raw !== 'string') return { ok: false, reason: 'shape' }
  const value = raw.trim()
  if (!value) return { ok: false, reason: 'empty' }
  if (value.startsWith('-')) return { ok: false, reason: 'dash' }
  if (value.length > 300) return { ok: false, reason: 'length' }
  if (value.includes('::') || /^(?:file|ftp|git|http):/i.test(value) || /^(?:\/|\.\/|~\/)/.test(value)) {
    return { ok: false, reason: 'transport' }
  }
  if (/[\s\u0000-\u001f\u007f]/.test(value)) return { ok: false, reason: 'shape' }

  if (/^https:\/\//i.test(value)) {
    const authority = value.slice(value.indexOf('//') + 2).split(/[/?#]/, 1)[0]
    if (authority.includes('@')) return { ok: false, reason: 'credentials' }
    if (value.includes('\\')) return { ok: false, reason: 'shape' }
    let address: URL
    try { address = new URL(value) } catch { return { ok: false, reason: 'shape' } }
    if (address.hostname.toLowerCase() !== 'github.com') return { ok: false, reason: 'host' }
    if (authority.toLowerCase() !== 'github.com' || address.port || address.username || address.password || address.search || address.hash) return { ok: false, reason: 'shape' }
    const parts = cloneParts(address.pathname)
    if (!parts) return { ok: false, reason: 'shape' }
    return { ok: true, host: 'github.com', ...parts, canonical: `https://github.com/${parts.owner}/${parts.repo}.git`, transport: 'https' }
  }

  if (/^ssh:\/\//i.test(value)) {
    let address: URL
    try { address = new URL(value) } catch { return { ok: false, reason: 'transport' } }
    if (address.port || (address.username && address.username !== 'git')) return { ok: false, reason: 'transport' }
    return { ok: false, reason: address.hostname.toLowerCase() === 'github.com' ? 'shape' : 'host' }
  }

  const ssh = value.match(/^([^@/:]+)@([^:]+):(.+)$/)
  if (ssh) {
    const [, user, host, path] = ssh
    if (user !== 'git') return { ok: false, reason: 'transport' }
    if (host.toLowerCase() !== 'github.com') return { ok: false, reason: 'host' }
    if (path.includes('?') || path.includes('#') || path.endsWith('/')) return { ok: false, reason: 'shape' }
    const parts = cloneParts(`/${path}`)
    if (!parts) return { ok: false, reason: 'shape' }
    return { ok: true, host: 'github.com', ...parts, canonical: `git@github.com:${parts.owner}/${parts.repo}.git`, transport: 'ssh' }
  }

  return { ok: false, reason: 'shape' }
}
