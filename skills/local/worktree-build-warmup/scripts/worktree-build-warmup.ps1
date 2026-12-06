# worktree-build-warmup engine v1
#
# Windows counterpart of worktree-build-warmup.sh, with the same config,
# output, and exit status. See that script's header for the contract.
#
# Usage: run from the root of a new linked worktree, with no arguments:
#   pwsh -File scripts/worktree-build-warmup.ps1
#
# Opt out: $env:WORKTREE_BUILD_WARMUP = 'off' (also 0 or false).

$ErrorActionPreference = 'Stop'
$prefix = 'worktree-build-warmup'

function Stop-Invalid([string]$Message) {
    [Console]::Error.WriteLine("${prefix}: error: $Message")
    exit 2
}

if (@('off', '0', 'false') -contains $env:WORKTREE_BUILD_WARMUP) {
    Write-Output "${prefix}: skipped (WORKTREE_BUILD_WARMUP=$($env:WORKTREE_BUILD_WARMUP))"
    exit 0
}

function Get-Platform {
    $os = 'windows'
    if ($PSVersionTable.PSVersion.Major -ge 6) {
        if ($IsMacOS) { $os = 'darwin' } elseif ($IsLinux) { $os = 'linux' }
    }
    $arch = "$([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture)".ToLowerInvariant()
    switch ($arch) {
        'x64' { $arch = 'x86_64' }
        'x86' { $arch = 'i386' }
    }
    return "$os-$arch"
}

$config = Join-Path $PSScriptRoot 'worktree-build-warmup.conf'
if (-not (Test-Path -LiteralPath $config -PathType Leaf)) { Stop-Invalid "config not found: $config" }

$root = git rev-parse --show-toplevel 2>$null
if ($LASTEXITCODE -ne 0 -or -not $root) { Stop-Invalid 'not inside a git worktree' }
Push-Location -LiteralPath $root
try {
    $gitDir = (Resolve-Path -LiteralPath (git rev-parse --git-dir)).ProviderPath
    $commonDir = (Resolve-Path -LiteralPath (git rev-parse --git-common-dir)).ProviderPath
} finally {
    Pop-Location
}
if ($gitDir -eq $commonDir) { Stop-Invalid "not a linked worktree: $root" }
$main = (git worktree list --porcelain | Select-Object -First 1) -replace '^worktree ', ''
if (-not $main -or -not (Test-Path -LiteralPath $main -PathType Container)) { Stop-Invalid 'main worktree not found' }

# Parse and validate every line before acting.
$pathPattern = '^[A-Za-z0-9._@+-][A-Za-z0-9._@+/-]*$'
$entries = @()
$lineNo = 0
foreach ($raw in [System.IO.File]::ReadAllLines($config)) {
    $lineNo++
    $line = ($raw -split '#', 2)[0]
    $fields = @($line -split '\s+' | Where-Object { $_ -ne '' })
    if ($fields.Count -eq 0) { continue }
    $kind = $fields[0]
    if ($fields.Count -lt 2) { Stop-Invalid "line ${lineNo}: missing name" }
    $name = $fields[1]
    switch ($kind) {
        'copy-dir' {
            if ($name -cnotmatch $pathPattern) { Stop-Invalid "line ${lineNo}: invalid path: $name" }
            if ("/$name/" -like '*/../*' -or "/$name/" -like '*/./*' -or $name -eq '.') { Stop-Invalid "line ${lineNo}: path must stay inside the worktree: $name" }
            if ($name -eq '.git' -or $name -like '.git/*') { Stop-Invalid "line ${lineNo}: path must not be inside .git" }
        }
        'copy-volume' {
            if ($name -cnotmatch '^[A-Za-z0-9][A-Za-z0-9_.-]*$') { Stop-Invalid "line ${lineNo}: invalid volume key: $name" }
        }
        'shared-cache' {
            if ($name -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._+-]*$') { Stop-Invalid "line ${lineNo}: invalid command: $name" }
        }
        default { Stop-Invalid "line ${lineNo}: unknown kind: $kind" }
    }
    $options = @{}
    foreach ($field in ($fields | Select-Object -Skip 2)) {
        $key, $value = $field -split '=', 2
        switch ($key) {
            'measured-on' {
                if ($value -cnotmatch '^[a-z0-9_]+-[a-z0-9_]+(,[a-z0-9_]+-[a-z0-9_]+)*$') { Stop-Invalid "line ${lineNo}: invalid $field" }
            }
            'lock' {
                if ($kind -ne 'copy-dir') { Stop-Invalid "line ${lineNo}: lock= applies only to copy-dir" }
                if ($value -cnotmatch $pathPattern -or "/$value/" -like '*/../*') { Stop-Invalid "line ${lineNo}: invalid $field" }
            }
            'image' {
                if ($kind -ne 'copy-volume') { Stop-Invalid "line ${lineNo}: image= applies only to copy-volume" }
                if ($value -cnotmatch '^[A-Za-z0-9][A-Za-z0-9._/:@-]*$') { Stop-Invalid "line ${lineNo}: invalid $field" }
            }
            default { Stop-Invalid "line ${lineNo}: unknown option: $field" }
        }
        $options[$key] = $value
    }
    if ($kind -eq 'copy-volume' -and -not $options.ContainsKey('image')) { Stop-Invalid "line ${lineNo}: copy-volume needs image=" }
    $entries += [pscustomobject]@{ Kind = $kind; Name = $name; Options = $options }
}

