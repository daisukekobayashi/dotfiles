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
                if (($value -replace '\*', 'x') -cnotmatch $pathPattern -or "/$value/" -like '*/../*' -or "/$value/" -like '*/./*') { Stop-Invalid "line ${lineNo}: invalid $field" }
                $options['lock'] += $value
                continue
            }
            default { Stop-Invalid "line ${lineNo}: unknown option: $field" }
        }
        $options[$key] = $value
    }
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

# Each copy is staged beside its target as .<name>.worktree-build-warmup.<pid>.<random>;
# finally removes it, and a later run sweeps stages whose PID is gone.
$stageTag = 'worktree-build-warmup'

function Remove-StaleStages([string]$Parent, [string]$Leaf) {
    foreach ($stage in @(Get-ChildItem -LiteralPath $Parent -Directory -Force -Filter ".$Leaf.$stageTag.*" -ErrorAction SilentlyContinue)) {
        if ($stage.LinkType -or $stage.Name -cnotmatch "^\.$([regex]::Escape($Leaf))\.$stageTag\.(\d+)\.[A-Za-z0-9]{6}$") { continue }
        if (-not (Get-Process -Id ([int]$Matches[1]) -ErrorAction SilentlyContinue)) {
            Remove-Item -LiteralPath $stage.FullName -Recurse -Force -ErrorAction SilentlyContinue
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
    # Sweep before any skip, so an interrupted run's stage goes even when the target exists.
    Remove-StaleStages (Split-Path -Parent $target) (Split-Path -Leaf $target)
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
    $parent = Split-Path -Parent $target
    $leaf = Split-Path -Leaf $target
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    if (Test-LinkInPath $root $Entry.Name) { Write-Entry $Entry 'skipped' 'target path has a symbolic link'; return }
    # Staging in the target's parent keeps the final move a rename on one volume.
    $stageName = ".$leaf.$stageTag.$PID.$([guid]::NewGuid().ToString('N').Substring(0, 6))"
    $stage = Join-Path $parent $stageName
    New-Item -ItemType Directory -Path $stage -ErrorAction Stop | Out-Null
    try {
        $payload = Join-Path $stage $stageName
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

$ErrorActionPreference = 'Continue'
foreach ($entry in $entries) {
    try {
        switch ($entry.Kind) {
            'copy-dir' { Invoke-CopyDir $entry }
        }
    } catch {
        Write-Entry $entry 'failed' "$($_.Exception.Message)"
    }
}

Write-Output ("${prefix}: done ({0} copied, {1} skipped, {2} failed)" -f $counts.copied, $counts.skipped, $counts.failed)
exit 0
