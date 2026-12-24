/** O que fazer depois de uma falha, em uma frase. Só orienta com o que o motivo registrado diz. */
export function failureHelp(detail?: string): string {
  const text = detail ?? ''
  if (/^O modelo “/.test(text)) return 'Troque o modelo deste agente em Configurações › Time e agentes e tente de novo.'
  if (/sem login|not logged in|unauthorized|autentica|login/i.test(text)) return 'Entre na sua conta pela aba Terminal e tente de novo.'
  if (/limite de uso|usage limit|rate limit/i.test(text)) return 'A ferramenta atingiu o limite de uso. Espere o limite voltar ou troque a ferramenta do agente.'
  if (/tempo (?:máximo|limite|esgotado)|expirou|timed? ?out/i.test(text)) return 'Tente de novo com um pedido menor ou aumente o tempo máximo em Configurações.'
  if (/teste|verifica(?:ção|r)|npm|exit(?:ed)? (?:code )?\d/i.test(text)) return 'Tente de novo: o agente recebe o que deu errado. Se repetir, detalhe melhor o pedido.'
  if (/permiss|negad|denied/i.test(text)) return 'Confira as permissões em Configurações e tente de novo.'
  if (/não encontrad|not found|enoent|indispon/i.test(text)) return 'Confira se a ferramenta está instalada em Configurações e tente de novo.'
  return 'Tente de novo. Se repetir, os detalhes técnicos ajudam a entender a causa.'
}

/** Texto que a ferramenta devolveu em inglês fica nos detalhes; o cartão diz isso em português. */
export function failureCause(detail: string): string {
  const english = (detail.match(/\b(?:the|is|are|was|not|with|you|your|to|of|failed|cannot|error|please|unable)\b/gi) ?? []).length >= 3
  return english && !/[ãõçáéíóúâêô]/i.test(detail) ? 'A ferramenta devolveu um erro em inglês. O texto original está nos detalhes técnicos.' : detail
}
