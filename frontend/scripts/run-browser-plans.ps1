param([switch]$CleanupOnly)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$composeArgs = @('compose', '-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml', '-f', 'compose.plans-browser.yaml')
function Invoke-DockerChecked {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed ($LASTEXITCODE)." }
}
Push-Location $taskRoot
$seeded = $false
try {
    Invoke-DockerChecked @composeArgs up -d --no-build db redis backend
    Invoke-DockerChecked exec karvo-test-backend-1 python manage.py migrate --noinput
    # Cleanup is guarded by DB name and the fixture's unique account prefix.
    Invoke-DockerChecked exec karvo-test-backend-1 python manage.py shell -c "import sys; sys.argv.append('cleanup'); exec(open('tests/browser_plans_fixture.py').read())"
    if (-not $CleanupOnly) {
        Invoke-DockerChecked exec karvo-test-backend-1 python manage.py shell -c "exec(open('tests/browser_plans_fixture.py').read())"
        $seeded = $true
        if (-not $env:PLAYWRIGHT_MODULE) {
            $env:PLAYWRIGHT_MODULE = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'
        }
        if (-not $env:BROWSER_EXECUTABLE) { $env:BROWSER_EXECUTABLE = 'C:/Program Files/Google/Chrome/Application/chrome.exe' }
        if (-not (Test-Path -LiteralPath $env:PLAYWRIGHT_MODULE)) { throw 'Set PLAYWRIGHT_MODULE to the installed Playwright index.mjs path.' }
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            & node scripts/browser-plans.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Browser test failed; see frontend/artifacts/browser-audit/plans-results.json.' }
        } finally { Pop-Location }
    }
} finally {
    try {
        if ($seeded) {
            Invoke-DockerChecked exec karvo-test-backend-1 python manage.py shell -c "import sys; sys.argv.append('cleanup'); exec(open('tests/browser_plans_fixture.py').read())"
        }
    } finally {
        try { Invoke-DockerChecked @composeArgs stop backend redis db }
        finally { Pop-Location }
    }
}
