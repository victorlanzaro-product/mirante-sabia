import { constants as fsConstants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, type FileHandle } from 'node:fs/promises'
import { dirname, relative, resolve, sep } from 'node:path'

/**
 * Resolução e I/O do workspace do adapter OpenAI.
 *
 * O Windows ignora pontos e espaços no fim de cada segmento e pode expor `.git`
 * pelo nome 8.3 `GIT~1`. A escrita não trunca o arquivo até o descritor aberto
 * ser conferido, para reduzir a janela TOCTOU de symlink/junction.
 */

const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'out', 'release'])

export function isInsideRoot(root: string, candidate: string): boolean {
  if (candidate === root || candidate.startsWith(root + sep)) return true
  if (process.platform === 'win32') {
    const rootNorm = root.toLowerCase()
    const candidateNorm = candidate.toLowerCase()
    return candidateNorm === rootNorm || candidateNorm.startsWith(rootNorm + sep)
  }
  return false
}

/** Remove pontos e espaços finais que o Windows descarta em cada segmento. */
export function normalizePathSegment(segment: string): string {
  let value = segment
  while (value.endsWith('.') || value.endsWith(' ') || value.endsWith('\u00a0')) {
    value = value.slice(0, -1)
  }
  return value
}

export function isBlockedGitSegment(segment: string): boolean {
  const normalized = normalizePathSegment(segment).toLowerCase()
  if (normalized === '.git') return true
  // Nome 8.3 típico de `.git` e variantes com ponto inicial.
  return /^\.?git~\d+$/.test(normalized)
}

export function hasBlockedGitSegment(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  const parts = (rel || candidate).split(/[\\/]/).filter(Boolean)
  return parts.some((segment) => isBlockedGitSegment(segment))
}

function assertInsideWorkspace(root: string, candidate: string): void {
  if (!isInsideRoot(root, candidate)) {
    throw new Error('Caminho fora do workspace não é permitido.')
  }
  if (hasBlockedGitSegment(root, candidate)) {
    throw new Error('Acesso à pasta .git não é permitido.')
  }
}

async function realpathIfExists(target: string): Promise<string | undefined> {
  try {
    return await realpath(target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function assertExistingRealPath(root: string, target: string): Promise<string> {
  const realTarget = await realpath(target)
  assertInsideWorkspace(root, realTarget)
  return realTarget
}

export async function resolveInsideWorkspace(
  cwd: string,
  targetPath: string,
  options: { forWrite?: boolean } = {}
): Promise<{ root: string; fullPath: string }> {
  if (targetPath.includes('\0')) {
    throw new Error('Caminho inválido.')
  }
  const root = await realpath(cwd)
  const candidate = resolve(root, targetPath || '.')
  assertInsideWorkspace(root, candidate)
  if (options.forWrite && candidate === root) {
    throw new Error('Informe um caminho de arquivo dentro do workspace.')
  }

  const rel = relative(root, candidate)
  if (!rel) return { root, fullPath: root }

  const segments = rel.split(/[\\/]/).filter(Boolean)
  let cursor = root
  for (let i = 0; i < segments.length; i++) {
    const next = resolve(cursor, segments[i])
    assertInsideWorkspace(root, next)
    let info
    try {
      info = await lstat(next)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (options.forWrite) {
          const remaining = resolve(cursor, ...segments.slice(i))
          assertInsideWorkspace(root, remaining)
          cursor = remaining
          break
        }
        throw error
      }
      throw error
    }
    if (info.isSymbolicLink()) {
      if (options.forWrite && i === segments.length - 1) {
        throw new Error('Não é permitido gravar através de links simbólicos.')
      }
      let realTarget: string
      try {
        realTarget = await realpath(next)
      } catch {
        throw new Error('Link simbólico inválido ou fora do workspace não é permitido.')
      }
      assertInsideWorkspace(root, realTarget)
      cursor = realTarget
    } else {
      const realNext = await realpathIfExists(next)
      if (realNext) assertInsideWorkspace(root, realNext)
      cursor = realNext ?? next
    }
  }

  if (!options.forWrite) {
    const realFinal = await realpath(cursor)
    assertInsideWorkspace(root, realFinal)
    return { root, fullPath: realFinal }
  }

  const existing = await realpathIfExists(cursor)
  if (existing) {
    assertInsideWorkspace(root, existing)
    return { root, fullPath: existing }
  }

  const parentReal = await realpathIfExists(dirname(cursor))
  if (parentReal) assertInsideWorkspace(root, parentReal)
  return { root, fullPath: cursor }
}

export async function listWorkspaceFiles(cwd: string, relDir: string, limit = 150): Promise<string[]> {
  const { root, fullPath: start } = await resolveInsideWorkspace(cwd, relDir)
  const found: string[] = []

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (found.length >= limit || depth > 5) return
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (found.length >= limit) break
      if (IGNORED_DIRS.has(entry.name.toLowerCase()) || isBlockedGitSegment(entry.name)) continue
      if (entry.isSymbolicLink()) continue
      const full = resolve(dir, entry.name)
      const rel = relative(root, full)
      if (entry.isDirectory()) {
        await walk(full, depth + 1)
      } else {
        found.push(rel)
      }
    }
  }

  await walk(start, 0)
  return found
}

