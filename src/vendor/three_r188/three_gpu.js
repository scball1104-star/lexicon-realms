// The three.js namespace the game sees on the WebGPU path (gfxwebgpu lane, 2026-12-26). index.html maps
// src/vendor/three/three.module.min.js (r170) to this file only with ?gfx=hd&gpu=webgpu, so every module of the game
// gets r188 instead: one copy of three.js, never two. It is the r188 WebGL build's names (ShaderChunk, UniformsUtils and
// the rest that the game's material code reads) plus the WebGPU build's (WebGPURenderer, node materials, TSL), on one
// shared three.core.js. Where the two builds differ, the WebGPU one is taken: PMREMGenerator, and WebGLCubeRenderTarget
// is the WebGPU CubeRenderTarget (same constructor), so the game's cube cameras render under WebGPURenderer.
export * from './three.module.js';
export * from './three.webgpu.js';
export { PMREMGenerator, CubeRenderTarget as WebGLCubeRenderTarget } from './three.webgpu.js';
