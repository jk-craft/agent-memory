#!/usr/bin/env pwsh
# Agent Memory — Cross-interface Windows PowerShell Installer
# - Detects Node.js 24+ across PATH / nvm-windows / fnm / volta / scoop / Program Files
# - Optionally installs Node.js 24 via winget / fnm / nvm-windows (opt-out: --no-auto-install)
# - Registers MCP server for Claude Code, OpenAI Codex, and Google Antigravity
# - Never hardcodes temporary _npx cache paths

$ErrorActionPreference = 'Stop'

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $ScriptDir '..')).Path
$McpScript = Join-Path $RepoRoot 'scripts\mcp.cjs'

$InstallClaude = $false
$InstallCodex = $false
$InstallAntigravity = $false
$DryRun = $false
$NoAutoInstall = $false
$NpxSpec = ''

for ($i = 0; $i -lt $args.Count; $i++) {
  switch ($args[$i]) {
    '--all' { $InstallClaude = $true; $InstallCodex = $true; $InstallAntigravity = $true }
    '--claude' { $InstallClaude = $true }
    '--codex' { $InstallCodex = $true }
    '--antigravity' { $InstallAntigravity = $true }
    '--dry-run' { $DryRun = $true }
    '--no-auto-install' { $NoAutoInstall = $true }
    '--npx' {
      if ($i + 1 -ge $args.Count) { throw '--npx requires a package spec (e.g. @jk-craft/agent-memory or github:jk-craft/agent-memory)' }
      $i++
      $NpxSpec = $args[$i]
    }
    { $_ -in @('-h', '--help') } {
      Write-Host @"
Agent Memory Windows Installer (PowerShell)

Usage:
  .\scripts\install.ps1 [options]

Options:
  --all                 Register MCP server for Claude Code, Codex & Antigravity
  --claude              Register MCP server for Claude Code (~/.claude.json or claude CLI)
  --codex               Register MCP server for OpenAI Codex (~/.codex/config.toml)
  --antigravity         Register MCP server for Google Antigravity (~/.gemini/config/mcp_config.json)
  --npx <spec>          Register MCP using `npx -y <spec> mcp` (recommended for zero-clone installs)
  --no-auto-install     Fail instead of installing Node.js 24 automatically
  --dry-run             Preview changes without writing files
  -h, --help            Show this help message
"@
      exit 0
    }
    default {
      Write-Error "Unknown option: $($args[$i])"
      exit 1
    }
  }
}

if (-not ($InstallClaude -or $InstallCodex -or $InstallAntigravity)) {
  $InstallClaude = $true
  $InstallCodex = $true
  $InstallAntigravity = $true
}

if ([string]::IsNullOrWhiteSpace($NpxSpec) -and ($RepoRoot -match '[\\/]_npx[\\/]')) {
  $NpxSpec = '@jk-craft/agent-memory'
}

function Test-Node24([string]$Bin) {
  if ([string]::IsNullOrWhiteSpace($Bin) -or -not (Test-Path $Bin)) { return $false }
  try {
    $ver = (& $Bin --version 2>$null).Trim()
    return $ver -match '^v24\.'
  } catch {
    return $false
  }
}

function Find-Node24 {
  if ($env:AGENT_MEMORY_NODE24 -and (Test-Node24 $env:AGENT_MEMORY_NODE24)) {
    return $env:AGENT_MEMORY_NODE24
  }
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and (Test-Node24 $cmd.Source)) { return $cmd.Source }

  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\nodejs\node.exe'),
    (Join-Path $env:USERPROFILE 'scoop\apps\nodejs\current\node.exe')
  )
  foreach ($c in $candidates) {
    if (Test-Node24 $c) { return $c }
  }
  return $null
}

$Node24 = Find-Node24
if (-not $Node24) {
  if ($NoAutoInstall) {
    Write-Error "Node.js 24 was not found and --no-auto-install is set. Install Node.js 24 LTS first."
    exit 1
  }
  if ($DryRun) {
    Write-Host "[dry-run] Would auto-install Node.js 24 via winget / fnm / nvm"
    $Node24 = 'node'
  } else {
    Write-Host "[Node 24] Not found locally — attempting automatic installation..."
    if (Get-Command fnm -ErrorAction SilentlyContinue) {
      & fnm install 24
    } elseif (Get-Command nvm -ErrorAction SilentlyContinue) {
      & nvm install 24
      & nvm use 24
    } elseif (Get-Command winget -ErrorAction SilentlyContinue) {
      & winget install -e --id OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
    } else {
      Write-Error "No package manager (fnm / nvm / winget) found. Please install Node.js 24 from https://nodejs.org/"
      exit 1
    }
    $Node24 = Find-Node24
    if (-not $Node24) {
      Write-Error "Node.js 24 installation completed, please open a new terminal and re-run this script."
      exit 1
    }
  }
}
Write-Host "[Node 24] Using: $Node24"

