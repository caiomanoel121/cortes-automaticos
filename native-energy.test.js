const {test}=require('node:test'),assert=require('node:assert/strict');
const {nativeEnergy,binary}=require('./native-energy');
test('cancelar antes de iniciar o leitor',async()=>{
 await assert.rejects(nativeEnergy('missing.wav',AbortSignal.abort()),{name:'AbortError'});
});
test('motor rejeita arquivo inválido',{skip:!require('node:fs').existsSync(binary)},async()=>{
 await assert.rejects(nativeEnergy(__filename),{code:1});
});
