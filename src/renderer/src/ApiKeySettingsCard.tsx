import { useEffect, useState } from 'react'
import type { ApiKeyPublicStatus } from '../../shared/bridge'
import { Button, Notice, Panel, PanelHeader } from './ui'

const DEFAULT_BASE_URL = 'https://api.openai.com/v1'
const DEFAULT_MODEL = 'gpt-4o-mini'

const SESSION_ONLY_WARNING =
  'O cofre seguro do sistema não está disponível neste computador. A API Key não será gravada em disco e vale só enquanto o app estiver aberto.'

export function ApiKeySettingsCard({ onChanged }: { onChanged?: () => void } = {}) {
  const [status, setStatus] = useState<ApiKeyPublicStatus | null>(null)
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL)
  const [model, setModel] = useState(DEFAULT_MODEL)
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [awaitingSessionOnlyConfirm, setAwaitingSessionOnlyConfirm] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'warning'; text: string } | null>(null)

  const hasCommands = typeof window !== 'undefined' && Boolean(window.mirante?.commands.getApiKeyStatus)
  const statusLoaded = status !== null
  const encryptionAvailable = status?.encryptionAvailable === true
  const sessionOnly = Boolean(status?.configured && status.persisted === false)
  const plaintextCopyRemains = status?.plaintextCopyRemains === true

  useEffect(() => {
    if (!hasCommands || !window.mirante?.commands.getApiKeyStatus) return
    let cancelled = false
    void window.mirante.commands.getApiKeyStatus().then((loaded) => {
      if (cancelled) return
      setStatus(loaded)
      setBaseUrl(loaded.baseUrl || DEFAULT_BASE_URL)
      setModel(loaded.model || DEFAULT_MODEL)
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [hasCommands])

  if (!hasCommands) return null

  const persistKey = async () => {
    if (!window.mirante?.commands.configureApiKey) return
    setBusy(true)
    setFeedback(null)
    try {
      const saved = await window.mirante.commands.configureApiKey({ baseUrl, model, apiKey })
      setStatus(saved)
      setApiKey('')
      setAwaitingSessionOnlyConfirm(false)
      if (saved.persisted === false) {
        setFeedback({
          tone: 'warning',
          text: `API Key ativa só nesta sessão (${saved.maskedKey ?? 'configurada'}). Ela será esquecida ao fechar o app.`
        })
      } else {
        setFeedback({ tone: 'info', text: `API Key salva com segurança (${saved.maskedKey ?? 'configurada'}).` })
      }
      onChanged?.()
    } catch (error) {
      setFeedback({ tone: 'warning', text: error instanceof Error ? error.message : 'Não foi possível salvar a API Key.' })
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!statusLoaded) return
    if (!encryptionAvailable) {
      setAwaitingSessionOnlyConfirm(true)
      setFeedback({ tone: 'warning', text: SESSION_ONLY_WARNING })
      return
    }
    await persistKey()
  }

  const handleTest = async () => {
    if (!window.mirante?.commands.testApiKey) return
    setBusy(true)
    setFeedback(null)
    try {
      const result = await window.mirante.commands.testApiKey()
      if (result.available) {
        setFeedback({ tone: 'info', text: `Conexão validada (${result.version ?? model}).` })
      } else {
        setFeedback({ tone: 'warning', text: result.error ?? 'Falha ao conectar com a API.' })
      }
    } catch (error) {
      setFeedback({ tone: 'warning', text: error instanceof Error ? error.message : 'Erro ao testar conexão.' })
    } finally {
      setBusy(false)
    }
  }

  const handleClear = async () => {
    if (!window.mirante?.commands.clearApiKey) return
    setBusy(true)
    setFeedback(null)
    try {
      const cleared = await window.mirante.commands.clearApiKey()
      setStatus(cleared)
      setApiKey('')
      setAwaitingSessionOnlyConfirm(false)
      setFeedback({ tone: 'info', text: 'API Key removida deste computador.' })
      onChanged?.()
    } catch (error) {
      setFeedback({ tone: 'warning', text: error instanceof Error ? error.message : 'Não foi possível remover a API Key.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel labelledBy="api-key-settings-title" className="tools-settings-panel">
      <PanelHeader
        id="api-key-settings-title"
        title="API Key direta (sem terminal)"
        meta={status?.configured ? `Configurada (${status.maskedKey})` : 'Opcional · compatível com OpenAI'}
      />
      <p className="tool-status-next">
        Use uma chave de API compatível com OpenAI (OpenAI, OpenRouter, Ollama local etc.) para rodar agentes sem instalar CLIs no terminal. A chave fica cifrada fora do Event Log.
      </p>
      {statusLoaded && (!encryptionAvailable || sessionOnly) && (
        <Notice tone="warning" title="Armazenamento seguro indisponível">
          {sessionOnly
            ? 'A API Key está só na memória desta sessão. Ao fechar o app, será preciso informá-la de novo. Nada foi gravado em texto puro no disco.'
            : SESSION_ONLY_WARNING}
        </Notice>
      )}
      {plaintextCopyRemains && (
        <Notice tone="warning" title="Cópia antiga ainda no disco">
          Não foi possível apagar o arquivo antigo com a API Key em texto puro. Remova `api-provider.json` da pasta de dados do app antes de continuar.
        </Notice>
      )}
      <div className="tools-status-list">
        <label className="tool-status-card">
          <small>Endereço da API (Base URL)</small>
          <input
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder={DEFAULT_BASE_URL}
            disabled={busy}
          />
        </label>
        <label className="tool-status-card">
          <small>Modelo padrão</small>
          <input
            type="text"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={DEFAULT_MODEL}
            disabled={busy}
          />
        </label>
        <label className="tool-status-card">
          <small>API Key</small>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={status?.configured ? `Atual: ${status.maskedKey} (digite para substituir)` : 'sk-...'}
            disabled={busy}
          />
        </label>
      </div>
      <div className="tool-status-action">
        <Button variant="primary" size="sm" disabled={busy || !statusLoaded || !apiKey.trim()} onClick={() => void handleSave()}>
          Salvar API Key
        </Button>
        <Button variant="secondary" size="sm" disabled={busy || !status?.configured} onClick={() => void handleTest()}>
          Testar conexão
        </Button>
        {status?.configured && (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void handleClear()}>
            Remover chave
          </Button>
        )}
      </div>
      {awaitingSessionOnlyConfirm && (
        <Notice
          tone="warning"
          title="Usar a chave só nesta sessão?"
          actions={
            <>
              <Button variant="primary" size="sm" disabled={busy || !apiKey.trim()} onClick={() => void persistKey()}>
                Usar só nesta sessão
              </Button>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setAwaitingSessionOnlyConfirm(false); setFeedback(null) }}>
                Cancelar
              </Button>
            </>
          }
        >
          Sem o cofre do sistema, o Mirante guarda a chave apenas na memória. Confirme para continuar sem gravar nada em disco.
        </Notice>
      )}
      {feedback && (
        <Notice tone={feedback.tone} title={feedback.tone === 'info' ? 'API Key' : 'Atenção'}>
          {feedback.text}
        </Notice>
      )}
    </Panel>
  )
}
