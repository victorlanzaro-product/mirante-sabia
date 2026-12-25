import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MiranteWelcome } from '../../src/renderer/src/cerrado/MiranteWelcome'
import { PrepareProjectCard } from '../../src/renderer/src/cerrado/PrepareProjectCard'
import { ProjectPreparationPanel } from '../../src/renderer/src/ProjectPreparationPanel'
import { TEXTS } from '../../src/renderer/src/idiomas/textos'
import { LanguageContext } from '../../src/renderer/src/idiomas/useTexts'
import { buildWelcome } from '../../src/renderer/src/welcome-model'

const nothing = () => undefined
const screens: Array<[string, () => ReactElement]> = [
  ['boas-vindas', () => createElement(MiranteWelcome, { model: buildWelcome({ detections: [], checking: false, hasProject: false, desktop: true }), display: 'open', projectIssue: 'git_missing', onGitFound: nothing })],
  ['preparar projeto', () => createElement(PrepareProjectCard, { draft: { model: '', verificationCommand: '', autonomy: 'approval' }, readyTools: [], hasTestSuggestion: false, onGitFound: nothing, busy: false, onChange: nothing, onSubmit: nothing })],
  ['preparação em Configurações', () => createElement(ProjectPreparationPanel, { workspacePath: '/repos/ficticio', inspection: { workspacePath: '/repos/ficticio', hasGit: false, gitMissing: true }, profiles: {}, busy: false, onGitFound: nothing, onSaveVerificationCommand: nothing } as Parameters<typeof ProjectPreparationPanel>[0])]
]

afterEach(() => { vi.unstubAllGlobals() })

describe('falta o Git no computador', () => {
  it.each(screens)('%s mostra o comando e deixa conferir de novo, em português e inglês', (_name, screen) => {
    vi.stubGlobal('window', { mirante: { projects: {} } })
    for (const language of ['pt-BR', 'en'] as const) {
      const html = renderToStaticMarkup(createElement(LanguageContext.Provider, { value: language }, screen()))
      expect(html).toContain('<code>xcode-select --install</code>')
      expect(html).toContain(TEXTS[language].git.missing)
      expect(html).toContain(TEXTS[language].git.recheck)
      // Trocar de pasta não resolve a falta do Git.
      expect(html).not.toContain('Esta pasta não tem Git')
      expect(html).not.toContain('Escolha a raiz')
    }
  })
})
