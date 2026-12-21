[CmdletBinding()]
param(
  [string]$OutputImage
)

$ErrorActionPreference = "Stop"
$repository = "https://distro.ibiblio.org/tinycorelinux/11.x/x86/tcz"
if (-not $OutputImage) {
  $OutputImage = Join-Path (Split-Path -Parent $PSScriptRoot) "public\tinycore-jwm-store.img"
}
$outputPath = [System.IO.Path]::GetFullPath($OutputImage)

if (Test-Path -LiteralPath $outputPath) {
  throw "Output ISO already exists: $outputPath"
}

$workPath = Join-Path $env:TEMP ("wasm-core-tinycore-store-" + [guid]::NewGuid().ToString("N"))
$mediaPath = Join-Path $workPath "media"
$packagePath = Join-Path $workPath "packages"
$optionalPath = Join-Path $mediaPath "tce\optional"

try {
  New-Item -ItemType Directory -Path $optionalPath, $packagePath -Force | Out-Null
  $treePath = Join-Path $packagePath "jwm.tcz.tree"
  & curl.exe --fail --location --silent --show-error --max-time 30 --output $treePath "$repository/jwm.tcz.tree"
  if ($LASTEXITCODE -ne 0) {
    throw "Could not download TinyCore's JWM dependency tree."
  }

  $packages = @(
    Select-String -Path $treePath -Pattern "^\s*([A-Za-z0-9+_.-]+\.tcz)\s*$" |
      ForEach-Object { $_.Matches.Groups[1].Value } |
      Select-Object -Unique
  )

  foreach ($package in $packages) {
    $packageFile = Join-Path $optionalPath $package
    & curl.exe --fail --location --silent --show-error --max-time 120 --output $packageFile "$repository/$package"
    if ($LASTEXITCODE -ne 0) {
      throw "Could not download TinyCore extension $package."
    }

    $checksumFile = "$packageFile.md5.txt"
    & curl.exe --fail --location --silent --show-error --max-time 30 --output $checksumFile "$repository/$package.md5.txt"
    if ($LASTEXITCODE -ne 0) {
      throw "Could not download checksum for $package."
    }
    $expectedHash = [regex]::Match((Get-Content -Raw $checksumFile), "[a-fA-F0-9]{32}").Value.ToLowerInvariant()
    $actualHash = (Get-FileHash -Path $packageFile -Algorithm MD5).Hash.ToLowerInvariant()
    if (-not $expectedHash -or $actualHash -ne $expectedHash) {
      throw "Checksum mismatch for TinyCore extension $package."
    }

    foreach ($metadata in @("dep", "info")) {
      $metadataFile = "$packageFile.$metadata"
      & curl.exe --fail --location --silent --max-time 30 --output $metadataFile "$repository/$package.$metadata"
      if ($LASTEXITCODE -ne 0) {
        Remove-Item -LiteralPath $metadataFile -ErrorAction SilentlyContinue
      }
    }
  }

  [System.IO.File]::WriteAllText(
    (Join-Path $mediaPath "tce\onboot.lst"),
    "jwm.tcz`n",
    [System.Text.Encoding]::ASCII
  )

  $imageBuilder = Join-Path $PSScriptRoot "create-fat16-image.js"
  & node.exe $imageBuilder $mediaPath $outputPath
  if ($LASTEXITCODE -ne 0) {
    throw "Could not create the FAT16 TinyCore extension disk."
  }
  Write-Output "Created TinyCore JWM extension disk: $outputPath"
}
finally {
  if (Test-Path -LiteralPath $workPath) {
    Remove-Item -LiteralPath $workPath -Recurse -Force
  }
}
