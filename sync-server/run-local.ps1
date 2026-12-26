# Starts the sync server locally on Windows PowerShell.
# Node does not read .env files by itself, so this script copies the values from ..\.env
# into this PowerShell session first, then starts the server.
# Usage (from the sync-server folder):  .\run-local.ps1

$envFile = Join-Path $PSScriptRoot "..\.env"
if (-not (Test-Path $envFile)) {
    Write-Error ".env not found at $envFile. Copy .env.example to .env and fill it in."
    exit 1
}

Get-Content $envFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -ne "" -and -not $line.StartsWith("#")) {
        $i = $line.IndexOf("=")
        if ($i -gt 0) {
            $name = $line.Substring(0, $i).Trim()
            $value = $line.Substring($i + 1).Trim()
            [Environment]::SetEnvironmentVariable($name, $value, "Process")
        }
    }
}

# The sync server listens on its own port so it does not clash with the API (8080).
$env:PORT = "1234"

if (-not (Test-Path (Join-Path $PSScriptRoot "node_modules"))) {
    npm install
}
npm run dev
