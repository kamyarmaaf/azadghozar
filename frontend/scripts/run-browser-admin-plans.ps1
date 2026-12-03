param([switch]$CleanupOnly, [switch]$Build)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$composeArgs = @('compose', '-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml', '-f', 'compose.plans-browser.yaml')
function Invoke-DockerChecked {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker command failed ($LASTEXITCODE)." }
}
Push-Location $taskRoot
$seeded = $false
$started = $false
try {
    if ($Build -and -not $CleanupOnly) {
        Push-Location (Join-Path $taskRoot 'frontend')
        $oldBuildDirectory = $env:NEXT_DIST_DIR
        try {
            $env:NEXT_DIST_DIR = '.next-smart-audit'
            & npm run build
            if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
        } finally {
            $env:NEXT_DIST_DIR = $oldBuildDirectory
            $taskConfigPath = Join-Path $PWD 'tsconfig.json'
            $taskConfigText = [IO.File]::ReadAllText($taskConfigPath) -replace ',\r?\n\s*"\.next-smart-audit/(?:dev/)?types/\*\*/\*\.ts"', ''
            [IO.File]::WriteAllText($taskConfigPath, $taskConfigText)
            $taskNextEnv = Join-Path $PWD 'next-env.d.ts'
            [IO.File]::WriteAllText($taskNextEnv, [IO.File]::ReadAllText($taskNextEnv).Replace('./.next-smart-audit/types/', './.next/dev/types/'))
            Pop-Location
        }
    }
    Invoke-DockerChecked @composeArgs up -d --no-build db redis backend
    $started = $true
    Invoke-DockerChecked exec karvo-test-backend-1 python manage.py migrate --noinput
    # Cleanup is guarded by DB name and the fixture's unique account prefix.
    Invoke-DockerChecked exec karvo-test-backend-1 python manage.py shell -c "import sys; sys.argv.append('cleanup'); exec(open('tests/browser_admin_plans_fixture.py').read())"
    if (-not $CleanupOnly) {
        Invoke-DockerChecked exec karvo-test-backend-1 python manage.py shell -c "exec(open('tests/browser_admin_plans_fixture.py').read())"
        $seeded = $true
        Invoke-DockerChecked exec karvo-test-backend-1 pytest tests/api/test_admin_plans.py tests/api/test_seller_subscription.py tests/api/test_free_listing_plan.py -q --tb=short
        if (-not $env:PLAYWRIGHT_MODULE) {
            $env:PLAYWRIGHT_MODULE = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs'
        }
        if (-not $env:BROWSER_EXECUTABLE) { $env:BROWSER_EXECUTABLE = 'C:/Program Files/Google/Chrome/Application/chrome.exe' }
        if (-not (Test-Path -LiteralPath $env:PLAYWRIGHT_MODULE)) { throw 'Set PLAYWRIGHT_MODULE to the installed Playwright index.mjs path.' }
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            & node scripts/browser-admin-plans.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Browser test failed; see frontend/artifacts/browser-audit/admin-plans-results.json.' }
            & node scripts/browser-seller-subscription.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Seller subscription browser test failed; see frontend/artifacts/browser-audit/seller-subscription-results.json.' }
        } finally { Pop-Location }
    }
} finally {
    try {
        if ($seeded) {
            Invoke-DockerChecked exec karvo-test-backend-1 python manage.py shell -c "import sys; sys.argv.append('cleanup'); exec(open('tests/browser_admin_plans_fixture.py').read())"
        }
    } finally {
        try { if ($started) { Invoke-DockerChecked @composeArgs stop backend redis db } }
        finally { Pop-Location }
    }
}
