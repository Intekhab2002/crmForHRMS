[CmdletBinding()]
param(
    # Also build an npm cache so SDC can install dependencies without internet.
    [switch]$OfflineDeps,
    [string]$Repo = 'D:\Projects\crmForHRMS',
    [string]$OutputRoot = 'D:\Projects\crm-for-hrms-releases'
)
# =============================================================================
# CRM for HRMS - Windows build + SDC release packaging
#
#   powershell -ExecutionPolicy Bypass -File deploy\sdc\build-crm-for-hrms-sdc.ps1
#   powershell -ExecutionPolicy Bypass -File deploy\sdc\build-crm-for-hrms-sdc.ps1 -OfflineDeps
#
# Output folder  <OutputRoot>\<releaseId>\
#   crm-for-hrms-<releaseId>.tar.gz          release bundle (server, client, deploy, RELEASE.json)
#   crm-for-hrms-npm-cache-<lock12>.tar.gz   only with -OfflineDeps
#   sdc-setup-once.sh, sdc-deploy.sh, sdc-rollback.sh
#   SHA256SUMS                               LF line endings, verified on SDC
#
# Gates: clean Git tree, backend tests, backend build, DB bundles, isolated
# frontend build, artifact checks, LF line endings. Any failure = no package.
# =============================================================================
$ErrorActionPreference = 'Stop'
$Server = Join-Path $Repo 'server'
$Client = Join-Path $Repo 'client'
$DeploySrc = Join-Path $Repo 'deploy\sdc'
$CacheRoot = Join-Path $env:LOCALAPPDATA 'CRMForHRMS\dependency-hashes'
$ClientBuildRoot = Join-Path $env:LOCALAPPDATA 'CRMForHRMS\windows-client-builds'
New-Item -ItemType Directory -Path $CacheRoot, $ClientBuildRoot -Force | Out-Null

function Invoke-Native {
    param(
        [Parameter(Mandatory)][string]$Command,
        [Parameter(Mandatory)][string[]]$Arguments,
        [Parameter(Mandatory)][string]$WorkingDirectory,
        [Parameter(Mandatory)][string]$FailureMessage
    )
    Push-Location $WorkingDirectory
    try {
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) { throw "$FailureMessage (exit code $LASTEXITCODE). STOP: do not deploy." }
    }
    finally { Pop-Location }
}

function Get-Sha256([string]$Path) { (Get-FileHash $Path -Algorithm SHA256).Hash.ToLowerInvariant() }

function Get-DependencyFingerprint([string]$Directory) {
    $pkg = Join-Path $Directory 'package.json'
    $lock = Join-Path $Directory 'package-lock.json'
    foreach ($f in @($pkg, $lock)) { if (-not (Test-Path $f -PathType Leaf)) { throw "Missing dependency file: $f" } }
    return "$(Get-Sha256 $pkg)-$(Get-Sha256 $lock)"
}

function Ensure-Dependencies([string]$Name, [string]$Directory, [string]$RequiredBinary) {
    $fingerprint = Get-DependencyFingerprint $Directory
    $cacheFile = Join-Path $CacheRoot "$Name.sha256"
    $cached = if (Test-Path $cacheFile) { (Get-Content $cacheFile -Raw).Trim() } else { '' }
    $binaryPath = Join-Path $Directory $RequiredBinary
    if ($cached -ne $fingerprint -or -not (Test-Path $binaryPath -PathType Leaf)) {
        Write-Host "Installing $Name dependencies (lock changed or missing)..."
        Invoke-Native 'npm.cmd' @('ci') $Directory "$Name npm ci failed"
        if (-not (Test-Path $binaryPath -PathType Leaf)) { throw "Required binary missing after npm ci: $binaryPath" }
        Set-Content -Path $cacheFile -Value $fingerprint -NoNewline -Encoding ascii
    }
    else { Write-Host "$Name dependencies unchanged; skipping npm ci." }
}

function Assert-LfOnly([string[]]$Paths) {
    foreach ($p in $Paths) {
        $bytes = [IO.File]::ReadAllBytes($p)
        if ($bytes -contains 13) { throw "CRLF line endings in $p. Linux scripts/SQL must be LF (see .gitattributes)." }
    }
}

