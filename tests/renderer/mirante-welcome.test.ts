import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MiranteProjectIntro, MiranteWelcome } from '../../src/renderer/src/cerrado/MiranteWelcome'
import { nextWelcomeStage, resolveWelcomeStage } from '../../src/renderer/src/first-run'
import { TEXTS } from '../../src/renderer/src/idiomas/textos'
import { buildWelcome, demoWelcome, EXPLAIN_PROJECT_SUGGESTION } from '../../src/renderer/src/welcome-model'
import type { ToolDetection } from '../../src/shared/tool-detection'

const detection = (provider: ToolDetection['provider'], state: ToolDetection['state'], extra: Partial<ToolDetection> = {}): ToolDetection =>
  ({ provider, state, checkedAt: '2026-12-18T10:00:00.000Z', nextAction: 'Ação fictícia.', ...extra })

describe('quando mostrar as boas-vindas', () => {
  it('só aparece na primeira instalação', () => {
    expect(resolveWelcomeStage({ stored: null, legacy: null, hasExistingWork: false })).toBe('open')
    expect(resolveWelcomeStage({ stored: null, legacy: 'complete', hasExistingWork: false })).toBe('none')
    expect(resolveWelcomeStage({ stored: null, legacy: null, hasExistingWork: true })).toBe('none')
  })

  it('lembra o estágio salvo, mesmo que depois apareça trabalho', () => {
    expect(resolveWelcomeStage({ stored: 'open', legacy: null, hasExistingWork: true })).toBe('open')
    expect(resolveWelcomeStage({ stored: 'done', legacy: 'complete', hasExistingWork: true })).toBe('done')
  })

  it('recolhe quando a configuração fica completa e nunca volta a abrir', () => {
    expect(nextWelcomeStage('open', false)).toBe('open')
    expect(nextWelcomeStage('open', true)).toBe('done')
    expect(nextWelcomeStage('done', false)).toBe('done')
    expect(nextWelcomeStage('none', true)).toBe('none')
  })
})

describe('estado real das ferramentas e do projeto', () => {
  it('mostra o comando certo para cada situação', () => {
    const model = buildWelcome({ detections: [detection('claude-code', 'signed_out'), detection('codex-cli', 'missing'), detection('cursor-agent', 'signed_out')], checking: false, hasProject: false, desktop: true })
    expect(model.tools.map((tool) => [tool.provider, tool.status, tool.command])).toEqual([
      ['claude-code', 'signed_out', 'claude auth login'],
      ['codex-cli', 'missing', 'curl -fsSL https://chatgpt.com/codex/install.sh | sh'],
      ['cursor-agent', 'signed_out', 'agent login']
    ])
    expect(model.hasReadyTool).toBe(false)
    expect(model.miranteTool).toBeUndefined()
    expect(model.setupComplete).toBe(false)
  })

  it('versão antiga diz qual cópia o app usa e como atualizar essa cópia, em português e inglês', () => {
    const input = { detections: [detection('claude-code', 'incompatible', { executablePath: '/opt/homebrew/bin/claude', updateCommand: 'brew upgrade claude-code' })], checking: false, hasProject: false, desktop: true }
    for (const language of ['pt-BR', 'en'] as const) {
      const row = buildWelcome(input, TEXTS[language]).tools[0]
      expect(row.command).toBe('brew upgrade claude-code')
      expect(row.detail).toContain('/opt/homebrew/bin/claude')
      expect(row.detail).toContain(language === 'en' ? 'old version' : 'versão antiga')
    }
  })

  it('o Mirante pensa com a primeira ferramenta pronta, Claude Code antes do Codex', () => {
    const both = buildWelcome({ detections: [detection('codex-cli', 'ready'), detection('claude-code', 'ready', { version: '2.1.0' })], checking: false, hasProject: true, desktop: true })
    expect(both.miranteTool).toBe('Claude Code')
    expect(both.tools[0]).toMatchObject({ status: 'ready', detail: 'pronto (2.1.0)' })
    expect(both.setupComplete).toBe(true)
    const onlyCodex = buildWelcome({ detections: [detection('codex-cli', 'ready'), detection('claude-code', 'missing')], checking: false, hasProject: false, desktop: true })
    expect(onlyCodex.miranteTool).toBe('Codex')
    expect(onlyCodex.setupComplete).toBe(false)
    const keyOnly = buildWelcome({ detections: [detection('claude-code', 'missing'), detection('codex-cli', 'missing')], checking: false, hasProject: true, desktop: true, apiKeyConfigured: true })
    expect(keyOnly.hasReadyTool).toBe(true)
    expect(keyOnly.miranteTool).toBe('OpenAI compatível')
    expect(keyOnly.setupComplete).toBe(true)
  })

  it('marca o Cursor como somente conversa e leitura em primeiro uso, mesmo quando pronto', () => {
    const model = buildWelcome({ detections: [detection('cursor-agent', 'ready', { version: '1.0' })], checking: false, hasProject: true, desktop: true })
    expect(model.tools.find((tool) => tool.provider === 'cursor-agent')).toMatchObject({ status: 'ready', capabilityNote: 'Só conversa e leitura por enquanto.' })
    const html = renderToStaticMarkup(createElement(MiranteWelcome, { model, display: 'open' }))
    expect(html).toContain('Só conversa e leitura por enquanto.')
  })

  it('na versão web não promete detectar nada', () => {
    const model = buildWelcome({ detections: null, checking: false, hasProject: false, desktop: false })
    expect(model.tools.every((tool) => tool.status === 'desktop_only')).toBe(true)
    expect(model.setupComplete).toBe(false)
  })

  it('enquanto verifica, diz que está verificando', () => {
    const model = buildWelcome({ detections: null, checking: true, hasProject: false, desktop: true })
    expect(model.tools.every((tool) => tool.status === 'checking' && tool.detail === 'verificando…')).toBe(true)
  })
})

