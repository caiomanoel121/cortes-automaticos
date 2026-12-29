#![forbid(unsafe_code)]

use std::{env, io, path::PathBuf, process::Command};

const QUERY: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$processors = @(Get-CimInstance Win32_Processor)
$system = Get-CimInstance Win32_ComputerSystem
$control = 'HKLM:\SYSTEM\CurrentControlSet'

$usage = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction SilentlyContinue)
$cards = @(Get-CimInstance Win32_VideoController)
$gpus = @(foreach ($gpu in $cards) {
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
        freeGB = if($null -ne $vram -and $usage.Count -ge 1 -and $cards.Count -eq 1 -and $null -ne $usage[0].DedicatedUsage){[Math]::Max(0,[Math]::Round($vram-($usage | Measure-Object DedicatedUsage -Sum).Sum/1GB,2))}else{$null}
        pci = ($id -split '\\')[1]
    }
})

[ordered]@{
    cpu = ($processors.Name | ForEach-Object { $_.Trim() } | Select-Object -Unique) -join ', '
    threads = ($processors | Measure-Object NumberOfLogicalProcessors -Sum).Sum
    cores = ($processors | Measure-Object NumberOfCores -Sum).Sum
    ramGB = [Math]::Round($system.TotalPhysicalMemory / 1GB, 2)
    gpus = $gpus
    copyMBs = [long]$env:CORTES_COPY
    cpuMops = [long]$env:CORTES_CPU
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
    let mut data = vec![1u64; 4 * 1024 * 1024];
    let mut dst = vec![0u64; data.len()];
    let started = std::time::Instant::now();
    for _ in 0..8 {
        dst.copy_from_slice(std::hint::black_box(&data));
        std::mem::swap(&mut data, &mut dst);
    }
    std::hint::black_box(&dst);
    let mb = (256.0 / started.elapsed().as_secs_f64()) as u64;
    let started = std::time::Instant::now();
    let mut result = 1u64;
    for x in &data {
        result = result.wrapping_mul(31).wrapping_add(*x)
    }
    std::hint::black_box(result);
    let ops = (data.len() as f64 / 1e6 / started.elapsed().as_secs_f64()) as u64;
    let status = Command::new(shell)
        .env("CORTES_COPY", mb.to_string())
        .env("CORTES_CPU", ops.to_string())
        .args(["-NoProfile", "-NonInteractive", "-Command", QUERY])
        .env("CORTES_AVX2", avx2.to_string())
        .env("CORTES_FMA", fma.to_string())
        .status()?;
    if !status.success() {
        return Err(io::Error::other("Hardware query failed"));
    }
    Ok(())
}
