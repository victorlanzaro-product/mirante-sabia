/** O que fazer depois de uma falha, em uma frase. Só orienta com o que o motivo registrado diz. */
export function failureHelp(detail?: string): string {
  const text = detail ?? ''
  if (/sem login|not logged in|unauthorized|autentica|login/i.test(text)) return 'Entre na sua conta pela aba Terminal e tente de novo.'
  if (/limite de uso|usage limit|rate limit/i.test(text)) return 'A ferramenta atingiu o limite de uso. Espere o limite voltar ou troque a ferramenta do agente.'
  if (/tempo (?:máximo|limite|esgotado)|expirou|timed? ?out/i.test(text)) return 'Tente de novo com um pedido menor ou aumente o tempo máximo em Configurações.'
  if (/teste|verifica(?:ção|r)|npm|exit(?:ed)? (?:code )?\d/i.test(text)) return 'Tente de novo: o agente recebe o que deu errado. Se repetir, detalhe melhor o pedido.'
  if (/permiss|negad|denied/i.test(text)) return 'Confira as permissões em Configurações e tente de novo.'
  if (/não encontrad|not found|enoent|indispon/i.test(text)) return 'Confira se a ferramenta está instalada em Configurações e tente de novo.'
  return 'Tente de novo. Se repetir, os detalhes técnicos ajudam a entender a causa.'
}
