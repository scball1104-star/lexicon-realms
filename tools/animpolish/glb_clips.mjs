// Read the Universal Animation Library clips (assets3d/ual/UAL_clips.glb) in Node: a small GLB reader, no loader, no DOM.
//   readGlbClips(THREE, buf) -> Map(name -> THREE.AnimationClip), plus .pelvisLen (the library rig's pelvis rest offset)
export function readGlbClips(THREE, buf) {
  const jl = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const bo = 20 + jl + 8, bin = buf.subarray(bo, bo + buf.readUInt32LE(20 + jl));
  const N = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = a.count * N[a.type];
    const off = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
    return new Float32Array(bin.buffer.slice(off, off + n * 4));
  };
  const out = new Map();
  for (const an of j.animations) {
    const tracks = [];
    for (const c of an.channels) {
      const s = an.samplers[c.sampler], node = j.nodes[c.target.node].name, p = c.target.path;
      const T = acc(s.input), V = acc(s.output);
      if (p === 'rotation') tracks.push(new THREE.QuaternionKeyframeTrack(node + '.quaternion', T, V));
      else if (p === 'translation') tracks.push(new THREE.VectorKeyframeTrack(node + '.position', T, V));
    }
    out.set(an.name, new THREE.AnimationClip(an.name, -1, tracks));
  }
  const pel = j.nodes.find((n) => n.name === 'pelvis');
  out.pelvisLen = pel && pel.translation ? Math.hypot(...pel.translation) : 1;
  return out;
}
