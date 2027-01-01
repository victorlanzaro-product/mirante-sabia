import { detectHostPlatform, isWindowsHost } from './host-platform'

/** Comando oficial da Apple que instala o Git no Mac. */
export const GIT_INSTALL_COMMAND = 'xcode-select --install'

/** Página oficial do Git for Windows. */
export const GIT_WINDOWS_DOWNLOAD_URL = 'https://git-scm.com/download/win'

/** Trecho estável do erro: a tela reconhece a falta do Git em qualquer sistema. */
export const GIT_MISSING_MARK = 'Falta o Git neste computador'

/** Texto que atravessa a ponte; a tela o reconhece e mostra o aviso certo para o sistema. */
export function gitMissingReason(platform = detectHostPlatform()): string {
  return isWindowsHost(platform)
    ? `${GIT_MISSING_MARK}. Instale o Git for Windows em ${GIT_WINDOWS_DOWNLOAD_URL} e tente de novo.`
    : `${GIT_MISSING_MARK}. Rode ${GIT_INSTALL_COMMAND} no Terminal e tente de novo.`
}

/** Compatível com o texto antigo do Mac; no Windows o Main usa `gitMissingReason()`. */
export const GIT_MISSING_REASON = gitMissingReason()

export const isGitMissingError = (error: unknown): boolean =>
  (error instanceof Error ? error.message : String(error)).includes(GIT_MISSING_MARK)