if ($NpxSpec) {
  $McpCmd = 'npx'
  $McpArgs = @('-y', $NpxSpec, 'mcp')
} else {
  $McpCmd = $Node24
  $McpArgs = @($McpScript)
}

function Update-JsonMcpConfig([string]$Label, [string]$ConfigPath) {
  if ($DryRun) {
    Write-Host "[dry-run] [$Label] Would register agent-memory MCP in $ConfigPath ($McpCmd $($McpArgs -join ' '))"
    return
  }
  $dir = Split-Path -Parent $ConfigPath
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $data = @{}
  if (Test-Path $ConfigPath) {
    try {
      $raw = Get-Content -Path $ConfigPath -Raw -Encoding UTF8
      if ($raw.Trim()) {
        $parsed = $raw | ConvertFrom-Json -AsHashtable
        if ($parsed -is [hashtable]) { $data = $parsed }
      }
    } catch {
      Write-Warning "[$Label] Existing config at $ConfigPath could not be parsed; skipping overwrite."
      return
    }
  }
  if (-not $data.ContainsKey('mcpServers') -or -not ($data['mcpServers'] -is [hashtable])) {
    $data['mcpServers'] = @{}
  }
  $data['mcpServers']['agent-memory'] = @{
    command = $McpCmd
    args    = $McpArgs
  }
  ($data | ConvertTo-Json -Depth 10) + "`n" | Set-Content -Path $ConfigPath -Encoding UTF8
  Write-Host "[$Label] Registered MCP server in $ConfigPath"
}

if ($InstallClaude) {
  $claudeCmd = Get-Command claude -ErrorAction SilentlyContinue
  if ($claudeCmd -and -not $DryRun) {
    & claude mcp remove -s user agent-memory 2>$null | Out-Null
    & claude mcp add -s user agent-memory -- $McpCmd @McpArgs
    Write-Host "[Claude Code] Registered MCP server via claude CLI"
  } else {
    Update-JsonMcpConfig 'Claude Code' (Join-Path $env:USERPROFILE '.claude.json')
  }
}

if ($InstallCodex) {
  $codexPath = Join-Path $env:USERPROFILE '.codex\config.toml'
  $codexCmd = Get-Command codex -ErrorAction SilentlyContinue
  if ($codexCmd -and -not $DryRun) {
    & codex mcp remove agent-memory 2>$null | Out-Null
    & codex mcp add agent-memory -- $McpCmd @McpArgs
    Write-Host "[Codex] Registered MCP server via codex CLI"
  } elseif ($DryRun) {
    Write-Host "[dry-run] [Codex] Would register agent-memory MCP in $codexPath"
  } else {
    $dir = Split-Path -Parent $codexPath
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $existing = if (Test-Path $codexPath) { Get-Content -Path $codexPath -Raw -Encoding UTF8 } else { '' }
    if ($existing -notmatch '\[mcp_servers\.agent-memory\]') {
      $argsJson = ($McpArgs | ForEach-Object { $_ | ConvertTo-Json }) -join ', '
      $cmdJson = $McpCmd | ConvertTo-Json
      $block = "`n[mcp_servers.agent-memory]`ncommand = $cmdJson`nargs = [$argsJson]`n"
      Add-Content -Path $codexPath -Value $block -Encoding UTF8
    }
    Write-Host "[Codex] Registered MCP server in $codexPath"
  }
}

if ($InstallAntigravity) {
  Update-JsonMcpConfig 'Antigravity' (Join-Path $env:USERPROFILE '.gemini\config\mcp_config.json')
}

Write-Host ""
Write-Host "Done! Next steps:"
Write-Host "  1. Initialize a project:  npx -y @jk-craft/agent-memory init --project my-app"
Write-Host "  2. Launch local console:  npx -y @jk-craft/agent-memory ui"
