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
            if ($name -cnotmatch $pathPattern -or $name.EndsWith('/')) { Stop-Invalid "line ${lineNo}: invalid path: $name" }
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

# The engine never deletes. It creates each target holding this empty file
# and removes it last; a target that still holds it is reported as failed.
$marker = '.worktree-build-warmup-incomplete'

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
        $log = @(robocopy $Source $Target /E /SL /COPY:DAT /DCOPY:T /R:0 /W:0 /NFL /NDL /NJH /NJS /NP)
        if ($LASTEXITCODE -ge 8) {
            # robocopy writes its errors to standard output. The first ERROR line
            # leads, then its whole output.
            $first = @($log | Where-Object { $_ -match 'ERROR' } | Select-Object -First 1)
            if ($first.Count -eq 0) { $first = @("robocopy exit $LASTEXITCODE") }
            throw (($first + $log) -join "`n")
        }
        return 'robocopy'
    }
    Get-ChildItem -LiteralPath $Source -Force -ErrorAction Stop | Copy-Item -Destination $Target -Recurse -Force -ErrorAction Stop
    return 'full copy'
}

# A PowerShell single-quoted string literal of Text. PowerShell reads ' and the
# typographic quotes U+2018 to U+201B as single quotes; each is doubled.
function Format-PSLiteral([string]$Text) {
    return "'" + ($Text -replace "(['\u2018-\u201B])", '$1$1') + "'"
}

# Advice that ends a failed detail asking for removal, with the path quoted for its shell.
function Get-Removal([string]$Target) {
    if ($IsLinux -or $IsMacOS) {
        $q = "'" + $Target.Replace("'", "'\''") + "'"
        return "make sure no warmup is running, then run chmod -R u+rwX $q && rm -rf $q and rerun"
    }
    $q = Format-PSLiteral $Target
    return "make sure no warmup is running, then run Remove-Item -LiteralPath $q -Recurse -Force and rerun"
}

function Write-Existing($Entry, [string]$Target) {
    if (Get-Item -LiteralPath (Join-Path $Target $marker) -Force -ErrorAction SilentlyContinue) {
        Write-Entry $Entry 'failed' "interrupted or in-progress copy; $(Get-Removal $Target)"
    } else {
        Write-Entry $Entry 'skipped' 'target exists'
    }
}

function Invoke-CopyDir($Entry) {
    $source = Join-Path $main $Entry.Name
    $target = Join-Path $root $Entry.Name
    $markerPath = Join-Path $target $marker
    if (Test-LinkInPath $root $Entry.Name) { Write-Entry $Entry 'skipped' 'target path has a symbolic link'; return }
    $remove = Get-Removal $target
    # A marked target is reported before any source check can return early.
    if (Test-Path -LiteralPath $target) { Write-Existing $Entry $target; return }
    if (Test-LinkInPath $main $Entry.Name) { Write-Entry $Entry 'skipped' 'source path has a symbolic link'; return }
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
    # A name that differs from the marker only in ASCII case is the marker on a
    # case-insensitive target, so it is refused on every platform.
    try {
        $entries = @(Get-ChildItem -LiteralPath $source -Force -ErrorAction Stop)
    } catch {
        [Console]::Error.WriteLine("$($_.Exception.Message)")
        Write-Entry $Entry 'failed' "cannot list source: $(@("$($_.Exception.Message)" -split "\r?\n")[0])"; return
    }
    $held = @($entries | Where-Object { $_.Name -cmatch '^[\x00-\x7F]*$' -and $_.Name.ToLowerInvariant() -ceq $marker })
    if ($held.Count -gt 0) { Write-Entry $Entry 'failed' "source holds $($held[0].Name)"; return }
    try {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target) -ErrorAction Stop | Out-Null
    } catch {
        Write-Entry $Entry 'failed' 'cannot create parent directory'; return
    }
    if (Test-LinkInPath $root $Entry.Name) { Write-Entry $Entry 'skipped' 'target path has a symbolic link'; return }
    # New-Item and .NET succeed on a directory another run just made, so
    # /bin/mkdir on Linux and macOS (owner-only) and CreateDirectoryW on Windows,
    # which fail when the target exists, make it this run's own. The path goes
    # to CreateDirectoryW as data, never through a command line. The marker goes
    # in first and comes out last.
    $unix = $IsLinux -or $IsMacOS
    if ($unix) {
        /bin/mkdir -m 700 $target 2>$null
        # mkdir has no separate exit status for an existing target; the checks below tell.
        $exists = $LASTEXITCODE -ne 0
        $createError = $null
    } else {
        if (-not ('WorktreeBuildWarmup.Native' -as [type])) {
            Add-Type -Namespace WorktreeBuildWarmup -Name Native -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
private static extern bool CreateDirectoryW(string path, IntPtr securityAttributes);
// 0 when created, else the Win32 error code, read before any other call can reset it.
public static int CreateDirectory(string path) {
    return CreateDirectoryW(path, IntPtr.Zero) ? 0 : Marshal.GetLastWin32Error();
}
'@
        }
        $code = [WorktreeBuildWarmup.Native]::CreateDirectory($target)
        $exists = $code -eq 183 # ERROR_ALREADY_EXISTS
        $createError = if ($code -ne 0 -and -not $exists) { "Win32 error $code" } else { $null }
    }
    if ($createError) {
        Write-Entry $Entry 'failed' "cannot create target: $createError"; return
    }
    if ($exists) {
        if (Get-Item -LiteralPath $markerPath -Force -ErrorAction SilentlyContinue) {
            # Another run owns this target and may still be copying it.
            Write-Entry $Entry 'failed' 'another warmup is copying this target; rerun after it finishes'
        } elseif (Test-Path -LiteralPath $target) {
            Write-Entry $Entry 'skipped' 'target appeared during copy'
        } else {
            Write-Entry $Entry 'failed' 'cannot create target'
        }
        return
    }
    try {
        [System.IO.File]::Open($markerPath, 'CreateNew', 'Write', 'None').Dispose()
    } catch {
        if (Get-Item -LiteralPath $markerPath -Force -ErrorAction SilentlyContinue) { Write-Existing $Entry $target }
        else { Write-Entry $Entry 'failed' "cannot create marker; $remove" }
        return
    }
    try {
        $method = Copy-Tree $source $target
    } catch {
        $cause = "$($_.Exception.Message)"
        [Console]::Error.WriteLine($cause)
        $first = @($cause -split "\r?\n" | Where-Object { $_ -ne '' } | Select-Object -First 1)
        $detail = if ($first.Count -gt 0) { "copy error: $($first[0])" } else { 'copy error' }
        Write-Entry $Entry 'failed' "$detail; $remove"; return
    }
    try {
        [System.IO.File]::Delete($markerPath)
    } catch {
        Write-Entry $Entry 'failed' "cannot remove marker; $remove"; return
    }
    try {
        if ($unix) { [System.IO.File]::SetUnixFileMode($target, [System.IO.File]::GetUnixFileMode($source)) }
    } catch {
        Write-Entry $Entry 'failed' "cannot restore target mode; set $target to the mode of $source"; return
    }
    Write-Entry $Entry 'copied' "$method, $(Get-Measured $Entry.Options)"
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
