const {setTimeout:delay} = require('node:timers/promises');

function failure(error) {
  const msg = String(error.message || error);
  if (/ENOSPC|disk full|no space left|not enough space|espaço (insuficiente|suficiente)/i.test(msg))
    return 'Sem espaço para concluir. Libere espaço na pasta dos modelos ou escolha outro disco.';
  if (/EACCES|EPERM|permission denied|access is denied|acesso negado/i.test(msg))
    return 'Sem permissão para gravar. Escolha uma pasta de modelos com acesso de escrita.';
  if (/manifest.*(not found|does not exist)|HTTP 404/i.test(msg))
    return 'Modelo indisponível. Confira a versão do Ollama ou selecione outro modelo.';
  if (/terminated|digest mismatch|checksum mismatch|no such host|ENOTFOUND|EAI_AGAIN|fetch failed|unexpected (end|eof)|timeout|timed out|ECONN|EPIPE|ENET|ETIMEDOUT|socket|connection reset|HTTP (408|429|5\d\d)|interrompid|UND_ERR/i.test(msg+' '+error.cause?.code)) return null;
  return msg;
}

async function readProgress(request,progress) {
  const controller = new AbortController();
  // Limit inactivity, not total transfer time. Large models may take hours.
  const timer = setTimeout(()=>controller.abort(),180000);
  try {
    const response = await request(controller.signal);
    if (!response.ok || !response.body) {
      const detail = await response.json().catch(()=>null);
      throw Error('Ollama HTTP '+response.status+(detail?.error ? ' '+detail.error : ''));
    }
    const decoder = new TextDecoder();
    let pending = '';
    function parse(line) {
      if(!line.trim()) return false;
      const item = JSON.parse(line);
      if(item.error) throw Error(String(item.error));
      if(item.status==='success') return true;
      progress(item.status || 'Baixando modelo…',item.total>0 ? Math.min(99,Math.floor(100*(item.completed||0)/item.total)) : undefined);
      return false;
    }
    for await(const chunk of response.body) {
      timer.refresh();
      pending += decoder.decode(chunk,{stream:true});
      const lines = pending.split('\n');
      pending = lines.pop();
      if(lines.some(parse)) return;
    }
    if(!parse(pending+decoder.decode())) throw Error('Download interrompido');
  } catch(error) {
    if(controller.signal.aborted || error instanceof SyntaxError) throw Error('Download interrompido');
    throw error;
  } finally { clearTimeout(timer); controller.abort(); }
}

async function download({request,connect,installed,progress,wait=delay,closing=()=>false}) {
  for(let attempt=1;attempt<=4;attempt++) {
    if(closing()) throw Error('O aplicativo está fechando.');
    try {
      if(!await connect()) throw Error('O serviço de IA local está indisponível. Tente a configuração automática.');
      await readProgress(request,progress);
      return;
    } catch(error) {
      const message=failure(error);
      if(message) throw Error(message);
      if(closing()) throw error;
      if(!/digest mismatch|checksum mismatch/i.test(error.message) && await installed().catch(()=>false)) return;
      if(attempt===4) throw Error('Download interrompido após 4 tentativas. Confira a conexão, o serviço Ollama e o espaço na pasta dos modelos. Tente novamente.');
      const seconds=2**attempt;
      progress('Conexão interrompida. Tentativa '+(attempt+1)+'/4 em '+seconds+' s…');
      await wait(seconds*1000);
    }
  }
}
module.exports={download};
// Restart the Ollama pull after a pause so its own partial blob cache can resume.
function transfer(){
  let gate,release,request;
  return {
    get paused(){return !!gate},
    pause(){
      if(gate)return;
      gate=new Promise(resolve=>{release=resolve});
      request?.abort();
    },
    resume(){if(gate){gate=null;release();}},
    async run(start){
      for(;;){
        if(gate)await gate;
        const ctl=request=new AbortController();
        try{return await start(ctl.signal)}
        catch(error){if(!ctl.signal.aborted)throw error}
        finally{request=null;}
      }
    }
  };
}
module.exports.transfer=transfer;
