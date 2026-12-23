(function () {
  'use strict';

  const dimensions = 192;
  const steps = 80;
  const rate = 1.4;
  const regularization = 0.025;
  const batchThreads = 64;
  const probability = score => 1 / (1 + Math.exp(-Math.max(-20,Math.min(20,score))));

  function predict(features,weights) {
    let score = 0;
    for (let index=0;index<dimensions;index++) score += features[index]*weights[index];
    return probability(score);
  }

  function trainCpu(rows) {
    const weights = new Float32Array(dimensions);
    const gradient = new Float32Array(dimensions);
    for (let step=0;step<steps;step++) {
      gradient.fill(0);
      for (const {features,label,importance} of rows) {
        const error = (predict(features,weights)-label)*importance;
        for (let index=0;index<dimensions;index++) gradient[index] += error*features[index];
      }
      for (let index=0;index<dimensions;index++) {
        weights[index] -= rate*(gradient[index]+regularization*weights[index]);
      }
    }
    return Array.from(weights);
  }

  const shader = [
    'struct Params { rows: u32, columns: u32 }',
    '@group(0) @binding(0) var<storage, read> features: array<f32>;',
    '@group(0) @binding(1) var<storage, read> labels: array<vec2<f32>>;',
    '@group(0) @binding(2) var<storage, read_write> weights: array<f32>;',
    '@group(0) @binding(3) var<storage, read_write> errors: array<f32>;',
    '@group(0) @binding(4) var<storage, read> params: Params;',
    '@compute @workgroup_size(' + batchThreads + ') fn errorsForRows(@builtin(global_invocation_id) id: vec3<u32>) {',
    '  let row = id.x;',
    '  if (row >= params.rows) { return; }',
    '  var score = 0.0;',
    '  for (var col = 0u; col < params.columns; col += 1u) {',
    '    score += features[row * params.columns + col] * weights[col];',
    '  }',
    '  let probability = 1.0 / (1.0 + exp(-clamp(score, -20.0, 20.0)));',
    '  errors[row] = (probability - labels[row].x) * labels[row].y;',
    '}',
    '@compute @workgroup_size(' + batchThreads + ') fn updateWeights(@builtin(global_invocation_id) id: vec3<u32>) {',
    '  let col = id.x;',
    '  if (col >= params.columns) { return; }',
    '  var gradient = 0.0;',
    '  for (var row = 0u; row < params.rows; row += 1u) {',
    '    gradient += features[row * params.columns + col] * errors[row];',
    '  }',
    '  weights[col] -= ' + rate + ' * (gradient + ' + regularization + ' * weights[col]);',
    '}'
  ].join('\n');

  async function trainGpu(rows,device) {
    const buffers = [];
    const upload = (data,usage) => {
      const buffer = device.createBuffer({size:data.byteLength,usage:usage | GPUBufferUsage.COPY_DST});
      buffers.push(buffer);
      device.queue.writeBuffer(buffer,0,data);
      return buffer;
    };
    try {
      const storage = GPUBufferUsage.STORAGE;
      const features = upload(Float32Array.from(rows.flatMap(row => row.features)),storage);
      const labels = upload(Float32Array.from(rows.flatMap(row => [row.label,row.importance])),storage);
      const weights = upload(new Float32Array(dimensions),storage | GPUBufferUsage.COPY_SRC);
      const errors = upload(new Float32Array(rows.length),storage);
      const config = upload(new Uint32Array([rows.length,dimensions]),storage);
      const output = device.createBuffer({size:dimensions*4,usage:GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
      buffers.push(output);

      const layout = device.createBindGroupLayout({entries:['read-only-storage','read-only-storage','storage','storage','read-only-storage']
        .map((type,binding) => ({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type}}))});
      const bindGroup = device.createBindGroup({layout,entries:[features,labels,weights,errors,config]
        .map((buffer,binding) => ({binding,resource:{buffer}}))});
      const module = device.createShaderModule({code:shader});
      const pipelineLayout = device.createPipelineLayout({bindGroupLayouts:[layout]});
      const [loss,update] = await Promise.all(['errorsForRows','updateWeights'].map(entryPoint =>
        device.createComputePipelineAsync({layout:pipelineLayout,compute:{module,entryPoint}})));

      const commands = device.createCommandEncoder();
      for (let step=0;step<steps;step++) {
        for (const [pipeline,count] of [[loss,rows.length],[update,dimensions]]) {
          const pass = commands.beginComputePass();
          pass.setPipeline(pipeline);
          pass.setBindGroup(0,bindGroup);
          pass.dispatchWorkgroups(Math.ceil(count/batchThreads));
          pass.end();
        }
      }
      commands.copyBufferToBuffer(weights,0,output,0,dimensions*4);
      device.queue.submit([commands.finish()]);
      await output.mapAsync(GPUMapMode.READ);
      const result = Array.from(new Float32Array(output.getMappedRange()));
      output.unmap();
      if (!result.every(value => Number.isFinite(value) && Math.abs(value) <= 20)) throw new Error('A GPU retornou pesos inválidos.');
      return result;
    } finally {
      for (const buffer of buffers) buffer.destroy();
    }
  }

  async function trainGroups(groups,mode) {
    let device;
    let timer;
    let expired = false;
    if (mode === 'auto' && globalThis.navigator?.gpu) {
      try {
        const run = async () => {
          const adapter = await navigator.gpu.requestAdapter({powerPreference:'low-power'});
          if (expired || !adapter || adapter.info?.isFallbackAdapter) throw new Error('GPU WebGPU indisponível.');
          device = await adapter.requestDevice();
          if (expired) { device.destroy(); throw new Error('Tempo de inicialização da GPU excedido.'); }
          const results = [];
          for (const {format,rows} of groups) results.push({format,weights:await trainGpu(rows,device)});
          return {backend:'gpu',groups:results};
        };
        return await Promise.race([run(),new Promise((_,reject) => {
          timer = setTimeout(() => { expired = true; reject(new Error('Tempo de treino na GPU excedido.')); },10000);
        })]);
      } catch {
        // Continue with the same data and algorithm on the CPU.
      } finally {
        clearTimeout(timer);
        device?.destroy();
      }
    }
    return {backend:'cpu',groups:groups.map(({format,rows}) => ({format,weights:trainCpu(rows)}))};
  }

  const api = {dimensions,predict,trainCpu,trainGroups};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.CortesRankTraining = api;
}());
