// Fight FX driven only by bus events + the snapshot: hit / block sparks by strength (pooled), one glowing mesh per projectile
// (tinted by the owner's accent colour), camera shake and punch-in on heavy hits and KOs.
import * as THREE from 'three';

export const STRENGTH = Object.freeze({
  light: { n: 6, speed: 3.2, size: 0.035, color: 0xfff2b0, shake: 0 },
  medium: { n: 9, speed: 4.2, size: 0.045, color: 0xffb347, shake: 0.03 },
  heavy: { n: 14, speed: 5.2, size: 0.055, color: 0xff6a2a, shake: 0.08 },
  super: { n: 20, speed: 6.5, size: 0.06, color: 0x7fe9ff, shake: 0.14 },
});
const BLOCK = { n: 7, speed: 3, size: 0.04, color: 0x9fd4ff, shake: 0 };

export function createFx(scene, { colors = ['#ff6040', '#40a0ff'] } = {}) {
  const root = new THREE.Group(); root.name = 'fx'; scene.add(root);
  const geo = new THREE.OctahedronGeometry(1, 0);
  const sparks = Array.from({ length: 96 }, () => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.visible = false; root.add(m); return { m, life: 0, max: 1, v: new THREE.Vector3() };
  });
  let si = 0, rnd = 1;
  const rand = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; }; // visual only, deterministic per session
  const projMeshes = [];
  function projMesh(i) {
    if (!projMeshes[i]) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2 }));
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      g.add(core, halo); g.userData = { core, halo }; root.add(g); projMeshes[i] = g;
    }
    return projMeshes[i];
  }
  function burst(x, y, cfg, dir) {
    for (let k = 0; k < cfg.n; k++) {
      const s = sparks[si]; si = (si + 1) % sparks.length;
      const a = (rand() - 0.5) * Math.PI * 1.2 + (dir > 0 ? 0 : Math.PI), v = cfg.speed * (0.4 + rand() * 0.8);
      s.v.set(Math.cos(a) * v, Math.sin(a) * v + 1.2, (rand() - 0.5) * v * 0.5);
      s.m.position.set(x, y, 0.4); s.m.scale.setScalar(cfg.size * (0.6 + rand() * 0.8));
      s.m.material.color.set(cfg.color); s.m.visible = true; s.life = s.max = 0.16 + rand() * 0.22;
    }
  }
  return {
    /** One bus event ({type, ...payload}); cam = the camera rig (shake / punch). */
    event(ev, { fighters, cam }) {
      if (ev.type === 'hit') {
        const def = fighters[ev.defender], att = fighters[ev.attacker];
        const x = (ev.x ?? def?.x ?? 0) / 100, y = (ev.y ?? 100) / 100, dir = att && def ? Math.sign(def.x - att.x) || 1 : 1;
        const cfg = ev.blocked ? BLOCK : STRENGTH[ev.strength] ?? STRENGTH.medium;
        burst(x, y, cfg, dir);
        if (cfg.shake) cam?.shake(cfg.shake);
        if (!ev.blocked && (ev.strength === 'heavy' || ev.strength === 'super')) cam?.punch(0.5);
      } else if (ev.type === 'ko') { cam?.shake(0.16); cam?.punch(1); }
      else if (ev.type === 'super') cam?.punch(0.8);
    },
    update(dt, snap) {
      for (const s of sparks) {
        if (!s.m.visible) continue;
        s.life -= dt; if (s.life <= 0) { s.m.visible = false; continue; }
        s.v.y -= 9 * dt; s.m.position.addScaledVector(s.v, dt); s.m.material.opacity = s.life / s.max;
      }
      const ps = snap?.projectiles ?? [];
      ps.forEach((p, i) => {
        const g = projMesh(i), col = colors[p.owner] ?? '#ffffff', k = /storm|beam|super/.test(p.kind) ? 1.8 : 1;
        g.visible = true; g.position.set(p.x / 100, p.y / 100, 0.1); g.scale.setScalar(k * (1 + 0.12 * Math.sin((p.age ?? 0) * 0.6)));
        g.userData.core.material.emissive.set(col); g.userData.halo.material.color.set(col);
      });
      for (let i = ps.length; i < projMeshes.length; i++) projMeshes[i].visible = false;
    },
    dispose() { root.removeFromParent(); },
  };
}
