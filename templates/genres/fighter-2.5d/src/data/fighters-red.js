// Red: stocky rushdown brawler. Gets in with a charging elbow, stops jumps with a rising fist (623P, invulnerable start).
// Fighter def (spec/v4/fighter2d.md in game-factory): plain JSON-shaped data; validated by test/fighter/roster.test.mjs.
export const RED = Object.freeze({
  "id": "red", "name": "Red", "health": 1000, "walkF": 3, "walkB": 2.5, "jumpV": 13, "jumpH": 3.5, "gravity": 0.72, "weight": 1, "style": "rushdown",
  "pushbox": {"w": 70, "h": 150, "crouchH": 90},
  "hurtbox": {"stand": [{"x": -35, "y": 0, "w": 70, "h": 150}], "crouch": [{"x": -35, "y": 0, "w": 70, "h": 90}], "air": [{"x": -35, "y": 20, "w": 70, "h": 105}]},
  "throw": {"range": 40, "damage": 120, "pose": "grab"},
  "normals": {
    "stand": {
      "lp": {"id": "red.5lp", "name": "Snap Jab", "pose": "jab", "startup": 4, "active": 2, "recovery": 7, "damage": 32, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "high", "pushback": 18, "cancel": "special", "meterGain": 36, "hitbox": {"x": 15, "y": 87, "w": 55, "h": 39}},
      "mp": {"id": "red.5mp", "name": "Body Straight", "pose": "straight", "startup": 6, "active": 3, "recovery": 12, "damage": 58, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": "special", "meterGain": 56, "hitbox": {"x": 15, "y": 72, "w": 70, "h": 45}},
      "hp": {"id": "red.5hp", "name": "Big Hook", "pose": "hook", "startup": 9, "active": 4, "recovery": 19, "damage": 95, "chip": 0, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": "special", "meterGain": 86, "hitbox": {"x": 15, "y": 68, "w": 80, "h": 57}},
      "lk": {"id": "red.5lk", "name": "Knee Check", "pose": "midKick", "startup": 5, "active": 3, "recovery": 9, "damage": 37, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "mid", "pushback": 18, "cancel": "special", "meterGain": 40, "hitbox": {"x": 10, "y": 38, "w": 65, "h": 45}},
      "mk": {"id": "red.5mk", "name": "Head Snap", "pose": "highKick", "startup": 8, "active": 3, "recovery": 15, "damage": 63, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "high", "pushback": 26, "cancel": null, "meterGain": 60, "hitbox": {"x": 10, "y": 78, "w": 88, "h": 48}},
      "hk": {"id": "red.5hk", "name": "Wheel Kick", "pose": "roundhouse", "startup": 11, "active": 4, "recovery": 22, "damage": 105, "chip": 0, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": null, "meterGain": 94, "hitbox": {"x": 10, "y": 57, "w": 98, "h": 54}}
    },
    "crouch": {
      "lp": {"id": "red.2lp", "name": "Low Jab", "pose": "crouchJab", "startup": 4, "active": 2, "recovery": 7, "damage": 26, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "mid", "pushback": 18, "cancel": "special", "meterGain": 31, "hitbox": {"x": 15, "y": 45, "w": 55, "h": 30}},
      "mp": {"id": "red.2mp", "name": "Low Straight", "pose": "crouchPunch", "startup": 6, "active": 3, "recovery": 12, "damage": 53, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": "special", "meterGain": 52, "hitbox": {"x": 15, "y": 38, "w": 70, "h": 33}},
      "hp": {"id": "red.2hp", "name": "Rising Palm", "pose": "uppercut", "startup": 7, "active": 5, "recovery": 22, "damage": 89, "chip": 0, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": "special", "meterGain": 81, "launch": {"vx": 2, "vy": 9}, "hitbox": {"x": 5, "y": 60, "w": 55, "h": 90}},
      "lk": {"id": "red.2lk", "name": "Shin Tap", "pose": "crouchKick", "startup": 5, "active": 2, "recovery": 9, "damage": 26, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "low", "pushback": 18, "cancel": "special", "meterGain": 31, "hitbox": {"x": 10, "y": 0, "w": 70, "h": 20}},
      "mk": {"id": "red.2mk", "name": "Low Poke", "pose": "lowKick", "startup": 7, "active": 3, "recovery": 14, "damage": 53, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "low", "pushback": 26, "cancel": "special", "meterGain": 52, "hitbox": {"x": 10, "y": 0, "w": 85, "h": 22}},
      "hk": {"id": "red.2hk", "name": "Floor Sweep", "pose": "sweep", "startup": 10, "active": 4, "recovery": 24, "damage": 84, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "low", "pushback": 26, "cancel": null, "meterGain": 77, "knockdown": true, "hitbox": {"x": 10, "y": 0, "w": 100, "h": 24}}
    },
    "air": {
      "lp": {"id": "red.jlp", "name": "Air Jab", "pose": "airPunch", "startup": 4, "active": 6, "recovery": 4, "damage": 32, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "overhead", "pushback": 18, "cancel": null, "meterGain": 36, "hitbox": {"x": 10, "y": 45, "w": 50, "h": 45}},
      "mp": {"id": "red.jmp", "name": "Air Straight", "pose": "airPunch", "startup": 6, "active": 5, "recovery": 6, "damage": 53, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "overhead", "pushback": 26, "cancel": null, "meterGain": 52, "hitbox": {"x": 10, "y": 38, "w": 60, "h": 45}},
      "hp": {"id": "red.jhp", "name": "Hammer Fist", "pose": "airPunch", "startup": 8, "active": 5, "recovery": 8, "damage": 84, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "overhead", "pushback": 26, "cancel": null, "meterGain": 77, "hitbox": {"x": 5, "y": 15, "w": 65, "h": 53}},
      "lk": {"id": "red.jlk", "name": "Air Knee", "pose": "airKick", "startup": 4, "active": 7, "recovery": 4, "damage": 32, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "overhead", "pushback": 18, "cancel": null, "meterGain": 36, "hitbox": {"x": 5, "y": 15, "w": 50, "h": 45}},
      "mk": {"id": "red.jmk", "name": "Air Snap", "pose": "airKick", "startup": 6, "active": 5, "recovery": 6, "damage": 58, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "overhead", "pushback": 26, "cancel": null, "meterGain": 56, "hitbox": {"x": 5, "y": 0, "w": 65, "h": 45}},
      "hk": {"id": "red.jhk", "name": "Drop Kick", "pose": "airKick", "startup": 8, "active": 5, "recovery": 8, "damage": 89, "chip": 0, "hitstun": 22, "blockstun": 17, "level": "overhead", "pushback": 36, "cancel": null, "meterGain": 81, "hitbox": {"x": 5, "y": -10, "w": 75, "h": 53}}
    }
  },
  "specials": [
    {"command": "623P", "move": {"id": "red.rise", "name": "Rising Fist", "pose": "risingAttack", "startup": 3, "active": 10, "recovery": 26, "damage": 110, "chip": 12, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": null, "meterGain": 98, "invuln": [1, 6], "knockdown": true, "motion": [{"from": 1, "to": 12, "vx": 2, "vy": 10}], "hitbox": {"x": 5, "y": 60, "w": 60, "h": 110}}},
    {"command": "236K", "move": {"id": "red.dash", "name": "Charging Elbow", "pose": "dashAttack", "startup": 10, "active": 5, "recovery": 20, "damage": 85, "chip": 8, "hitstun": 20, "blockstun": 12, "level": "mid", "pushback": 30, "cancel": null, "meterGain": 70, "motion": [{"from": 2, "to": 14, "vx": 8, "vy": 0}], "hitbox": {"x": 5, "y": 70, "w": 70, "h": 50}}},
    {"command": "214K", "move": {"id": "red.spin", "name": "Hurricane Heel", "pose": "spinAttack", "startup": 9, "active": 6, "recovery": 18, "damage": 80, "chip": 8, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": null, "meterGain": 74, "hits": 2, "motion": [{"from": 4, "to": 14, "vx": 4, "vy": 0}], "hitbox": {"x": 5, "y": 50, "w": 85, "h": 50}}}
  ],
  "super": {"command": "236236P", "move": {"id": "red.super", "name": "Red Rush", "pose": "super", "startup": 4, "active": 14, "recovery": 30, "damage": 60, "chip": 12, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": null, "meterGain": 58, "hits": 5, "invuln": [1, 4], "motion": [{"from": 2, "to": 16, "vx": 9, "vy": 0}], "hitbox": {"x": 5, "y": 40, "w": 90, "h": 90}}}
});
