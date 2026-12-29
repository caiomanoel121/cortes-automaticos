#![forbid(unsafe_code)]

use std::{env, io, path::PathBuf, process::Command};

const QUERY: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$processors = @(Get-CimInstance Win32_Processor)
$system = Get-CimInstance Win32_ComputerSystem
$control = 'HKLM:\SYSTEM\CurrentControlSet'

$gpus = @(foreach ($gpu in Get-CimInstance Win32_VideoController) {
    $id = $gpu.PNPDeviceID
    $vendor = switch -Regex ($id) {
        'VEN_1002' { 'AMD'; break }
        'VEN_10DE' { 'NVIDIA'; break }
        'VEN_8086' { 'Intel'; break }
        default { [string]$gpu.AdapterCompatibility }
    }

    # Match the active driver by device instance, even for identical cards.
    # CIM AdapterRAM is uint32 and can truncate larger capacities.
    $driver = (Get-ItemProperty -LiteralPath "$control\Enum\$id" -ErrorAction SilentlyContinue).Driver
    $vram = $null
    if ($driver) {
        $key = Get-ItemProperty -LiteralPath "$control\Control\Class\$driver" -ErrorAction SilentlyContinue
        $bytes = $key.'HardwareInformation.qwMemorySize'
        if ($bytes -gt 0) { $vram = [Math]::Round($bytes / 1GB, 2) }
    }
    [ordered]@{
        name = [string]$gpu.Name
        vendor = $vendor
        driver = [string]$gpu.DriverVersion
        vramGB = $vram
    }
})

[ordered]@{
    cpu = ($processors.Name | ForEach-Object { $_.Trim() } | Select-Object -Unique) -join ', '
    threads = ($processors | Measure-Object NumberOfLogicalProcessors -Sum).Sum
    cores = ($processors | Measure-Object NumberOfCores -Sum).Sum
    ramGB = [Math]::Round($system.TotalPhysicalMemory / 1GB, 2)
    gpus = $gpus
    avx2 = [bool]::Parse($env:CORTES_AVX2)
    fma = [bool]::Parse($env:CORTES_FMA)
} | ConvertTo-Json -Depth 4 -Compress
"#;

fn main() -> io::Result<()> {
    #[cfg(any(target_arch = "x86", target_arch = "x86_64"))]
    let (avx2, fma) = (
        std::is_x86_feature_detected!("avx2"),
        std::is_x86_feature_detected!("fma"),
    );
    #[cfg(not(any(target_arch = "x86", target_arch = "x86_64")))]
    let (avx2, fma) = (false, false);

    let root = env::var_os("SystemRoot").ok_or_else(|| io::Error::other("Missing SystemRoot"))?;
    let shell = PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let status = Command::new(shell)
        .args(["-NoProfile", "-NonInteractive", "-Command", QUERY])
        .env("CORTES_AVX2", avx2.to_string())
        .env("CORTES_FMA", fma.to_string())
        .status()?;
    if !status.success() {
        return Err(io::Error::other("Hardware query failed"));
    }
    Ok(())
}
