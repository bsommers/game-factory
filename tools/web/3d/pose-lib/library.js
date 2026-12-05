// Pose library: rig-neutral keyframed poses for every base anim and move pose (ARCHITECTURE §4.3/§6). Pure: no three.js.
//
// A pose sample is { bones: { <canonical bone>: [x, y, z] degrees }, root: [fwd, up, side] (fractions of body height),
//   air: bool, plant: 'both'|'l'|'r'|null, clip: null|'walk'|'idle'|..., weights: { <group>: 0..1 } }.
// Angle semantics (character frame: +Z forward, +Y up, +X the character's left) are documented in README.md:
//   x = swing the segment's tip forward (arms/thighs raise forward, spine/neck/head bend forward; forearm +x bends the elbow,
//       shin -x bends the knee; foot +x points the toes down), z = swing the tip outward (left bones to the left, right bones to
//       the right; spine/neck/head lean to the character's left), y = twist about the segment's own axis.
//   hips = the whole body about the hips: x pitch forward, y yaw toward the character's left, z roll toward the left.
// Forearm/hand angles are relative to the upper arm/forearm, shin relative to the thigh; everything else is relative to its
// canonical parent (arms ride the chest, legs ride the hips) except feet, which stay level with the hips unless rotated.

export const BASE_ANIMS = Object.freeze(['idle', 'walk', 'walkBack', 'crouch', 'jump', 'block', 'crouchBlock', 'hitHigh', 'hitLow',
  'airHit', 'knockdown', 'getup', 'dizzy', 'ko', 'win', 'lose', 'intro', 'throw', 'thrown']);
export const MOVE_POSES = Object.freeze(['jab', 'straight', 'hook', 'uppercut', 'lowKick', 'midKick', 'highKick', 'roundhouse',
  'sweep', 'crouchJab', 'crouchPunch', 'crouchKick', 'airPunch', 'airKick', 'divekick', 'projectile', 'spinAttack', 'risingAttack',
  'dashAttack', 'headbutt', 'slam', 'grab', 'super', 'taunt']);

/** Bone groups for per-pose weights (how much the procedural pose overrides a clip-driven base). */
export const GROUPS = Object.freeze({
  hips: ['hips'], spine: ['spine', 'chest'], head: ['neck', 'head'], tail: ['tail'],
  arms: ['lUpperArm', 'lForearm', 'lHand', 'rUpperArm', 'rForearm', 'rHand'],
  legs: ['lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot'],
});
const GROUP_OF = Object.fromEntries(Object.entries(GROUPS).flatMap(([g, bs]) => bs.map((b) => [b, g])));
export const groupOf = (bone) => GROUP_OF[bone] ?? 'spine';

// ---- building blocks --------------------------------------------------------------------------------------------------------
const GUARD = { lUpperArm: [38, 0, 16], lForearm: [100, 0, 0], lHand: [0, 0, 0], rUpperArm: [22, 0, 22], rForearm: [122, 0, 0] };
const LEGS = { lThigh: [26, 0, 7], lShin: [-42, 0, 0], rThigh: [-8, 0, 9], rShin: [-30, 0, 0], lFoot: [0, 0, 0], rFoot: [0, 0, 0] };
const TORSO = { hips: [0, 0, 0], spine: [6, 0, 0], chest: [5, 8, 0], neck: [-4, 0, 0], head: [-4, -6, 0], tail: [-30, 0, 0] };
/** The fighting stance every grounded pose starts from. */
export const STANCE = Object.freeze({ ...TORSO, ...GUARD, ...LEGS });
const CROUCH = { hips: [0, 0, 0], spine: [24, 0, 0], chest: [12, 8, 0], neck: [-16, 0, 0], head: [-12, -6, 0], ...GUARD,
  lUpperArm: [50, 0, 16], rUpperArm: [36, 0, 22], lThigh: [95, 0, 12], lShin: [-128, 0, 0], rThigh: [62, 0, 14], rShin: [-120, 0, 0],
  lFoot: [0, 0, 0], rFoot: [0, 0, 0], tail: [-10, 0, 0] };
const TUCK = { ...TORSO, spine: [14, 0, 0], ...GUARD, lUpperArm: [55, 0, 25], rUpperArm: [45, 0, 30], lThigh: [80, 0, 10],
  lShin: [-105, 0, 0], rThigh: [55, 0, 10], rShin: [-95, 0, 0], lFoot: [25, 0, 0], rFoot: [25, 0, 0], tail: [-50, 0, 0] };
const LIMP = { lUpperArm: [-5, 0, 14], lForearm: [12, 0, 0], rUpperArm: [-5, 0, 14], rForearm: [12, 0, 0] };
const UPRIGHT = { lThigh: [4, 0, 6], lShin: [-6, 0, 0], rThigh: [-2, 0, 6], rShin: [-6, 0, 0] };

const P = (base, keys, meta = {}) => ({ base, keys, ...meta });

