param([switch]$Browser)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-ContentTestDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Content API check failed; see the output above.' }
}
Push-Location $taskRoot
try {
    # Uses only the isolated PostgreSQL and Redis test project; no real content is written.
    Invoke-ContentTestDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-ContentTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-ContentTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-ContentTestDocker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q',
        'tests/api/test_article_images.py',
        'tests/api/test_content_publication.py',
        'tests/api/test_admin_content_filters.py',
        'tests/api/test_content_seo.py',
        'tests/api/test_content_discovery.py',
        'tests/api/test_content_api.py',
        'tests/api/test_operations_api.py::test_cms_create_publish_update',
        'tests/api/test_operations_api.py::test_homepage_slides_support_video_and_image_and_publish_in_order')
    if ($Browser) {
        Push-Location (Join-Path $taskRoot 'frontend')
        try {
            & node --test tests/article-editor.test.mjs tests/content-editor.test.mjs tests/admin-content-api.test.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Article editor frontend unit checks failed.' }
            # The existing local frontend must be listening on port 3002.
            # The browser intercepts all APIs with synthetic data, never using your login or content.
            & node scripts/browser-admin-content-filters.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Content browser check failed; see frontend/artifacts/browser-audit/admin-content-filters-results.json.' }
        } finally { Pop-Location }
    }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