$hostPlatform = Get-Platform
$counts = [ordered]@{ copied = 0; shared = 0; skipped = 0; failed = 0 }

function Get-Measured($Options) {
    if (-not $Options.ContainsKey('measured-on')) { return 'unmeasured' }
    if (($Options['measured-on'] -split ',') -contains $hostPlatform) { return "measured on $hostPlatform" }
    return "unmeasured on $hostPlatform"
}

function Write-Entry($Entry, [string]$Status, [string]$Detail) {
    Write-Output "${prefix}: $($Entry.Kind) $($Entry.Name): $Status ($Detail)"
    $counts[$Status]++
}

function Test-LockHeld([string]$File) {
    if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { return $false }
    try {
        $stream = [System.IO.File]::Open($File, 'Open', 'Read', 'None')
        $stream.Dispose()
        return $false
    } catch {
        return $true
    }
}

function Copy-Tree([string]$Source, [string]$Target) {
    if (Get-Command robocopy -ErrorAction SilentlyContinue) {
        # robocopy keeps file and directory timestamps; exit codes below 8 mean success.
        robocopy $Source $Target /E /SL /COPY:DAT /DCOPY:T /R:0 /W:0 /NFL /NDL /NJH /NJS /NP | Out-Null
        if ($LASTEXITCODE -ge 8) { throw "robocopy exit $LASTEXITCODE" }
        return 'robocopy'
    }
    Copy-Item -LiteralPath $Source -Destination $Target -Recurse -ErrorAction Stop
    return 'full copy'
}

function Invoke-CopyDir($Entry) {
    $source = Join-Path $main $Entry.Name
    $target = Join-Path $root $Entry.Name
    if (Test-Path -LiteralPath $target) { Write-Entry $Entry 'skipped' 'target exists'; return }
    $sourceItem = Get-Item -LiteralPath $source -Force -ErrorAction SilentlyContinue
    if (-not $sourceItem -or -not $sourceItem.PSIsContainer -or $sourceItem.LinkType) {
        Write-Entry $Entry 'skipped' "no source directory in $main"; return
    }
    if (Test-Path -LiteralPath (Join-Path $source 'CMakeCache.txt')) {
        # CMake records absolute source and build paths, so a copy fails to configure.
        Write-Entry $Entry 'skipped' 'CMake build directory; use a shared compiler cache'; return
    }
    if ($Entry.Options.ContainsKey('lock') -and (Test-LockHeld (Join-Path $source $Entry.Options['lock']))) {
        Write-Entry $Entry 'skipped' "source build in progress: $($Entry.Options['lock']) is open"; return
    }
    $parent = Split-Path -Parent $target
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    $tmp = Join-Path $parent ".$(Split-Path -Leaf $target).warmup.$PID"
    try {
        $method = Copy-Tree $source $tmp
    } catch {
        Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
        Write-Entry $Entry 'failed' 'copy error'; return
    }
    if (Test-Path -LiteralPath $target) {
        Remove-Item -LiteralPath $tmp -Recurse -Force
        Write-Entry $Entry 'skipped' 'target appeared during copy'; return
    }
    Move-Item -LiteralPath $tmp -Destination $target -ErrorAction Stop
    Write-Entry $Entry 'copied' "$method, $(Get-Measured $Entry.Options)"
}

