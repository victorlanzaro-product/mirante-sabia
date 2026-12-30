import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenAiCompatibleAdapter } from '../../src/runtimes/openai/runtime'
import type { RuntimeActivity, RuntimeExit } from '../../src/runtimes/domain'

describe('OpenAiCompatibleAdapter (PR 2.1)', () => {
  const dirs: string[] = []

  afterEach(async () => {
    while (dirs.length) {
      await rm(dirs.pop()!, { recursive: true, force: true })
    }
  })

  it('reporta indisponível sem API Key e valida /models quando configurada', async () => {
    const adapterWithoutKey = new OpenAiCompatibleAdapter({ cwd: '/tmp', getConfig: () => undefined })
    expect(adapterWithoutKey.isAvailable()).toBe(false)
    expect((await adapterWithoutKey.checkAvailability()).available).toBe(false)

    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: [] }), { status: 200 })) as unknown as typeof fetch
    const adapter = new OpenAiCompatibleAdapter({
      cwd: '/tmp',
      getConfig: () => ({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-fake-9999' }),
      fetchImpl
    })
    expect(adapter.isAvailable()).toBe(true)
    const availability = await adapter.checkAvailability()
    expect(availability).toEqual({ available: true, version: 'gpt-4o-mini' })
  })

  it('executa loop de ferramentas em workspace-write, bloqueia fuga de pasta e retorna usage', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-openai-'))
    dirs.push(dir)
    await writeFile(join(dir, 'README.md'), 'olá mundo', 'utf8')

    let callCount = 0
    const fetchImpl = vi.fn(async () => {
      callCount++
      if (callCount === 1) {
        return new Response(JSON.stringify({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                { id: 'c1', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: 'README.md' }) } },
                { id: 'c2', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'saida.txt', content: 'feito pelo agente' }) } },
                { id: 'c3', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: '../fora.txt', content: 'proibido' }) } }
              ]
            }
          }],
          usage: { prompt_tokens: 100, completion_tokens: 20 }
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'Arquivo saida.txt criado com sucesso.' } }],
        usage: { prompt_tokens: 50, completion_tokens: 15 }
      }), { status: 200 })
    }) as unknown as typeof fetch

    const activities: RuntimeActivity[] = []
    let exit: RuntimeExit | undefined
    const adapter = new OpenAiCompatibleAdapter({
      cwd: dir,
      getConfig: () => ({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-fake-9999' }),
      fetchImpl,
      onActivity: (a) => activities.push(a),
      onExit: (e) => { exit = e }
    })

    await adapter.start({
      runId: 'run-oai-1',
      taskId: 'task-1',
      provider: 'openai-compatible',
      prompt: 'Crie saida.txt',
      cwd: dir,
      mode: 'workspace-write',
      timeoutMs: 10_000
    })

    await vi.waitFor(() => expect(exit).toBeDefined())
    expect(exit?.status).toBe('succeeded')
    expect(exit?.finalMessage).toContain('saida.txt')
    expect(exit?.usage).toEqual({ inputTokens: 150, outputTokens: 35 })
    expect(await readFile(join(dir, 'saida.txt'), 'utf8')).toBe('feito pelo agente')
    // Garante que tentativa de path traversal foi marcada como erro na atividade
    expect(activities.some((a) => a.target === '../fora.txt' && a.status === 'error')).toBe(true)
  })

  it('bloqueia write_file no modo read-only', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-openai-ro-'))
    dirs.push(dir)

    let callCount = 0
    const fetchImpl = vi.fn(async () => {
      callCount++
      if (callCount === 1) {
        return new Response(JSON.stringify({
          choices: [{
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                { id: 'c1', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'nao.txt', content: 'x' }) } }
              ]
            }
          }]
        }), { status: 200 })
      }
      return new Response(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'Somente leitura confirmado.' } }]
      }), { status: 200 })
    }) as unknown as typeof fetch

    const activities: RuntimeActivity[] = []
    let exit: RuntimeExit | undefined
    const adapter = new OpenAiCompatibleAdapter({
      cwd: dir,
      getConfig: () => ({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-fake-9999' }),
      fetchImpl,
      onActivity: (a) => activities.push(a),
      onExit: (e) => { exit = e }
    })

    await adapter.start({
      runId: 'run-oai-ro',
      taskId: 'task-ro',
      provider: 'openai-compatible',
      prompt: 'Revise sem alterar',
      cwd: dir,
      mode: 'read-only',
      timeoutMs: 10_000
    })

    await vi.waitFor(() => expect(exit).toBeDefined())
    expect(activities.some((a) => a.tool === 'edit' && a.status === 'error')).toBe(true)
  })

  it('bloqueia fuga por symlinks (arquivo, diretório e symlink pendente) e acesso a .git', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'mirante-openai-outside-'))
    const workspace = await mkdtemp(join(tmpdir(), 'mirante-openai-ws-'))
    dirs.push(outside, workspace)

    const outsideSecret = join(outside, 'segredo.txt')
    const outsideNew = join(outside, 'criado-fora.txt')
    const outsideViaDir = join(outside, 'via-dir.txt')
    await writeFile(outsideSecret, 'conteudo-externo', 'utf8')

    await mkdir(join(workspace, '.git', 'hooks'), { recursive: true })
    await mkdir(join(workspace, 'interno'), { recursive: true })
    await writeFile(join(workspace, '.git', 'config'), '[core]\n', 'utf8')
    await writeFile(join(workspace, 'ok.txt'), 'permitido', 'utf8')

    await symlink(outsideSecret, join(workspace, 'link-arquivo.txt'))
    await symlink(outsideNew, join(workspace, 'link-pendente.txt'))
    await symlink(outside, join(workspace, 'link-dir'))
    await symlink(join(workspace, '.git', 'config'), join(workspace, 'link-git'))
    await symlink(join(workspace, '.git'), join(workspace, 'interno', 'atalho'))
    await symlink(join(workspace, 'interno'), join(workspace, 'link-interno'))

    const toolCalls = [
      { id: 's1', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: 'link-arquivo.txt' }) } },
      { id: 's2', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'link-arquivo.txt', content: 'sobrescrito' }) } },
      { id: 's3', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'link-pendente.txt', content: 'criado' }) } },
      { id: 's4', type: 'function', function: { name: 'list_files', arguments: JSON.stringify({ path: 'link-dir' }) } },
      { id: 's5', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'link-dir/via-dir.txt', content: 'fuga' }) } },
      { id: 's6', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: '.git/config' }) } },
      { id: 's7', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: '.git/hooks/pre-commit', content: '#!/bin/sh\n' }) } },
      { id: 's8', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: '.GIT/config' }) } },
      { id: 's9', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: 'link-git' }) } },
      { id: 's9b', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'link-interno/atalho/hooks/pre-commit', content: '#!/bin/sh\n' }) } },
      { id: 's10', type: 'function', function: { name: 'list_files', arguments: JSON.stringify({ path: '.' }) } },
      { id: 's11', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'sub/novo.txt', content: 'dentro' }) } },
      { id: 's12', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: '.git./config', content: 'vazou' }) } },
      { id: 's13', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: '.git /config' }) } },
      { id: 's14', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'GIT~1/hooks/pre-commit', content: '#!/bin/sh\n' }) } },
      { id: 's15', type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ path: '.git::$DATA' }) } },
      { id: 's16', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: '.git.::$DATA', content: 'vazou' }) } }
    ]

    let callCount = 0
    const receivedToolMessages: Array<{ tool_call_id?: string; content?: string | null }> = []
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      callCount++
      if (callCount === 1) {
        return new Response(JSON.stringify({
          choices: [{ message: { role: 'assistant', content: null, tool_calls: toolCalls } }]
        }), { status: 200 })
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ role: string; tool_call_id?: string; content?: string | null }> }
      for (const message of body.messages ?? []) {
        if (message.role === 'tool') receivedToolMessages.push(message)
      }
      return new Response(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'Concluído.' } }]
      }), { status: 200 })
    }) as unknown as typeof fetch

    const activities: RuntimeActivity[] = []
    let exit: RuntimeExit | undefined
    const adapter = new OpenAiCompatibleAdapter({
      cwd: workspace,
      getConfig: () => ({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-fake-9999' }),
      fetchImpl,
      onActivity: (a) => activities.push(a),
      onExit: (e) => { exit = e }
    })

    await adapter.start({
      runId: 'run-oai-sandbox',
      taskId: 'task-sandbox',
      provider: 'openai-compatible',
      prompt: 'Teste sandbox',
      cwd: workspace,
      mode: 'workspace-write',
      timeoutMs: 10_000
    })

    await vi.waitFor(() => expect(exit).toBeDefined())
    expect(exit?.status).toBe('succeeded')

    const blockedTargets = [
      'link-arquivo.txt',
      'link-pendente.txt',
      'link-dir',
      'link-dir/via-dir.txt',
      '.git/config',
      '.git/hooks/pre-commit',
      '.GIT/config',
      'link-git',
      'link-interno/atalho/hooks/pre-commit',
      '.git./config',
      '.git /config',
      'GIT~1/hooks/pre-commit',
      '.git::$DATA',
      '.git.::$DATA'
    ]
    for (const target of blockedTargets) {
      expect(activities.some((a) => a.kind === 'tool_finished' && a.target === target && a.status === 'error'), `deveria bloquear ${target}`).toBe(true)
    }

    // Conteúdo externo e .git permanecem intactos
    expect(await readFile(outsideSecret, 'utf8')).toBe('conteudo-externo')
    await expect(access(outsideNew)).rejects.toThrow()
    await expect(access(outsideViaDir)).rejects.toThrow()
    await expect(access(join(workspace, '.git', 'hooks', 'pre-commit'))).rejects.toThrow()

    // Ferramentas legítimas continuam funcionando e list_files ignora symlinks e .git
    expect(await readFile(join(workspace, 'sub', 'novo.txt'), 'utf8')).toBe('dentro')
    const listResult = receivedToolMessages.find((m) => m.tool_call_id === 's10')?.content ?? ''
    expect(listResult).toContain('ok.txt')
    expect(listResult).not.toContain('link-arquivo.txt')
    expect(listResult).not.toContain('link-dir')
    expect(listResult).not.toContain('.git')
  })
})
