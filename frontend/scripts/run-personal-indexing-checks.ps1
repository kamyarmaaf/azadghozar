param([switch]$Browser)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-IndexingDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Personal indexing check failed; see the output above.' }
}
Push-Location $taskRoot
try {
    Invoke-IndexingDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-IndexingDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-IndexingDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-IndexingDocker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q', 'tests/api/test_personal_indexing.py', 'tests/api/test_marketplace_seo.py', 'tests/api/test_content_discovery.py', 'tests/api/test_content_seo.py')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            # Keep the development frontend and backend running on ports 3002 and 8000.
            foreach ($script in @('browser-personal-indexing.mjs', 'browser-marketplace-seo.mjs', 'browser-public-404.mjs')) {
                & node (Join-Path 'scripts' $script)
                if ($LASTEXITCODE -ne 0) { throw "Browser indexing regression failed: $script" }
            }
        } finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
