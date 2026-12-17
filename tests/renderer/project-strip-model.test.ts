import { describe, expect, it } from 'vitest'
import { demoProjectStrip, PROJECT_COLORS, projectColor, projectInitial, projectMarkInk, projectMarkText, projectShortcutIndex, projectStatusText, shortcutLabel } from '../../src/renderer/src/project-strip-model'

const key = (over: Partial<{ key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({ key: '1', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...over })

describe('Faixa de projetos · atalho ⌘1–9', () => {
  it('no Mac só ⌘ + dígito conta; Ctrl, Alt, Shift ou 0 não trocam de projeto', () => {
    expect(projectShortcutIndex(key({ metaKey: true, key: '1' }), true)).toBe(0)
    expect(projectShortcutIndex(key({ metaKey: true, key: '9' }), true)).toBe(8)
    expect(projectShortcutIndex(key({ ctrlKey: true, key: '1' }), true)).toBeUndefined()
    expect(projectShortcutIndex(key({ metaKey: true, shiftKey: true }), true)).toBeUndefined()
    expect(projectShortcutIndex(key({ metaKey: true, altKey: true }), true)).toBeUndefined()
    expect(projectShortcutIndex(key({ metaKey: true, key: '0' }), true)).toBeUndefined()
    expect(projectShortcutIndex(key({ key: '1' }), true)).toBeUndefined()
  })

  it('no Windows e no Linux o modificador é Ctrl', () => {
    expect(projectShortcutIndex(key({ ctrlKey: true, key: '3' }), false)).toBe(2)
    expect(projectShortcutIndex(key({ metaKey: true, key: '3' }), false)).toBeUndefined()
    expect(shortcutLabel(2, false)).toBe('Ctrl+3')
    expect(shortcutLabel(0, true)).toBe('⌘1')
    expect(shortcutLabel(9, true)).toBeUndefined()
  })
})

describe('Faixa de projetos · aparência', () => {
  it('a cor depende só do id quando não configurada, mas respeita a cor escolhida', () => {
    expect(projectColor('projeto-ficticio')).toBe(projectColor('projeto-ficticio'))
    expect(PROJECT_COLORS).toContain(projectColor('outro-ficticio'))
    expect(projectColor('projeto-ficticio', 'violet')).toBe('var(--cerrado-violet-300)')
    expect(projectColor('projeto-ficticio', 'teal')).toBe('var(--cerrado-teal-700)')
    expect(projectMarkInk('teal')).toBe('var(--cerrado-white)')
    expect(projectMarkInk('amber')).toBe('var(--cerrado-night-900)')
  })

  it('sigla configurada tem prioridade sobre a inicial do nome e limita a 3 caracteres', () => {
    expect(projectMarkText('Mirante Sabiá', 'ms')).toBe('MS')
    expect(projectMarkText('Mirante Sabiá', 'abcd')).toBe('ABC')
    expect(projectMarkText('Mirante Sabiá', '  ')).toBe('M')
  })

  it('inicial ignora pontuação e espaços; nome sem letra vira ?', () => {
    expect(projectInitial('  mirante')).toBe('M')
    expect(projectInitial('(ipê) loja')).toBe('I')
    expect(projectInitial('ébano')).toBe('É')
    expect(projectInitial('—')).toBe('?')
  })

  it('texto de estado junta pedidos e agentes no singular e no plural', () => {
    expect(projectStatusText({ working: 0, needsYou: 0 })).toBe('sem atividade')
    expect(projectStatusText({ working: 1, needsYou: 1 })).toBe('1 pedido esperando você, 1 agente trabalhando')
    expect(projectStatusText({ working: 3, needsYou: 2 })).toBe('2 pedidos esperando você, 3 agentes trabalhando')
  })

  it('a demonstração usa só projetos fictícios além do atual', () => {
    const strip = demoProjectStrip(undefined)
    expect(strip.every((item) => /fictíci/.test(item.project.name))).toBe(true)
    expect(strip.some((item) => item.working > 0) && strip.some((item) => item.needsYou > 0)).toBe(true)
  })
})
