import { useState } from 'react'
import type { WorkFolder } from '../../shared/bridge'
import { Button, Panel, PanelHeader } from './ui'

export interface WorkFoldersCardProps {
  projectId?: string
  onList: (input: { projectId?: string }) => Promise<WorkFolder[]>
  onRemove: (input: { projectId?: string; executionId: string; confirmed: true; expectedUnsavedCount: number; expectedConfirmationToken: string }) => Promise<void>
}

export function bytesLabel(bytes?: number): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return 'Tamanho indisponível'
  if (bytes < 1024) return `${bytes} B usados`
  const kb = bytes / 1024
  if (kb < 1024) return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(kb)} KB usados`
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(kb / 1024)} MB usados`
}

export function WorkFoldersCard({ projectId, onList, onRemove }: WorkFoldersCardProps) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<WorkFolder[]>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const [confirming, setConfirming] = useState<string>()
  const [removing, setRemoving] = useState<string>()

  const load = async () => {
    setLoading(true)
    setError(undefined)
    try { setItems(await onList({ projectId })) }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setLoading(false) }
  }
  const toggle = () => {
    if (open) { setOpen(false); setConfirming(undefined); return }
    setOpen(true)
    void load()
  }
  const remove = async (item: WorkFolder) => {
    setRemoving(item.executionId)
    setError(undefined)
    try {
      await onRemove({ projectId, executionId: item.executionId, confirmed: true, expectedUnsavedCount: item.unsavedCount ?? 0, expectedConfirmationToken: item.confirmationToken })
      setConfirming(undefined)
      await load()
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
    finally { setRemoving(undefined) }
  }

  return <Panel labelledBy="settings-work-folders-title" className="work-folders-card">
    <PanelHeader id="settings-work-folders-title" title="Pastas de trabalho" meta="Pastas gerenciadas pelo Mirante" actions={<Button variant="secondary" size="sm" aria-expanded={open} onClick={toggle}>{open ? 'Ocultar pastas' : 'Mostrar pastas'}</Button>} />
    {open && <div className="settings-panel-body">
      {loading && <p role="status">Calculando espaço usado…</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && items?.length === 0 && <p>Nenhuma pasta de trabalho gerenciada pelo Mirante.</p>}
      {items && items.length > 0 && <ul className="work-folders-list">{items.map((item) => <li key={item.executionId} className={confirming === item.executionId ? 'settings-danger-row' : undefined}>
        <div className="work-folders-info">
          <strong>{item.taskTitle}</strong>
          <small>{bytesLabel(item.bytes)}</small>
          {item.safe ? <small>Pode remover com segurança.</small> : item.blocked ? <small>Em uso: {item.blocked}</small> : <small>Confira os motivos antes de remover.</small>}
          {item.reasons.length > 0 && <ul aria-label="Motivos para não limpar automaticamente">{item.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}
        </div>
        <div className="work-folders-actions">
          {confirming === item.executionId ? <>
            <p role="alert">{(item.unsavedCount ?? 0) > 0 ? `${item.unsavedCount} ${item.unsavedCount === 1 ? 'arquivo não salvo será enviado' : 'arquivos não salvos serão enviados'} para a Lixeira do sistema, onde você poderá recuperá-los.` : 'Confirme a remoção desta pasta de trabalho.'}</p>
            <Button variant="secondary" size="sm" disabled={Boolean(item.blocked) || removing === item.executionId} onClick={() => { void remove(item) }}>{removing === item.executionId ? 'Removendo…' : 'Confirmar remoção'}</Button>
            <Button variant="text" size="sm" disabled={removing === item.executionId} onClick={() => setConfirming(undefined)}>Cancelar</Button>
          </> : <Button variant="secondary" size="sm" disabled={Boolean(item.blocked) || Boolean(removing)} onClick={() => setConfirming(item.executionId)}>Remover</Button>}
        </div>
      </li>)}</ul>}
          <Button variant="secondary" size="sm" disabled={loading || Boolean(removing)} onClick={() => { void load() }}>Atualizar lista</Button>
    </div>}
  </Panel>
}