async function ensureParentDirectories(root: string, parent: string): Promise<string> {
  assertInsideWorkspace(root, parent)
  if (parent === root) return root

  const rel = relative(root, parent)
  const segments = rel.split(/[\\/]/).filter(Boolean)
  let cursor = root
  for (const segment of segments) {
    const next = resolve(cursor, segment)
    assertInsideWorkspace(root, next)
    try {
      const info = await lstat(next)
      if (info.isSymbolicLink()) {
        const realTarget = await realpath(next)
        assertInsideWorkspace(root, realTarget)
        const realInfo = await lstat(realTarget)
        if (!realInfo.isDirectory()) {
          throw new Error('Caminho fora do workspace não é permitido.')
        }
        cursor = realTarget
        continue
      }
      if (!info.isDirectory()) {
        throw new Error('Informe um caminho de arquivo dentro do workspace.')
      }
      cursor = await assertExistingRealPath(root, next)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      await mkdir(next)
      cursor = await assertExistingRealPath(root, next)
    }
  }
  return cursor
}

async function realpathOfHandle(handle: FileHandle, fallbackPath: string): Promise<string> {
  if (process.platform === 'linux') {
    try {
      return await realpath(`/proc/self/fd/${handle.fd}`)
    } catch {
      /* cai no realpath do caminho */
    }
  }
  return realpath(fallbackPath)
}

async function assertOpenedPathInsideWorkspace(
  root: string,
  fullPath: string,
  handle: FileHandle
): Promise<void> {
  const handleStat = await handle.stat()
  if (!handleStat.isFile()) {
    throw new Error('Informe um caminho de arquivo dentro do workspace.')
  }
  if (handleStat.nlink > 1) {
    throw new Error('Não é permitido acessar arquivos com hard link.')
  }

  let pathInfo
  try {
    pathInfo = await lstat(fullPath)
  } catch {
    throw new Error('Caminho fora do workspace não é permitido.')
  }
  if (pathInfo.isSymbolicLink()) {
    throw new Error('Não é permitido gravar através de links simbólicos.')
  }
  if (handleStat.ino && pathInfo.ino && (handleStat.ino !== pathInfo.ino || handleStat.dev !== pathInfo.dev)) {
    throw new Error('Caminho fora do workspace não é permitido.')
  }

  const openedReal = await realpathOfHandle(handle, fullPath)
  assertInsideWorkspace(root, openedReal)
  const parentReal = await realpath(dirname(fullPath))
  assertInsideWorkspace(root, parentReal)
}

export async function readWorkspaceFile(root: string, fullPath: string, maxBytes: number): Promise<string> {
  const flags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0)
  const handle = await open(fullPath, flags)
  try {
    await assertOpenedPathInsideWorkspace(root, fullPath, handle)
    const buf = await handle.readFile()
    return buf.subarray(0, maxBytes).toString('utf8')
  } finally {
    await handle.close()
  }
}

export async function writeWorkspaceFile(root: string, fullPath: string, content: string): Promise<void> {
  await ensureParentDirectories(root, dirname(fullPath))
  const parentReal = await realpath(dirname(fullPath))
  assertInsideWorkspace(root, parentReal)

  // Sem O_TRUNC: o arquivo só é esvaziado depois de conferir o descritor aberto.
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | (fsConstants.O_NOFOLLOW ?? 0)
  const handle = await open(fullPath, flags, 0o666)
  try {
    await assertOpenedPathInsideWorkspace(root, fullPath, handle)
    await handle.truncate(0)
    await handle.writeFile(content, 'utf8')
    await assertOpenedPathInsideWorkspace(root, fullPath, handle)
  } finally {
    await handle.close()
  }
}