// ---- the library ------------------------------------------------------------------------------------------------------------
// keys: { t01: { bone: [x,y,z], root?: [fwd, up, side], plant?: 'both'|'l'|'r'|null } }. Bones absent from a key use `base`.
export const POSES = {
  // Base anims ---------------------------------------------------------------------------------------------------------------
  idle: P(STANCE, {
    0: {}, 0.5: { spine: [8, 0, 0], chest: [8, 8, 0], lUpperArm: [36, 0, 16], rUpperArm: [20, 0, 22], lShin: [-48, 0, 0], rShin: [-36, 0, 0], head: [-2, -6, 0] }, 1: {},
  }, { loop: true, period: 1.4, clip: 'idle', weights: { legs: 0.0, hips: 0.0, arms: 0.85, spine: 0.6, head: 0.5 }, clipOnly: false }),
  walk: P(STANCE, {
    0: { lThigh: [34, 0, 7], lShin: [-24, 0, 0], rThigh: [-14, 0, 9], rShin: [-26, 0, 0], plant: 'both' },
    0.25: { lThigh: [14, 0, 7], lShin: [-22, 0, 0], rThigh: [22, 0, 9], rShin: [-70, 0, 0], plant: 'l' },
    0.5: { lThigh: [8, 0, 7], lShin: [-34, 0, 0], rThigh: [24, 0, 9], rShin: [-28, 0, 0], plant: 'both' },
    0.75: { lThigh: [40, 0, 7], lShin: [-75, 0, 0], rThigh: [-6, 0, 9], rShin: [-24, 0, 0], plant: 'r' },
    1: { lThigh: [34, 0, 7], lShin: [-24, 0, 0], rThigh: [-14, 0, 9], rShin: [-26, 0, 0], plant: 'both' },
  }, { loop: true, period: 0.8, clip: 'walk', weights: { legs: 0, hips: 0, arms: 1, spine: 0.5, head: 0.4 } }),
  walkBack: P({ ...STANCE, spine: [0, 0, 0], chest: [-2, 8, 0] }, {
    0: { lThigh: [30, 0, 7], lShin: [-40, 0, 0], rThigh: [-6, 0, 9], rShin: [-30, 0, 0] },
    0.25: { lThigh: [36, 0, 7], lShin: [-70, 0, 0], rThigh: [-2, 0, 9], rShin: [-24, 0, 0], plant: 'r' },
    0.5: { lThigh: [18, 0, 7], lShin: [-30, 0, 0], rThigh: [-14, 0, 9], rShin: [-36, 0, 0] },
    0.75: { lThigh: [14, 0, 7], lShin: [-26, 0, 0], rThigh: [10, 0, 9], rShin: [-72, 0, 0], plant: 'l' },
    1: { lThigh: [30, 0, 7], lShin: [-40, 0, 0], rThigh: [-6, 0, 9], rShin: [-30, 0, 0] },
  }, { loop: true, period: 0.95, clip: 'walk', clipSpeed: -1, weights: { legs: 0, hips: 0, arms: 1, spine: 0.6, head: 0.4 } }),
  crouch: P(CROUCH, { 0: {}, 0.5: { spine: [27, 0, 0] }, 1: {} }, { loop: true, period: 1.2 }),
  jump: P(TUCK, {
    0: { ...UPRIGHT, lUpperArm: [70, 0, 30], rUpperArm: [60, 0, 35], lFoot: [30, 0, 0], rFoot: [30, 0, 0] },
    0.3: {}, 0.7: {}, 1: { lThigh: [40, 0, 8], lShin: [-40, 0, 0], rThigh: [20, 0, 8], rShin: [-30, 0, 0] },
  }, { air: true }),
  block: P(STANCE, {
    0: { chest: [-6, 14, 0], neck: [10, 0, 0], head: [12, -10, 0], lUpperArm: [72, 0, 6], lForearm: [118, 0, 0], rUpperArm: [62, 0, 10], rForearm: [132, 0, 0], spine: [0, 0, 0] },
    1: { chest: [-6, 14, 0], neck: [10, 0, 0], head: [12, -10, 0], lUpperArm: [72, 0, 6], lForearm: [118, 0, 0], rUpperArm: [62, 0, 10], rForearm: [132, 0, 0], spine: [0, 0, 0] },
  }),
  crouchBlock: P(CROUCH, {
    0: { lUpperArm: [80, 0, 6], lForearm: [115, 0, 0], rUpperArm: [70, 0, 10], rForearm: [130, 0, 0], neck: [0, 0, 0], head: [10, 0, 0] },
    1: { lUpperArm: [80, 0, 6], lForearm: [115, 0, 0], rUpperArm: [70, 0, 10], rForearm: [130, 0, 0], neck: [0, 0, 0], head: [10, 0, 0] },
  }),
  hitHigh: P(STANCE, {
    0: {},
    0.15: { spine: [-14, 0, 6], chest: [-16, -14, 0], neck: [-22, 0, 0], head: [-26, 20, 10], lUpperArm: [20, 0, 50], lForearm: [40, 0, 0], rUpperArm: [10, 0, 45], rForearm: [50, 0, 0], root: [-0.04, 0, 0] },
    0.5: { spine: [-8, 0, 3], chest: [-8, -8, 0], neck: [-10, 0, 0], head: [-12, 10, 5], lUpperArm: [25, 0, 35], rUpperArm: [18, 0, 35] },
    1: {},
  }),
  hitLow: P(STANCE, {
    0: {},
    0.15: { spine: [30, 0, 0], chest: [24, 0, 0], neck: [10, 0, 0], head: [14, 0, 0], lUpperArm: [40, 0, 0], lForearm: [80, 0, 0], rUpperArm: [36, 0, 0], rForearm: [86, 0, 0], lThigh: [40, 0, 7], lShin: [-60, 0, 0], rThigh: [10, 0, 9], rShin: [-50, 0, 0], root: [-0.03, 0, 0] },
    0.5: { spine: [22, 0, 0], chest: [16, 0, 0] },
    1: {},
  }),
  airHit: P(TUCK, {
    0: { hips: [-25, 0, 0], spine: [-15, 0, 0], chest: [-12, 0, 0], neck: [-20, 0, 0], head: [-20, 0, 0], lUpperArm: [110, 0, 60], lForearm: [20, 0, 0], rUpperArm: [95, 0, 70], rForearm: [30, 0, 0], lThigh: [30, 0, 15], lShin: [-40, 0, 0], rThigh: [10, 0, 20], rShin: [-20, 0, 0] },
    1: { hips: [-60, 0, 0], spine: [-10, 0, 0], chest: [-10, 0, 0], neck: [-10, 0, 0], head: [-14, 0, 0], lUpperArm: [140, 0, 60], lForearm: [20, 0, 0], rUpperArm: [130, 0, 70], rForearm: [30, 0, 0], lThigh: [40, 0, 15], lShin: [-50, 0, 0], rThigh: [20, 0, 20], rShin: [-30, 0, 0] },
  }, { air: true }),
  knockdown: P(STANCE, {
    0: { spine: [-10, 0, 0], chest: [-10, 0, 0], head: [-20, 0, 0], lUpperArm: [40, 0, 50], rUpperArm: [30, 0, 50] },
    0.25: { hips: [-45, 0, 0], spine: [-5, 0, 0], neck: [10, 0, 0], head: [10, 0, 0], lUpperArm: [90, 0, 60], lForearm: [20, 0, 0], rUpperArm: [80, 0, 60], rForearm: [20, 0, 0], lThigh: [50, 0, 10], lShin: [-40, 0, 0], rThigh: [30, 0, 10], rShin: [-30, 0, 0], plant: null },
    0.5: { ...LIMP, hips: [-88, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [12, 0, 0], head: [8, 18, 0], lUpperArm: [150, 0, 40], rUpperArm: [140, 0, 50], lThigh: [30, 0, 12], lShin: [-30, 0, 0], rThigh: [10, 0, 8], rShin: [-10, 0, 0], plant: null },
    1: { ...LIMP, hips: [-90, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [4, 0, 0], head: [0, 24, 0], lUpperArm: [160, 0, 40], lForearm: [10, 0, 0], rUpperArm: [150, 0, 50], rForearm: [20, 0, 0], lThigh: [40, 0, 14], lShin: [-60, 0, 0], rThigh: [6, 0, 8], rShin: [-6, 0, 0], plant: null },
  }, { ground: 'body' }),
  getup: P(STANCE, {
    0: { ...LIMP, hips: [-90, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [4, 0, 0], head: [0, 20, 0], lUpperArm: [160, 0, 40], rUpperArm: [150, 0, 50], lThigh: [40, 0, 14], lShin: [-60, 0, 0], rThigh: [6, 0, 8], rShin: [-6, 0, 0], plant: null },
    0.35: { hips: [-45, 0, 0], spine: [40, 0, 0], chest: [20, 0, 0], neck: [-10, 0, 0], lUpperArm: [-30, 0, 30], lForearm: [10, 0, 0], rUpperArm: [-30, 0, 30], rForearm: [10, 0, 0], lThigh: [110, 0, 14], lShin: [-130, 0, 0], rThigh: [100, 0, 10], rShin: [-120, 0, 0], plant: null },
    0.7: { ...CROUCH, plant: 'both' },
    1: {},
  }, { ground: 'body' }),
  dizzy: P({ ...STANCE, ...LIMP }, {
    0: { hips: [0, 0, 6], spine: [10, 0, 6], chest: [6, 0, 6], neck: [10, 0, -12], head: [12, 20, -14], lUpperArm: [0, 0, 18], rUpperArm: [-4, 0, 10] },
    0.25: { hips: [0, 0, 0], spine: [14, 0, 0], chest: [8, 0, 0], neck: [18, 0, 0], head: [14, 0, 0] },
    0.5: { hips: [0, 0, -6], spine: [10, 0, -6], chest: [6, 0, -6], neck: [10, 0, 12], head: [12, -20, 14], lUpperArm: [-4, 0, 10], rUpperArm: [0, 0, 18] },
    0.75: { hips: [0, 0, 0], spine: [6, 0, 0], chest: [4, 0, 0], neck: [-8, 0, 0], head: [-14, 0, 0] },
    1: { hips: [0, 0, 6], spine: [10, 0, 6], chest: [6, 0, 6], neck: [10, 0, -12], head: [12, 20, -14], lUpperArm: [0, 0, 18], rUpperArm: [-4, 0, 10] },
  }, { loop: true, period: 1.6 }),
  ko: P(STANCE, {
    0: { spine: [-16, 0, 0], chest: [-14, -20, 0], neck: [-20, 0, 0], head: [-30, 0, 0], lUpperArm: [60, 0, 70], lForearm: [10, 0, 0], rUpperArm: [50, 0, 70], rForearm: [10, 0, 0] },
    0.3: { hips: [-55, 0, 0], spine: [-10, 0, 0], neck: [0, 0, 0], head: [-10, 0, 0], lUpperArm: [120, 0, 70], rUpperArm: [110, 0, 70], lThigh: [55, 0, 10], lShin: [-20, 0, 0], rThigh: [35, 0, 10], rShin: [-10, 0, 0], plant: null },
    0.6: { ...LIMP, hips: [-90, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [4, 0, 0], head: [0, 30, 0], lUpperArm: [165, 0, 55], rUpperArm: [160, 0, 60], lThigh: [20, 0, 16], lShin: [-30, 0, 0], rThigh: [4, 0, 12], rShin: [-4, 0, 0], plant: null },
    1: { ...LIMP, hips: [-90, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [4, 0, 0], head: [0, 34, 0], lUpperArm: [168, 0, 55], rUpperArm: [162, 0, 60], lThigh: [22, 0, 16], lShin: [-34, 0, 0], rThigh: [4, 0, 12], rShin: [-4, 0, 0], plant: null },
  }, { ground: 'body' }),
  win: P({ ...STANCE, ...UPRIGHT }, {
    0: {},
    0.3: { spine: [-6, 0, 0], chest: [-8, 0, 0], head: [-14, 0, 0], rUpperArm: [175, 0, 10], rForearm: [10, 0, 0], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0] },
    0.65: { spine: [-6, 0, 0], chest: [-8, 0, 0], head: [-18, 0, 0], rUpperArm: [170, 0, 20], rForearm: [30, 0, 0], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0] },
    1: { spine: [-6, 0, 0], chest: [-8, 0, 0], head: [-14, 0, 0], rUpperArm: [175, 0, 10], rForearm: [10, 0, 0], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0] },
  }, { clip: 'win', weights: { legs: 0, hips: 0, arms: 0, spine: 0, head: 0 }, clipOnly: true }),
  lose: P({ ...STANCE, ...LIMP }, {
    0: {},
    0.4: { spine: [26, 0, 0], chest: [16, 0, 0], neck: [24, 0, 0], head: [20, 0, 0], lThigh: [70, 0, 10], lShin: [-90, 0, 0], rThigh: [20, 0, 10], rShin: [-110, 0, 0], plant: null },
    1: { spine: [30, 0, 0], chest: [18, 0, 0], neck: [26, 0, 0], head: [22, 0, 0], lUpperArm: [20, 0, 10], lForearm: [20, 0, 0], rUpperArm: [10, 0, 8], rForearm: [30, 0, 0], lThigh: [80, 0, 10], lShin: [-95, 0, 0], rThigh: [10, 0, 10], rShin: [-120, 0, 0], plant: null },
  }, { ground: 'body' }),
  intro: P({ ...STANCE, ...UPRIGHT }, {
    0: { lUpperArm: [10, 0, 20], lForearm: [20, 0, 0], rUpperArm: [10, 0, 20], rForearm: [20, 0, 0] },
    0.3: { spine: [-4, 0, 0], chest: [-6, 0, 0], lUpperArm: [10, -40, 75], lForearm: [120, 0, 0], rUpperArm: [10, -40, 75], rForearm: [120, 0, 0], head: [-10, 0, 0] },
    0.6: { spine: [-4, 0, 0], chest: [-6, 0, 0], lUpperArm: [10, -40, 80], lForearm: [125, 0, 0], rUpperArm: [10, -40, 80], rForearm: [125, 0, 0], head: [-10, 0, 0] },
    1: {},
  }, { clip: 'intro', weights: { legs: 0, hips: 0, arms: 0, spine: 0, head: 0 }, clipOnly: true }),
  throw: P(STANCE, {
    0: {},
    0.25: { spine: [24, 0, 0], chest: [10, 0, 0], lUpperArm: [80, 0, 10], lForearm: [20, 0, 0], rUpperArm: [80, 0, 10], rForearm: [24, 0, 0], root: [0.02, 0, 0] },
    0.55: { hips: [0, 45, 0], spine: [10, 20, 0], chest: [0, 20, 0], lUpperArm: [90, 0, 30], lForearm: [30, 0, 0], rUpperArm: [100, 0, 20], rForearm: [30, 0, 0] },
    0.8: { hips: [0, 80, 0], spine: [20, 20, 0], chest: [10, 10, 0], lUpperArm: [70, 0, 60], lForearm: [10, 0, 0], rUpperArm: [90, 0, 60], rForearm: [10, 0, 0] },
    1: { hips: [0, 0, 0] },
  }),
  thrown: P(TUCK, {
    0: { hips: [10, 0, 0], ...LIMP, plant: 'both' },
    0.3: { hips: [-80, 0, 0], lUpperArm: [140, 0, 60], rUpperArm: [140, 0, 60], lThigh: [40, 0, 10], lShin: [-40, 0, 0], rThigh: [20, 0, 10], rShin: [-20, 0, 0] },
    0.6: { hips: [-200, 0, 0], lUpperArm: [140, 0, 60], rUpperArm: [140, 0, 60] },
    1: { hips: [-270, 0, 0], ...LIMP, lThigh: [20, 0, 10], lShin: [-20, 0, 0], rThigh: [10, 0, 10], rShin: [-10, 0, 0] },
  }, { air: true }),

  // Move poses ---------------------------------------------------------------------------------------------------------------
  jab: P(STANCE, {
    0: {},
    0.3: { chest: [8, -14, 0], lUpperArm: [86, 0, 4], lForearm: [6, 0, 0], head: [-4, 4, 0] },
    0.55: { chest: [8, -14, 0], lUpperArm: [84, 0, 4], lForearm: [10, 0, 0], head: [-4, 4, 0] },
    1: {},
  }),
  straight: P(STANCE, {
    0: {},
    0.25: { hips: [0, 6, 0], spine: [10, 10, 0], chest: [8, 34, 0], rUpperArm: [88, 0, 6], rForearm: [6, 0, 0], lUpperArm: [30, 0, 30], lForearm: [125, 0, 0], rThigh: [-14, 0, 9], rShin: [-14, 0, 0], rFoot: [30, 0, 0], plant: 'l', root: [0.02, 0, 0] },
    0.55: { hips: [0, 6, 0], spine: [10, 10, 0], chest: [8, 34, 0], rUpperArm: [86, 0, 6], rForearm: [10, 0, 0], lUpperArm: [30, 0, 30], lForearm: [125, 0, 0], rThigh: [-14, 0, 9], rShin: [-14, 0, 0], rFoot: [30, 0, 0], plant: 'l', root: [0.02, 0, 0] },
    1: {},
  }),
  hook: P(STANCE, {
    0: {},
    0.2: { chest: [6, -10, 0], rUpperArm: [60, -60, 70], rForearm: [100, 0, 0] },
    0.45: { hips: [0, 14, 0], spine: [8, 16, 0], chest: [6, 34, 0], rUpperArm: [88, -80, 45], rForearm: [96, 0, 0], lUpperArm: [30, 0, 30], lForearm: [120, 0, 0] },
    0.6: { hips: [0, 14, 0], spine: [8, 16, 0], chest: [6, 38, 0], rUpperArm: [88, -80, 40], rForearm: [96, 0, 0], lUpperArm: [30, 0, 30], lForearm: [120, 0, 0] },
    1: {},
  }),
  uppercut: P(STANCE, {
    0: {},
    0.25: { spine: [24, 10, 0], chest: [10, 20, 0], rUpperArm: [-10, 0, 20], rForearm: [100, 0, 0], lThigh: [50, 0, 7], lShin: [-80, 0, 0], rThigh: [10, 0, 9], rShin: [-70, 0, 0] },
    0.5: { spine: [-8, 10, 0], chest: [-8, 30, 0], head: [-16, 0, 0], rUpperArm: [140, 0, 14], rForearm: [55, 0, 0], lUpperArm: [20, 0, 30], lForearm: [110, 0, 0], ...UPRIGHT, rFoot: [30, 0, 0] },
    0.65: { spine: [-8, 10, 0], chest: [-8, 30, 0], head: [-16, 0, 0], rUpperArm: [145, 0, 14], rForearm: [50, 0, 0], lUpperArm: [20, 0, 30], lForearm: [110, 0, 0], ...UPRIGHT, rFoot: [30, 0, 0] },
    1: {},
  }),
  lowKick: P(STANCE, {
    0: {},
    0.3: { spine: [-4, 0, 0], chest: [-4, 0, 0], rThigh: [50, 0, 6], rShin: [-8, 0, 0], rFoot: [40, 0, 0], lThigh: [20, 0, 7], lShin: [-30, 0, 0], plant: 'l' },
    0.55: { spine: [-4, 0, 0], chest: [-4, 0, 0], rThigh: [52, 0, 6], rShin: [-6, 0, 0], rFoot: [40, 0, 0], lThigh: [20, 0, 7], lShin: [-30, 0, 0], plant: 'l' },
    1: {},
  }),
  midKick: P(STANCE, {
    0: {},
    0.2: { rThigh: [80, 0, 8], rShin: [-100, 0, 0], plant: 'l' },
    0.4: { hips: [0, 20, 0], spine: [-16, 0, 0], chest: [-8, -10, 0], rThigh: [88, 0, 10], rShin: [-6, 0, 0], rFoot: [50, 0, 0], lThigh: [10, 0, 7], lShin: [-20, 0, 0], plant: 'l' },
    0.6: { hips: [0, 20, 0], spine: [-16, 0, 0], chest: [-8, -10, 0], rThigh: [88, 0, 10], rShin: [-8, 0, 0], rFoot: [50, 0, 0], lThigh: [10, 0, 7], lShin: [-20, 0, 0], plant: 'l' },
    1: {},
  }),
  highKick: P(STANCE, {
    0: {},
    0.2: { rThigh: [100, 0, 8], rShin: [-110, 0, 0], plant: 'l' },
    0.4: { hips: [-4, 30, 0], spine: [-12, 0, 0], chest: [-6, -14, 0], head: [10, 0, 0], rThigh: [118, 0, 16], rShin: [-4, 0, 0], rFoot: [50, 0, 0], lThigh: [6, 0, 7], lShin: [-14, 0, 0], lUpperArm: [30, 0, 40], plant: 'l' },
    0.6: { hips: [-4, 30, 0], spine: [-12, 0, 0], chest: [-6, -14, 0], head: [10, 0, 0], rThigh: [116, 0, 16], rShin: [-6, 0, 0], rFoot: [50, 0, 0], lThigh: [6, 0, 7], lShin: [-14, 0, 0], lUpperArm: [30, 0, 40], plant: 'l' },
    1: {},
  }),
  roundhouse: P(STANCE, {
    0: {},
    0.2: { hips: [0, 40, 0], rThigh: [70, 0, 40], rShin: [-100, 0, 0], plant: 'l' },
    0.45: { hips: [0, 80, -20], spine: [-10, 0, -20], chest: [-6, -20, 0], rThigh: [90, 0, 80], rShin: [-6, 0, 0], rFoot: [50, 0, 0], lThigh: [6, 0, 4], lShin: [-14, 0, 0], lUpperArm: [20, 0, 50], rUpperArm: [10, 0, 50], plant: 'l' },
    0.6: { hips: [0, 95, -20], spine: [-10, 0, -20], chest: [-6, -20, 0], rThigh: [90, 0, 80], rShin: [-8, 0, 0], rFoot: [50, 0, 0], lThigh: [6, 0, 4], lShin: [-14, 0, 0], lUpperArm: [20, 0, 50], rUpperArm: [10, 0, 50], plant: 'l' },
    1: {},
  }),
  sweep: P(CROUCH, {
    0: {},
    0.25: { hips: [0, 40, 0], spine: [36, 0, 0], lUpperArm: [60, 0, 30], lForearm: [20, 0, 0], rThigh: [80, 0, 60], rShin: [-20, 0, 0], plant: 'l' },
    0.5: { hips: [0, 120, 0], spine: [40, 0, 0], lUpperArm: [70, 0, 40], lForearm: [10, 0, 0], rUpperArm: [60, 0, 40], rThigh: [85, 0, 70], rShin: [-4, 0, 0], rFoot: [40, 0, 0], plant: 'l' },
    0.7: { hips: [0, 160, 0], spine: [40, 0, 0], lUpperArm: [70, 0, 40], rUpperArm: [60, 0, 40], rThigh: [80, 0, 70], rShin: [-10, 0, 0], plant: 'l' },
    1: { hips: [0, 0, 0] },
  }),
  crouchJab: P(CROUCH, {
    0: {},
    0.3: { chest: [12, -14, 0], lUpperArm: [84, 0, 4], lForearm: [6, 0, 0] },
    0.55: { chest: [12, -14, 0], lUpperArm: [84, 0, 4], lForearm: [8, 0, 0] },
    1: {},
  }),
  crouchPunch: P(CROUCH, {
    0: {},
    0.3: { spine: [10, 10, 0], chest: [0, 34, 0], head: [-20, 0, 0], rUpperArm: [125, 0, 8], rForearm: [10, 0, 0] },
    0.6: { spine: [10, 10, 0], chest: [0, 34, 0], head: [-20, 0, 0], rUpperArm: [130, 0, 8], rForearm: [14, 0, 0] },
    1: {},
  }),
  crouchKick: P(CROUCH, {
    0: {},
    0.3: { spine: [10, 0, 0], lThigh: [84, 0, 10], lShin: [-6, 0, 0], lFoot: [40, 0, 0], plant: 'r' },
    0.55: { spine: [10, 0, 0], lThigh: [86, 0, 10], lShin: [-4, 0, 0], lFoot: [40, 0, 0], plant: 'r' },
    1: {},
  }),
  airPunch: P(TUCK, {
    0: {},
    0.3: { spine: [18, 0, 0], chest: [10, 30, 0], rUpperArm: [62, 0, 6], rForearm: [6, 0, 0] },
    0.6: { spine: [18, 0, 0], chest: [10, 30, 0], rUpperArm: [60, 0, 6], rForearm: [8, 0, 0] },
    1: {},
  }, { air: true }),
  airKick: P(TUCK, {
    0: {},
    0.3: { spine: [-10, 0, 0], rThigh: [92, 0, 10], rShin: [-4, 0, 0], rFoot: [50, 0, 0], lThigh: [70, 0, 10], lShin: [-110, 0, 0] },
    0.65: { spine: [-10, 0, 0], rThigh: [90, 0, 10], rShin: [-6, 0, 0], rFoot: [50, 0, 0], lThigh: [70, 0, 10], lShin: [-110, 0, 0] },
    1: {},
  }, { air: true }),
  divekick: P(TUCK, {
    0: {},
    0.25: { hips: [35, 0, 0], spine: [-6, 0, 0], rThigh: [22, 0, 8], rShin: [-2, 0, 0], rFoot: [60, 0, 0], lThigh: [70, 0, 10], lShin: [-115, 0, 0], lUpperArm: [-20, 0, 40], rUpperArm: [-10, 0, 40] },
    1: { hips: [35, 0, 0], spine: [-6, 0, 0], rThigh: [22, 0, 8], rShin: [-2, 0, 0], rFoot: [60, 0, 0], lThigh: [70, 0, 10], lShin: [-115, 0, 0], lUpperArm: [-20, 0, 40], rUpperArm: [-10, 0, 40] },
  }, { air: true }),
  projectile: P(STANCE, {
    0: {},
    0.3: { hips: [0, -14, 0], spine: [4, -10, 0], chest: [0, -30, 0], lUpperArm: [-20, 0, 30], lForearm: [100, 0, 0], rUpperArm: [-30, 0, 20], rForearm: [110, 0, 0] },
    0.5: { hips: [0, 10, 0], spine: [16, 6, 0], chest: [6, 12, 0], lUpperArm: [84, 0, -6], lForearm: [8, 0, 0], rUpperArm: [80, 0, 2], rForearm: [10, 0, 0], lThigh: [36, 0, 7], lShin: [-60, 0, 0], root: [0.015, 0, 0] },
    0.7: { hips: [0, 10, 0], spine: [16, 6, 0], chest: [6, 12, 0], lUpperArm: [84, 0, -6], lForearm: [8, 0, 0], rUpperArm: [80, 0, 2], rForearm: [10, 0, 0], lThigh: [36, 0, 7], lShin: [-60, 0, 0], root: [0.015, 0, 0] },
    1: {},
  }),
  spinAttack: P({ ...STANCE, ...UPRIGHT }, {
    0: { hips: [0, 0, 0] },
    0.15: { hips: [0, 0, 0], lUpperArm: [10, 0, 88], lForearm: [10, 0, 0], rUpperArm: [10, 0, 88], rForearm: [10, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0] },
    0.35: { hips: [0, 120, 0], lUpperArm: [10, 0, 88], lForearm: [10, 0, 0], rUpperArm: [10, 0, 88], rForearm: [10, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0] },
    0.55: { hips: [0, 240, 0], lUpperArm: [10, 0, 88], lForearm: [10, 0, 0], rUpperArm: [10, 0, 88], rForearm: [10, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0] },
    0.75: { hips: [0, 360, 0], lUpperArm: [10, 0, 88], lForearm: [10, 0, 0], rUpperArm: [10, 0, 88], rForearm: [10, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0] },
    1: { hips: [0, 360, 0] },
  }, { clip: 'special', weights: { legs: 1, hips: 1, arms: 1, spine: 1, head: 1 }, plantDefault: null }),
  risingAttack: P(STANCE, {
    0: {},
    0.15: { spine: [24, 0, 0], rUpperArm: [-10, 0, 20], rForearm: [110, 0, 0], lThigh: [60, 0, 7], lShin: [-90, 0, 0], rThigh: [20, 0, 9], rShin: [-80, 0, 0] },
    0.35: { hips: [0, 30, 0], spine: [-10, 10, 0], chest: [-10, 20, 0], head: [-20, 0, 0], rUpperArm: [172, 0, 6], rForearm: [10, 0, 0], lUpperArm: [-10, 0, 30], lForearm: [60, 0, 0], lThigh: [90, 0, 10], lShin: [-100, 0, 0], rThigh: [-6, 0, 6], rShin: [-10, 0, 0], rFoot: [50, 0, 0], plant: null },
    0.7: { hips: [0, 30, 0], spine: [-10, 10, 0], chest: [-10, 20, 0], head: [-20, 0, 0], rUpperArm: [172, 0, 6], rForearm: [10, 0, 0], lUpperArm: [-10, 0, 30], lForearm: [60, 0, 0], lThigh: [90, 0, 10], lShin: [-100, 0, 0], rThigh: [-6, 0, 6], rShin: [-10, 0, 0], rFoot: [50, 0, 0], plant: null },
    1: {},
  }, { air: true }),
  dashAttack: P(STANCE, {
    0: {},
    0.25: { spine: [30, 20, 0], chest: [14, 30, 0], head: [-24, -10, 0], rUpperArm: [70, 0, 30], rForearm: [120, 0, 0], lUpperArm: [-30, 0, 20], lForearm: [60, 0, 0], lThigh: [60, 0, 7], lShin: [-70, 0, 0], rThigh: [-30, 0, 9], rShin: [-10, 0, 0], root: [0.03, 0, 0] },
    0.6: { spine: [30, 20, 0], chest: [14, 30, 0], head: [-24, -10, 0], rUpperArm: [75, 0, 30], rForearm: [125, 0, 0], lUpperArm: [-30, 0, 20], lForearm: [60, 0, 0], lThigh: [60, 0, 7], lShin: [-70, 0, 0], rThigh: [-30, 0, 9], rShin: [-10, 0, 0], root: [0.03, 0, 0] },
    1: {},
  }),
  headbutt: P(STANCE, {
    0: {},
    0.25: { spine: [-14, 0, 0], chest: [-10, 0, 0], neck: [-25, 0, 0], head: [-20, 0, 0], lUpperArm: [10, 0, 30], rUpperArm: [10, 0, 30] },
    0.45: { spine: [36, 0, 0], chest: [16, 0, 0], neck: [20, 0, 0], head: [14, 0, 0], lUpperArm: [-30, 0, 24], lForearm: [40, 0, 0], rUpperArm: [-30, 0, 24], rForearm: [40, 0, 0], root: [0.025, 0, 0] },
    0.6: { spine: [36, 0, 0], chest: [16, 0, 0], neck: [20, 0, 0], head: [14, 0, 0], lUpperArm: [-30, 0, 24], lForearm: [40, 0, 0], rUpperArm: [-30, 0, 24], rForearm: [40, 0, 0], root: [0.025, 0, 0] },
    1: {},
  }),
  slam: P(STANCE, {
    0: {},
    0.3: { spine: [-16, 0, 0], chest: [-12, 0, 0], head: [-14, 0, 0], lUpperArm: [175, 0, 6], lForearm: [40, 0, 0], rUpperArm: [175, 0, 6], rForearm: [40, 0, 0], ...UPRIGHT },
    0.5: { spine: [46, 0, 0], chest: [20, 0, 0], head: [0, 0, 0], lUpperArm: [60, 0, 2], lForearm: [10, 0, 0], rUpperArm: [60, 0, 2], rForearm: [10, 0, 0], lThigh: [60, 0, 10], lShin: [-90, 0, 0], rThigh: [20, 0, 10], rShin: [-80, 0, 0] },
    0.7: { spine: [46, 0, 0], chest: [20, 0, 0], head: [0, 0, 0], lUpperArm: [55, 0, 2], lForearm: [10, 0, 0], rUpperArm: [55, 0, 2], rForearm: [10, 0, 0], lThigh: [60, 0, 10], lShin: [-90, 0, 0], rThigh: [20, 0, 10], rShin: [-80, 0, 0] },
    1: {},
  }),
  grab: P(STANCE, {
    0: {},
    0.35: { spine: [24, 0, 0], chest: [8, 0, 0], head: [-14, 0, 0], lUpperArm: [82, 0, 14], lForearm: [24, 0, 0], rUpperArm: [82, 0, 14], rForearm: [24, 0, 0], lThigh: [40, 0, 7], lShin: [-50, 0, 0], root: [0.02, 0, 0] },
    0.6: { spine: [20, 0, 0], chest: [8, 0, 0], head: [-14, 0, 0], lUpperArm: [80, 0, 6], lForearm: [50, 0, 0], rUpperArm: [80, 0, 6], rForearm: [50, 0, 0], lThigh: [40, 0, 7], lShin: [-50, 0, 0], root: [0.02, 0, 0] },
    1: {},
  }),
  super: P(STANCE, {
    0: {},
    0.2: { ...CROUCH, lUpperArm: [70, 0, -10], lForearm: [130, 0, 0], rUpperArm: [70, 0, -10], rForearm: [130, 0, 0], head: [20, 0, 0] },
    0.4: { ...UPRIGHT, spine: [-14, 0, 0], chest: [-14, 0, 0], neck: [-14, 0, 0], head: [-20, 0, 0], lUpperArm: [150, 0, 55], lForearm: [10, 0, 0], rUpperArm: [150, 0, 55], rForearm: [10, 0, 0], rFoot: [20, 0, 0], lFoot: [20, 0, 0] },
    0.6: { spine: [20, 0, 0], chest: [6, 0, 0], lUpperArm: [88, 0, 4], lForearm: [4, 0, 0], rUpperArm: [88, 0, 4], rForearm: [4, 0, 0], lThigh: [50, 0, 8], lShin: [-70, 0, 0], rThigh: [-20, 0, 9], rShin: [-10, 0, 0], root: [0.03, 0, 0] },
    0.85: { spine: [20, 0, 0], chest: [6, 0, 0], lUpperArm: [88, 0, 4], lForearm: [4, 0, 0], rUpperArm: [88, 0, 4], rForearm: [4, 0, 0], lThigh: [50, 0, 8], lShin: [-70, 0, 0], rThigh: [-20, 0, 9], rShin: [-10, 0, 0], root: [0.03, 0, 0] },
    1: {},
  }),
  taunt: P({ ...STANCE, ...UPRIGHT }, {
    0: {},
    0.2: { spine: [-4, 0, 6], chest: [-6, 20, 0], head: [-6, -10, 14], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0], rUpperArm: [80, -60, 30], rForearm: [70, 0, 0] },
    0.4: { spine: [-4, 0, 6], chest: [-6, 20, 0], head: [-6, -10, 14], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0], rUpperArm: [80, -60, 30], rForearm: [120, 0, 0] },
    0.6: { spine: [-4, 0, 6], chest: [-6, 20, 0], head: [-6, -10, 14], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0], rUpperArm: [80, -60, 30], rForearm: [70, 0, 0] },
    0.8: { spine: [-4, 0, 6], chest: [-6, 20, 0], head: [-6, -10, 14], lUpperArm: [-10, 0, 40], lForearm: [100, 0, 0], rUpperArm: [80, -60, 30], rForearm: [120, 0, 0] },
    1: {},
  }),
};

