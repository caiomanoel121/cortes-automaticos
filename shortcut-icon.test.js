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
