'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {build}=require('./package.json');

test('o atalho usa um arquivo de ícone próprio, para o Windows não mostrar a logo antiga guardada',()=>{
  const icon=build.extraResources.find(item => item.from === 'build/icon.ico');
  assert.equal(icon?.to,'logo-c-fatiado.ico');
  const script=fs.readFileSync('build/installer.nsh','utf8'),links=script.match(/^\s*CreateShortCut .+$/gm);
  assert.equal(links.length,2);
  for(const link of links)assert.match(link,/"\$INSTDIR\\Iniciar\.exe" "" "\$INSTDIR\\resources\\logo-c-fatiado\.ico" 0/);
  assert.match(fs.readFileSync('scripts/pack-rescue.cjs','utf8'),/'\/win32icon:'\+path\.resolve\('build\/icon\.ico'\)/);
});
test('a transcrição pelo processador entra no instalador',()=>{
  const fs=require('node:fs'),path=require('node:path'),read=f=>fs.readFileSync(path.join(__dirname,f),'utf8');
  const tools=JSON.parse(read('package.json')).build.extraResources.find(r=>r.from==='tools');
  assert.ok(tools.filter.includes('whisper/Release/whisper-cli.exe'));
  assert.match(read('setup.ps1'),/\$release = Join-Path \$whisper 'Release'/,'o setup salva onde o empacotador procura');
  assert.match(read('setup.ps1'),/Copy-Item -Destination \$release -Force/);
  assert.match(read('scripts/validate-windows-release.js'),/tools\/whisper\/Release\/whisper-cli\.exe/,'sem ela a publicação para');
});
test('a janela e o botão fixado na barra de tarefas usam o arquivo de ícone próprio',()=>{
  const main=fs.readFileSync('electron-main.js','utf8');
  assert.match(main,new RegExp("setAppUserModelId\\('"+build.appId.replaceAll('.','\\.')+"'\\)"));
  assert.match(main,/logo-c-fatiado\.ico/);
  assert.equal(main.match(/new BrowserWindow\(\{\s*(?:icon:APP_ICON|\.\.\.)/g)?.length,2);
  assert.match(main,/setAppDetails\(\{appId:APP_ID,appIconPath:APP_ICON,appIconIndex:0,/);
});
test('o atalho já fixado do próprio app ganha a logo nova; os outros ficam como estão',()=>{
  const {refreshPinned}=require('./taskbar-icon'),exe='C:\\App\\Cortes Automaticos.exe',icon='C:\\App\\resources\\logo-c-fatiado.ico',done=[];
  const links={'a.lnk':{target:exe.toLowerCase(),icon:'',iconIndex:0},'b.lnk':{target:'C:\\outro.exe'},'c.lnk':{target:exe,icon,appUserModelId:'id'}};
  const shell={readShortcutLink:f=>{const l=links[f.split(/[\\/]/).at(-1)];if(!l)throw Error('ilegível');return l},writeShortcutLink:(f,op,o)=>{done.push([f.split(/[\\/]/).at(-1),op,o]);return true}};
  refreshPinned({shell,folder:'pasta',names:['a.lnk','b.lnk','c.lnk','ruim.lnk','x.txt'],exe,icon,appId:'id'});
  assert.deepEqual(done,[['a.lnk','update',{target:exe.toLowerCase(),icon,iconIndex:0,appUserModelId:'id'}]]);
  assert.ok(build.files.includes('taskbar-icon.js'));
  assert.match(fs.readFileSync('electron-main.js','utf8'),/refreshPinned\(/);
});
