const os = require('node:os');
const path = require('node:path');
const {performance} = require('node:perf_hooks');
const {spawn,execFile} = require('node:child_process');
const {createInterface} = require('node:readline');

const browserProcess = /^(?:chrome|chromium|firefox|msedge|brave|vivaldi|opera|waterfox|librewolf|iexplore)(?:#\d+)?$/i;
const ollamaProcess = /^ollama(?:[ -][^#]+)?(?:#\d+)?$/i;
const powershell = path.join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const monitorScript = [
  '$ErrorActionPreference = "Stop"',
  'while ($true) {',
  '  try {',
  '    $raw = @(Get-CimInstance -ClassName Win32_PerfRawData_PerfProc_Process -Property IDProcess,CreatingProcessID,Name,WorkingSetPrivate,PercentProcessorTime,Timestamp_Sys100NS,ElapsedTime)',
  '    if ($raw.Count -eq 0) { [Console]::WriteLine("null"); break }',
  '    $stamp = [string]$raw[0].Timestamp_Sys100NS',
  '    $processes = @(foreach ($row in $raw) {',
  '      if ($row.IDProcess -gt 0 -and $row.Name -ne "_Total") {',
  '        ,@([int]$row.IDProcess,[int]$row.CreatingProcessID,[string]$row.Name,[long]$row.WorkingSetPrivate,[string]$row.PercentProcessorTime,[string]$row.ElapsedTime)',
  '      }',
  '    })',
  '    $engines = $null',
  '    try {',
  '      $gpu = @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Property Name,UtilizationPercentage)',
  '      if ($gpu.Count -gt 0) {',
  '        $engines = @(foreach ($engine in $gpu) {',
  '          if ($engine.UtilizationPercentage -gt 0 -and $engine.Name -match "^pid_(\\d+)_(.+)$") {',
  '            ,@([int]$Matches[1],[string]$Matches[2],[double]$engine.UtilizationPercentage)',
  '          }',
  '        })',
  '      }',
  '    } catch {}',
  '    $vram = $null',
  '    try {',
  '      $mem = @(Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -Property Name,DedicatedUsage -ErrorAction Stop)',
  '      if ($mem.Count) { $vram = @(foreach ($m in $mem) {if ($m.Name -match "^pid_([0-9]+)_") { ,@([int]$Matches[1],[long]$m.DedicatedUsage) }}) }',
  '    } catch {}',
  '    [Console]::WriteLine((ConvertTo-Json -InputObject @{stamp=$stamp;processes=$processes;engines=$engines;vram=$vram} -Depth 4 -Compress))',
  '    Start-Sleep -Milliseconds 1600',
  '  } catch { [Console]::WriteLine("null"); break }',
  '}'
].join('\n');

const percent = value => Math.round(Math.max(0,Math.min(100,value))*10)/10;
const numeric = value => typeof value === 'string' && /^\d+$/.test(value);

function processReading(current,previous,rootId,collectorId,cores,scope = 'app') {
  if (!Array.isArray(current?.processes)) return null;
  const indexed = new Map();
  const children = new Map();
  for (const row of current.processes) {
    const [id,parent] = row;
    indexed.set(id,row);
    if (!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(row);
  }
  if (!indexed.has(rootId)) return null;

  const excluded = new Set([collectorId].flat());
  const ids = new Set([rootId]);
  const queue = [rootId];
  for (const parent of queue) {
    const parentStart = indexed.get(parent)[5];
    for (const [id,,name,,,started] of children.get(parent) || []) {
      if (excluded.has(id) || ids.has(id) || browserProcess.test(name) || (scope === 'app' && ollamaProcess.test(name))) continue;
      if (numeric(started) && numeric(parentStart) && BigInt(started) < BigInt(parentStart)) continue;
      ids.add(id);
      queue.push(id);
    }
  }

  let ramUsed = 0;
  let totalCpu = 0n;
  const prior = new Map((previous?.processes || []).map(row => [row[0],row]));
  const elapsed = numeric(current.stamp) && numeric(previous?.stamp) ?
    BigInt(current.stamp)-BigInt(previous.stamp) : 0n;
  for (const id of ids) {
    const row = indexed.get(id);
    ramUsed += Number.isFinite(row[3]) && row[3] > 0 ? row[3] : 0;
    if (elapsed <= 0n || !numeric(row[4])) continue;
    const old = prior.get(id);
    const nextTicks = BigInt(row[4]);
    if (old?.[5] === row[5] && numeric(old?.[4])) {
      const difference = nextTicks-BigInt(old[4]);
      if (difference > 0n) totalCpu += difference;
    } else if (numeric(row[5]) && BigInt(row[5]) >= BigInt(previous.stamp)) {
      totalCpu += nextTicks;
    }
  }

  let gpu = null;
  if (Array.isArray(current.engines)) {
    const activeEngines = new Map();
    for (const [id,engine,usage] of current.engines) {
      if (!ids.has(id) || !Number.isFinite(usage)) continue;
      activeEngines.set(engine,(activeEngines.get(engine) || 0)+usage);
    }
    gpu = percent(Math.max(0,...activeEngines.values()));
  }
  return {
    cpu:elapsed > 0n ? percent(Number(totalCpu)/Number(elapsed)*100/cores) : null,
    ...(Object.hasOwn(current,'vram')?{vramUsed:Array.isArray(current.vram)?current.vram.reduce((sum,[pid,n])=>ids.has(pid)&&Number.isFinite(n)&&n>=0?sum+n:sum,0):null}:{}),
    gpu,ramUsed,processCount:ids.size
  };
}

function performanceMonitor({ollamaPort = 11434} = {}) {
  const cores = Math.max(1,os.cpus().length);
  let previousCounters;
  let counters;
  let worker;
  let idleTimer;
  let retryAt = 0;
  let ollamaCounters;
  let ollamaPid = null;
  let ollamaEnabled = false;
  let resolver;
  let nextLookup = 0;
  let fallbackCpu = null;
  let fallbackTime = performance.now();
  let fallbackUsage = process.cpuUsage();

  function stop() {
    clearTimeout(idleTimer);
    const child = worker;
    worker = null;
    counters = null;
    previousCounters = null;
    if (child?.exitCode === null) child.kill();
    const lookup = resolver;
    resolver = null;
    if (lookup?.exitCode === null) lookup.kill();
    ollamaCounters = null;
    ollamaPid = null;
    nextLookup = 0;
  }

  function ensureOllamaPid(now) {
    if (process.platform !== 'win32' || resolver || now < nextLookup ||
        !Number.isInteger(ollamaPort) || ollamaPort < 1 || ollamaPort > 65535) return;
    nextLookup = now+8000;
    const script = [
      '$sockets = @(Get-NetTCPConnection -State Listen -LocalPort '+ollamaPort+' -ErrorAction SilentlyContinue)',
      '$listener = $sockets | Where-Object LocalAddress -eq "127.0.0.1" | Select-Object -First 1',
      'if (!$listener) { $listener = $sockets | Where-Object { $_.LocalAddress -in "0.0.0.0","::","::1" } | Select-Object -First 1 }',
      'if ($listener) { [Console]::WriteLine($listener.OwningProcess) }'
    ].join('\n');
    const child = execFile(powershell,['-NoProfile','-NonInteractive','-Command',script],
      {windowsHide:true,timeout:6000,maxBuffer:8192},(error,stdout) => {
        if (resolver !== child) return;
        resolver = null;
        const pid = error ? NaN : Number(stdout.trim());
        const identified = Number.isSafeInteger(pid) && pid > 0 ? pid : null;
        if (identified !== ollamaPid) ollamaCounters = null;
        ollamaPid = identified;
      });
    resolver = child;
  }

  function ensureWorker(now) {
    if (process.platform !== 'win32' || retryAt > now) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(stop,8000);
    idleTimer.unref();
    if (worker) return;
    const child = spawn(powershell,['-NoProfile','-NonInteractive','-Command',monitorScript],
      {windowsHide:true,stdio:['ignore','pipe','ignore']});
    worker = child;
    const lines = createInterface({input:child.stdout});
    lines.on('line',line => {
      if (worker !== child || line === 'null') return;
      try {
        const next = JSON.parse(line);
        const ignored = [child.pid,resolver?.pid];
        const timestamp = Date.now();
        const reading = processReading(next,previousCounters,process.pid,ignored,cores);
        if (reading) counters = {...reading,at:timestamp};
        if (ollamaEnabled && ollamaPid) {
          const root = next.processes?.find(row => row[0] === ollamaPid);
          const service = root && ollamaProcess.test(root[2]) ?
            processReading(next,previousCounters,ollamaPid,ignored,cores,'ollama') : null;
          ollamaCounters = service ? {...service,at:timestamp} : null;
        }
        previousCounters = next;
      } catch {}
    });
    const ended = () => {
      lines.close();
      if (worker === child) {
        worker = null;
        previousCounters = null;
        retryAt = Date.now()+60000;
      }
    };
    child.once('error',ended);
    child.once('exit',ended);
  }

  function sample({includeOllama = false} = {}) {
    const at = Date.now();
    ollamaEnabled = includeOllama;
    if (includeOllama) ensureOllamaPid(at);
    else ollamaCounters = null;
    const now = performance.now();
    const duration = now-fallbackTime;
    if (duration >= 400) {
      const latest = process.cpuUsage();
      const elapsed = latest.user+latest.system-fallbackUsage.user-fallbackUsage.system;
      fallbackCpu = percent(elapsed/(duration*1000)*100/cores);
      fallbackUsage = latest;
      fallbackTime = now;
    }
    ensureWorker(at);
    const total = os.totalmem();
    const app = counters && at-counters.at < 7500 ? counters : null;
    const ramUsed = app?.ramUsed ?? process.memoryUsage.rss();
    const service = includeOllama && ollamaCounters && at-ollamaCounters.at < 7500 ? ollamaCounters : null;
    return {at,cpu:app ? app.cpu : fallbackCpu,gpu:app?.gpu ?? null,
      ram:total > 0 ? percent(ramUsed/total*100) : null,ramUsed,ramTotal:total,vramUsed:app?.vramUsed??null,
      scope:app ? 'app' : 'main',processCount:app?.processCount ?? 1,
      ollama:service ? {cpu:service.cpu,gpu:service.gpu,ramUsed:service.ramUsed,vramUsed:service.vramUsed??null,
        ram:total > 0 ? percent(service.ramUsed/total*100) : null,processCount:service.processCount} : null};
  }
  return {sample,close:stop};
}

module.exports = {performanceMonitor,processReading};
