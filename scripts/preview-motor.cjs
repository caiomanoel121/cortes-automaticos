// Reuse the stock 0.5.0 Electron runtime and its production dependencies.
const fs=require('node:fs'),path=require('node:path');
const base=path.resolve(process.argv[2]);
const asar=require(require.resolve('@electron/asar',{paths:[base]}));
const source=path.join(base,'release/stable050/win-unpacked');
const out=path.resolve('release/motor-preview');
const stage=fs.mkdtempSync(path.resolve('release/stage-'));
const app='app.asar';
const resources=path.join(out,'resources');
async function build(){
 asar.extractAll(path.join(source,'resources',app),stage);
 const pkg=require('../package.json');
 for(const file of pkg.build.files){
  if(typeof file==='string'&&fs.statSync(file,{throwIfNoEntry:false})?.isFile())fs.copyFileSync(file,path.join(stage,file));
 }
 const main=path.join(stage,'electron-main.js');
 const code=fs.readFileSync(main,'utf8')
 .replace("app.getPath('appData'),'cortes-automaticos'","app.getPath('appData'),'cortes-motor-preview'")
 .replace('function startAppUpdates() {',"function startAppUpdates() { reportUpdate('unavailable'); return;")
 .replaceAll('Cortes Automáticos - Dados','Motor Preview - Dados');
 if(!code.includes('cortes-motor-preview')||!code.includes("startAppUpdates() { reportUpdate('unavailable'); return;"))throw Error('preview isolation');
 fs.writeFileSync(main,code);
 fs.cpSync(source,out,{recursive:true,filter:p=>!['app.asar','previous.asar','repair.asar','app-update.yml','Iniciar.exe'].includes(path.basename(p))});
 fs.copyFileSync('motor/target/release/cortes-engine.exe',path.join(resources,'cortes-engine.exe'));
 await asar.createPackage(stage,path.join(resources,app));
 for(const name of ['native-energy.js','server.js','index.html','video-process.js','audio-hooks.js']){
 if(!asar.extractFile(path.join(resources,app),name).equals(fs.readFileSync(name)))throw Error(name);
 }
 console.log(out);
}
build().catch(e=>{console.error(e);process.exitCode=1});
