// tabgame rendering (docs/GAMESTUDIO.md): three.js objects made from prefab specs,
// camera rigs, and the per-frame sync from entities to objects. Art is data:
// a prefab is shapes with sizes and palette colors (prefabs.js), and the palette
// is style.json, so an art edit rebuilds meshes without touching game state.
import * as THREE from 'three';

const geoCache = new Map();
function geometry(shape, size = []) {
  const k = `${shape}:${size.join(',')}`;
  if (geoCache.has(k)) return geoCache.get(k);
  const [a = 1, b = a, c = a] = size;
  let g;
  switch (shape) {
    case 'sphere': g = new THREE.SphereGeometry(a / 2, 16, 12); break;
    case 'cylinder': g = new THREE.CylinderGeometry(a / 2, a / 2, b, 16); break;
    case 'cone': g = new THREE.ConeGeometry(a / 2, b, 16); break;
    case 'capsule': g = new THREE.CapsuleGeometry(a / 2, Math.max(0.01, b - a), 6, 12); break;
    case 'plane': g = new THREE.PlaneGeometry(a, b).rotateX(-Math.PI / 2); break;
    case 'torus': g = new THREE.TorusGeometry(a / 2, (b ?? a / 4) / 2, 10, 24); break;
    case 'ring': g = new THREE.RingGeometry(a / 4, a / 2, 24).rotateX(-Math.PI / 2); break;
    case 'box': default: g = new THREE.BoxGeometry(a, b, c); break;
  }
  geoCache.set(k, g);
  return g;
}

/** A palette index (style.json `palette`) or a CSS color. */
export function colorOf(c, palette = []) {
  if (typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < 64) return new THREE.Color(palette[c] ?? '#ff00ff');
  return new THREE.Color(c ?? '#cccccc');
}

/** An Object3D for a prefab spec: { shape, size, color, emissive?, parts?: [{shape,size,color,at,rot}] , hidden? } */
export function buildObject(spec = {}, palette = []) {
  const group = new THREE.Group();
  const parts = spec.parts ?? (spec.shape || spec.color !== undefined ? [{ shape: spec.shape ?? 'box', size: spec.size, color: spec.color, emissive: spec.emissive, at: spec.at, rot: spec.rot, opacity: spec.opacity }] : []);
  for (const p of parts) {
    const mat = new THREE.MeshStandardMaterial({ color: colorOf(p.color, palette), roughness: p.roughness ?? 0.8, metalness: p.metalness ?? 0 });
    if (p.emissive !== undefined) mat.emissive = colorOf(p.emissive, palette);
    if (p.opacity !== undefined && p.opacity < 1) { mat.transparent = true; mat.opacity = p.opacity; }
    mat.userData.paletteIndex = { color: p.color, emissive: p.emissive };
    const m = new THREE.Mesh(geometry(p.shape ?? 'box', p.size ?? [1, 1, 1]), mat);
    if (p.at) m.position.set(...p.at);
    // rings and planes are made lying flat; the habit of tipping them flat by hand (rot x ±90°) would stand
    // them on edge, invisible from above (a goal nobody can find), so that tip is taken as already done
    const rot = p.rot && (p.shape === 'ring' || p.shape === 'plane') && Math.abs(Math.abs(p.rot[0]) - Math.PI / 2) < 0.1 ? [0, p.rot[1] ?? 0, p.rot[2] ?? 0] : p.rot;
    if (rot) m.rotation.set(...rot);
    group.add(m);
  }
  if (spec.hidden) group.visible = false;
  return group;
}

/** Re-color every material that names a palette index (a style.json edit). */
export function repaint(root, palette) {
  root.traverse((o) => {
    const idx = o.material?.userData?.paletteIndex;
    if (!idx) return;
    if (typeof idx.color === 'number') o.material.color.copy(colorOf(idx.color, palette));
    if (typeof idx.emissive === 'number') o.material.emissive.copy(colorOf(idx.emissive, palette));
  });
}

