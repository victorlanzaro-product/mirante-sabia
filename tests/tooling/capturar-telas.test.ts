import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const captureScript = readFileSync('scripts/capturar-telas.cjs', 'utf8')

describe('captura da linha de base', () => {
  it('exige ação e diálogo de Revisão e falha quando algum deles falta', () => {
    expect(captureScript).toContain('if (!review) throw new Error(`Ação para abrir Revisão não encontrada')
    expect(captureScript).toContain('await waitFor(window, "document.querySelector(\'[aria-modal=\\"true\\"]\')"')
  })

  it('fecha Revisão e espera o modal sumir antes de abrir Configurações', () => {
    expect(captureScript).toContain("button.textContent.trim() === 'Fechar'")
    expect(captureScript).toContain("!document.querySelector('[aria-modal=\\\"true\\\"]')")
    expect(captureScript.indexOf('await captureSettings(window, outputDir, demo, size)'))
      .toBeGreaterThan(captureScript.indexOf('Fechamento de Revisão no demo'))
  })

  it('exige o cabeçalho da seção certa sem diálogo e confirma o conjunto completo no fim', () => {
    expect(captureScript).toContain("document.querySelector('.settings-main .settings-section-head h3')?.textContent.trim() === ${JSON.stringify(label)}")
    expect(captureScript).toContain('const expectedCount = DEMOS.length * SIZES.length * (6 + settingsCount)')
    expect(captureScript).toContain('actualFiles.some((name) => !capturedFiles.has(name))')
    expect(captureScript).toContain('Conjunto incompleto de capturas')
  })
})
