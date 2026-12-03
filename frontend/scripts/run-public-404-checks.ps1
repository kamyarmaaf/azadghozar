param([switch]$Browser)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-Public404Docker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Public HTTP 404 check failed; see the output above.' }
}
Push-Location $taskRoot
try {
    Invoke-Public404Docker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-Public404Docker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-Public404Docker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-Public404Docker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q', 'tests/api/test_public_availability.py', 'tests/api/test_marketplace_seo.py', 'tests/api/test_content_seo.py', 'tests/api/test_content_discovery.py')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            # Keep the development frontend/backend running on 3002/8000.
            & node scripts/browser-public-404.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Real HTTP 404 browser check failed.' }
            & node scripts/browser-marketplace-seo.mjs
            if ($LASTEXITCODE -ne 0) { throw 'SEO navigation regression check failed.' }
        } finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
