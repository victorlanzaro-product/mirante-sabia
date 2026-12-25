import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DomainEvent } from '../../src/shared/domain'
import { SqliteEventRepository } from '../../src/infrastructure/sqlite/event-repository'

const paths: string[] = []
const event = (id: string, projectId = 'project-a', occurredAt = '2026-08-23T12:00:00.000Z'): DomainEvent => ({
  id,
  type: 'message.sent',
  projectId,
  actorId: 'agent-a',
  correlationId: 'run-a',
  occurredAt,
  payload: { body: id }
})

afterEach(() => {
  while (paths.length) rmSync(paths.pop()!, { force: true, recursive: true })
})

describe('SqliteEventRepository', () => {
  it('persists events across reopen and ignores duplicate IDs', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const first = await SqliteEventRepository.open(file)

    await expect(first.append(event('one'))).resolves.toBe(true)
    await expect(first.append(event('one', 'project-b'))).resolves.toBe(false)
    await expect(first.append(event('two', 'project-b'))).resolves.toBe(true)

    const reopened = await SqliteEventRepository.open(file)
    await expect(reopened.list('project-a')).resolves.toEqual([event('one')])
    await expect(reopened.list('project-b')).resolves.toEqual([event('two', 'project-b')])
  })

  it('uses insertion sequence when occurredAt values tie', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const repository = await SqliteEventRepository.open(join(directory, 'events.db'))
    const first = event('first')
    const second = event('second')

    await repository.append(first)
    await repository.append(second)

    await expect(repository.list('project-a')).resolves.toEqual([first, second])
  })

  it('migrates the original schema without losing events', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const SQL = await (await import('sql.js')).default()
    const legacy = new SQL.Database()
    legacy.exec('CREATE TABLE events (id TEXT PRIMARY KEY, project_id TEXT, type TEXT, body TEXT, occurred_at TEXT)')
    const original = event('legacy')
    legacy.run('INSERT INTO events VALUES (?, ?, ?, ?, ?)', [original.id, original.projectId, original.type, JSON.stringify(original), original.occurredAt])
    const { writeFileSync } = await import('node:fs')
    writeFileSync(file, legacy.export())

    const repository = await SqliteEventRepository.open(file)
    await expect(repository.list('project-a')).resolves.toEqual([original])
    await expect(repository.append(event('new'))).resolves.toBe(true)
    await expect(repository.list('project-a')).resolves.toEqual([original, event('new')])
  })

  it('flushes atomically with backup and recovers from .bak if the primary database is corrupted', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-bak-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const first = await SqliteEventRepository.open(file)
    const saved = event('saved-before-crash')
    await first.append(saved)
    await first.append(event('second-write'))

    const { existsSync, writeFileSync } = await import('node:fs')
    expect(existsSync(`${file}.bak`)).toBe(true)
    expect(existsSync(`${file}.${process.pid}.tmp`)).toBe(false)

    // Simula arquivo principal corrompido/truncado após queda brusca.
    writeFileSync(file, Buffer.from('corrupted-sqlite-bytes'))

    const recovered = await SqliteEventRepository.open(file)
    const items = await recovered.list('project-a')
    expect(items).toContainEqual(saved)
  })
  it('quarantines the corrupt file and starts empty (with a warning) when database and backup are both unreadable', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const { readdirSync, writeFileSync } = await import('node:fs')
    writeFileSync(file, Buffer.from('corrupted-main'))
    writeFileSync(`${file}.bak`, Buffer.from('corrupted-backup'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const repository = await SqliteEventRepository.open(file)
      await expect(repository.list('project-a')).resolves.toEqual([])
      expect(readdirSync(directory).some((name) => name.startsWith('events.db.corrupt-'))).toBe(true)
      expect(error).toHaveBeenCalled()
    } finally {
      error.mockRestore(); warn.mockRestore()
    }
  })
  it('treats a database with a valid header but damaged pages as corrupt and falls back to the backup', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
    paths.push(directory)
    const file = join(directory, 'events.db')
    const saved = event('before-damage')
    const first = await SqliteEventRepository.open(file)
    await first.append(saved)
    await first.append(event('second'))
    const { readFileSync, writeFileSync } = await import('node:fs')
    const bytes = readFileSync(file)
    const damaged = Buffer.from(bytes)
    damaged.fill(0xff, 4096) // cabeçalho intacto, páginas de dados destruídas
    writeFileSync(file, damaged)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const recovered = await SqliteEventRepository.open(file)
      expect(await recovered.list('project-a')).toContainEqual(saved)
    } finally { warn.mockRestore() }
  })

  describe('apagar histórico', () => {
    const secret = 'conversa-ficticia-que-precisa-sumir'
    const setup = async () => {
      const directory = mkdtempSync(join(tmpdir(), 'mirante-sabia-events-'))
      paths.push(directory)
      const file = join(directory, 'events.db')
      const repository = await SqliteEventRepository.open(file)
      const config: DomainEvent = { ...event('config'), type: 'policy.configured' }
      await repository.append(config)
      for (let index = 0; index < 20; index += 1) await repository.append({ ...event(`msg-${index}`), payload: { body: `${secret} ${'x'.repeat(2_000)}` } })
      await repository.append(event('other', 'project-b'))
      return { directory, file, repository, config }
    }

    it('tira o texto do banco e do backup, e mantém a configuração e os outros projetos', async () => {
      const { directory, file, repository, config } = await setup()
      expect(readFileSync(file).includes(secret)).toBe(true)
      expect(readFileSync(`${file}.bak`).includes(secret)).toBe(true)

      repository.deleteEvents('project-a', ['policy.configured'])

      for (const name of readdirSync(directory)) expect(readFileSync(join(directory, name)).includes(secret), name).toBe(false)
      expect(readdirSync(directory).sort()).toEqual(['events.db', 'events.db.bak'])
      await expect(repository.append(event('after'))).resolves.toBe(true)
      const reopened = await SqliteEventRepository.open(file)
      await expect(reopened.list('project-a')).resolves.toEqual([config, event('after')])
      await expect(reopened.list('project-b')).resolves.toEqual([event('other', 'project-b')])
    })

    it('remove as sobras de gravação do banco e deixa o que está em uso ou não é dele', async () => {
      const { directory, repository } = await setup()
      const dead = spawnSync(process.execPath, ['-e', '']).pid // processo que já terminou
      const stale = [`events.db.${dead}.tmp`, `events.db.bak.${dead}.tmp`]
      const inUse = `events.db.${process.ppid}.tmp` // outro processo vivo
      const others = ['outro.db.1.tmp', `events.db.${dead}.tmp.txt`, 'eventsXdb.1.tmp']
      for (const name of [...stale, inUse, ...others]) writeFileSync(join(directory, name), secret)
      expect(repository.oldCopies()).toEqual([inUse])
      expect(readdirSync(directory)).toEqual(expect.arrayContaining(stale)) // consultar não apaga

      expect(repository.cleanOldCopies()).toEqual([inUse])
      expect(readdirSync(directory).sort()).toEqual(['events.db', 'events.db.bak', inUse, ...others].sort())
    })

    it('não apaga a cópia de um banco ilegível, mas diz que ela existe', async () => {
      const { directory, file } = await setup()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const damaged = `${secret} arquivo estragado`
        writeFileSync(file, damaged)
        const repository = await SqliteEventRepository.open(file)
        const [copy, ...rest] = repository.oldCopies()
        expect(rest).toEqual([])
        expect(copy).toMatch(/^events\.db\.corrupt-\d+$/)
        repository.deleteEvents('project-a', ['policy.configured'])
        expect(repository.cleanOldCopies()).toEqual([copy])
        expect(readFileSync(join(directory, copy), 'utf8')).toBe(damaged)
      } finally { warn.mockRestore() }
    })

    it('falha no meio mantém o histórico inteiro, em uso e no disco', async () => {
      const { file, repository } = await setup()
      const before = await repository.list('project-a')
      // Uma pasta no lugar do arquivo temporário impede a gravação, como um disco com problema.
      const blocker = `${file}.${process.pid}.tmp`
      mkdirSync(blocker)
      expect(() => repository.deleteEvents('project-a', ['policy.configured'])).toThrow()
      rmSync(blocker, { recursive: true })

      await expect(repository.list('project-a')).resolves.toEqual(before)
      await expect(repository.append(event('after'))).resolves.toBe(true)
      await expect((await SqliteEventRepository.open(file)).list('project-a')).resolves.toEqual([...before, event('after')])
    })
  })
})
