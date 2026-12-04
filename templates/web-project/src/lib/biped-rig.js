// Shared biped pose rig . bipedPose(pose, phase, t) -> joint angles every humanoid/upright animal uses,
// so every character animates with the same timing. Angles in radians, 0 = limb hanging straight down,
// positive = swung FORWARD (toward +x; characters are drawn facing right, the renderer mirrors for face=-1).
// Feed into vec.chain(): shoulder/hip angle, then elbow/knee angle relative to it.
import { osc, ease, clamp } from './vec-toon.js';

export const POSES = ['idle', 'walk', 'attack1', 'attack2', 'attack3', 'jump', 'jumpAttack', 'hurt', 'down', 'getup', 'ko', 'special', 'throw', 'taunt', 'calm', 'enter'];

const Z = () => ({ bob: 0, lean: 0, head: 0, armF: [0.1, -0.2], armB: [-0.1, -0.2], legF: [0, 0], legB: [0, 0], lie: 0, spin: 0 });

/**
 * @param {string} pose one of POSES (unknown -> idle)
 * @param {number} phase 0..1 progress through the pose (attacks, hurt, getup, special, throw); loops for idle/walk
 * @param {number} t seconds (for breathing and walk cycles)
 * @returns {{bob,lean,head,armF:[sh,el],armB:[sh,el],legF:[hip,knee],legB:[hip,knee],lie,spin}}
 *   bob: px body offset (up positive), lean: torso tilt rad (+ forward), lie: 0..1 lying on back (down/ko), spin: rad (special)
 */
export function bipedPose(pose, phase = 0, t = 0) {
  const p = Z(), ph = clamp(phase, 0, 1);
  switch (pose) {
    case 'walk': {
      const w = osc(t, 1.8);
      p.legF = [0.45 * w, -0.35 * Math.max(0, -w) - 0.1]; p.legB = [-0.45 * w, -0.35 * Math.max(0, w) - 0.1];
      p.armF = [-0.4 * w, -0.4]; p.armB = [0.4 * w, -0.4]; p.bob = Math.abs(osc(t, 3.6)) * 3; p.lean = 0.06; break;
    }
    case 'attack1': case 'attack2': { // jab / cross: windup 0-.3, strike .3-.55, recover
      const k = ph < 0.3 ? -ease(ph / 0.3) * 0.5 : ph < 0.55 ? 1 : 1 - ease((ph - 0.55) / 0.45);
      const arm = pose === 'attack1' ? 'armF' : 'armB';
      p[arm] = [0.3 + 1.25 * Math.max(0, k), -0.9 * (1 - Math.max(0, k))]; p.lean = 0.15 * k; p.legF = [0.3, -0.1]; p.legB = [-0.3, -0.1]; break;
    }
    case 'attack3': { // big finisher: overhead swing / uppercut
      const k = ph < 0.35 ? -ease(ph / 0.35) : ph < 0.6 ? 1 : 1 - ease((ph - 0.6) / 0.4);
      p.armF = [0.2 + 1.9 * Math.max(0, k) - 0.8 * Math.max(0, -k), -0.3]; p.armB = [-0.3, -0.6]; p.lean = 0.25 * k; p.bob = 4 * Math.max(0, k);
      p.legF = [0.5, -0.2]; p.legB = [-0.4, -0.1]; break;
    }
    case 'jump': p.legF = [0.5, -1.0]; p.legB = [-0.2, -0.9]; p.armF = [-0.9, -0.6]; p.armB = [-1.1, -0.5]; break;
    case 'jumpAttack': p.legF = [1.3, -0.15]; p.legB = [-0.3, -1.1]; p.armF = [-0.6, -0.8]; p.armB = [-1.0, -0.6]; p.lean = -0.2; break;
    case 'hurt': { const k = 1 - ph; p.lean = -0.35 * k; p.head = -0.3 * k; p.armF = [-0.6 * k, -0.5]; p.armB = [-0.8 * k, -0.4]; break; }
    case 'down': case 'ko': p.lie = 1; p.armF = [-2.4, 0]; p.armB = [-2.6, 0]; p.legF = [0.2, 0]; p.legB = [-0.1, 0]; break;
    case 'getup': p.lie = 1 - ease(ph); p.legF = [0.8 * (1 - ph), -1.2 * (1 - ph)]; p.armF = [0.6, -0.4]; break;
    case 'special': p.spin = ph * Math.PI * 4; p.armF = [1.57, 0]; p.armB = [-1.57, 0]; p.bob = 6 * Math.sin(ph * Math.PI); break;
    case 'throw': { const k = ph < 0.4 ? -ease(ph / 0.4) : 1 - ease((ph - 0.4) / 0.6) * 0.6; p.armF = [0.4 + 1.6 * k, -0.5]; p.lean = 0.1 * k; break; }
    case 'taunt': p.armF = [2.6, -0.4 + 0.4 * osc(t, 3)]; p.armB = [-0.2, -1.6]; p.head = 0.15 * osc(t, 2); p.bob = 2 * Math.abs(osc(t, 2)); break;
    case 'calm': p.armF = [0.9, -1.8]; p.armB = [0.9, -1.8]; p.head = -0.1; p.bob = 3 * Math.abs(osc(t, 1.5)); break; // arms hugging an item
    case 'enter': case 'idle': default:
      p.bob = 1.5 * osc(t, 0.6); p.armF = [0.12 + 0.03 * osc(t, 0.6), -0.25]; p.armB = [-0.1, -0.25]; break;
  }
  return p;
}
