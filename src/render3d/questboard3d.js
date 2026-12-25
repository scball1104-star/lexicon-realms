// Quest Board (BACKLOG 236, behind ?questboard=1): the board in each town square, drawn in 3D. src/render3d/actors.js
// imports this module the first time a snapshot carries a board (an object entity with `qboard`), so a game without the
// flag never fetches it. Faces +z (the snapshot's 'down'), like the Lantern Chest: two posts, a plank board under a
// little pitched roof, a cross rail, and pinned notes. The quest mark (! or ?) floats over it from the HUD (userData.h).
import * as THREE from '../vendor/three/three.module.min.js';

// the notes: x, y on the board (m, from its centre), width, height, tilt (radians), tone (0 parchment, 1 older, 2 red seal)
const NOTES = [
  [-0.52, 0.2, 0.3, 0.36, 0.06, 0], [-0.14, 0.24, 0.26, 0.32, -0.05, 1], [0.24, 0.18, 0.3, 0.38, 0.04, 0], [0.56, 0.24, 0.22, 0.28, -0.08, 2],
  [-0.4, -0.22, 0.28, 0.3, -0.04, 1], [0.02, -0.2, 0.3, 0.34, 0.07, 0], [0.42, -0.24, 0.28, 0.3, -0.03, 0],
];

/** The board, about 2.3 m tall. low: fewer notes and no shadow casting from the small parts. */
export function questBoardLook(low = false) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#6e4424', roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: '#4a2c16', roughness: 0.95 });
  const roof = new THREE.MeshStandardMaterial({ color: '#5a3a2a', roughness: 0.85 });
  const paper = [
    new THREE.MeshStandardMaterial({ color: '#efe2bd', roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: '#d8c592', roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: '#f3e8cc', roughness: 0.95 }),
  ];
  const ink = new THREE.MeshStandardMaterial({ color: '#3a3040', roughness: 1 });
  const seal = new THREE.MeshStandardMaterial({ color: '#b02a2a', roughness: 0.5 });
  const brass = new THREE.MeshStandardMaterial({ color: '#d8a640', roughness: 0.4, metalness: 0.7 });
  const W = 1.7, H = 1.05, D = 0.08, CY = 1.32;
  // posts, sunk a little, and two feet
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), dark); post.position.set(sx * (W / 2 + 0.02), 1.1, 0); g.add(post);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 0.42), dark); foot.position.set(sx * (W / 2 + 0.02), 0.05, 0); g.add(foot);
  }
  // the board: planks with a darker frame
  const board = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wood); board.position.set(0, CY, 0); g.add(board);
  for (const [w, h, x, y] of [[W + 0.06, 0.07, 0, CY + H / 2], [W + 0.06, 0.07, 0, CY - H / 2], [0.07, H, -W / 2, CY], [0.07, H, W / 2, CY]]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, D + 0.04), dark); f.position.set(x, y, 0.01); g.add(f);
  }
  for (const y of [-0.17, 0.17]) { const seam = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, 0.012, 0.005), dark); seam.position.set(0, CY + y, D / 2 + 0.002); g.add(seam); }
  // a cross rail under the board
  const rail = new THREE.Mesh(new THREE.BoxGeometry(W, 0.07, 0.07), dark); rail.position.set(0, CY - H / 2 - 0.28, 0); g.add(rail);
  // the little roof: two planks meeting over the board, overhanging front and back
  const RW = W + 0.4, slope = 0.5;
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(RW, 0.05, 0.42), roof);
    p.position.set(0, CY + H / 2 + 0.2, s * 0.16); p.rotation.x = s * slope; g.add(p);
  }
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(RW + 0.02, 0.06, 0.06), dark); ridge.position.set(0, CY + H / 2 + 0.29, 0); g.add(ridge);
  // the notes, pinned to the front
  const list = low ? NOTES.slice(0, 4) : NOTES;
  for (const [x, y, w, h, tilt, tone] of list) {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(w, h), paper[tone === 2 ? 2 : tone]);
    n.position.set(x, CY + y, D / 2 + 0.006); n.rotation.z = tilt; g.add(n);
    // three ink lines and a pin
    for (let k = 0; k < 3; k++) {
      const ln = new THREE.Mesh(new THREE.PlaneGeometry(w * (k === 2 ? 0.45 : 0.7), 0.018), ink);
      ln.position.set(x - Math.sin(tilt) * (0.08 - k * 0.07), CY + y + 0.08 - k * 0.07, D / 2 + 0.009); ln.rotation.z = tilt; g.add(ln);
    }
    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 4), tone === 2 ? seal : brass);
    pin.position.set(x + Math.sin(tilt) * h * 0.4, CY + y + h * 0.4, D / 2 + 0.02); g.add(pin);
  }
  // a brass plate on the top frame
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.09, 0.02), brass); plate.position.set(0, CY + H / 2 + 0.005, D / 2 + 0.03); g.add(plate);
  g.traverse((m) => { if (m.isMesh) m.castShadow = !low || m.geometry.type === 'BoxGeometry'; });
  g.userData.h = 2.35;
  g.userData.lights = [];
  return g;
}
