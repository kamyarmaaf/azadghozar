param([switch]$Browser)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-SeoTestDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Marketplace SEO check failed; see the output above.' }
}
Push-Location $taskRoot
try {
    # Only isolated PostgreSQL/Redis are used. Existing development services are unchanged.
    Invoke-SeoTestDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-SeoTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-SeoTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-SeoTestDocker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q',
        'tests/api/test_marketplace_seo.py', 'tests/api/test_content_seo.py', 'tests/api/test_content_discovery.py')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            # Keep the local frontend on port 3002. APIs are read-only synthetic browser fixtures.
            & node scripts/browser-marketplace-seo.mjs
            if ($LASTEXITCODE -ne 0) { throw 'SEO browser check failed; see frontend/artifacts/browser-audit/marketplace-seo-results.json.' }
        } finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
