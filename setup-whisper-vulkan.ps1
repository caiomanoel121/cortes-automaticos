param([string]$ToolsDirectory = (Join-Path $PSScriptRoot 'tools'))

$ErrorActionPreference = 'Stop'
$env:PSModulePath = (Join-Path $PSHOME 'Modules') + [IO.Path]::PathSeparator + $env:PSModulePath
$bundle = 'whisper-vulkan-win-x64-v1.9.5'
$base = [IO.Path]::GetFullPath((Join-Path $ToolsDirectory 'whisper-vulkan'))
$target = Join-Path $base '1.9.5'
$runtime = @('whisper-cli.exe', 'whisper.dll', 'ggml.dll', 'ggml-base.dll', 'ggml-cpu.dll', 'ggml-vulkan.dll')
$license = 'LICENSE-whisper.cpp.txt'
$required = $runtime + $license
if (@($required | Where-Object { !(Test-Path -LiteralPath (Join-Path $target $_) -PathType Leaf) }).Count -eq 0) { return }

$tag = 'engine-vulkan-b5454'
$url = "https://github.com/fahrim/whisper-vulkan-win/releases/download/$tag/$bundle.zip"
$hash = '30CB637213E89F39C6E845A0659773C3768D8E47C404737F616A356D60CA6106'
$licenseHash = '94F29BBED6A22C35B992C5C6EBF0E7C92F13B836B90F36F461C9CF2F0F1D010D'
if (Test-Path -LiteralPath $target) {
    throw "Pacote Vulkan incompleto em $target. A instalação existente foi preservada."
}

New-Item -ItemType Directory -Path $base -Force | Out-Null
$staging = Join-Path $base ('.prepare-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $staging | Out-Null

try {
    Write-Host 'Preparando o Whisper Vulkan para Windows x64...'
    $zip = Join-Path $staging 'whisper-vulkan.zip'
    Invoke-WebRequest -Uri $url -OutFile $zip -TimeoutSec 90
    if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash) {
        throw 'O SHA-256 do pacote Whisper Vulkan não confere.'
    }
    $extracted = Join-Path $staging 'extracted'
    Expand-Archive -LiteralPath $zip -DestinationPath $extracted
    $source = Join-Path $extracted $bundle
    $ready = Join-Path $staging 'ready'
    New-Item -ItemType Directory -Path $ready | Out-Null
    foreach ($name in $runtime) {
        Copy-Item -LiteralPath (Join-Path $source $name) -Destination (Join-Path $ready $name)
    }
    $licensePath = Join-Path $ready $license
    Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/ggml-org/whisper.cpp/v1.9.5/LICENSE' -OutFile $licensePath -TimeoutSec 30
    if ((Get-FileHash -LiteralPath $licensePath -Algorithm SHA256).Hash -ne $licenseHash) {
        throw 'O SHA-256 da licença do Whisper.cpp não confere.'
    }
    if ((Split-Path -Parent (Resolve-Path -LiteralPath $ready).ProviderPath) -ne $staging -or
        (Split-Path -Parent ([IO.Path]::GetFullPath($target))) -ne $base) {
        throw 'Pasta de preparação inesperada.'
    }
    Move-Item -LiteralPath $ready -Destination $target
} finally {
    $resolved = Get-Item -LiteralPath $staging
    if ($resolved.Parent.FullName -eq $base -and $resolved.Name -match '^\.prepare-[a-f0-9]{32}$' -and
        !($resolved.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved.FullName -Recurse -Force
    }
}
