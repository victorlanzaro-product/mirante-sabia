import { randomUUID } from 'node:crypto'
import { MAX_REPORT_CHARS, REPORTS_PAGE, type OpenReportResult, type PreparedReport, type PrepareReportInput } from '../shared/privacy'
import { redactReport } from './report-redaction'

/**
 * Medido em 25/12/2026: sem login, o GitHub perde o texto a partir de uns 5,6 KB de endereço.
 * Um relato comum de 2.000 caracteres fica perto de 3 KB.
 */
export const MAX_REPORT_URL_BYTES = 5_000
const DOUBLE_CLICK_MS = 1_000

const WORDS = {
  'pt-BR': { problem: 'Problema', idea: 'Ideia', hidden: '[trecho escondido]' },
  en: { problem: 'Problem', idea: 'Idea', hidden: '[hidden]' }
} as const
const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

export interface FeedbackDependencies {
  appVersion: string
  platform: NodeJS.Platform
  systemVersion: string
  openExternal(url: string): Promise<void>
  copy(text: string): void
  now?: () => number
}

function parseInput(value: unknown): PrepareReportInput {
  const input = value as Partial<PrepareReportInput> | undefined
  const text = typeof input?.text === 'string' ? input.text.replace(/\r\n?/g, '\n').trim() : ''
  if (!text || text.length > MAX_REPORT_CHARS) throw new Error('Relato vazio ou longo demais.')
  if (input?.kind !== 'problem' && input?.kind !== 'idea') throw new Error('Tipo de relato inválido.')
  return { kind: input.kind, text, includeVersions: input.includeVersions === true, language: input.language === 'en' ? 'en' : 'pt-BR' }
}

export function reportUrl(text?: string): string {
  const query = new URLSearchParams({ template: 'relato.yml', ...(text ? { relato: text } : {}) })
  return `https://${REPORTS_PAGE}/new?${query}`
}

/** `prepare` não usa rede. `open` só aceita o último texto preparado, o mesmo que a pessoa viu na tela. */
export function createFeedbackService(deps: FeedbackDependencies) {
  const now = deps.now ?? Date.now
  let prepared: PreparedReport | undefined
  let lastOpen: { id: string; at: number; result: Promise<OpenReportResult> } | undefined

  const launch = async (text: string): Promise<OpenReportResult> => {
    const full = reportUrl(text)
    const textIncluded = Buffer.byteLength(full) <= MAX_REPORT_URL_BYTES
    if (!textIncluded) deps.copy(text)
    await deps.openExternal(textIncluded ? full : reportUrl())
    return { textIncluded }
  }

  return {
    prepare(value: unknown): PreparedReport {
      const input = parseInput(value)
      const words = WORDS[input.language]
      let maskedCount = 0
      const safe = redactReport(input.text).replace(/\[REDACTED(?:_[A-Z_]+)?\]/g, () => { maskedCount += 1; return words.hidden })
      const system = `${SYSTEMS[deps.platform] ?? deps.platform} ${deps.systemVersion}`
      const text = `[${words[input.kind]}] ${safe}${input.includeVersions ? `\n\nMirante ${deps.appVersion} · ${system}` : ''}`
      prepared = { id: randomUUID(), text, maskedCount }
      return prepared
    },
    open(id: unknown): Promise<OpenReportResult> {
      if (!prepared || id !== prepared.id) return Promise.reject(new Error('Este relato não está mais aberto.'))
      if (lastOpen?.id === id && now() - lastOpen.at < DOUBLE_CLICK_MS) return lastOpen.result
      const result = launch(prepared.text)
      lastOpen = { id: prepared.id, at: now(), result }
      // Se o navegador não abriu, "Tentar de novo" vale na hora.
      result.catch(() => { if (lastOpen?.result === result) lastOpen = undefined })
      return result
    }
  }
}
