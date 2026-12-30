const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const FX=require('./clip-effects'),S=require('./clip-source'),T=require('./clip-time'),R=require('./test-fixtures/render-args.cjs'),ffmpeg=path.join(__dirname,'tools','ffmpeg.exe');
const video=list=>list.filter(p=>/:v\]trim/.test(p));
test('câmera lenta suave cria quadros só nos trechos lentos que precisam',()=>{
  const cuts=[{start:0,end:2,length:4},{start:2.1,end:3,length:.45},{start:3,end:4},{start:4,end:4.04,length:2,freeze:true}];
  const on=video(S.trimParts(cuts,undefined,{source:30,fps:30}));assert.deepEqual(on.map(p=>/minterpolate/.test(p)),[true,false,false,false]);assert.match(on[0],/trim=duration=4\.000000/);
  assert.ok(!/minterpolate/.test(video(S.trimParts([cuts[0]],undefined,{source:60,fps:30}))[0]),'60 quadros a meia velocidade já dá 30');
  assert.deepEqual(S.trimParts(cuts),S.trimParts(cuts,undefined,null));
});
test('a opção vale para o corte inteiro e fica guardada mesmo sem outra mudança',async()=>{
  const fx=FX.normalize({smooth:true},{start:0,end:9});assert.equal(fx.smooth,true);assert.equal(FX.isEdited(fx),true);
  const full=[{start:0,end:30,outputStart:0}],args=async effects=>{const {calls}=await R.commands({id:1,start:20,end:50,effects},full);return calls.at(-1).join(' ')};
  assert.match(await args({smooth:true,speed:.5}),/setpts=\(PTS-STARTPTS\)\/0\.5,tpad[^;]*minterpolate=fps=30/);assert.doesNotMatch(await args({speed:.5}),/minterpolate/);assert.doesNotMatch(await args({smooth:true,speed:2}),/minterpolate/);
  assert.match(fs.readFileSync(path.join(__dirname,'index.html'),'utf8'),/data-effect="smooth"/);
});
test('a tela calcula quantos segundos lentos o corte tem',()=>{
  const c=x=>({start:0,end:10,pieces:[{id:'a',start:0,end:2,speed:.5},{id:'b',start:2,end:10}],...x});
  assert.equal(T.slowSeconds(c()),4);assert.equal(T.slowSeconds({start:0,end:10,effects:{speed:.5}}),20);assert.equal(T.slowSeconds({start:0,end:10}),0);
});
test('trecho lento e curva continuam com a duração certa e sem quadros repetidos',{skip:!fs.existsSync(ffmpeg)},()=>{
  const count=cuts=>execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=160x90:r=30:d=3','-f','lavfi','-i','sine=d=3','-filter_complex',S.trimParts(cuts,undefined,{source:30,fps:30}).join(';').replaceAll('[0:a]','[1:a]')+';[ac]anullsink','-map','[vc]','-fps_mode','passthrough','-f','framemd5','-']).toString().split('\n').filter(l=>/^0,/.test(l)).map(l=>l.trim().split(/, */).at(-1));
  const slow=count([{start:0,end:1,length:2}]);assert.ok(Math.abs(slow.length-60)<=1,String(slow.length));assert.ok(new Set(slow).size>=56,String(new Set(slow).size));
  const curve=count([{start:0,end:.5,length:.25},{start:.5,end:1,length:1}]);assert.ok(Math.abs(curve.length-38)<=2,String(curve.length));
});
