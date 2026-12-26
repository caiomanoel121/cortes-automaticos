param([string]$InstallRoot = $PSScriptRoot, [string]$ToolsDirectory)

$ErrorActionPreference = 'Stop'
$env:PSModulePath = (Join-Path $PSHOME 'Modules') + [IO.Path]::PathSeparator + $env:PSModulePath
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
if (-not $ToolsDirectory) { $ToolsDirectory = Join-Path $InstallRoot 'tools' }
$tools = [IO.Path]::GetFullPath($ToolsDirectory)
New-Item -ItemType Directory -Path $tools -Force | Out-Null
$staging = Join-Path $tools ('.prepare-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $staging | Out-Null

function Invoke-WithRetry([string]$Name, [scriptblock]$Action) {
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try { return (& $Action) }
        catch {
            if ($attempt -eq 3) { throw "Não consegui obter $Name após três tentativas. $($_.Exception.Message)" }
            Write-Host "Conexão interrompida. Tentando $Name novamente ($($attempt + 1)/3)…"
            Start-Sleep -Seconds (2 * $attempt)
        }
    }
}

function Save-CheckedFile([string]$Url, [string]$Destination, [string]$Sha256) {
    if ($Sha256 -notmatch '^[a-f0-9]{64}$') { throw "O fornecedor não informou o SHA-256 de $Url." }
    $name = Split-Path -Leaf $Destination
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    Invoke-WithRetry $name {
        Remove-Item -LiteralPath $Destination -Force -ErrorAction SilentlyContinue
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Destination -TimeoutSec 300 | Out-Null
        } catch {
            if (-not (Test-Path -LiteralPath $curl -PathType Leaf)) { throw }
            & $curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 25 --max-time 300 --output $Destination $Url
            if ($LASTEXITCODE -ne 0) { throw "A transferência de $name foi interrompida (curl $LASTEXITCODE)." }
        }
        if ((Get-FileHash -LiteralPath $Destination -Algorithm SHA256).Hash -ne $Sha256) {
            throw "O SHA-256 de $name não confere."
        }
    }
}

function Save-GitHubAsset([string]$Repository, [string]$Release, [string]$Name, [string]$Destination) {
    $releaseInfo = Invoke-WithRetry $Name {
        Invoke-RestMethod -UseBasicParsing -Uri "https://api.github.com/repos/$Repository/releases/$Release" -TimeoutSec 30
    }
    $asset = $releaseInfo.assets | Where-Object name -eq $Name | Select-Object -First 1
    $prefix = "https://github.com/$Repository/releases/download/"
    if (-not $asset -or -not $asset.browser_download_url.StartsWith($prefix)) { throw "Arquivo $Name indisponível." }
    Save-CheckedFile $asset.browser_download_url $Destination ($asset.digest -replace '^sha256:', '')
}

function Expand-Zip([string]$File, [string]$Destination) {
    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    Expand-Archive -LiteralPath $File -DestinationPath $Destination -Force
}

try {
    if (-not (Test-Path -LiteralPath (Join-Path $tools 'yt-dlp.exe'))) {
        Write-Output 'Preparando o yt-dlp…'
        $file = Join-Path $staging 'yt-dlp.exe'
        Save-GitHubAsset 'yt-dlp/yt-dlp' 'latest' 'yt-dlp.exe' $file
        Move-Item -LiteralPath $file -Destination (Join-Path $tools 'yt-dlp.exe')
    }
    if (-not (Test-Path -LiteralPath (Join-Path $tools 'node.exe'))) {
        Write-Output 'Preparando o Node.js…'
        $base = 'https://nodejs.org/dist/latest-v22.x'
        $checksum = Invoke-WithRetry 'verificação do Node.js' {
            $response = Invoke-WebRequest -UseBasicParsing -Uri "$base/SHASUMS256.txt" -TimeoutSec 30
            if ($response.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($response.Content) }
            else { [string]$response.Content }
        }
        $match = [regex]::Match([string]$checksum, '(?m)^([a-f0-9]{64})[ \t]+win-x64/node\.exe\r?$')
        $file = Join-Path $staging 'node.exe'
        Save-CheckedFile "$base/win-x64/node.exe" $file $match.Groups[1].Value
        Move-Item -LiteralPath $file -Destination (Join-Path $tools 'node.exe')
    }
    if (@('ffmpeg.exe','ffprobe.exe','ffplay.exe') | Where-Object { -not (Test-Path -LiteralPath (Join-Path $tools $_)) }) {
        Write-Output 'Preparando o FFmpeg…'
        $archive = Join-Path $staging 'ffmpeg.zip'
        $expanded = Join-Path $staging 'ffmpeg'
        Save-GitHubAsset 'FFmpeg-Builds/FFmpeg-Builds' 'tags/latest' 'ffmpeg-master-latest-win64-gpl-shared.zip' $archive
        Expand-Zip $archive $expanded
        $ffmpeg = Get-ChildItem -LiteralPath $expanded -Filter 'ffmpeg.exe' -Recurse | Select-Object -First 1
        if (-not $ffmpeg) { throw 'FFmpeg ausente no arquivo baixado.' }
        Get-ChildItem -LiteralPath $ffmpeg.Directory.FullName -File | Copy-Item -Destination $tools -Force
    }
    $whisper = Join-Path $tools 'whisper'
    $whisperReady = (Test-Path -LiteralPath (Join-Path $whisper 'whisper-cli.exe')) -or
        (Test-Path -LiteralPath (Join-Path $whisper 'Release\whisper-cli.exe'))
    if (-not $whisperReady) {
        Write-Output 'Preparando o Whisper…'
        $archive = Join-Path $staging 'whisper.zip'
        $expanded = Join-Path $staging 'whisper'
        Save-GitHubAsset 'ggml-org/whisper.cpp' 'tags/b5907' 'whisper-bin-x64.zip' $archive
        Expand-Zip $archive $expanded
        $cli = Get-ChildItem -LiteralPath $expanded -Filter 'whisper-cli.exe' -Recurse | Select-Object -First 1
        if (-not $cli) { throw 'Whisper CLI ausente no arquivo baixado.' }
        New-Item -ItemType Directory -Path $whisper -Force | Out-Null
        Get-ChildItem -LiteralPath $cli.Directory.FullName -File | Copy-Item -Destination $whisper -Force
    }
    $models = Join-Path $tools 'models'
    $model = Join-Path $models 'ggml-base.bin'
    if (-not (Test-Path -LiteralPath $model -PathType Leaf) -or (Get-Item -LiteralPath $model).Length -ne 147951465) {
        $file = Join-Path $staging 'ggml-base.bin'
        $digest = '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe'
        $bundled = Join-Path $InstallRoot 'tools\models\ggml-base.bin'
        if ((Test-Path -LiteralPath $bundled -PathType Leaf) -and
            (Get-FileHash -LiteralPath $bundled -Algorithm SHA256).Hash -eq $digest) {
            Write-Output 'Preparando o modelo de transcrição incluído no instalador…'
            Copy-Item -LiteralPath $bundled -Destination $file
        } else {
            Write-Output 'Baixando o modelo de transcrição…'
            Save-CheckedFile 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin' $file $digest
        }
        New-Item -ItemType Directory -Path $models -Force | Out-Null
        Move-Item -LiteralPath $file -Destination $model -Force
    }
    Write-Output 'Componentes prontos.'
} finally {
    $resolved = Get-Item -LiteralPath $staging
    if ($resolved.Parent.FullName -eq $tools -and $resolved.Name -match '^\.prepare-[a-f0-9]{32}$' -and
        -not ($resolved.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $resolved.FullName -Recurse -Force
    }
}
