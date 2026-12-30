'use strict';
// Records the hash of every tool that ships in this package.
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
function toolsManifest(root){
  const result={};
  (function walk(folder,prefix){
    for(const entry of fs.readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
      const file=path.join(folder,entry.name),name=prefix+entry.name;
      if(entry.isDirectory())walk(file,name+'/');
      else result[name]=createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    }
  })(root,'');
  return result;
}
const writeManifest=resources=>fs.writeFileSync(path.join(resources,'tools-manifest.json'),JSON.stringify(toolsManifest(path.join(resources,'tools')),null,1));
module.exports={toolsManifest,writeManifest};
