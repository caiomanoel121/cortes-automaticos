# Opens the packaged app over a 0.5.0 profile. Meant for the release server, never for a personal computer.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'Use somente no servidor de publicação.' }
$data = Join-Path $env:APPDATA 'cortes-automaticos'
$config = Join-Path $data 'workspace\config.json'
New-Item -ItemType Directory -Force -Path (Split-Path $config) | Out-Null
[IO.File]::WriteAllText($config, '{"model":"qwen4:35b-a3b-q4_K_M","aiProvider":"ollama"}')
[IO.File]::WriteAllText((Join-Path $data 'storage-settings.json'), '{"trashOriginal":false,"aiPerformance":{"profile":"light","gpuMode":"auto"},"videoEnhancements":{"trimPauses":true,"wordCaptions":true}}')
$mark = Join-Path ([IO.Path]::GetTempPath()) ('cortes-' + [guid]::NewGuid().ToString('N') + '.ready')
$env:CORTES_BOOT_MARK = $mark
$app = Start-Process 'release\win-unpacked\Cortes Automaticos.exe' -PassThru
try {
    for ($i = 0; $i -lt 180 -and -not (Test-Path $mark) -and -not $app.HasExited; $i++) { Start-Sleep 1 }
    if ($app.HasExited) { throw "O aplicativo fechou com o código $($app.ExitCode)." }
    if (-not (Test-Path $mark)) { throw 'A interface não abriu em 180 segundos.' }
    Start-Sleep 5
    if ($app.HasExited) { throw 'O aplicativo fechou logo depois de abrir.' }
    # Since 0.7.0 the model goes back to the automatic choice on purpose; the provider must stay.
    if ((Get-Content $config -Raw | ConvertFrom-Json).aiProvider -ne 'ollama') { throw 'O provedor de IA escolhido na 0.5.0 mudou.' }
    Write-Host 'O aplicativo abriu e manteve os ajustes da 0.5.0.'
} catch {
    # The job page shows this line even without access to the full log.
    $log = Get-ChildItem (Join-Path $data 'workspace\logs') -File -ErrorAction SilentlyContinue | Get-Content -Tail 3
    $windows = Get-Process 'Cortes Automaticos' -ErrorAction SilentlyContinue | Where-Object MainWindowTitle | ForEach-Object MainWindowTitle
    Write-Host "::error::$($_.Exception.Message) Janelas: $($windows -join '; '). Registro: $($log -join ' ')"
    throw
} finally {
    if (-not $app.HasExited) { taskkill /PID $app.Id /T /F | Out-Null }
}
exit 0
