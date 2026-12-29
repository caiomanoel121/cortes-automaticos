const fs=require('node:fs'),path=require('node:path');
const out='release/tauri-stage';
fs.mkdirSync(out,{recursive:true});
const copy=(from,to=path.basename(from))=>fs.copyFileSync(from,path.join(out,to));
for(const file of [...require('../package.json').build.files,'lab-host.cjs','lab-bridge.cjs','speech-cache.cjs','diagnostics.cjs','diag-ui.js','diag-ui.css'])copy(file);
copy('motor/target/release/cortes-engine.exe');
copy('desktop/target/'+(process.argv[2]||'debug')+'/hardware.exe');
const index=path.join(out,'index.html');
fs.writeFileSync(index,fs.readFileSync(index,'utf8').replace('</head>','<link rel="stylesheet" href="/diag-ui.css"><script defer src="/diag-ui.js"></script></head>'));
copy('desktop/target/'+(process.argv[2]||'debug')+'/WebView2Loader.dll');
copy('desktop/target/'+(process.argv[2]||'debug')+'/cortes-desktop.exe');
fs.cpSync('tools',out+'/tools',{recursive:true,filter:f=>fs.statSync(f).isDirectory()||/\.(py|exe|dll)$/i.test(f)});
const list=fs.readdirSync(out,{recursive:true}).sort((a,b)=>b.length-a.length);
const lines=list.map(f=>{
 if(!/^[\w.\\ -]+$/.test(f))throw Error(f);
 return (fs.statSync(path.join(out,f)).isDirectory()?'RMDir':'Delete')+' "$INSTDIR\\'+f+'"';
});
fs.writeFileSync('release/remove-files.nsh',lines.join('\r\n')+'\r\n');
