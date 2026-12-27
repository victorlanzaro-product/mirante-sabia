import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { formatFailureReason } from '../../src/renderer/src/failure-message'
import { runtimeSelectorOptions } from '../../src/renderer/src/runtime-provider-view'
import { filterSettingsSections, SETTINGS_SECTIONS } from '../../src/renderer/src/settings-model'
import { toolStatusRows } from '../../src/renderer/src/tool-status-model'
import { renderSettings, settingsSession } from './support/settings-session'
import { FORBIDDEN_UI_WORDS, forbiddenWordsIn, visibleText } from './support/visible-text'

const root = process.cwd()
const filesIn = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  return entry.isDirectory() ? filesIn(path) : /\.tsx?$/.test(entry.name) ? [path] : []
})

/**
 * Frases escritas no código da interface: texto do JSX e literais com espaço. Um literal sem espaço é
 * identificador, classe ou evento. Expressões regulares ficam fora: elas reconhecem o termo para trocá-lo.
 */
function phrasesIn(path: string): string[] {
  const source = ts.createSourceFile(path, readFileSync(join(root, path), 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const phrases: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) phrases.push(node.text)
    // className é lista de classes, não texto.
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'className') return
    if ((ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && /\s/.test(node.text.trim())) phrases.push(node.text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return phrases
}

/** Texto que não aparece na tela: é a instrução enviada ao agente, e mudá-la muda o que ele faz. */
const AGENT_INSTRUCTIONS = ['src/renderer/src/actions.ts']

/** Em inglês, Reviewer é a tradução de Revisor. As outras palavras proibidas valem também lá. */
const allowedInEnglish = (path: string, phrase: string) => path === 'src/renderer/src/idiomas/en.ts' ? phrase.replace(/\breviewer\b/gi, '') : phrase

describe('interface sem jargão', () => {
  it('visibleText lê conteúdo, aria-label, title e placeholder, e ignora classe e <code>', () => {
    const html = '<button class="workspace" aria-label="Abrir pasta" title="Dica &amp; ajuda"><b>Trocar</b> pasta</button><input placeholder="Nome"/><code>git worktree</code>'
    expect(visibleText(html)).toBe('Trocar pasta Abrir pasta Dica & ajuda Nome')
  })

  it('acha singular e plural, mas aceita nome de arquivo e o que está entre crases', () => {
    for (const word of FORBIDDEN_UI_WORDS) expect(forbiddenWordsIn(`um ${word}, dois ${word}s`)).toHaveLength(2)
    expect(forbiddenWordsIn('lista .worktreeinclude, `git worktree add`, navegate')).toEqual([])
  })

  it('nenhuma seção de Configurações mostra palavra proibida, com projeto completo ou vazio', () => {
    const empty = { project: null, workspacePath: null, projectInspection: null, worktreeSettings: null, toolDetections: null } as never
    const found = SETTINGS_SECTIONS.flatMap(({ id }) => [renderSettings(settingsSession(), id), renderSettings(settingsSession({}, empty), id)]
      .flatMap((html) => forbiddenWordsIn(visibleText(html)).map((text) => `${id}: ${text}`)))
    expect(found).toEqual([])
  })

  it('nenhuma frase do código da interface usa palavra proibida, inclusive as que só aparecem em erro ou diálogo', () => {
    const paths = [...filesIn('src/renderer/src'), 'src/shared/approval-diff.ts'].map((path) => path.split(sep).join('/')).filter((path) => !AGENT_INSTRUCTIONS.includes(path))
    const found = paths.flatMap((path) => phrasesIn(path).map((phrase) => allowedInEnglish(path, phrase)).flatMap(forbiddenWordsIn).map((text) => `${relative('src', path)}: ${text}`))
    expect(found).toEqual([])
  })

  it('a busca ainda acha a seção pelo nome técnico', () => {
    // As keywords ficam com workspace e worktree de propósito: não aparecem na tela e ajudam quem procura pelo termo do Git.
    expect(filterSettingsSections('worktree').map((section) => section.id)).toContain('worktrees')
    expect(filterSettingsSections('workspace').map((section) => section.id)).toContain('project')
  })

  it('erros que chegam do Main com termo interno são ditos em português claro', () => {
    const messages = [
      'Workspace path must be absolute.',
      'Escolha um workspace antes de definir o comando de verificação.',
      'O workspace selecionado não é um repositório Git.',
      'O workspace de destino possui alterações não commitadas; preserve ou confirme essas alterações antes de integrar.',
      'Este workspace não é Git. Aguarde o escritor ativo terminar ou inicialize Git para usar worktrees paralelos.',
      'O destino foi restaurado ao estado anterior (abc) e o worktree de origem foi preservado.',
      'Esta execução não possui commit isolado em worktree Git para integrar.',
      'Provider codex-cli indisponível neste computador.',
      'Provider não registrado: x'
    ]
    expect(messages.flatMap((message) => forbiddenWordsIn(formatFailureReason(message) ?? ''))).toEqual([])
    expect(formatFailureReason(messages[1])).toBe('Escolha uma pasta antes de definir o comando de verificação.')
    expect(formatFailureReason(messages[5])).toBe('O destino foi restaurado ao estado anterior (abc) e a pasta de trabalho de origem foi preservada.')
  })

  it('rótulos de ferramenta montados por código também', () => {
    const rows = [toolStatusRows(null), toolStatusRows(null, { failed: true }), toolStatusRows(null, { checking: false })].flat()
    const options = runtimeSelectorOptions([{ provider: 'codex-cli', available: false }, { provider: 'cursor-agent', available: true }])
    const texts = [...rows.flatMap((row) => [row.label, row.stateLabel, row.nextAction, row.actionLabel, row.capabilityNote]), ...options.flatMap((option) => [option.label, option.reason])]
    expect(texts.flatMap((text) => forbiddenWordsIn(text ?? ''))).toEqual([])
  })
})
