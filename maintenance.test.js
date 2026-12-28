'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { register, cacheUsage } = require('./maintenance');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cortes-maintenance-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'miniaturas', randomUUID());
  await fs.mkdir(dir, { recursive: true });
  const first = path.join(dir, 'a'.repeat(64) + '.jpg');
  const last = path.join(dir, 'b'.repeat(64) + '.jpg');
  await fs.writeFile(first, 'old');
  await fs.utimes(first, 100, 100);
  await fs.writeFile(last, 'new');
  return { root, dir, first, last };
}

test('Only generated JPEGs count toward the budget, oldest first', async t => {
  const {root, dir, first, last} = await fixture(t);
  for (const name of ['original.mp4', 'cover.jpg', 'a'.repeat(64)+'.jpg.tmp']) {
    await fs.writeFile(path.join(dir, name), 'keep');
  }
  assert.equal((await cacheUsage(root)).bytes, 6);
  assert.equal((await cacheUsage(root, 3)).removed, 3);
  await assert.rejects(fs.stat(first), {code:'ENOENT'});
  assert.equal(await fs.readFile(last, 'utf8'), 'new');
  assert.equal((await cacheUsage(root, 0)).removed, 3);
  assert.equal((await fs.readdir(dir)).length, 3);
});

test('Ignores project directories redirected to other locations', async t => {
  const {root} = await fixture(t);
  const outside = path.join(root, 'outside');
  await fs.mkdir(outside);
  const file = path.join(outside, 'c'.repeat(64)+'.jpg');
  await fs.writeFile(file, 'keep');
  const link = path.join(root,'miniaturas',randomUUID());
  try { await fs.symlink(outside, link, 'junction'); }
  catch (error) {
    if (error.code !== 'EPERM') throw error;
    // Restricted runners cannot create junctions. Simulate their lstat result.
    await fs.mkdir(link);
    const original = fs.lstat;
    t.mock.method(fs, 'lstat', async name => name === link ?
      {isDirectory:()=>false, isSymbolicLink:()=>true} : original(name));
    const read = fs.readdir;
    t.mock.method(fs, 'readdir', async name => {
      assert.notEqual(name, link);
      return read(name);
    });
  }
  await cacheUsage(root, 0);
  assert.equal(await fs.readFile(file, 'utf8'), 'keep');
});

test('IPC validates callers and limits, persists settings and enforces them on startup', async t => {
  const {root, first} = await fixture(t);
  const sender = {mainFrame:{}};
  const event = {sender, senderFrame:sender.mainFrame};
  let invoke;
  const setup = () => register({
    app:{getPath:()=>root,getVersion:()=>'test'}, mainWindow:{webContents:sender},
    ipcMain:{handle:(name, fn)=>{assert.equal(name,'app:maintenance'); invoke=fn;}},
    dataRoot:root, toolsDirectory:root, paths:()=>({ videosDir:root, aiModelsDir:root })
  });
  setup();
  await assert.rejects(invoke({}, 'clear'));
  await assert.rejects(invoke({sender, senderFrame:{}}, 'clear'));
  await assert.rejects(invoke(event,'startup'));
  await assert.rejects(invoke(event,'save',{limit:0}));
  assert.equal((await invoke(event,'check')).bytes, 6);
  assert.equal((await invoke(event,'save',{limit:1})).limit, 1);
  await fs.writeFile(first, Buffer.alloc(2 ** 20 + 1));
  setup();
  const result = await invoke(event,'check');
  assert.equal(result.limit, 1);
  assert.ok(result.bytes <= 2 ** 20);
  assert.ok(result.missing.includes('ffmpeg.exe'));
  assert.equal((await invoke(event,'save',{limit:null})).limit,null);
});


test('Verified tool copies are isolated, recover from corruption and restore bundled defaults', async t => {
  const {root} = await fixture(t);
  const {resolveTools, installTools, auditTools} = require('./maintenance');
  const app = {getPath:()=>root};
  const bundled = path.join(root,'tools');
  const name = 'whisper/Release/whisper-cli.exe';
  await fs.mkdir(path.dirname(path.join(bundled,name)),{recursive:true});
  const expected = {};
  for (const file of [name,'node.exe','ffmpeg.exe','yt-dlp.exe','avcodec.dll']) {
    await fs.writeFile(path.join(bundled,file), file);
    expected[file] = require('node:crypto').createHash('sha256').update(file).digest('hex');
  }
  await assert.rejects(installTools(app,bundled,bundled,expected));
  await installTools(app,bundled,root,expected);
  const copy = await resolveTools(app,bundled,expected);
  assert.notEqual(copy,bundled);
  await fs.writeFile(path.join(copy,name),'invalid');
  assert.deepEqual(await auditTools(copy,expected),[name]);
  assert.equal(await resolveTools(app,bundled,expected),bundled);
  await installTools(app,bundled,root,expected);
  const repaired = await resolveTools(app,bundled,expected);
  assert.notEqual(repaired,bundled);
  assert.notEqual(repaired,copy);
  assert.equal(await fs.readFile(path.join(copy,name),'utf8'),'invalid');
  await installTools(app,bundled,null,expected);
  assert.equal(await resolveTools(app,bundled,expected),bundled);
  await fs.unlink(path.join(bundled,'avcodec.dll'));
  await assert.rejects(installTools(app,bundled,root,expected),/avcodec/);
});
