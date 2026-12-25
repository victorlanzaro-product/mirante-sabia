import type { ToolProvider } from './tool-detection'

/** Empresa que recebe o que vai para cada ferramenta de IA, e as regras dela. Só endereços fixos saem do app. */
export const TOOL_COMPANIES: Record<ToolProvider, { company: string; rulesUrl: string }> = {
  'claude-code': { company: 'Anthropic', rulesUrl: 'https://www.anthropic.com/legal/privacy' },
  'codex-cli': { company: 'OpenAI', rulesUrl: 'https://openai.com/policies/privacy-policy' },
  'cursor-agent': { company: 'Cursor', rulesUrl: 'https://cursor.com/privacy' }
}

export const REPORTS_PAGE = 'github.com/victorlanzaro-product/mirante-sabia/issues'
export const MAX_REPORT_CHARS = 2_000

/** `oldCopies`: arquivos antigos que ficaram na pasta de dados e ainda podem ter o texto apagado. */
export type DeleteHistoryResult = { ok: true; oldCopies: string[] } | { ok: false; reason: 'busy' }

export type ReportKind = 'problem' | 'idea'
export interface PrepareReportInput { kind: ReportKind; text: string; includeVersions: boolean; language: 'pt-BR' | 'en' }
/** `text` é exatamente o que vai sair; o Main guarda e abre este mesmo texto pelo `id`. */
export interface PreparedReport { id: string; text: string; maskedCount: number }
/** `textIncluded: false`: o texto não cabia no endereço e foi copiado para a pessoa colar. */
export interface OpenReportResult { textIncluded: boolean }
