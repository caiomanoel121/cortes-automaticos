'use strict';
const fs=require('node:fs'),path=require('node:path');
// Programs cannot run from inside app.asar. The installer keeps them in resources.
const packed=/\.asar$/i.test(__dirname);
const root=packed ? process.resourcesPath : __dirname;
function program(name){
  const places=[path.join(root,name)];
  if(!packed)places.push(...['desktop','motor'].map(dir=>path.join(__dirname,dir,'target/release',name)));
  return places.find(file=>fs.existsSync(file)) || places[0];
}
// Windows may name one folder in two ways, such as RUNNER~1 and runneradmin.
function sameFolder(a,b){
  const full=dir=>{try{return fs.realpathSync.native(dir).toLowerCase()}catch{return path.resolve(dir).toLowerCase()}};
  return full(a)===full(b);
}
module.exports={root,program,sameFolder};