export class View {
  constructor({ renderer = null, aspect = 16 / 9 } = {}) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 500);
    this.camera.position.set(0, 10, 10);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445544, 1.1);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.4);
    this.sun.position.set(8, 16, 6);
    // a lantern at the eye for first-person rigs: near walls lit, far ones fading, so a dim corridor reads
    // g.fx sparks: one instanced mesh for every burst
    this.sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 256);
    this.sparks.count = 0; this.sparks.frustumCulled = false;
    this.sparks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparks.setColorAt(0, new THREE.Color(1, 1, 1));
    this.scene.add(this.sparks);
    // a ring at the player's feet, so the player is the first thing found in any scene (game.json camera.marker: false turns it off)
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.visible = false; this.marker.renderOrder = 2;
    this.marker.userData.overlay = true; this.sparks.userData.overlay = true;
    this.scene.add(this.marker);
    this.lamp = new THREE.PointLight(0xfff1d6, 0, 16, 1.2);
    this.scene.add(this.hemi, this.sun, this.lamp);
    this.rig = { rig: 'follow', target: 'player', height: 12, distance: 10 };
    this.camPos = new THREE.Vector3(0, 10, 10);
    this.camLook = new THREE.Vector3();
  }

  setSky(c, palette) { this.scene.background = colorOf(c, palette); }
  repaint(palette) { repaint(this.scene, palette); }

  attach(e, prefabSpec, palette) {
    const obj = buildObject(prefabSpec, palette);
    obj.userData.entity = e.id;
    e.obj = obj;
    this.scene.add(obj);
    this.sync(e);
  }
  detach(e) { if (e.obj) { this.scene.remove(e.obj); e.obj = null; } if (this.markerOf === e.id) { this.markerOf = null; this.marker.visible = false; } }

  /** Rebuild the objects of entities of `prefab` (an art edit), keeping their transforms. */
  rebuild(entities, prefab, spec, palette) {
    let n = 0;
    for (const e of entities) if (e.prefab === prefab) { this.detach(e); this.attach(e, spec, palette); n++; }
    return n;
  }

  sync(e) {
    const o = e.obj;
    if (!o) return;
    if (e.tags?.has('player') && (this.markerOf ?? e.id) === e.id) {
      this.markerOf = e.id;
      const show = this.rig.marker !== false && this.rig.rig !== 'fps';
      this.marker.visible = show;
      if (show) { const r = Math.max(0.6, e.radius ?? 0.5) * Math.max(e.scale.x, e.scale.z) * (1 + 0.06 * (this.rig.height ?? 10) / 4); this.marker.scale.set(r * 1.4, r * 1.4, 1); this.marker.position.set(e.pos.x, 0.04, e.pos.z); }
    }
    o.position.set(e.pos.x, e.pos.y, e.pos.z);
    o.rotation.set(e.rot.x, e.rot.y, e.rot.z);
    o.scale.set(e.scale.x, e.scale.y, e.scale.z);
  }

  /**
   * What the camera sees, without drawing: rays through a grid over the view, each counted for
   * the entity it hits first (see-through parts skipped) or 'sky'. Returns [[name, share], ...]
   * largest first; nameOf(entityId) names an entity (its prefab).
   */
  composition(nameOf, cols = 32, rows = 18) {
    this.scene.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(); this.camera.updateProjectionMatrix();
    const ray = new THREE.Raycaster(), counts = new Map();
    let centre = 0, centreNear = 0;
    const solid = (h) => { if (h.object.userData.overlay) return false; const m = h.object.material; return !(m && m.transparent && (m.opacity ?? 1) < 0.3); };
    const owner = (o) => { while (o && o.userData?.entity === undefined) o = o.parent; return o?.userData.entity; };
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      ray.setFromCamera({ x: ((i + 0.5) / cols) * 2 - 1, y: ((j + 0.5) / rows) * 2 - 1 }, this.camera);
      const hit = ray.intersectObjects(this.scene.children, true).find(solid);
      const name = hit ? nameOf(owner(hit.object)) ?? 'other' : 'sky';
      counts.set(name, (counts.get(name) ?? 0) + 1);
      // the middle third of the view: what is straight ahead, and how close
      if (Math.abs(i + 0.5 - cols / 2) < cols / 6 && Math.abs(j + 0.5 - rows / 2) < rows / 6) { centre++; if (hit && hit.distance < 3) centreNear++; }
    }
    const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, Math.round((100 * n) / (cols * rows)) / 100]);
    parts.blocked = centre ? centreNear / centre : 0;
    return parts;
  }

  /** Is a point inside the camera's view (ignoring what is in front of it)? */
  sees(p) {
    this.camera.updateMatrixWorld(); this.camera.updateProjectionMatrix();
    const f = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    return f.containsPoint(new THREE.Vector3(p.x, p.y + 0.3, p.z));
  }

  /** Camera rigs (game.json `camera`): follow, chase, fixed, orbit, side, iso, fps. */
  updateCamera(target, dt, t) {
    const r = this.rig;
    const tp = target ? new THREE.Vector3(target.pos.x, target.pos.y, target.pos.z) : new THREE.Vector3();
    const want = new THREE.Vector3();
    const look = tp.clone();
    switch (r.rig) {
      case 'fixed': want.set(...(r.at ?? [0, 14, 12])); look.set(...(r.look ?? [0, 0, 0])); break;
      case 'side': want.set(tp.x, tp.y + (r.height ?? 2), tp.z + (r.distance ?? 14)); break;
      case 'iso': want.set(tp.x + (r.distance ?? 12), tp.y + (r.height ?? 12), tp.z + (r.distance ?? 12)); break;
      case 'orbit': { const a = t * (r.speed ?? 0.2); want.set(tp.x + Math.sin(a) * (r.distance ?? 12), tp.y + (r.height ?? 8), tp.z + Math.cos(a) * (r.distance ?? 12)); break; }
      case 'chase': { const yaw = target?.rot.y ?? 0; want.set(tp.x - Math.sin(yaw) * (r.distance ?? 6), tp.y + (r.height ?? 3), tp.z - Math.cos(yaw) * (r.distance ?? 6)); look.set(tp.x + Math.sin(yaw) * 4, tp.y + 1, tp.z + Math.cos(yaw) * 4); break; }
      // the eye a little behind the body's middle (inside its radius), so a wall you walk up to still shows its edges
      case 'fps': { const yaw = target?.rot.y ?? 0, sx = Math.sin(yaw), cz = Math.cos(yaw), back = Math.min(0.3, (target?.radius ?? 0.4) * 0.75), h = tp.y + (r.height ?? 1.6); want.set(tp.x - sx * back, h, tp.z - cz * back); look.set(tp.x + sx, h, tp.z + cz); break; }
      case 'follow': default: want.set(tp.x, tp.y + (r.height ?? 12), tp.z + (r.distance ?? 10) * (this.tall ?? 1)); break;
    }
    const k = r.rig === 'fps' || r.rig === 'fixed' ? 1 : 1 - Math.exp(-dt * (r.stiffness ?? 6));
    // a NaN would stick forever through the lerp (a black game): start again from where the camera wants to be
    if (!Number.isFinite(this.camPos.x + this.camPos.y + this.camPos.z)) this.camPos.copy(want);
    if (!Number.isFinite(this.camLook.x + this.camLook.y + this.camLook.z)) this.camLook.copy(look);
    this.camPos.lerp(want, k);
    this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos);
    const shake = this.fx?.offset();
    if (shake) { this.camera.position.x += shake[0]; this.camera.position.y += shake[1]; this.camera.position.z += shake[2]; }
    this.lamp.intensity = r.rig === 'fps' ? (r.lamp ?? 6) : 0;
    // the lantern is held a step behind the eye: a wall right in front is lit, not washed out to one flat color
    if (r.rig === 'fps') this.lamp.position.set(this.camPos.x - (this.camLook.x - this.camPos.x) * 0.8, this.camPos.y + 0.3, this.camPos.z - (this.camLook.z - this.camPos.z) * 0.8);
    this.camera.lookAt(this.camLook);
  }

  /**
   * A tall view (a phone held upright) keeps the width a 4:3 view would see, so the sides of
   * the level stay on screen: a wider vertical field of view, up to 100°.
   */
  fit(aspect) {
    const c = this.camera; this.baseFov ??= c.fov;
    const fov = aspect >= 4 / 3 ? this.baseFov : Math.min(100, 2 * Math.atan(Math.tan((this.baseFov * Math.PI) / 360) * (4 / 3) / aspect) * 180 / Math.PI);
    if (c.aspect !== aspect || c.fov !== fov) { c.aspect = aspect; c.fov = fov; c.updateProjectionMatrix(); }
    // a tall view looks more steeply down on a follow camera, so its extra height shows ground near the player, not the sky past the level
    this.tall = aspect < 1 ? Math.max(0.4, aspect * 1.2) : 1;
  }

  /** g.fx sparks into the instanced mesh (shrinking as they age) */
  drawFx(fx, palette) {
    const n = Math.min(256, fx.parts.length);
    if (!n && !this.sparks.count) return;
    const m = new THREE.Matrix4(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const q = fx.parts[i], k = q.size * (1 - q.age / q.life);
      m.makeScale(k, k, k).setPosition(q.x, q.y, q.z);
      this.sparks.setMatrixAt(i, m);
      this.sparks.setColorAt(i, c.copy(colorOf(q.color, palette)));
    }
    this.sparks.count = n;
    this.sparks.instanceMatrix.needsUpdate = true;
    if (this.sparks.instanceColor) this.sparks.instanceColor.needsUpdate = true;
  }

  /** Draw into the renderer, or into a viewport of a shared one (the wall, tiles). */
  render(viewport = null) {
    if (!this.renderer) return;
    if (viewport) {
      const { x, y, w, h } = viewport;
      this.fit(w / h);
      this.renderer.setViewport(x, y, w, h); this.renderer.setScissor(x, y, w, h); this.renderer.setScissorTest(true);
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** The scene as compact text for an agent (game scene): object counts and the camera. */
  digest() {
    let meshes = 0, tris = 0;
    this.scene.traverse((o) => { if (o.isMesh) { meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
    return { meshes, triangles: Math.round(tris), camera: this.camera.position.toArray().map((n) => Math.round(n * 10) / 10) };
  }
}
