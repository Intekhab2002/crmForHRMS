[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Repo = 'D:\Projects\crmForHRMS'
$Server = Join-Path $Repo 'server'
$Client = Join-Path $Repo 'client'
$CacheRoot = Join-Path $env:LOCALAPPDATA 'CRMForHRMS\dependency-hashes'
New-Item -ItemType Directory -Path $CacheRoot -Force | Out-Null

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
        if ($LASTEXITCODE -ne 0) {
            throw "$FailureMessage (exit code $LASTEXITCODE). STOP: do not deploy."
        }
    }
    finally {
        Pop-Location
    }
}

function Get-DependencyFingerprint {
    param([Parameter(Mandatory)][string]$Directory)
    $packageFile = Join-Path $Directory 'package.json'
    $lockFile = Join-Path $Directory 'package-lock.json'
    foreach ($file in @($packageFile, $lockFile)) {
        if (-not (Test-Path $file -PathType Leaf)) { throw "Missing dependency file: $file" }
    }
    $packageHash = (Get-FileHash $packageFile -Algorithm SHA256).Hash
    $lockHash = (Get-FileHash $lockFile -Algorithm SHA256).Hash
    return "$packageHash-$lockHash"
}

function Ensure-Dependencies {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$Directory,
        [Parameter(Mandatory)][string]$RequiredBinary
    )
    $fingerprint = Get-DependencyFingerprint $Directory
    $cacheFile = Join-Path $CacheRoot "$Name.sha256"
    $cached = if (Test-Path $cacheFile) { (Get-Content $cacheFile -Raw).Trim() } else { '' }
    $binaryPath = Join-Path $Directory $RequiredBinary

    if ($cached -ne $fingerprint -or -not (Test-Path $binaryPath -PathType Leaf)) {
        Write-Host "Installing $Name dependencies because the lock fingerprint changed or dependencies are missing..."
        Invoke-Native -Command 'npm.cmd' -Arguments @('ci') -WorkingDirectory $Directory -FailureMessage "$Name npm ci failed"
        if (-not (Test-Path $binaryPath -PathType Leaf)) {
            throw "Dependency installation completed but required binary is missing: $binaryPath. STOP: do not deploy."
        }
        Set-Content -Path $cacheFile -Value $fingerprint -NoNewline -Encoding ascii
    }
    else {
        Write-Host "$Name dependencies unchanged; skipping npm ci (no node_modules cleanup)."
    }
}

Set-Location $Repo
if (-not (Test-Path (Join-Path $Repo '.git'))) { throw "Git repository not found: $Repo" }
$gitStatus = (& git status --porcelain)
if ($LASTEXITCODE -ne 0) { throw 'Unable to read Git status.' }
if ($gitStatus) {
    Write-Host $gitStatus
    throw 'Commit or stash source changes before production build. Build marker will not be generated.'
}
$commit = (& git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or -not $commit) { throw 'Unable to read Git HEAD.' }

$markerPath = Join-Path $Client 'dist\deployment-build.json'
if (Test-Path $markerPath) { Remove-Item $markerPath -Force }

Write-Host '=== Backend: dependency check (install only if manifest changed) ==='
Ensure-Dependencies -Name 'server' -Directory $Server -RequiredBinary 'node_modules\.bin\esbuild.cmd'

Write-Host '=== Backend: tests ==='
Invoke-Native -Command 'npm.cmd' -Arguments @('test') -WorkingDirectory $Server -FailureMessage 'Backend tests failed'

Write-Host '=== Backend: application build ==='
Invoke-Native -Command 'npm.cmd' -Arguments @('run', 'build') -WorkingDirectory $Server -FailureMessage 'Backend build failed'

Write-Host '=== Backend: migration/seeder bundles ==='
Invoke-Native -Command 'npm.cmd' -Arguments @('run', 'build:database') -WorkingDirectory $Server -FailureMessage 'Database bundle build failed'

$requiredServerFiles = @(
    'dist\app.cjs',
    'dist\data\Helvetica.afm',
    'dist\workers\slaWorker.cjs',
    'dist\workers\slaReconciliation.cjs',
    'dist\workers\slaBackfill.cjs',
    'dist-database\migrate.mjs',
    'dist-database\seed-rbac.mjs'
)
foreach ($relative in $requiredServerFiles) {
    $path = Join-Path $Server $relative
    if (-not (Test-Path $path -PathType Leaf)) { throw "Backend build artifact missing: $path. STOP: do not deploy." }
}

Write-Host '=== Frontend: dependency check (install only if manifest changed) ==='
Ensure-Dependencies -Name 'client' -Directory $Client -RequiredBinary 'node_modules\.bin\vite.cmd'

Write-Host '=== Frontend: production build ==='
Invoke-Native -Command 'npm.cmd' -Arguments @('run', 'build') -WorkingDirectory $Client -FailureMessage 'Frontend build failed'

if (-not (Test-Path (Join-Path $Client 'dist\index.html') -PathType Leaf)) {
    throw 'Frontend dist/index.html missing after successful build. STOP: do not deploy.'
}
if (-not (Test-Path (Join-Path $Client 'dist\assets') -PathType Container)) {
    throw 'Frontend dist/assets missing after successful build. STOP: do not deploy.'
}

# Create the deployment marker ONLY after every test and build has passed.
$marker = [ordered]@{
    commit = $commit
    builtAtUtc = [DateTime]::UtcNow.ToString('o')
    backendBuild = 'passed'
    backendTests = 'passed'
    frontendBuild = 'passed'
} | ConvertTo-Json -Depth 3
Set-Content -Path $markerPath -Value $marker -Encoding utf8

Write-Host ''
Write-Host 'BUILD VERIFIED. All tests and build steps passed.' -ForegroundColor Green
Write-Host "Commit: $commit"
Write-Host "Marker: $markerPath"
Write-Host 'Next: run the WSL deployment script. If any command above failed, do NOT deploy.'
