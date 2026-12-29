'use strict';

// Refresh with node scripts/catalog.cjs. Only manifests, configs and licenses are fetched.
const { createHash } = require('node:crypto');
const { writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const assert = require('node:assert/strict');

const registry = 'https://registry.ollama.ai/v2/library/qwen3.5/';
const tags = ['4b', '9b', '35b-a3b', '122b-a10b'].flatMap(size => [size, size + '-q8_0']);
// Reviewed Apache 2.0 license blobs. Changes require another review.
const apache = new Set([
  'sha256:50cbab8a892c5f2993b8c7351a99182507472def3b1374558308605d99b86b32',
  'sha256:bbedc3fda3305820b977265f01b8619d87570a6739de3a5582c3464840f1e57a',
  'sha256:7339fa418c9ad3e8e12e74ad0fd26a9cc4be8703f9c110728a992b193be85cb2'
]);

async function metadata(layer) {
  assert(layer.size < 65536);
  const response = await fetch(registry + 'blobs/' + layer.digest, { signal: AbortSignal.timeout(30000) });
  assert(response.ok, layer.digest + ' HTTP ' + response.status);
  const data = Buffer.from(await response.arrayBuffer());
  assert.equal(data.length, layer.size);
  assert.equal('sha256:' + createHash('sha256').update(data).digest('hex'), layer.digest);
  return data.toString('utf8');
}

async function inspect(tag) {
  const response = await fetch(registry + 'manifests/' + tag, { signal: AbortSignal.timeout(30000) });
  if (response.status === 404 && tag === '122b-a10b-q8_0') {
    console.warn('Unavailable tag omitted:', tag);
    return null;
  }
  assert(response.ok, tag + ' HTTP ' + response.status);
  const { config, layers, format } = await response.json();
  const descriptors = [config, ...layers];
  for (const layer of descriptors) {
    assert.match(layer.digest, /^sha256:[a-f0-9]{64}$/);
    assert(Number.isSafeInteger(layer.size) && layer.size > 0);
  }
  function unique(type) {
    const matches = layers.filter(layer => layer.mediaType === 'application/vnd.ollama.image.' + type);
    assert.equal(matches.length, 1, tag + ' ' + type);
    return matches[0];
  }
  const model = unique('model');
  const license = unique('license');
  assert(apache.has(license.digest), tag + ' license needs review');
  assert.equal(config.mediaType, 'application/vnd.docker.container.image.v1+json');
  const [json, text] = await Promise.all([metadata(config), metadata(license)]);
  assert.match(text, /^\s*Apache License\s+Version 2\.0, January 2004/);
  const { model_format, model_family: family, file_type: quant, requires } = JSON.parse(json);
  assert.equal(model_format, 'gguf');
  if (format !== undefined) assert.equal(format, 'gguf');
  assert.equal(family, tag.includes('-a') ? 'qwen35moe' : 'qwen35');
  assert.equal(quant, tag.endsWith('-q8_0') ? 'Q8_0' : 'Q4_K_M');
  assert.match(requires, /^\d+\.\d+\.\d+$/);
  // Cold download includes the vision projector when present.
  const bytes = descriptors.reduce((sum, layer) => sum + layer.size, 0);
  return {
    id: 'qwen3.5:' + tag, quant, bytes, license: 'Apache-2.0', requires,
    family, digest: model.digest, manualOnly: tag.startsWith('4b')
  };
}

async function main() {
  const models = (await Promise.all(tags.map(inspect))).filter(Boolean);
  await writeFile(join(__dirname, '..', 'qwen-catalog.json'), JSON.stringify(models, null, 2) + '\n');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
