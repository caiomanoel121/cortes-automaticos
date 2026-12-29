const path = require('node:path');
const {spawn,execFile} = require('node:child_process');

function runTool(toolsDirectory,exe,args,onLine,envOverrides = null,videoJob = null,cwd) {
  return new Promise((resolve, reject) => {
    const signal = videoJob?.controller.signal;
    signal?.throwIfAborted();
    if (exe === process.env.CORTES_CLIPSAI_PYTHON) {
      const pathKey = Object.keys(process.env).find(key => key.toLowerCase() === 'path') || 'PATH';
      envOverrides = { ...envOverrides, [pathKey]: toolsDirectory + path.delimiter + (process.env[pathKey] || '') };
    }
    const child = spawn(exe, args, { windowsHide: true, shell: false, cwd, ...(envOverrides ? { env: { ...process.env, ...envOverrides } } : {}) });
    if(child.pid){
      try{
        const pref=JSON.parse(process.env.CORTES_AI_PERFORMANCE||'{}');
        if(pref.profile==='light'||pref.profile==='custom'&&pref.priority==='low'){
          const os=require('node:os');os.setPriority(child.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);
        }
      }catch{}
    }
    if (videoJob) videoJob.child = child;
    const recentErrors = [];
    let explicitError;
    const recordError = line => {
      if (line.startsWith('ERROR: ')) explicitError = line;
      recentErrors.push(line.slice(0,1200));
      if (recentErrors.length > 4) recentErrors.shift();
    };
    let progressError;
    const whisper=/^whisper(?:-cli)?(?:\.exe)?$/i.test(path.basename(exe));
    const idle=whisper && setTimeout(()=>{
      progressError=new Error('Tempo limite do Whisper sem resposta. Tente novamente com menos trechos e envie o log em Notificações.');
      stopVideoProcess(child);
    },args.includes('--no-gpu')?600000:240000);
    child.once('close',()=>clearTimeout(idle));
    const report = line => {
      if (signal?.aborted || progressError || !onLine) return;
      try { onLine(line); }
      catch (error) {
        progressError = error instanceof Error ? error : new Error(String(error));
        stopVideoProcess(child);
      }
    };
    const consume = (stream, isErr) => {
      let pending = '';
      stream.setEncoding('utf8');
      stream.on('data', chunk => {
        if(idle && !progressError)idle.refresh();
        pending += chunk;
        const lines = pending.split(/\r?\n/); pending = lines.pop() || '';
        for (const line of lines) { if (isErr) recordError(line); report(line); }
      });
      stream.on('end', () => { if (pending) { if (isErr) recordError(pending); report(pending); } });
    };
    consume(child.stdout, false); consume(child.stderr, true);
    child.on('error', err => reject(new Error(`Não consegui iniciar ${path.basename(exe)}. ${err.message}`)));
    child.on('close', code => {
      if (videoJob) videoJob.child = null;
      if (signal?.aborted) return reject(signal.reason);
      if (progressError) return reject(progressError);
      if (code !== 0) {
        const message = explicitError || recentErrors.join(' ');
        const status = process.platform === 'win32' && (code < 0 || code > 255) ? '0x' + (code >>> 0).toString(16).toUpperCase() : code;
        return reject(new Error([message.slice(0, 575), 'Código de saída: ' + status + '.'].filter(Boolean).join(' ')));
      }
      resolve();
    });
  });
}
function stopVideoProcess(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => {
      if (error && child.exitCode === null && child.signalCode === null) child.kill();
    });
  } else {
    child.kill();
  }
}
const hardwareEncoders = [
  ['GPU AMD AMF',['-c:v','h264_amf','-quality','speed','-rc','cqp','-qp_i','22','-qp_p','24','-pix_fmt','nv12']],
  ['GPU NVIDIA NVENC',['-c:v','h264_nvenc','-preset','p3','-rc','constqp','-qp','23','-pix_fmt','nv12']],
  ['GPU Intel Quick Sync',['-c:v','h264_qsv','-preset','veryfast','-global_quality','23','-pix_fmt','nv12']],
  ['GPU Windows Media Foundation',['-c:v','h264_mf','-hw_encoding','1','-rate_control','quality','-quality','72','-pix_fmt','nv12']]
];

function createVideoEncoder() {
  let preferred,lastEncoder;
  return async (run,before,after,{fast,encoder:choice="auto",device=-1,threads,signal,onEncoder,limitCpu = false,encode}) => {
    const key=choice+':'+device;
    if(lastEncoder!==key){preferred=undefined;lastEncoder=key;}
    const render = encode || (args => run([...before,...args,...after]));
    if (fast && preferred === undefined) {
      for (const original of hardwareEncoders) {
        const encoder=choice==='nvenc'&&original[1].includes('h264_nvenc')&&Number.isInteger(device)&&device>=0&&device<16?
          [original[0]+' · GPU '+device,[...original[1],'-gpu',String(device)]]:original;
        if(choice!=='auto'&&!encoder[1].includes('h264_'+choice))continue;
        signal.throwIfAborted();
        try {
          await run(['-nostdin','-v','error','-f','lavfi','-i','testsrc2=s=1920x1080:r=30',
            '-frames:v','2',...encoder[1],'-f','null','-']);
          preferred = encoder;
          break;
        } catch { signal.throwIfAborted(); }
      }
      preferred ??= null;
    }
    if (fast && preferred) {
      try {
        await render(preferred[1]);
        onEncoder?.(preferred[0]);
        return;
      } catch { signal.throwIfAborted(); }
    }
    const cpuArgs = ['-c:v','libx264','-preset','veryfast','-crf','22'];
    if (fast || limitCpu) cpuArgs.push('-threads',String(threads));
    await render(cpuArgs);
    if (fast) preferred = null;
    onEncoder?.('CPU · H.264');
  };
}

module.exports = {runTool,stopVideoProcess,createVideoEncoder};
