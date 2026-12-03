param([switch]$Browser, [switch]$Build)
$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')
function Invoke-CatalogTestDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Catalog API check failed; see the output above.' }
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
    Invoke-CatalogTestDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-CatalogTestDocker -DockerArguments @('run', '--rm', 'test', 'python', '-W', 'error::DeprecationWarning', 'manage.py', 'check')
    Invoke-CatalogTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-CatalogTestDocker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q', '-x',
        '-W', 'error::django.utils.deprecation.RemovedInDjango60Warning',
        'tests/unit/test_admin_url_fields.py', 'tests/api/test_admin_catalog.py',
        'tests/security/test_catalog_security.py',
        'tests/api/test_catalog_api.py::test_body_types_are_public_and_staff_can_manage_them',
        'tests/api/test_catalog_api.py::test_brand_filters_match_both_catalog_names',
        'tests/api/test_catalog_api.py::test_brand_list_is_public_paginated_and_hides_inactive',
        'tests/api/test_catalog_api.py::test_brand_detail_uses_slug',
        'tests/api/test_catalog_api.py::test_staff_can_upload_brand_logo_and_banner',
        'tests/api/test_catalog_api.py::test_models_can_be_filtered_by_brand_slug',
        'tests/api/test_catalog_api.py::test_trims_can_be_filtered_by_model_slug',
        'tests/api/test_catalog_api.py::test_catalog_search_matches_persian_name',
        'tests/api/test_catalog_api.py::test_catalog_rejects_unsupported_http_method')
    Push-Location (Join-Path $taskRoot 'frontend')
    try {
        & node --test tests/admin-catalog-api.test.mjs tests/routes.test.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Catalog frontend unit check failed.' }
        if ($Browser) {
            & node scripts/browser-admin-catalog.mjs
            if ($LASTEXITCODE -ne 0) { throw 'Catalog browser check failed; see frontend/artifacts/browser-audit/admin-catalog-results.json.' }
        }
    } finally { Pop-Location }
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
