# 1. Prerequisites

Everything here is free. Windows comes first because the setup was built on Windows 11 (ARM64); macOS and Linux
notes follow each table. Prefer native builds for your CPU (on ARM64 Windows, x64 tools run under emulation and are
slower).

## What you need

| ID | What | Check | Install (Windows, PowerShell) |
|---|---|---|---|
| A1 | Claude Code (paid Claude plan or API key) | `claude --version` | `irm https://claude.ai/install.ps1 \| iex` (official installer) |
| A2 | Node.js 22 or newer (24 LTS recommended) | `node -v` | `winget install OpenJS.NodeJS.LTS` |
| A3 | Git | `git --version` | `winget install Git.Git` |
| A4 | Obsidian | Start menu | `winget install Obsidian.Obsidian` |
| A5 | VS Code (optional, for editing) | `code --version` | `winget install Microsoft.VisualStudioCode` |
| A6 | GitHub CLI (optional, only if you publish code) | `gh --version` | `winget install GitHub.cli` |

**macOS:** install Homebrew, then `brew install node git gh` and `brew install --cask obsidian visual-studio-code`;
Claude Code with `curl -fsSL https://claude.ai/install.sh | bash`.
**Linux:** Node via your package manager or nvm, Git from the distro, Obsidian as AppImage or Flatpak, Claude Code
with the same `install.sh` command.

After installing, open a **new** terminal so the PATH is refreshed, run the checks, and log in once with `claude`.

## Folder plan

Pick three locations and write them down; the rest of the guide calls them by these names.

| Name | What | Default in this repo | Rule |
|---|---|---|---|
| `<VAULT>` | the Obsidian vault (your brain) | `~/brain` | **not** in OneDrive, iCloud, Dropbox or any synced folder |
| `<DEV_ROOT>` | your code workspace | `~/dev` | not synced either; one folder per area, one repo per project |
| `<TOOLS_DIR>` | the `tools/` folder of this repo after cloning | `<DEV_ROOT>/tools/claude-brain-setup/tools` | keep it outside the vault |

On Windows, `~` means `C:\Users\<you>`. Desktop and Documents are often synced to OneDrive by default, which is why
the vault and the code live elsewhere: sync clients lock files mid-write and duplicate notes on conflicts.

Use forward slashes in every path you put into config files (`C:/Users/<you>/brain`); Node and Claude Code accept
them on Windows and you avoid escaping backslashes in JSON.

## Get this repository

```powershell
git clone <this-repo-url> "$HOME\dev\tools\claude-brain-setup"
cd "$HOME\dev\tools\claude-brain-setup"
npm test          # runs the brain and ops-guard tests; needs no network and no Claude login
```

Next: [2. The vault](02-vault.md)
