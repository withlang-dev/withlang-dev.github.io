import {asset} from './engine.js';

const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
`;

function check(gl, operation) {
  const code = gl.getError();
  if (code !== gl.NO_ERROR) throw new Error(`${operation} failed (WebGL 0x${code.toString(16)})`);
}

async function program(gl, name) {
  async function compile(stage, suffix) {
    const path = 'shaders/' + name + '.' + suffix;
    const source = await (await asset(path + '?v=2')).text();
    const shader = gl.createShader(stage);
    gl.shaderSource(shader, header + source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(path + '\n' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }
  const shaders = await Promise.all([compile(gl.VERTEX_SHADER, 'vert'), compile(gl.FRAGMENT_SHADER, 'frag')]);
  const id = gl.createProgram();
  for (const shader of shaders) {
    gl.attachShader(id, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(name + '\n' + gl.getProgramInfoLog(id));
  const uniforms = gl.getUniformLocation(id, 'U[0]');
  if (!uniforms) throw new Error(name + ' has no wave uniform array');
  return {id, uniforms};
}

function texture(gl, program, name, unit, target, repeat = false) {
  const loc = gl.getUniformLocation(program, name);
  if (!loc) throw new Error('Missing ocean sampler ' + name);
  gl.uniform1i(loc, unit);
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(target, gl.createTexture());
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(target, axis, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  }
}

// Fetch compressed pages in parallel, then decode one atlas at a time.
// Each group of rows is a wave frame. Upload its red channel directly.
async function uploadAtlases(gl, prefix, width, height, per, compact) {
  // Each tile has even dimensions, so a 2:1 reduction never mixes slices.
  if (compact) {
    width /= 2;
    height /= 2;
  }
  const target = gl.TEXTURE_2D_ARRAY;
  gl.texStorage3D(target, 1, gl.R8, width, height, 104);
  check(gl, 'Wave texture allocation');
  const options = {premultiplyAlpha: 'none', colorSpaceConversion: 'none'};
  const pages = await Promise.all(Array.from({length: Math.ceil(104 / per)}, async (_, i) => {
    const name = prefix + String(i).padStart(2, '0') + '.webp';
    const response = await asset('resources/' + name);
    return {name, blob: await response.blob(), start: i * per};
  }));
  for (const {name, blob, start} of pages) {
    const count = Math.min(104 - start, per);
    const image = await createImageBitmap(blob, compact
      ? {...options, resizeWidth: width, resizeHeight: height * count, resizeQuality: 'low'}
      : options);
    try {
      if (image.width !== width || image.height !== height * count) {
        throw new Error(`Unexpected dimensions for ${name} (${image.width} × ${image.height})`);
      }
      for (let i = 0; i < count; ++i) {
        const frame = await createImageBitmap(image, 0, i * height, width, height, options);
        try {
          gl.texSubImage3D(target, 0, 0, 0, start + i, width, height, 1, gl.RED, gl.UNSIGNED_BYTE, frame);
        } finally {
          frame.close();
        }
      }
      check(gl, name + ' upload');
    } finally {
      image.close();
    }
  }
}

export async function createRenderer(canvas, engine, manual) {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: true, powerPreference: 'high-performance',
    preserveDrawingBuffer: manual,
  });
  if (!gl || !gl.getContextAttributes().depth) throw new Error('A WebGL 2 context with depth is required.');
  // WebGL 2 can filter half floats without extensions. The driver converts
  // the original Float32Array uploads to the chosen storage format.
  const linear32 = gl.getExtension('OES_texture_float_linear');
  const compact = !linear32 || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 2304 ||
    matchMedia('(pointer: coarse)').matches;
  const fieldFormat = linear32 ? gl.RGBA32F : gl.RGBA16F;
  const [ocean, spray] = await Promise.all([program(gl, 'ocean'), program(gl, 'spray')]);
  gl.useProgram(ocean.id);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const array = gl.TEXTURE_2D_ARRAY, flat = gl.TEXTURE_2D;
  texture(gl, ocean.id, 'VOL', 0, array);
  await uploadAtlases(gl, 'd', 1024, 2304, 7, compact);
  texture(gl, ocean.id, 'AER', 1, array);
  await uploadAtlases(gl, 'a', 512, 576, 28, compact);
  texture(gl, ocean.id, 'LIP', 2, array);
  gl.texImage3D(array, 0, gl.R8, 256, 72, 145, 0, gl.RED, gl.UNSIGNED_BYTE, engine.lip);
  texture(gl, ocean.id, 'VEL', 3, array);
  gl.texImage3D(array, 0, gl.RG8, 64, 18, 104, 0, gl.RG, gl.UNSIGNED_BYTE, engine.vel);
  texture(gl, ocean.id, 'YT', 4, flat);
  gl.texStorage2D(flat, 1, fieldFormat, 1024, 1);
  texture(gl, ocean.id, 'SEA', 5, array, true);
  gl.texStorage3D(array, 1, fieldFormat, 128, 128, 3);
  texture(gl, ocean.id, 'SKY', 6, flat);
  gl.texImage2D(flat, 0, linear32 ? gl.RGB32F : gl.RGB16F, 256, 64, 0, gl.RGB, gl.FLOAT, engine.sky);
  const triangle = gl.createVertexArray(), particles = gl.createVertexArray();
  gl.bindVertexArray(particles);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, engine.points.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  check(gl, 'GPU setup');

  function bind(p, vao) {
    gl.useProgram(p.id);
    gl.bindVertexArray(vao);
    gl.uniform4fv(p.uniforms, engine.uniforms);
  }
  let first = true;
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.activeTexture(gl.TEXTURE4);
    gl.texSubImage2D(flat, 0, 0, 0, 1024, 1, gl.RGBA, gl.FLOAT, engine.crest);
    gl.activeTexture(gl.TEXTURE5);
    gl.texSubImage3D(array, 0, 0, 0, 0, 128, 128, 3, gl.RGBA, gl.FLOAT, engine.sea);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    bind(ocean, triangle);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const count = engine.uniforms[20];
    if (!Number.isInteger(count) || count < 0 || count > engine.points.length / 4) throw new Error('Invalid spray count ' + count);
    if (count > 0) {
      bind(spray, particles);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, engine.points, 0, count * 4);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
    if (first || manual) check(gl, 'Rendering');
    first = false;
  }
  return {draw, compact};
}