/** Every pose name the library answers (base anims + move vocabulary). */
export const POSE_NAMES = Object.freeze(Object.keys(POSES));

const ease = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ZERO = Object.freeze([0, 0, 0]);
const BONE_KEYS = ['hips', 'spine', 'chest', 'neck', 'head', 'lUpperArm', 'lForearm', 'lHand', 'rUpperArm', 'rForearm', 'rHand',
  'lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot', 'tail'];

/** Parse a pose's `keys` into a sorted array of [t, fullKey] with every bone filled from base (cached on the pose object). */
function frames(pose) {
  if (pose._frames) return pose._frames;
  const ts = Object.keys(pose.keys).map(Number).sort((a, b) => a - b);
  pose._frames = ts.map((t) => {
    const k = pose.keys[String(t)] ?? pose.keys[t];
    const bones = {};
    for (const b of BONE_KEYS) bones[b] = k[b] ?? pose.base[b] ?? ZERO;
    return [t, { bones, root: k.root ?? ZERO, plant: 'plant' in k ? k.plant : (pose.air ? null : pose.plantDefault !== undefined ? pose.plantDefault : 'both') }];
  });
  return pose._frames;
}

/** Resolve a pose name (unknown -> idle). */
export function getPose(name) { return POSES[name] ?? POSES.idle; }

