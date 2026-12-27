/** Comando oficial da Apple que instala o Git no Mac. */
export const GIT_INSTALL_COMMAND = 'xcode-select --install'

/** Texto que atravessa a ponte; a tela o reconhece e mostra o aviso com o comando. */
export const GIT_MISSING_REASON = `Falta o Git neste computador. Rode ${GIT_INSTALL_COMMAND} no Terminal e tente de novo.`

export const isGitMissingError = (error: unknown): boolean =>
  (error instanceof Error ? error.message : String(error)).includes(GIT_MISSING_REASON)
