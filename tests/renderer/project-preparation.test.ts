import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { isNonGitProjectError, projectError } from '../../src/renderer/src/ProjectPicker'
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
        localChangesCount: 0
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

  it('projeto sem pasta vinculada não diz "Pasta sem Git" nem "Sem Git"', () => {
    const html = renderToStaticMarkup(createElement(ProjectPreparationPanel, {
      projectId: 'proj-1', workspacePath: undefined, inspection: { hasGit: false },
      profiles: {}, verificationCommand: undefined, busy: false, onSaveVerificationCommand: noop
    }))
    expect(html).toContain('Nenhuma pasta vinculada')
    expect(html).not.toContain('Pasta sem Git')
    expect(html).not.toContain('Sem Git')
    expect(html).not.toContain('git init')
  })

  it('"Pronto para pastas de trabalho" com alterações locais avisa que elas não entram na cópia de trabalho do agente', () => {
    const base = { projectId: 'proj-1', workspacePath: '/repos/ficticio-app', profiles: {}, verificationCommand: undefined, busy: false, onSaveVerificationCommand: noop }
    const dirty = renderToStaticMarkup(createElement(ProjectPreparationPanel, { ...base, inspection: { workspacePath: '/repos/ficticio-app', hasGit: true, branch: 'main', localChangesCount: 3 } }))
    expect(dirty).toContain('Pronto para pastas de trabalho')
    expect(dirty).toMatch(/não entram na cópia de trabalho do agente/)
    const clean = renderToStaticMarkup(createElement(ProjectPreparationPanel, { ...base, inspection: { workspacePath: '/repos/ficticio-app', hasGit: true, branch: 'main', localChangesCount: 0 } }))
    expect(clean).not.toMatch(/não entram na cópia de trabalho/)
  })
})

describe('isNonGitProjectError', () => {
  it.each([
    ['git repository /dados/ficticios', true],
    ['not a git repository', true],
    ['Escolha um repositório válido', true],
    ['EACCES /Users/ficticio/digital/app', false],
    ['project path rejected /Users/ficticio/github/app', false],
    ['project path rejected /Users/ficticio/digital-github', false],
    ['missing HEAD in git repository', false]
  ])('%s -> %s', (message, expected) => {
    expect(isNonGitProjectError(new Error(message))).toBe(expected)
  })

  it('caminho com digital/github não vira a orientação de Git em projectError', () => {
    expect(projectError(new Error('project path rejected /Users/ficticio/digital/github'))).toContain('pasta existe')
  })
})
