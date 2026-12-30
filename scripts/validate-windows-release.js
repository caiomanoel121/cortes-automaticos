'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {load} = require('js-yaml');
const {version,build} = require('../package.json');

const output = path.resolve(process.argv[2] || 'release');
const resources = path.join(output,'win-unpacked','resources');
const name = build.win.artifactName.replace('${version}',version).replace('${ext}','exe');
const setup = path.join(output,name);
const stat = fs.statSync(setup);
const feed = load(fs.readFileSync(path.join(resources,'app-update.yml'),'utf8'));
const manifest = load(fs.readFileSync(path.join(output,'latest.yml'),'utf8'));
const entry = manifest.files?.find(file => file.url === name);
assert.equal(feed.provider,build.publish.provider);
assert.equal(feed.owner,build.publish.owner);
assert.equal(feed.repo,build.publish.repo);
assert.equal(manifest.version,version);
assert.equal(manifest.path,name);
assert.ok(entry,'Instalador ausente no manifesto.');
assert.equal(entry.size,stat.size);
assert.ok(fs.statSync(setup+'.blockmap').size > 0,'Blockmap vazio.');
for (const file of ['tools/clipsai_transcribe.py','cortes-engine.exe','tools/deep-filter.exe','speech.exe','selector.exe','hardware.exe','licencas/GPL-3.0.txt',
  'tools/whisper/Release/whisper-cli.exe','tools/whisper/Release/whisper.dll','tools/whisper/Release/ggml-cpu-x64.dll','tools/whisper-vulkan/1.9.5/ggml-vulkan.dll','face-assets/yunet.onnx','face-assets/modnet.onnx','face-assets/runtime/node_modules/onnxruntime-node/package.json']) {
  assert.ok(fs.existsSync(path.join(resources,file)),'Ausente no instalador: '+file);
}

assert.deepEqual(JSON.parse(fs.readFileSync(path.join(resources,'tools-manifest.json'),'utf8')),
  require('./tools-manifest.cjs').toolsManifest(path.join(resources,'tools')),'A lista de componentes não corresponde ao pacote.');

const hash = createHash('sha512');
fs.createReadStream(setup).on('error',error => {throw error;})
  .on('data',buffer => hash.update(buffer))
  .on('end',() => {
    const checksum = hash.digest('base64');
    assert.equal(entry.sha512,checksum);
    assert.equal(manifest.sha512,checksum);
    console.log('Instalador, manifesto, alinhador e configuração de atualização conferidos para '+version+'.');
  });

