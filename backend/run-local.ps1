# Starts the Spring Boot API locally on Windows PowerShell.
# Spring does not read .env files by itself, so this script copies the values from ..\.env
# into this PowerShell session first, then runs the app.
# Usage (from the backend folder):  .\run-local.ps1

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

mvn spring-boot:run