/**
 * Sample a pose at t01 (0..1, wrapped for looping poses, clamped otherwise).
 * @returns {{ name, bones: Object<string,[number,number,number]>, root:[number,number,number], air:boolean, plant:string|null,
 *   clip:string|null, clipOnly:boolean, clipSpeed:number, weights:Object<string,number>, ground:'feet'|'body'|null }}
 */
export function samplePose(name, t01 = 0) {
  const pose = getPose(name);
  const fr = frames(pose);
  let t = pose.loop ? ((t01 % 1) + 1) % 1 : clamp01(t01);
  let i = 0;
  while (i < fr.length - 1 && fr[i + 1][0] < t) i++;
  const [ta, a] = fr[i], [tb, b] = fr[Math.min(i + 1, fr.length - 1)];
  const u = tb > ta ? ease(clamp01((t - ta) / (tb - ta))) : 0;
  const bones = {};
  for (const k of BONE_KEYS) bones[k] = lerp3(a.bones[k], b.bones[k], u);
  return {
    name: POSES[name] ? name : 'idle', bones, root: lerp3(a.root, b.root, u), air: !!pose.air,
    plant: u < 0.5 ? a.plant : b.plant, clip: pose.clip ?? null, clipOnly: !!pose.clipOnly, clipSpeed: pose.clipSpeed ?? 1,
    weights: { hips: 1, spine: 1, head: 1, arms: 1, legs: 1, tail: 1, ...(pose.weights || {}) },
    ground: pose.air ? null : (pose.ground ?? 'feet'), loop: !!pose.loop, period: pose.period ?? 1,
  };
}

