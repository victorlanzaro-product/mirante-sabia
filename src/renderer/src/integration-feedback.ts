/** Troca a saída técnica da integração por próximos passos que façam sentido na tela de revisão. */
export function integrationFeedback(message?: string): string | undefined {
  if (!message) return message
  const rollbackIncomplete = /não foi possível desfazer|nao foi possivel desfazer/i.test(message)
  if (!/conflito/i.test(message) && !rollbackIncomplete) return message
  if (rollbackIncomplete) {
    return 'A tentativa encontrou mudanças incompatíveis e não conseguiu voltar tudo ao estado anterior. Nada foi apagado, mas confira os arquivos do projeto antes de continuar. Depois, peça um ajuste ou resolva as diferenças.'
  }
  return 'O projeto mudou nos mesmos trechos da entrega. A integração foi cancelada e o projeto voltou ao estado anterior. Peça um ajuste para resolver as diferenças antes de tentar novamente.'
}
