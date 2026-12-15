import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ProjectPreparationPanel } from '../../src/renderer/src/ProjectPreparationPanel'

const noop = () => {}

describe('ProjectPreparationPanel (Item 3 + Item 6)', () => {
  it('mostra em etapa única caminho, Git, branch, alterações locais, perfil declarado e comando de verificação vazio por padrão', () => {
    const html = renderToStaticMarkup(createElement(ProjectPreparationPanel, {
      projectId: 'proj-1',
      workspacePath: '/repos/ficticio-app',
      inspection: {
        workspacePath: '/repos/ficticio-app',
        hasGit: true,
        branch: 'feat/exemplo',
        localChangesCount: 2,
        hasLocalChanges: true,
        suggestedVerificationCommand: 'npm test'
      },
      profiles: { 'claude-code': 'claude-personal' },
      verificationCommand: undefined,
      busy: false,
      onSaveVerificationCommand: noop
    }))
    expect(html).toContain('/repos/ficticio-app')
    expect(html).toContain('Repositório Git')
    expect(html).toContain('feat/exemplo')
    expect(html).toContain('2 alterações locais')
    expect(html).toContain('claude-personal')
    expect(html).toContain('não declarado')
    expect(html).toContain('Perfil é declaração do usuário, não prova de titularidade')
    expect(html).toContain('Comando de verificação')
    expect(html).toContain('value=""')
    expect(html).toContain('npm test')
  })

  it('orienta pasta sem Git e oferece escolher outra sem inicialização automática', () => {
    const html = renderToStaticMarkup(createElement(ProjectPreparationPanel, {
      projectId: 'proj-1',
      workspacePath: '/tmp/sem-git',
      inspection: {
        workspacePath: '/tmp/sem-git',
        hasGit: false,
        localChangesCount: 0,
        hasLocalChanges: false
      },
      profiles: {},
      verificationCommand: undefined,
      busy: false,
      onSaveVerificationCommand: noop
    }))
    expect(html).toContain('Sem Git')
    expect(html).toContain('Inicialização automática fica fora')
    expect(html).toContain('Escolher outra pasta')
  })
})
