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
$root = (Resolve-Path -LiteralPath $root).ProviderPath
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
        default { Stop-Invalid "line ${lineNo}: unknown kind: $kind" }
    }
    $options = @{ lock = @() }
    foreach ($field in ($fields | Select-Object -Skip 2)) {
        $key, $value = $field -split '=', 2
        switch ($key) {
            'measured-on' {
                if ($value -cnotmatch '^[a-z0-9_]+-[a-z0-9_]+(,[a-z0-9_]+-[a-z0-9_]+)*$') { Stop-Invalid "line ${lineNo}: invalid $field" }
            }
            'lock' {
                if ($kind -ne 'copy-dir') { Stop-Invalid "line ${lineNo}: lock= applies only to copy-dir" }
                if (($value -replace '\*', 'x') -cnotmatch $pathPattern -or "/$value/" -like '*/../*' -or "/$value/" -like '*/./*') { Stop-Invalid "line ${lineNo}: invalid $field" }
                $options['lock'] += $value
                continue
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
$counts = [ordered]@{ copied = 0; skipped = 0; failed = 0 }

function Get-Measured($Options) {
    if (-not $Options.ContainsKey('measured-on')) { return 'unmeasured' }
    if (($Options['measured-on'] -split ',') -contains $hostPlatform) { return "measured on $hostPlatform" }
    return "unmeasured on $hostPlatform"
}

function Write-Entry($Entry, [string]$Status, [string]$Detail) {
    Write-Output "${prefix}: $($Entry.Kind) $($Entry.Name): $Status ($Detail)"
    $counts[$Status]++
}

# Interrupted runs remove what they staged or created; a later run removes
# staging left by runs that died without cleanup (their PID is gone).
$stageRoot = Join-Path $gitDir 'worktree-build-warmup'
$runId = "$PID.$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()).$(Get-Random)"
if (Test-Path -LiteralPath $stageRoot -PathType Container) {
    foreach ($stale in @(Get-ChildItem -LiteralPath $stageRoot -Directory -Force -Filter 'copy.*')) {
        $stalePid = ($stale.Name -split '\.')[1]
        if (-not (Get-Process -Id $stalePid -ErrorAction SilentlyContinue)) {
            Remove-Item -LiteralPath $stale.FullName -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}

function Test-LinkInPath([string]$Base, [string]$Relative) {
    $path = $Base
    foreach ($part in $Relative -split '/') {
        $path = Join-Path $path $part
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if (-not $item) { return $false }
        if ($item.LinkType) { return $true }
    }
    return $false
}

function Test-LockHeld([string]$Source, $Patterns) {
    foreach ($pattern in $Patterns) {
        foreach ($file in @(Get-Item -Path (Join-Path $Source $pattern) -Force -ErrorAction SilentlyContinue)) {
            if ($file.PSIsContainer) { continue }
            try {
                $stream = [System.IO.File]::Open($file.FullName, 'Open', 'Read', 'None')
                $stream.Dispose()
            } catch {
                return $true
            }
        }
    }
    return $false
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
    if (Test-LinkInPath $main $Entry.Name) { Write-Entry $Entry 'skipped' 'source path has a symbolic link'; return }
    if (Test-LinkInPath $root $Entry.Name) { Write-Entry $Entry 'skipped' 'target path has a symbolic link'; return }
    if (Test-Path -LiteralPath $target) { Write-Entry $Entry 'skipped' 'target exists'; return }
    if (-not (Test-Path -LiteralPath $source -PathType Container)) {
        Write-Entry $Entry 'skipped' "no source directory in $main"; return
    }
    if (Test-Path -LiteralPath (Join-Path $source 'CMakeCache.txt')) {
        # CMake records absolute source and build paths, so a copy fails to configure.
        Write-Entry $Entry 'skipped' 'CMake build directory; use a shared compiler cache'; return
    }
    if (Test-LockHeld $source $Entry.Options['lock']) {
        Write-Entry $Entry 'skipped' 'source build in progress: a lock file is open'; return
    }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) | Out-Null
    if (Test-LinkInPath $root $Entry.Name) { Write-Entry $Entry 'skipped' 'target path has a symbolic link'; return }
    New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null
    $stage = Join-Path $stageRoot "copy.$PID.$([guid]::NewGuid().ToString('N'))"
    New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
    try {
        $payload = Join-Path $stage 'payload'
        try {
            $method = Copy-Tree $source $payload
        } catch {
            Write-Entry $Entry 'failed' 'copy error'; return
        }
        try {
            # Directory.Move refuses an existing target, so a concurrent copy is never overwritten.
            [System.IO.Directory]::Move($payload, $target)
        } catch {
            if (Test-Path -LiteralPath $target) { Write-Entry $Entry 'skipped' 'target appeared during copy' }
            else { Write-Entry $Entry 'failed' 'cannot move copy into place' }
            return
        }
        Write-Entry $Entry 'copied' "$method, $(Get-Measured $Entry.Options)"
    } finally {
        Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# From the resolved Compose config: the project name, the volume's real name,
# whether it is external, and the platforms of the services mounting it.
function Get-ComposeFacts([string]$Directory, [string]$Key) {
    Push-Location -LiteralPath $Directory
    try {
        $json = docker compose config --format json 2>$null
    } finally {
        Pop-Location
    }
    if ($LASTEXITCODE -ne 0 -or -not $json) { return $null }
    $config = ($json -join "`n") | ConvertFrom-Json
    $volume = $null
    if ($config.volumes) { $volume = $config.volumes.PSObject.Properties[$Key] }
    $platforms = @()
    if ($config.services) {
        foreach ($service in $config.services.PSObject.Properties) {
            if (@($service.Value.volumes | Where-Object { $_.type -eq 'volume' -and $_.source -eq $Key }).Count -gt 0) {
                $platforms += $(if ($service.Value.platform) { $service.Value.platform } else { 'default' })
            }
        }
    }
    return [pscustomobject]@{
        Project   = "$($config.name)"
        Volume    = $(if ($volume) { "$($volume.Value.name)" } else { '' })
        External  = [bool]($volume -and $volume.Value.external)
        Platforms = (@($platforms | Sort-Object -Unique) -join ' ')
    }
}

function Get-VolumeLabel([string]$Volume, [string]$Label) {
    $value = docker volume inspect --format "{{index .Labels `"$Label`"}}" $Volume 2>$null
    if ($LASTEXITCODE -ne 0) { return $null }
    return "$value"
}

function Invoke-CopyVolume($Entry) {
    $key = $Entry.Name
    $image = $Entry.Options['image']
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Entry $Entry 'skipped' 'docker not found'; return }
    docker info *> $null
    if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'skipped' 'docker daemon not reachable'; return }
    $imageId = docker image inspect --format '{{.Id}}' $image 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $imageId) { Write-Entry $Entry 'skipped' "image $image not present locally"; return }
    $imageId = "$imageId".Trim()
    $sourceFacts = Get-ComposeFacts $main $key
    $targetFacts = Get-ComposeFacts $root $key
    if (-not $sourceFacts -or -not $targetFacts -or -not $sourceFacts.Project -or -not $targetFacts.Project) {
        Write-Entry $Entry 'skipped' 'compose project name not found'; return
    }
    $sourceVolume = $sourceFacts.Volume
    $targetVolume = $targetFacts.Volume
    if (-not $sourceVolume -or -not $targetVolume) { Write-Entry $Entry 'skipped' "volume key $key not in both compose configs"; return }
    if ($sourceFacts.External -or $targetFacts.External) { Write-Entry $Entry 'skipped' 'external volume'; return }
    if ($sourceVolume -ne "$($sourceFacts.Project)_$key" -or $targetVolume -ne "$($targetFacts.Project)_$key") {
        Write-Entry $Entry 'skipped' 'volume has an explicit name, so worktrees share it'; return
    }
    if ($sourceVolume -eq $targetVolume) { Write-Entry $Entry 'skipped' "both worktrees use volume $sourceVolume"; return }
    if ($sourceFacts.Platforms -ne $targetFacts.Platforms) { Write-Entry $Entry 'skipped' 'service platform differs between worktrees'; return }
    $owner = "$(Get-VolumeLabel $sourceVolume 'com.docker.compose.project')/$(Get-VolumeLabel $sourceVolume 'com.docker.compose.volume')"
    if ($owner -ne "$($sourceFacts.Project)/$key") {
        Write-Entry $Entry 'skipped' "no source volume $sourceVolume created by compose project $($sourceFacts.Project)"; return
    }
    docker volume inspect $targetVolume *> $null
    if ($LASTEXITCODE -eq 0) { Write-Entry $Entry 'skipped' "target volume $targetVolume exists"; return }
    $busy = docker ps -q --filter "volume=$sourceVolume" 2>$null
    if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'skipped' "cannot check whether $sourceVolume is in use"; return }
    if ($busy) { Write-Entry $Entry 'skipped' "source volume $sourceVolume is mounted by a running container"; return }
    $created = $false
    try {
        docker volume create --label "com.docker.compose.project=$($targetFacts.Project)" --label "com.docker.compose.volume=$key" `
            --label "worktree-build-warmup.run=$runId" $targetVolume *> $null
        if ($LASTEXITCODE -ne 0) { Write-Entry $Entry 'failed' "cannot create volume $targetVolume"; return }
        # docker volume create returns an existing volume of the same name.
        if ((Get-VolumeLabel $targetVolume 'worktree-build-warmup.run') -ne $runId) {
            Write-Entry $Entry 'skipped' "target volume $targetVolume was created concurrently"; return
        }
        $created = $true
        docker run --rm --pull=never --network none --entrypoint sh -v "${sourceVolume}:/from:ro" -v "${targetVolume}:/to" $imageId -c 'cp -a /from/. /to/' *> $null
        if ($LASTEXITCODE -ne 0) {
            $created = $false
            docker volume rm $targetVolume *> $null
            if ($LASTEXITCODE -eq 0) { Write-Entry $Entry 'failed' "copy error; removed $targetVolume" }
            else { Write-Entry $Entry 'failed' "copy error; could not remove $targetVolume, remove it before the next run" }
            return
        }
        $created = $false
        Write-Entry $Entry 'copied' "$sourceVolume -> $targetVolume, $(Get-Measured $Entry.Options)"
    } finally {
        # An interrupted copy leaves a partial volume; remove it only while this run owns it.
        if ($created -and (Get-VolumeLabel $targetVolume 'worktree-build-warmup.run') -eq $runId) { docker volume rm $targetVolume *> $null }
    }
}

$ErrorActionPreference = 'Continue'
foreach ($entry in $entries) {
    try {
        switch ($entry.Kind) {
            'copy-dir' { Invoke-CopyDir $entry }
            'copy-volume' { Invoke-CopyVolume $entry }
        }
    } catch {
        Write-Entry $entry 'failed' "$($_.Exception.Message)"
    }
}

Write-Output ("${prefix}: done ({0} copied, {1} skipped, {2} failed)" -f $counts.copied, $counts.skipped, $counts.failed)
exit 0
