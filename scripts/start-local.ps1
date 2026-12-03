$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$composeArgs = @('compose', '-p', 'karvo', '-f', (Join-Path $projectRoot 'compose.yaml'), '-f', (Join-Path $projectRoot 'compose.dev.yaml'))
$services = @('db', 'redis', 'backend', 'celery_worker', 'listing_alert_worker', 'celery_beat', 'auction_finalizer')

& docker info --format '{{.ServerVersion}}'
if ($LASTEXITCODE -ne 0) {
    throw 'Open Docker Desktop and wait for its engine to be ready, then run this script again.'
}

# Explicit services avoid starting unrelated projects, test containers or monitors.
# Existing images and persistent database volumes are reused.
& docker @composeArgs up -d --no-build @services
if ($LASTEXITCODE -ne 0) { throw 'Starting local services failed. Existing data volumes were not removed.' }

$ready = $false
$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline) {
    try {
        $response = Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/ready/' -UseBasicParsing -TimeoutSec 5
        if ($response.StatusCode -eq 200) { $ready = $true; break }
    } catch { }
    Start-Sleep -Seconds 2
}

& docker @composeArgs ps @services
if (-not $ready) { throw 'Services started, but the backend did not become ready within 90 seconds.' }

$workerProbe = @'
from config.celery import app
queues = app.control.inspect(timeout=3).active_queues() or {}
names = {q['name'] for worker in queues.values() for q in worker}
ready = {'celery', 'listing_alerts'}.issubset(names)
print('Both worker queues are ready.' if ready else 'Waiting for both worker queues...')
raise SystemExit(0 if ready else 1)
'@
$workersReady = $false
$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline) {
    & docker @composeArgs exec -T backend python -c $workerProbe
    if ($LASTEXITCODE -eq 0) { $workersReady = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $workersReady) { throw 'The backend is ready, but both worker queues did not become ready within 90 seconds. Check worker logs.' }
Write-Host 'Local services are running. Open http://127.0.0.1:8000/ or your frontend on port 3002.'