function Get-ComposeProject([string]$Directory) {
    Push-Location -LiteralPath $Directory
    try {
        $line = docker compose config 2>$null | Where-Object { $_ -like 'name: *' } | Select-Object -First 1
    } finally {
        Pop-Location
    }
    if (-not $line) { return '' }
    return ($line -replace '^name: ', '').Trim('"', "'")
}

function Invoke-CopyVolume($Entry) {
    $key = $Entry.Name
    $image = $Entry.Options['image']
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Entry $Entry 'skipped' 'docker not found'; return }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'skipped' 'docker daemon not reachable'; return }
    docker image inspect $image *> $null
    if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'skipped' "image $image not present locally"; return }
    $sourceProject = Get-ComposeProject $main
    $targetProject = Get-ComposeProject $root
    if (-not $sourceProject -or -not $targetProject) { Write-Entry $Entry 'skipped' 'compose project name not found'; return }
    $sourceVolume = "${sourceProject}_$key"
    $targetVolume = "${targetProject}_$key"
    if ($sourceVolume -eq $targetVolume) { Write-Entry $Entry 'skipped' "both worktrees use volume $sourceVolume"; return }
    docker volume inspect $sourceVolume *> $null
    if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'skipped' "no source volume $sourceVolume"; return }
    docker volume inspect $targetVolume *> $null
    if ($LASTEXITCODE -eq 0) { Write-Entry $Entry 'skipped' "target volume $targetVolume exists"; return }
    if (docker ps -q --filter "volume=$sourceVolume") {
        Write-Entry $Entry 'skipped' "source volume $sourceVolume is mounted by a running container"; return
    }
    docker volume create --label "com.docker.compose.project=$targetProject" --label "com.docker.compose.volume=$key" $targetVolume *> $null
    if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'failed' "cannot create volume $targetVolume"; return }
    docker run --rm --network none --entrypoint sh -v "${sourceVolume}:/from:ro" -v "${targetVolume}:/to" $image -c 'cp -a /from/. /to/' *> $null
    if ($LASTEXITCODE -ne 0) {
        # Remove only the volume this run created, so a later run starts clean.
        docker volume rm $targetVolume *> $null
        Write-Entry $Entry 'failed' "copy error; removed $targetVolume"; return
    }
    Write-Entry $Entry 'copied' "$sourceVolume -> $targetVolume, $(Get-Measured $Entry.Options)"
}

function Invoke-SharedCache($Entry) {
    if (Get-Command $Entry.Name -ErrorAction SilentlyContinue) {
        Write-Entry $Entry 'shared' (Get-Measured $Entry.Options)
    } else {
        Write-Entry $Entry 'skipped' "$($Entry.Name) not found"
    }
}

$ErrorActionPreference = 'Continue'
foreach ($entry in $entries) {
    try {
        switch ($entry.Kind) {
            'copy-dir' { Invoke-CopyDir $entry }
            'copy-volume' { Invoke-CopyVolume $entry }
            'shared-cache' { Invoke-SharedCache $entry }
        }
    } catch {
        Write-Entry $entry 'failed' "$($_.Exception.Message)"
    }
}

Write-Output ("${prefix}: done ({0} copied, {1} shared, {2} skipped, {3} failed)" -f $counts.copied, $counts.shared, $counts.skipped, $counts.failed)
exit 0
