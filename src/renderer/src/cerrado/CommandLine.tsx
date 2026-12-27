import { useState } from 'react'
import { useTexts } from '../idiomas/useTexts'

/** Comando para a pessoa rodar: o app copia ou leva ao terminal, nunca executa sozinho. */
export function CommandLine({ command, onRunInTerminal }: { command: string; onRunInTerminal?: (command: string) => void }) {
  const t = useTexts().tools
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }).catch(() => undefined)
  }
  return <span className="cz-welcome-command">
    <code>{command}</code>
    <button type="button" onClick={copy}>{copied ? t.copied : t.copy}</button>
    {onRunInTerminal && <button type="button" onClick={() => onRunInTerminal(command)}>{t.openInTerminal}</button>}
  </span>
}