function Write-LfFile([string]$Path, [string[]]$Lines) {
    [IO.File]::WriteAllText($Path, (($Lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
}

# ----------------------------------------------------------------- 1. source
Write-Host '=== 1. Source control gate ==='
Set-Location $Repo
$status = (& git status --porcelain)
if ($LASTEXITCODE -ne 0) { throw 'Unable to read Git status.' }
if ($status) { Write-Host $status; throw 'Commit or stash changes before a production build.' }
$commit = (& git rev-parse HEAD).Trim()
$short = (& git rev-parse --short=7 HEAD).Trim()
$branch = (& git rev-parse --abbrev-ref HEAD).Trim()
$releaseId = "$([DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss'))-$short"
Write-Host "Commit $commit on $branch -> release $releaseId"

# ----------------------------------------------------------------- 2. backend
Write-Host '=== 2. Backend: dependencies, tests, build ==='
Ensure-Dependencies 'server' $Server 'node_modules\.bin\esbuild.cmd'
Invoke-Native 'npm.cmd' @('test') $Server 'Backend tests failed'
Invoke-Native 'npm.cmd' @('run', 'build') $Server 'Backend build failed'
Invoke-Native 'npm.cmd' @('run', 'build:database') $Server 'Database bundle build failed'
$requiredServer = @(
    'dist\app.cjs', 'dist\data\Helvetica.afm', 'dist\workers\slaWorker.cjs',
    'dist\workers\slaReconciliation.cjs', 'dist\workers\slaBackfill.cjs',
    'dist-database\migrate.mjs', 'dist-database\seed-rbac.mjs', 'package.json', 'package-lock.json'
)
foreach ($r in $requiredServer) {
    $p = Join-Path $Server $r
    if (-not (Test-Path $p -PathType Leaf) -or (Get-Item $p).Length -eq 0) { throw "Backend artifact missing/empty: $p" }
}

# ----------------------------------------------------------------- 3. frontend
Write-Host '=== 3. Frontend: isolated production build ==='
# Build in a copy so npm ci never fights editors/dev servers over client\node_modules.
$buildClient = Join-Path $ClientBuildRoot (Get-DependencyFingerprint $Client)
if (Test-Path $buildClient) { Remove-Item $buildClient -Recurse -Force }
New-Item -ItemType Directory -Path $buildClient -Force | Out-Null
& robocopy.exe $Client $buildClient /E /XD node_modules dist .git /NFL /NDL /NJH /NJS /NP
if ($LASTEXITCODE -ge 8) { throw "robocopy failed (exit $LASTEXITCODE)" }
Invoke-Native 'npm.cmd' @('ci') $buildClient 'Isolated client npm ci failed'
Invoke-Native 'npm.cmd' @('run', 'build') $buildClient 'Frontend build failed'
$clientDist = Join-Path $buildClient 'dist'
if (-not (Test-Path (Join-Path $clientDist 'index.html') -PathType Leaf)) { throw 'client dist/index.html missing' }
if (-not (Test-Path (Join-Path $clientDist 'assets') -PathType Container)) { throw 'client dist/assets missing' }

# ----------------------------------------------------------------- 4. line endings
Write-Host '=== 4. Line-ending and migration-bytes gate ==='
# Linux scripts and units must be LF.
$lfFiles = @(Get-ChildItem $DeploySrc -Recurse -Include '*.sh', '*.service' | ForEach-Object FullName)
Assert-LfOnly $lfFiles
Write-Host "OK: $($lfFiles.Count) scripts/units are LF-only"
# Migrations are checksummed in schema_migrations: ship exactly the committed bytes
# (CRLF or LF as committed). .gitattributes marks them -text so Git never converts.
$attr = (& git check-attr text -- 'server/migration/001_create_schema_migrations.sql') -join ''
if ($attr -notmatch 'text: unset') { throw "server/migration/*.sql must be '-text' in .gitattributes (got: $attr)" }
foreach ($m in Get-ChildItem (Join-Path $Server 'migration') -Filter '*.sql') {
    $rel = "server/migration/$($m.Name)"
    $committed = (& git rev-parse "HEAD:$rel" 2>$null)
    if ($LASTEXITCODE -ne 0) { throw "Migration not committed: $rel" }
    $onDisk = (& git hash-object -- $rel)
    if ($committed.Trim() -ne $onDisk.Trim()) { throw "Migration bytes differ from commit (line endings?): $rel" }
}
Write-Host 'OK: migration files are byte-identical to the commit'

# ----------------------------------------------------------------- 5. stage
Write-Host '=== 5. Stage release tree ==='
$outDir = Join-Path $OutputRoot $releaseId
$stageRoot = Join-Path $outDir '_stage'
$top = "crm-for-hrms-$releaseId"
$stage = Join-Path $stageRoot $top
New-Item -ItemType Directory -Path "$stage\server", "$stage\client", "$stage\deploy\systemd" -Force | Out-Null
Copy-Item (Join-Path $Server 'package.json'), (Join-Path $Server 'package-lock.json') "$stage\server\"
foreach ($d in @('dist', 'dist-database', 'migration')) { Copy-Item (Join-Path $Server $d) "$stage\server\$d" -Recurse }
Copy-Item (Join-Path $clientDist '*') "$stage\client\" -Recurse
Copy-Item (Join-Path $DeploySrc '*.sh') "$stage\deploy\"
Copy-Item (Join-Path $DeploySrc 'systemd\*.service') "$stage\deploy\systemd\"

# Never ship secrets or local state.
$forbidden = Get-ChildItem $stage -Recurse -Force | Where-Object {
    $_.Name -match '^\.env' -or $_.Name -in @('node_modules', '.git', 'src', 'logs', 'uploads', 'storage')
}
if ($forbidden) { throw "Forbidden content in release: $($forbidden.FullName -join ', ')" }

$lockSha = Get-Sha256 (Join-Path $Server 'package-lock.json')
$migrations = Get-ChildItem (Join-Path $Server 'migration') -Filter '*.sql' | Sort-Object Name | ForEach-Object {
    [ordered]@{ file = $_.Name; sha256 = (Get-Sha256 $_.FullName) }
}
$manifest = [ordered]@{
    releaseId   = $releaseId
    commit      = $commit
    branch      = $branch
    builtAtUtc  = [DateTime]::UtcNow.ToString('o')
    buildNode   = (& node --version).Trim()
    testsPassed = $true
    lockSha256  = $lockSha
    migrations  = $migrations
}
Write-LfFile "$stage\RELEASE.json" @(($manifest | ConvertTo-Json -Depth 5))

# ----------------------------------------------------------------- 6. archives
Write-Host '=== 6. Create archives ==='
$bundleName = "$top.tar.gz"
& tar.exe -czf (Join-Path $outDir $bundleName) -C $stageRoot $top
if ($LASTEXITCODE -ne 0) { throw 'tar failed for release bundle' }
& tar.exe -tzf (Join-Path $outDir $bundleName) | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Release bundle is not readable' }
Remove-Item $stageRoot -Recurse -Force
$artifacts = @($bundleName)

if ($OfflineDeps) {
    Write-Host '=== 6b. Offline npm cache (production dependencies) ==='
    $cacheWork = Join-Path $outDir '_npmcache'
    $cacheDir = Join-Path $cacheWork 'npm-cache'
    $resolveDir = Join-Path $cacheWork 'resolve'
    New-Item -ItemType Directory -Path $cacheDir, $resolveDir -Force | Out-Null
    Copy-Item (Join-Path $Server 'package.json'), (Join-Path $Server 'package-lock.json') $resolveDir
    # Populates the cache with exactly the tarballs package-lock.json requires.
    Invoke-Native 'npm.cmd' @('ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--cache', $cacheDir) $resolveDir 'npm cache population failed'
    # Prove the cache is self-sufficient before shipping it.
    Remove-Item (Join-Path $resolveDir 'node_modules') -Recurse -Force
    Invoke-Native 'npm.cmd' @('ci', '--omit=dev', '--ignore-scripts', '--offline', '--no-audit', '--no-fund', '--cache', $cacheDir) $resolveDir 'Offline install test from cache failed'
    Write-LfFile (Join-Path $cacheDir 'LOCK_SHA256') @($lockSha)
    $cacheName = "crm-for-hrms-npm-cache-$($lockSha.Substring(0,12)).tar.gz"
    & tar.exe -czf (Join-Path $outDir $cacheName) -C $cacheWork 'npm-cache'
    if ($LASTEXITCODE -ne 0) { throw 'tar failed for npm cache' }
    Remove-Item $cacheWork -Recurse -Force
    $artifacts += $cacheName
}

foreach ($s in @('sdc-setup-once.sh', 'sdc-deploy.sh', 'sdc-rollback.sh')) {
    Copy-Item (Join-Path $DeploySrc $s) $outDir
    $artifacts += $s
}
$sums = $artifacts | ForEach-Object { "$(Get-Sha256 (Join-Path $outDir $_))  $_" }
Write-LfFile (Join-Path $outDir 'SHA256SUMS') $sums

# ----------------------------------------------------------------- 7. summary
Write-Host ''
Write-Host 'RELEASE PACKAGE READY' -ForegroundColor Green
Write-Host "Release : $releaseId"
Write-Host "Commit  : $commit ($branch)"
Write-Host "Folder  : $outDir"
Get-ChildItem $outDir | Format-Table Name, Length -AutoSize | Out-String | Write-Host
Write-Host 'Upload EVERY file in that folder to hrmsweb@192.168.82.54:/tmp/crm-hrms/ (WinSCP, binary mode), then on SDC:'
Write-Host '  cd /tmp/crm-hrms && sha256sum -c SHA256SUMS'
if ($OfflineDeps) {
    Write-Host "  bash sdc-deploy.sh --bundle $bundleName --deps offline --npm-cache $cacheName [--migrate] [--seed-rbac]"
}
else {
    Write-Host "  bash sdc-deploy.sh --bundle $bundleName [--migrate] [--seed-rbac]"
}
