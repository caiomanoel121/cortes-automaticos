'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'../face-assets');
fs.mkdirSync(root,{recursive:true});
process.chdir(root);
fs.writeFileSync('.gitignore','*\n');
fs.writeFileSync('package.json','{"private":true}\n');
execFileSync('cmd.exe',['/d','/c','npm.cmd install --ignore-scripts --no-fund --no-audit onnxruntime-node@1.22.0'],{stdio:'inherit'});
const base = 'models/face_detection_yunet/';
function download(url,file) {
  if (!fs.existsSync(file)) execFileSync('curl.exe',['-fsSL',url,'-o',file]);
}
download('https://media.githubusercontent.com/media/opencv/opencv_zoo/main/'+base+'face_detection_yunet_2023mar.onnx','yunet.onnx');
download('https://raw.githubusercontent.com/opencv/opencv_zoo/main/'+base+'LICENSE','LICENSE-YuNet');
download('https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/LICENSE','LICENSE-ORT');
for (const file of ['onnxruntime-common/package.json','onnxruntime-common/dist/cjs',
  'onnxruntime-node/package.json','onnxruntime-node/dist','onnxruntime-node/bin/napi-v6/win32/x64']) {
  fs.cpSync('node_modules/'+file,'runtime/node_modules/'+file,{recursive:true});
}
if (require('node:crypto').createHash('sha256').update(fs.readFileSync('yunet.onnx')).digest('hex') !==
  '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4') throw Error('YuNet inválido');
