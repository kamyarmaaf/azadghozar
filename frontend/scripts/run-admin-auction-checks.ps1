$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$testCompose = @('-p', 'karvo-test', '-f', 'compose.yaml', '-f', 'compose.test.yaml')

function Invoke-AuctionTestDocker {
    param([string[]]$DockerArguments)
    & docker compose @testCompose @DockerArguments
    if ($LASTEXITCODE -ne 0) { throw 'Auction check failed; see the command output above.' }
}

Push-Location $taskRoot
try {
    # Only the isolated PostgreSQL/Redis test project is started or stopped.
    Invoke-AuctionTestDocker -DockerArguments @('up', '-d', 'db', 'redis')
    Invoke-AuctionTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'check')
    Invoke-AuctionTestDocker -DockerArguments @('run', '--rm', 'test', 'python', 'manage.py', 'makemigrations', '--check', '--dry-run')
    Invoke-AuctionTestDocker -DockerArguments @('run', '--rm', 'test', 'pytest', '-q',
        'tests/api/test_admin_auction_creation.py',
        'tests/api/test_auction_bidding.py',
        'tests/api/test_wallet.py',
        'tests/api/test_auction_eligibility.py',
        'tests/api/test_auction_listing_lock.py',
        'tests/api/test_business_auctions.py')
} finally {
    & docker compose @testCompose stop db redis
    Pop-Location
}
