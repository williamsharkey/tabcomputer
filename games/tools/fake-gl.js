// A recording WebGL2 context (docs/GAMESTUDIO.md "Testing"): three.js's
// WebGLRenderer runs on it in Node, so a headless test or an agent's check can
// render a game and count draw calls, triangles, programs and shader sources
// without a GPU. It draws nothing. Constants are stable numbers; any call it
// does not know is accepted and counted.

export function fakeWebGL2({ width = 640, height = 360 } = {}) {
  const constNum = new Map();
  const constName = new Map();
  let nextConst = 0x8000;
  const num = (name) => { if (!constNum.has(name)) { constNum.set(name, nextConst); constName.set(nextConst, name); nextConst++; } return constNum.get(name); };
  const rec = { calls: {}, draws: 0, vertices: 0, programs: 0, shaders: [], textures: 0, buffers: 0, uploads: 0, frames: 0 };
  const count = (name) => { rec.calls[name] = (rec.calls[name] ?? 0) + 1; };
  const params = {
    VERSION: 'WebGL 2.0 (fake)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00 (fake)', VENDOR: 'tabgame', RENDERER: 'fake-gl',
    MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192,
    MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30, MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4,
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048, MAX_DRAW_BUFFERS: 8, MAX_COLOR_ATTACHMENTS: 8, MAX_RENDERBUFFER_SIZE: 8192,
    MAX_UNIFORM_BUFFER_BINDINGS: 72, MAX_VERTEX_UNIFORM_BLOCKS: 12, MAX_FRAGMENT_UNIFORM_BLOCKS: 12, UNIFORM_BUFFER_OFFSET_ALIGNMENT: 256,
    MAX_TEXTURE_MAX_ANISOTROPY_EXT: 16,
  };
  // three tells WebGL2 from WebGL1 by the context's constructor name
  const G = globalThis;
  if (typeof G.WebGL2RenderingContext === 'undefined') G.WebGL2RenderingContext = class WebGL2RenderingContext {};
  const target = Object.assign(Object.create(G.WebGL2RenderingContext.prototype), {
    canvas: null,
    drawingBufferWidth: width, drawingBufferHeight: height,
    getContextAttributes: () => ({ alpha: true, antialias: false, depth: true, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false }),
    isContextLost: () => false,
    getExtension: (name) => (name === 'EXT_color_buffer_float' || name === 'OES_texture_float_linear' || name === 'EXT_texture_filter_anisotropic' || name === 'KHR_parallel_shader_compile' ? { MAX_TEXTURE_MAX_ANISOTROPY_EXT: num('MAX_TEXTURE_MAX_ANISOTROPY_EXT'), COMPLETION_STATUS_KHR: num('COMPLETION_STATUS_KHR') } : null),
    getSupportedExtensions: () => ['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_texture_filter_anisotropic'],
    getParameter: (p) => {
      const name = constName.get(p);
      if (name === 'VIEWPORT' || name === 'SCISSOR_BOX') return new Int32Array([0, 0, width, height]);
      if (name === 'COLOR_CLEAR_VALUE') return new Float32Array([0, 0, 0, 0]);
      if (name in params) return params[name];
      return 0;
    },
    getShaderPrecisionFormat: () => ({ rangeMin: 127, rangeMax: 127, precision: 23 }),
    getError: () => 0,
    shaderSource: (sh, src) => { count('shaderSource'); sh.source = src; },
    createShader: (type) => { count('createShader'); return { type, source: '' }; },
    compileShader: (sh) => { count('compileShader'); rec.shaders.push(sh.source.length); },
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    getShaderSource: (sh) => sh.source,
    createProgram: () => { count('createProgram'); rec.programs++; return { id: rec.programs }; },
    getProgramParameter: (prog, p) => (constName.get(p) === 'LINK_STATUS' || constName.get(p) === 'COMPLETION_STATUS_KHR' ? true : 0),
    getProgramInfoLog: () => '',
    getActiveUniform: () => null,
    getActiveAttrib: () => null,
    getAttribLocation: () => -1,
    getUniformLocation: () => ({}),
    getUniformBlockIndex: () => 0,
    createTexture: () => { count('createTexture'); rec.textures++; return {}; },
    createBuffer: () => { count('createBuffer'); rec.buffers++; return {}; },
    bufferData: () => { count('bufferData'); rec.uploads++; },
    drawElements: (mode, n) => { count('drawElements'); rec.draws++; rec.vertices += n; },
    drawArrays: (mode, first, n) => { count('drawArrays'); rec.draws++; rec.vertices += n; },
    drawElementsInstanced: (mode, n, type, off, inst) => { count('drawElementsInstanced'); rec.draws++; rec.vertices += n * inst; },
    drawArraysInstanced: (mode, first, n, inst) => { count('drawArraysInstanced'); rec.draws++; rec.vertices += n * inst; },
    clear: () => { count('clear'); rec.frames++; },
    readPixels: (x, y, w, h, f, t, out) => { count('readPixels'); if (out?.fill) out.fill(0); },
    checkFramebufferStatus: () => num('FRAMEBUFFER_COMPLETE'),
  });
  const gl = new Proxy(target, {
    get(t, prop) {
      if (Object.prototype.hasOwnProperty.call(t, prop)) return t[prop];
      if (prop === 'constructor') return G.WebGL2RenderingContext;
      if (typeof prop !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(prop)) return num(prop);
      if (/^create/.test(prop)) return () => { count(prop); return {}; };
      if (/^is[A-Z]/.test(prop)) return () => true;
      return () => { count(prop); };
    },
  });
  // three compares some results with these, so make them the same numbers
  num('NO_ERROR'); constNum.set('NO_ERROR', 0); constName.set(0, 'NO_ERROR');
  gl.recording = rec;
  return gl;
}

/** A canvas object three accepts, with the fake context. */
export function fakeCanvas(width = 640, height = 360) {
  const gl = fakeWebGL2({ width, height });
  const canvas = {
    width, height, style: {}, clientWidth: width, clientHeight: height,
    addEventListener() {}, removeEventListener() {}, setAttribute() {},
    getContext: () => gl,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height, right: width, bottom: height }),
  };
  gl.canvas = canvas;
  return { canvas, gl };
}
