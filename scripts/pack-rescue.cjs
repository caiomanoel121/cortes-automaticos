const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
module.exports=async({appOutDir})=>{
 const folder=path.join(appOutDir,'resources');
 const current=path.join(folder,'app.asar'),old=path.join('build','rescue','previous.asar');
 if(hash(old)!=='9CEDE0DA7117EBE9BB6E1DE5F6FE3DE000BB6A1D56DBFD2E1822EB0FCA37D0C1')throw Error('Base anterior inválida');
 fs.copyFileSync(old,path.join(folder,'previous.asar'));
 fs.copyFileSync(current,path.join(folder,'repair.asar'));
 const code=fs.readFileSync('build/StartPilot.cs','utf8').replace('CURRENT_HASH',hash(current)).replace('PREVIOUS_HASH',hash(old));
 const temp=path.join(appOutDir,'StartPilot.cs');
 fs.writeFileSync(temp,'\ufeff'+code);
 try{execFileSync(path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/target:winexe','/out:'+path.join(appOutDir,'Iniciar.exe'),temp],{stdio:'inherit'});}
 finally{fs.unlinkSync(temp)}
};
