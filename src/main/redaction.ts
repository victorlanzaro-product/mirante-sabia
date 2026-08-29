/**
 * Saneamento de texto que atravessa a fronteira do runtime.
 *
 * Output de provider entra no event log, que e append-only: um segredo que passa
 * daqui nao pode mais ser removido. Por isso a redacao acontece antes do Event
 * Bus, nunca na leitura.
 *
 * `audit-service.ts` mantem uma copia equivalente para o bundle exportado;
 * unificar as duas e trabalho do Marco 10 (centralizar redaction).
 */
export const redact = (value: string): string => value
  .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_API_KEY]')
  .replace(/\bBearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
  .replace(/\b(password|token|secret|api[_-]?key)=([^\s&]+)/gi, '$1=[REDACTED]')

export const text = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback

/** Corta mantendo o inicio: o comeco do output do provider e o que tem contexto. */
export const bounded = (value: string, max = 8_000): string => value.length > max ? `${value.slice(0, max)}…` : value

export const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {}
