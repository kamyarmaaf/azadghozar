param([switch]$Browser)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-PrivacyDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Privacy request checks failed; see output above.' }
}
Push-Location $taskRoot
try {
    Invoke-PrivacyDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-PrivacyDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-PrivacyDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-PrivacyDocker -DockerArguments @('run', '--rm', '-e', 'PYTHONUNBUFFERED=1', 'test', 'pytest', '-v', '--durations=5', 'tests/api/test_privacy_requests.py', 'tests/unit/test_otp_service.py')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try { & node scripts/browser-privacy-requests.mjs; if ($LASTEXITCODE -ne 0) { throw 'Privacy browser checks failed; see frontend/artifacts/browser-audit/privacy-results.json.' } }
        finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
