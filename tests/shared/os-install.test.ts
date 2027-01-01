import { describe, expect, it } from 'vitest'
import { gitMissingReason, GIT_WINDOWS_DOWNLOAD_URL, isGitMissingError } from '../../src/shared/git-missing'
import { toolInstallCommand } from '../../src/shared/tool-detection'

describe('instalação conforme o sistema', () => {
  it('no Mac a falta do Git pede xcode-select; no Windows aponta o Git for Windows', () => {
    expect(gitMissingReason('darwin')).toContain('xcode-select --install')
    expect(gitMissingReason('win32')).toContain(GIT_WINDOWS_DOWNLOAD_URL)
    expect(gitMissingReason('win32')).not.toContain('xcode-select')
    expect(isGitMissingError(new Error(gitMissingReason('darwin')))).toBe(true)
    expect(isGitMissingError(new Error(gitMissingReason('win32')))).toBe(true)
  })

  it('cada ferramenta de IA tem o instalador oficial do Windows', () => {
    expect(toolInstallCommand('claude-code', 'darwin')).toBe('curl -fsSL https://claude.ai/install.sh | bash')
    expect(toolInstallCommand('claude-code', 'win32')).toBe('irm https://claude.ai/install.ps1 | iex')
    expect(toolInstallCommand('codex-cli', 'win32')).toBe('powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 | iex"')
    expect(toolInstallCommand('cursor-agent', 'darwin')).toBe('curl -fsSL https://x.ai/cli/unified/install.sh | bash')
    expect(toolInstallCommand('cursor-agent', 'win32')).toBe('irm https://x.ai/cli/unified/install.ps1 | iex')
  })
})
