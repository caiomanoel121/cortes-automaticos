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
