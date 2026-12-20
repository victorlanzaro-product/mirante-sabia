import { describe, expect, it, vi } from 'vitest'
import { createOpenFolderService, folderForScope } from '../../src/main/open-folder'

describe('abrir pasta no editor', () => {
  it('lista somente pastas fora do macOS e detecta editores instalados nos dois locais aceitos', () => {
    const linux = createOpenFolderService({ platform: 'linux', home: '/home/ficticio', exists: () => true, resolveFolder: async () => '/repo-ficticio', openPath: async () => '', execFile: async () => {} })
    expect(linux.listEditors()).toEqual([{ id: 'folder', label: 'Abrir pasta' }])

    const mac = createOpenFolderService({
      platform: 'darwin', home: '/Users/ficticio',
      exists: (path) => ['/Users/ficticio/Applications/Cursor.app', '/Applications/Zed.app'].includes(path),
      resolveFolder: async () => '/repo-ficticio', openPath: async () => '', execFile: async () => {}
    })
    expect(mac.listEditors()).toEqual([
      { id: 'cursor', label: 'Cursor' }, { id: 'zed', label: 'Zed' }, { id: 'folder', label: 'Abrir pasta' }
    ])
  })

  it('resolve a pasta pelo id validado no Main e passa ao open apenas o nome do editor e o caminho resolvido', async () => {
    const execFile = vi.fn(async () => {})
    const resolveFolder = vi.fn(async ({ projectId, executionId }: { projectId?: string; executionId?: string }) => {
      if (projectId !== 'projeto-ficticio' || executionId !== 'execucao-ficticia') throw new Error('execução de outro projeto')
      return '/repo-ficticio/tarefas/execucao-ficticia'
    })
    const service = createOpenFolderService({ platform: 'darwin', home: '/Users/ficticio', exists: (path) => path.endsWith('Cursor.app') || path.startsWith('/repo-ficticio'), resolveFolder, openPath: async () => '', execFile })
    await service.open({ projectId: 'projeto-ficticio', executionId: 'execucao-ficticia', editor: 'cursor', path: '/fora-da-pasta' })
    expect(resolveFolder).toHaveBeenCalledWith({ projectId: 'projeto-ficticio', executionId: 'execucao-ficticia' })
    expect(execFile).toHaveBeenCalledWith('/usr/bin/open', ['-a', 'Cursor.app', '/repo-ficticio/tarefas/execucao-ficticia'])
  })

  it('usa shell.openPath na opção Abrir pasta e recusa ids e caminhos sem pasta válida', async () => {
    const openPath = vi.fn(async () => '')
    const service = createOpenFolderService({ platform: 'linux', home: '/home/ficticio', exists: () => true, resolveFolder: async ({ projectId }) => {
      if (projectId !== 'projeto-ficticio') throw new Error('projeto de outro projeto')
      return '/repo-ficticio'
    }, openPath, execFile: async () => {} })
    await service.open({ projectId: 'projeto-ficticio', editor: 'folder' })
    expect(openPath).toHaveBeenCalledWith('/repo-ficticio')
    await expect(service.open({ projectId: 'outro-projeto', editor: 'folder' })).rejects.toThrow()
    await expect(service.open({ projectId: 'projeto-ficticio', editor: 'zed' })).rejects.toThrow()
    await expect(service.open({ path: '/fora-da-pasta', editor: 'folder' })).rejects.toThrow()
  })

  it('recusa uma execução que pertence a outro projeto e só usa caminhos da projeção do Main', () => {
    const state = {
      projects: { 'projeto-ficticio': { workspacePath: '/repo-ficticio' } },
      executions: { 'execucao-estranha': { id: 'execucao-estranha', projectId: 'outro-projeto', workspacePath: '/fora-do-projeto' } }
    } as never
    expect(folderForScope({ projectId: 'projeto-ficticio' }, 'projeto-ficticio', state)).toBe('/repo-ficticio')
    expect(() => folderForScope({ projectId: 'projeto-ficticio', executionId: 'execucao-estranha' }, 'projeto-ficticio', state)).toThrow('Execução não encontrada neste projeto.')
    expect(() => folderForScope({ projectId: 'outro-projeto' }, 'projeto-ficticio', state)).toThrow('project rejected')
  })
})
