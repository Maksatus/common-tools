<#
  Собирает zip расширения для браузера.
  Версия берётся из manifest.json — отдельно её указывать не нужно.

  На выходе: dist\PageToMd-v<версия>.zip, внутри — папка PageToMd,
  которую выбирают в «Загрузить распакованное расширение».

  Запуск:  powershell -ExecutionPolicy Bypass -File build.ps1
#>
[CmdletBinding()]
param(
    [string]$OutDir
)

$ErrorActionPreference = 'Stop'

$root = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $OutDir) { $OutDir = Join-Path $root 'dist' }

$version = (Get-Content -LiteralPath (Join-Path $root 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if (-not $version) { throw 'В manifest.json нет поля version' }

# то, что не должно попасть в архив
$exclude = @('dist', 'build.ps1')

$staging = Join-Path ([IO.Path]::GetTempPath()) ("pagetomd-" + [Guid]::NewGuid().ToString('N'))
$folder = Join-Path $staging 'PageToMd'
New-Item -ItemType Directory -Path $folder | Out-Null
try {
    Get-ChildItem -LiteralPath $root | Where-Object { $exclude -notcontains $_.Name } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $folder -Recurse
    }

    if (-not (Test-Path -LiteralPath $OutDir)) {
        New-Item -ItemType Directory -Path $OutDir | Out-Null
    }
    $outPath = Join-Path $OutDir "PageToMd-v$version.zip"
    if (Test-Path -LiteralPath $outPath) { Remove-Item -LiteralPath $outPath -Force }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    # includeBaseDirectory = $false: в корне архива одна папка PageToMd
    [IO.Compression.ZipFile]::CreateFromDirectory(
        $staging, $outPath, [IO.Compression.CompressionLevel]::Optimal, $false)
} finally {
    Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
}

$entries = [IO.Compression.ZipFile]::OpenRead($outPath)
try {
    $names = $entries.Entries | ForEach-Object { $_.FullName }
} finally {
    $entries.Dispose()
}
if ($names -notcontains 'PageToMd/manifest.json' -and $names -notcontains 'PageToMd\manifest.json') {
    throw 'manifest.json не лежит в папке PageToMd — браузер такую папку не примет'
}

$sizeKb = [Math]::Round((Get-Item -LiteralPath $outPath).Length / 1KB, 1)
Write-Host "Готово: $outPath ($sizeKb КБ)"
Write-Host ("В архиве: " + ($names -join ', '))
