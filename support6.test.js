const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const support=require('./support-log');
test('12 trechos avançam sem recuar ao reiniciar cada arquivo',()=>{
 const values=[];
 for(let offset=0;offset<12;offset+=4){
  const line=support.batchProgress(offset,4,12,p=>values.push(p));
  for(let i=0;i<4;i++)['progress = 10%','progress = 100%','output_json: saving output to'].forEach(line);
 }
 assert.equal(values.at(-1),100);
 assert.equal(values[16],50);
 assert.deepEqual(values,[...values].sort((a,b)=>a-b));
});
test('logs omitindo caminhos, URLs, tokens e texto livre',()=>{
 process.env.CORTES_APP_DATA=fs.mkdtempSync(path.join(require('os').tmpdir(),'rc6-'));
 support.log('transcribe',Error('timeout https://private.invalid?token=secret C:/private'),70,9,12);
 const raw=fs.readFileSync(path.join(support.folder(),'cortes.log'),'utf8');
 assert.doesNotMatch(raw,/private|secret/);
 assert.equal(JSON.parse(raw).part,9);
 fs.rmSync(process.env.CORTES_APP_DATA,{recursive:true});
});
