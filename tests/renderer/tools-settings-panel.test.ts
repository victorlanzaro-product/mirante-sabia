import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ToolsSettingsPanel } from '../../src/renderer/src/ToolsSettingsPanel'
import type { ToolDetection } from '../../src/shared/tool-detection'

const noop = () => {}

describe('ToolsSettingsPanel (Item 2)', () => {
  it('mostra cada estado com UMA próxima ação, comando de login em signed_out e aviso de perfil', () => {
    const detections: ToolDetection[] = [
      { provider: 'codex-cli', state: 'signed_out', version: 'codex 1.0.0', executablePath: '/fake/codex', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Entre pelo Codex no terminal (codex login) e verifique de novo.' },
      { provider: 'claude-code', state: 'ready', version: 'claude 2.0.0', executablePath: '/fake/claude', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Nada a fazer: pronto para usar.' }
    ]
    const html = renderToStaticMarkup(createElement(ToolsSettingsPanel, {
      detections,
      profiles: {},
      workspaceReady: true,
      busy: false,
      checking: false,
      onRecheck: noop,
      onDeclareProfile: noop
    }))
    expect(html).toContain('Codex CLI')
    expect(html).toContain('Sem login')
    expect(html).toContain('codex login')
    expect(html).toContain('Conferir de novo')
    expect(html).toContain('Ferramentas de IA')
    expect(html).toContain('Claude Code')
    expect(html).toContain('Pronto')
    expect(html).toContain('Marcar como conta pessoal')
    expect(html).toContain('Perfil é declaração do usuário, não prova de titularidade')
    expect(html).not.toContain('token')
    expect(html).not.toContain('sk-')
  })

  it('mostra claude auth login quando Claude Code está sem login', () => {
    const detections: ToolDetection[] = [
      { provider: 'codex-cli', state: 'missing', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Instale o Codex CLI, deixe-o no PATH e verifique de novo.' },
      { provider: 'claude-code', state: 'signed_out', checkedAt: '2026-01-02T03:04:05.000Z', nextAction: 'Entre pelo Claude Code no terminal (claude auth login) e verifique de novo.' }
    ]
    const html = renderToStaticMarkup(createElement(ToolsSettingsPanel, {
      detections,
      profiles: {},
      workspaceReady: true,
      busy: false,
      checking: false,
      onRecheck: noop,
      onDeclareProfile: noop
    }))
    expect(html).toContain('Não encontrado')
    expect(html).toContain('claude auth login')
    expect(html).toContain('Conferir de novo')
  })

  it('falha da detecção aparece na tela com "Conferir de novo" e não fica em "Verificando…"', () => {
    const html = renderToStaticMarkup(createElement(ToolsSettingsPanel, {
      detections: null, profiles: {}, workspaceReady: true, busy: false, checking: false, error: 'A verificação falhou: tempo esgotado.',
      onRecheck: noop, onDeclareProfile: noop
    }))
    expect(html).toContain('Não foi possível verificar as ferramentas')
    expect(html).toContain('tempo esgotado')
    expect(html).toContain('Conferir de novo')
    expect(html).not.toContain('Verificando…')
  })

  it('enquanto verifica, sem falha, continua mostrando "Verificando…"', () => {
    const html = renderToStaticMarkup(createElement(ToolsSettingsPanel, {
      detections: null, profiles: {}, workspaceReady: true, busy: false, checking: true, onRecheck: noop, onDeclareProfile: noop
    }))
    expect(html).toContain('Verificando…')
  })
})
