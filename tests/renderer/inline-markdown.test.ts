import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderInlineMarkdown } from '../../src/renderer/src/inline-markdown'

const html = (text: string) => renderToStaticMarkup(createElement('div', null, renderInlineMarkdown(text)))

describe('renderInlineMarkdown', () => {
  it('negrito e código em linha viram elementos, sem os marcadores', () => {
    expect(html('**Alterações:** `soma.js` mudou')).toBe('<div><strong>Alterações:</strong> <code>soma.js</code> mudou</div>')
  })
  it('lista simples e quebras de linha', () => {
    expect(html('Antes\n- um\n- dois\ndepois\nlinha')).toBe('<div>Antes<ul><li>um</li><li>dois</li></ul>depois<br/>linha</div>')
  })
  it('marcadores sem par ficam como texto', () => {
    expect(html('a ** b ` c')).toBe('<div>a ** b ` c</div>')
  })
  it('HTML bruto e links nunca viram elementos', () => {
    const out = html('<img src=x onerror="alert(1)"> **<b>x</b>** `<script>` [clique](javascript:alert(1)) https://exemplo.test <a href="https://x">y</a>')
    expect(out).not.toMatch(/<(img|b|script|a)[\s>]/)
    expect(out).toContain('&lt;img src=x onerror=')
    expect(out).toContain('<strong>&lt;b&gt;x&lt;/b&gt;</strong>')
    expect(out).toContain('<code>&lt;script&gt;</code>')
    expect(out).toContain('[clique](javascript:alert(1))')
  })
  it('texto vazio não gera nada', () => {
    expect(html('')).toBe('<div></div>')
  })
})