/** Blend two samples (a -> b by w). Bones lerp in euler-semantic space; flags come from the dominant side. */
export function blendSamples(a, b, w) {
  if (w <= 0) return a; if (w >= 1) return b;
  const bones = {};
  for (const k of BONE_KEYS) bones[k] = lerp3(a.bones[k] ?? ZERO, b.bones[k] ?? ZERO, w);
  const d = w < 0.5 ? a : b;
  return { ...d, bones, root: lerp3(a.root, b.root, w) };
}

/**
 * Keep both planted feet on the floor: lengthen/shorten the leg with the larger vertical reach by bending its knee more, so
 * both legs reach the same depth below the hips (2-bone planar approximation, thigh:shin length ratio `ratio`). Pure.
 * Mutates and returns sample.bones.
 */
export function plantFeet(sample, ratio = 1) {
  if (sample.plant !== 'both') return sample.bones;
  const B = sample.bones, d2r = Math.PI / 180;
  const hipX = (B.hips?.[0] ?? 0) * d2r;
  const reach = (side) => {
    const t = B[side + 'Thigh'], s = B[side + 'Shin'];
    const a1 = (t[0]) * d2r + hipX, a2 = a1 + s[0] * d2r;
    const cz = Math.cos(t[2] * d2r);
    return Math.cos(a1) * cz + ratio * Math.cos(a2) * cz;
  };
  const rl = reach('l'), rr = reach('r');
  const longer = rl > rr ? 'l' : 'r', target = Math.min(rl, rr);
  const t = B[longer + 'Thigh'], s = B[longer + 'Shin'];
  const cz = Math.cos(t[2] * d2r) || 1;
  const a1 = t[0] * d2r + hipX;
  const c2 = (target / cz - Math.cos(a1)) / ratio;
  if (c2 >= -1 && c2 <= 1) {
    // Knee bends backward: the shin's absolute angle must stay at or behind the thigh's. Pick the solution closest to the thigh.
    const c = Math.acos(c2), opts = [c, -c].filter((a2) => a2 <= a1 + 1e-6);
    if (opts.length) {
      const a2 = opts.reduce((p, q) => (Math.abs(q - a1) < Math.abs(p - a1) ? q : p));
      B[longer + 'Shin'] = [(a2 - a1) / d2r, s[1], s[2]];
    }
  }
  return B;
}

/** Mirror a sample left <-> right (swap bones, negate yaw/roll). Useful for southpaw stances or mirrored rigs. */
export function mirrorSample(s) {
  const bones = {};
  for (const [k, v] of Object.entries(s.bones)) {
    const m = k[0] === 'l' && /[A-Z]/.test(k[1]) ? 'r' + k.slice(1) : k[0] === 'r' && /[A-Z]/.test(k[1]) ? 'l' + k.slice(1) : k;
    const center = m === k;
    bones[m] = center ? [v[0], -v[1], -v[2]] : [v[0], -v[1], v[2]];
  }
  return { ...s, bones, root: [s.root[0], s.root[1], -s.root[2]], plant: s.plant === 'l' ? 'r' : s.plant === 'r' ? 'l' : s.plant };
}
