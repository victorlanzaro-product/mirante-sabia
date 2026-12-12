/**
 * Incremental JSONL parser used by the Codex runtime.
 *
 * A child process is free to split a single line over several `data` events,
 * or to put several lines in one event. This parser deliberately does not
 * throw for malformed lines: Codex may write warnings alongside JSONL and a
 * malformed line is useful as an observable runtime log.
 */

export interface ParsedJsonlLine {
  raw: string
  value?: unknown
  error?: string
}

export interface JsonlParserOptions {
  /** Maximum UTF-8 bytes retained for a single line. Defaults to 1 MiB. */
  maxLineBytes?: number
}

const DEFAULT_MAX_LINE_BYTES = 1024 * 1024

export class JsonlParser {
  private buffer = ''
  private droppingOversizedLine = false
  private oversizedPreview = ''
  private readonly maxLineBytes: number

  constructor(options: JsonlParserOptions = {}) {
    this.maxLineBytes = Math.max(1, options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES)
  }

  push(chunk: string | Buffer): ParsedJsonlLine[] {
    if (!chunk.length) return []

    this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    return this.takeCompleteLines()
  }

  /** Flushes a final line when the process exits without a trailing newline. */
  flush(): ParsedJsonlLine[] {
    const results = this.takeCompleteLines()
    if (!this.buffer && !this.droppingOversizedLine) return results

    if (this.droppingOversizedLine) {
      results.push({ raw: this.oversizedPreview, error: `JSONL line exceeds ${this.maxLineBytes} bytes` })
    } else if (this.buffer) {
      results.push(this.parseLine(this.buffer))
    }

    this.buffer = ''
    this.droppingOversizedLine = false
    this.oversizedPreview = ''
    return results
  }

  /** Alias useful to callers that model a stream as a feed operation. */
  feed(chunk: string | Buffer): ParsedJsonlLine[] {
    return this.push(chunk)
  }

  private takeCompleteLines(): ParsedJsonlLine[] {
    const results: ParsedJsonlLine[] = []
    let newlineIndex = this.buffer.indexOf('\n')

    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).replace(/\r$/, '')
      this.buffer = this.buffer.slice(newlineIndex + 1)

      if (this.droppingOversizedLine || Buffer.byteLength(line, 'utf8') > this.maxLineBytes) {
        const preview = this.droppingOversizedLine ? this.oversizedPreview : line.slice(0, 256)
        results.push({ raw: preview, error: `JSONL line exceeds ${this.maxLineBytes} bytes` })
      } else {
        results.push(this.parseLine(line))
      }

      this.droppingOversizedLine = false
      this.oversizedPreview = ''
      newlineIndex = this.buffer.indexOf('\n')
    }

    if (!this.droppingOversizedLine && Buffer.byteLength(this.buffer, 'utf8') > this.maxLineBytes) {
      // Retain only a short preview while waiting for the line terminator.
      // This keeps a malformed or hostile line from growing memory without a
      // bound when the child never emits a newline.
      this.droppingOversizedLine = true
      this.oversizedPreview = this.buffer.slice(0, Math.min(this.buffer.length, 256))
      this.buffer = ''
    } else if (this.droppingOversizedLine) {
      // A subsequent chunk may still belong to the same oversized line.
      // Discard it until the newline is seen.
      this.buffer = ''
    }

    return results
  }

  private parseLine(line: string): ParsedJsonlLine {
    if (!line) return { raw: line }

    try {
      return { raw: line, value: JSON.parse(line) as unknown }
    } catch (error) {
      return { raw: line, error: error instanceof Error ? error.message : String(error) }
    }
  }
}

export { JsonlParser as CodexJsonlParser }
