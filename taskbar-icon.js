'use strict';
const path=require('node:path'),fs=require('node:fs');
// Quem fixou o app na barra de tarefas aponta para o .exe, e o Windows guarda a figura antiga dele.
function refreshPinned({shell,folder,names,exe,icon,appId}){
  try{names??=fs.readdirSync(folder)}catch{return}
  for(const name of names){
    if(!/\.lnk$/i.test(name))continue;
    try{
      const file=path.join(folder,name),link=shell.readShortcutLink(file);
      if(link.target?.toLowerCase()!==exe.toLowerCase()||(link.icon===icon&&link.appUserModelId===appId))continue;
      shell.writeShortcutLink(file,'update',{target:link.target,icon,iconIndex:0,appUserModelId:appId});
    }catch{}
  }
}
module.exports={refreshPinned};
