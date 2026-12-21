/** Marca `<html data-window-hidden>` enquanto a janela está escondida, para o CSS pausar os bichos. */
export function watchWindowVisibility(doc: Document = document): () => void {
  const update = () => { doc.documentElement.toggleAttribute('data-window-hidden', doc.visibilityState === 'hidden') }
  update()
  doc.addEventListener('visibilitychange', update)
  return () => doc.removeEventListener('visibilitychange', update)
}
