param([switch]$Browser)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-PhoneTestDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Phone-change check failed; see the output above.' }
}
Push-Location $taskRoot
try {
    Invoke-PhoneTestDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-PhoneTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-PhoneTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-PhoneTestDocker -DockerArguments @('run', '--rm', '-e', 'PYTHONUNBUFFERED=1', 'test', 'pytest', '-v', '--durations=10',
        'tests/api/test_phone_change.py', 'tests/unit/test_otp_service.py', 'tests/api/test_auth_api.py', 'tests/api/test_auth_session_recovery.py')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            & node scripts/browser-phone-change.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Phone-change browser check failed; see frontend/artifacts/browser-audit/phone-change-results.json.' }
        } finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
