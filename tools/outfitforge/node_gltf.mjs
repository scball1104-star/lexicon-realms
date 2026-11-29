// Node-side glTF reading for the outfit tools and tests (no browser): the repo's own three.js GLTFLoader, fed the file
// with its .bin inlined as a data: URI and its images dropped (node has no image decoder). Geometry, skins, bones and
// animation clips come through exactly as the game loads them.
//
//   const g = await loadGltf('assets3d/ubc/Superhero_Male_FullBody.gltf')   -> the parsed glTF (scene, animations)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from '../../src/vendor/three/addons/loaders/GLTFLoader.js';

if (typeof globalThis.ProgressEvent === 'undefined') globalThis.ProgressEvent = class ProgressEvent { constructor(type, o = {}) { Object.assign(this, { type }, o); } };

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function loadGltf(rel) {
  const file = path.resolve(ROOT, rel);
  const loader = new GLTFLoader();
  let data;
  if (file.endsWith('.glb')) {
    const b = fs.readFileSync(file);
    data = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  } else {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const buf of j.buffers || []) if (buf.uri && !buf.uri.startsWith('data:')) buf.uri = 'data:application/octet-stream;base64,' + fs.readFileSync(path.resolve(path.dirname(file), buf.uri)).toString('base64');
    delete j.images; delete j.textures; delete j.samplers;
    for (const m of j.materials || []) {
      const p = m.pbrMetallicRoughness || {};
      delete p.baseColorTexture; delete p.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture;
      if (m.extensions) delete m.extensions;
    }
    data = JSON.stringify(j);
  }
  return new Promise((res, rej) => loader.parse(data, '', res, rej));
}
