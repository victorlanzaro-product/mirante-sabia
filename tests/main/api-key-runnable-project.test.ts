import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, dialog: { showOpenDialog: vi.fn() } }))

import { EventBus, MemoryEventRepository } from '../../src/core/event-bus'
import { projectEvents } from '../../src/core/projector'
import { bootstrapProject } from '../../src/main/command-service'
import { recordWorkspaceSelection } from '../../src/main/orchestration-service'
import { prepareProject } from '../../src/main/prepare-project'
import { profileFor } from '../../src/main/runtime-profile'
import { getApiKeyConfig, getApiKeyPublicStatus, loadSecretStore, resetSecretStoreForTests, saveApiKeyConfig } from '../../src/main/secret-store'
import { OpenAiCompatibleAdapter } from '../../src/runtimes/openai/runtime'
import { LEGACY_PROJECT_ID } from '../../src/shared/domain'
import { hasReadyImplementableTool } from '../../src/shared/tool-detection'

const projectId = LEGACY_PROJECT_ID

describe('projeto executável só com chave de API', () => {
  const dirs: string[] = []

  afterEach(async () => {
    resetSecretStoreForTests()
    while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true })
  })

  it('chave fictícia salva deixa o adapter disponível e o preparo grava o time em openai-compatible', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirante-api-key-'))
    dirs.push(dir)
    await loadSecretStore(join(dir, 'api-provider.json'))
    await saveApiKeyConfig({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-ficticia-chave-somente-teste'
    })

    expect(getApiKeyPublicStatus().configured).toBe(true)
    expect(hasReadyImplementableTool([], true)).toBe(true)
    expect(new OpenAiCompatibleAdapter({ cwd: dir, getConfig: getApiKeyConfig }).isAvailable()).toBe(true)

    const bus = new EventBus(new MemoryEventRepository())
    await bootstrapProject(bus)
    await recordWorkspaceSelection(bus, '/fixture/projeto-ficticio-api-key', projectId)
    await prepareProject(bus, { provider: 'openai-compatible', model: 'gpt-4o-mini', verificationCommand: 'npm test', autonomy: 'approval' })

    const current = projectEvents(await bus.list(projectId))
    const project = current.projects[projectId]
    expect(profileFor('openai-compatible', project)).toBe('openai-api-key')
    expect(project.runtimeProfiles?.['openai-compatible']).toBe('openai-api-key')
    for (const agent of Object.values(current.agents).filter((item) => item.role !== 'human')) {
      expect(agent.runtime).toBe('openai-compatible')
    }
  })
})
