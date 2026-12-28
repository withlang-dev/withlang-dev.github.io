// Keep the ABI next to its only browser client. The simulation owns every field
// in the state block, including all generated positions and camera transforms.
export async function asset(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path} returned HTTP ${r.status}`);
  return r;
}

export async function binary(name, bytes) {
  const r = await asset('resources/' + name);
  const data = new Uint8Array(await r.arrayBuffer());
  if (data.length !== bytes) throw new Error(`${name} has ${data.length} bytes, expected ${bytes}`);
  return data;
}

function imports(module) {
  const env = Object.create(null);
  const names = new Set(['sin', 'cos', 'tanh', 'atan2', 'exp', 'log', 'pow']);
  for (const entry of WebAssembly.Module.imports(module)) {
    if (entry.module !== 'env' || entry.kind !== 'function') {
      throw new Error(`Unexpected WebAssembly import ${entry.module}.${entry.name}`);
    }
    if (entry.name === 'with_panic_ref') {
      env.with_panic_ref = () => { throw new Error('With bounds or arithmetic panic'); };
    } else if (entry.name === 'exp2') {
      env.exp2 = x => 2 ** x;
    } else if (names.has(entry.name)) {
      env[entry.name] = Math[entry.name];
    } else {
      throw new Error(`Unexpected WebAssembly function ${entry.name}`);
    }
  }
  return {env};
}

export async function loadEngine() {
  const [module, lip, spray, vel, sky, columns] = await Promise.all([
    asset('waves.wasm').then(r => r.arrayBuffer()).then(bytes => WebAssembly.compile(bytes)),
    binary('lip.bin', 256 * 72 * 145), binary('spray.bin', 321595 * 12),
    binary('vel.bin', 64 * 18 * 104 * 2), binary('sky.bin', (256 * 64 + 32 * 32) * 12),
    binary('columns.bin', 104 * 16 * 128 * 2),
  ]);
  const instance = await WebAssembly.instantiate(module, imports(module));
  const api = instance.exports;
  const {memory} = api;
  const base = Math.ceil(api.__heap_base.value / 16) * 16;
  const size = api.wave_size();
  const end = base + size;
  const missing = end - memory.buffer.byteLength;
  if (missing > 0) memory.grow(Math.ceil(missing / 65536));
  const storage = new Uint8Array(memory.buffer, base, size);
  storage.fill(0);
  storage.set(lip, api.wave_lip_offset());
  storage.set(spray, api.wave_spray_offset());
  storage.set(columns, api.wave_columns_offset());
  api.wave_init(base);
  const floats = (vec, n) => new Float32Array(memory.buffer, base + 16 * vec, 4 * n);
  return {
    instance, lip, vel, sky: new Float32Array(sky.buffer, 0, 256 * 64 * 3),
    uniforms: floats(0, 16), crest: floats(16, 1024), sea: floats(16 + 1024, 3 * 128 * 128),
    points: floats(16 + 1024 + 3 * 128 * 128, 49152),
    reset() { api.wave_init(base); },
    step(seconds, w, h) { api.wave_step(base, seconds, w, h); },
  };
}