describe('mensagem de boas-vindas', () => {
  const pending = buildWelcome({ detections: [detection('claude-code', 'signed_out'), detection('codex-cli', 'missing')], checking: false, hasProject: false, desktop: true })

  it('explica como funciona e pede ferramenta e pasta, com os comandos para copiar', () => {
    const html = renderToStaticMarkup(createElement(MiranteWelcome, { model: pending, display: 'open', onRecheck: () => {}, onChooseProject: () => {}, demoHref: '?demo=ipe' }))
    expect(html).toContain('Eu sou o Mirante')
    expect(html).toContain('Uma ferramenta conectada')
    expect(html).toContain('<code>claude auth login</code>')
    expect(html).toContain('Copiar')
    expect(html).toContain('Escolher pasta do projeto')
    expect(html).toContain('Conferir de novo')
    expect(html).toContain('Ver demonstração')
    expect(html).not.toContain('<details')
  })

  it('CLI ausente e CLI sem login explicam o próximo passo e oferecem Conferir de novo', () => {
    const html = renderToStaticMarkup(createElement(MiranteWelcome, {
      model: pending, display: 'open', onRecheck: () => {}, onChooseProject: () => {}, onRecheckProject: () => {}
    }))
    expect(html).toContain('não encontrei no computador')
    expect(html).toContain('falta entrar com a sua conta')
    expect(html).toContain('<code>claude auth login</code>')
    expect(html).toContain('<code>curl -fsSL https://chatgpt.com/codex/install.sh | sh</code>')
    expect(html).toContain('Conferir de novo')
  })

  it('sem projeto aberto explica que pasta Git escolher e tem ação Conferir de novo', () => {
    const html = renderToStaticMarkup(createElement(MiranteWelcome, {
      model: pending, display: 'open', onRecheck: () => {}, onChooseProject: () => {}, onRecheckProject: () => {}
    }))
    expect(html).toContain('Nenhum projeto está aberto')
    expect(html).toContain('Escolha uma pasta que já use Git')
    expect(html).toContain('Conferir de novo')
  })

  it('pasta sem Git explica a correção e reabre a conferência da pasta', () => {
    const html = renderToStaticMarkup(createElement(MiranteWelcome, {
      model: pending, display: 'open', projectIssue: 'not_git', onChooseProject: () => {}
    }))
    expect(html).toContain('Esta pasta não tem Git')
    expect(html).toContain('Escolha a raiz de um projeto Git existente')
    expect(html).toContain('Conferir de novo')
  })

  it('oferece baixar no app desktop e oculta a ação na demonstração', () => {
    const open = renderToStaticMarkup(createElement(MiranteWelcome, { model: pending, display: 'open', onChooseProject: () => {} }))
    const demo = renderToStaticMarkup(createElement(MiranteWelcome, { model: demoWelcome(), display: 'demo', onChooseProject: () => {} }))
    expect(open).toContain('Escolher pasta do projeto')
    expect(open).toContain('Baixar do GitHub')
    expect(demo).not.toContain('Baixar do GitHub')
  })

  it('só oferece o terminal embutido quando ele existe', () => {
    const without = renderToStaticMarkup(createElement(MiranteWelcome, { model: pending, display: 'open' }))
    expect(without).not.toContain('Abrir no terminal')
    const withTerminal = renderToStaticMarkup(createElement(MiranteWelcome, { model: pending, display: 'open', onRunInTerminal: () => {} }))
    expect(withTerminal).toContain('Abrir no terminal')
  })

  it('com tudo pronto, diz qual ferramenta usa e não oferece a demonstração', () => {
    const ready = buildWelcome({ detections: [detection('claude-code', 'ready')], checking: false, hasProject: true, desktop: true })
    const html = renderToStaticMarkup(createElement(MiranteWelcome, { model: ready, display: 'open', demoHref: '?demo=ipe' }))
    expect(html).toContain('Vou usar o Claude Code para pensar.')
    expect(html).toContain('pasta escolhida')
    expect(html).not.toContain('Ver demonstração')
  })

  it('depois de completa, vira uma linha recolhida para rever', () => {
    const html = renderToStaticMarkup(createElement(MiranteWelcome, { model: demoWelcome(), display: 'done' }))
    expect(html).toMatch(/^<details class="cz-welcome-recap"><summary>Boas-vindas do Mirante · rever<\/summary>/)
  })

  it('ao abrir um projeto, sugere uma primeira conversa sem risco', () => {
    const html = renderToStaticMarkup(createElement(MiranteProjectIntro, { projectName: 'Loja fictícia', onSuggest: () => {} }))
    expect(html).toContain('Abri o projeto <b>Loja fictícia</b>')
    expect(html).toContain(`>${EXPLAIN_PROJECT_SUGGESTION}</button>`)
  })
})
