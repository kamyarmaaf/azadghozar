param([switch]$Browser, [switch]$Build)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-AccessTestDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'User access API check failed; see the output above.' }
}
Push-Location $taskRoot
try {
    if ($Build) {
        Push-Location (Join-Path $taskRoot 'frontend')
        $previousDist = $env:NEXT_DIST_DIR
        try {
            $env:NEXT_DIST_DIR = '.next-privacy-export'
            & node scripts/build-django.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
        } finally { $env:NEXT_DIST_DIR = $previousDist; Pop-Location }
    }
    Invoke-AccessTestDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-AccessTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-AccessTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-AccessTestDocker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q', '-x',
        'tests/api/test_admin_user_access.py', 'tests/api/test_admin_users_api.py', 'tests/api/test_session_revocation.py',
        'tests/api/test_account_features_api.py::test_staff_can_approve_role_change',
        'tests/api/test_account_features_api.py::test_role_rejection_needs_reason_and_notifies_once',
        'tests/api/test_account_features_api.py::test_role_approval_revalidates_current_access',
        'tests/api/test_account_features_api.py::test_role_approval_notifies_and_does_not_grant_staff')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            & node scripts/browser-admin-user-access.mjs
            if ($LASTEXITCODE -ne 0) { throw 'User access browser check failed; see frontend/artifacts/browser-audit/admin-user-access-results.json.' }
        } finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
