// Blue: tall keep-away zoner. Spark Orb (236P) and High Arc (214P) projectiles, Moon Flip charge anti-air ([2]8K).
// Fighter def (spec/v4/fighter2d.md in game-factory): plain JSON-shaped data; validated by test/fighter/roster.test.mjs.
export const BLUE = Object.freeze({
  "id": "blue", "name": "Blue", "health": 1100, "walkF": 2.6, "walkB": 2.4, "jumpV": 13, "jumpH": 3.5, "gravity": 0.72, "weight": 1, "style": "zoner",
  "pushbox": {"w": 70, "h": 165, "crouchH": 99},
  "hurtbox": {"stand": [{"x": -35, "y": 0, "w": 70, "h": 165}], "crouch": [{"x": -35, "y": 0, "w": 70, "h": 99}], "air": [{"x": -35, "y": 20, "w": 70, "h": 115}]},
  "throw": {"range": 40, "damage": 120, "pose": "grab"},
  "normals": {
    "stand": {
      "lp": {"id": "blue.5lp", "name": "Flick Jab", "pose": "jab", "startup": 5, "active": 2, "recovery": 7, "damage": 29, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "high", "pushback": 18, "cancel": "special", "meterGain": 33, "hitbox": {"x": 15, "y": 96, "w": 66, "h": 43}},
      "mp": {"id": "blue.5mp", "name": "Long Straight", "pose": "straight", "startup": 7, "active": 3, "recovery": 12, "damage": 52, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": "special", "meterGain": 52, "hitbox": {"x": 15, "y": 79, "w": 84, "h": 50}},
      "hp": {"id": "blue.5hp", "name": "Palm Push", "pose": "hook", "startup": 10, "active": 4, "recovery": 19, "damage": 86, "chip": 0, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": "special", "meterGain": 79, "hitbox": {"x": 15, "y": 74, "w": 96, "h": 63}},
      "lk": {"id": "blue.5lk", "name": "Toe Poke", "pose": "midKick", "startup": 6, "active": 3, "recovery": 9, "damage": 33, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "mid", "pushback": 18, "cancel": "special", "meterGain": 36, "hitbox": {"x": 10, "y": 41, "w": 78, "h": 50}},
      "mk": {"id": "blue.5mk", "name": "Fence Kick", "pose": "highKick", "startup": 9, "active": 3, "recovery": 15, "damage": 57, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "high", "pushback": 26, "cancel": null, "meterGain": 56, "hitbox": {"x": 10, "y": 86, "w": 106, "h": 53}},
      "hk": {"id": "blue.5hk", "name": "Long Roundhouse", "pose": "roundhouse", "startup": 12, "active": 4, "recovery": 22, "damage": 95, "chip": 0, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": null, "meterGain": 86, "hitbox": {"x": 10, "y": 63, "w": 118, "h": 59}}
    },
    "crouch": {
      "lp": {"id": "blue.2lp", "name": "Low Flick", "pose": "crouchJab", "startup": 5, "active": 2, "recovery": 7, "damage": 24, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "mid", "pushback": 18, "cancel": "special", "meterGain": 29, "hitbox": {"x": 15, "y": 50, "w": 66, "h": 33}},
      "mp": {"id": "blue.2mp", "name": "Low Palm", "pose": "crouchPunch", "startup": 7, "active": 3, "recovery": 12, "damage": 48, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "mid", "pushback": 18, "cancel": "special", "meterGain": 48, "hitbox": {"x": 15, "y": 41, "w": 84, "h": 36}},
      "hp": {"id": "blue.2hp", "name": "Upward Palm", "pose": "uppercut", "startup": 8, "active": 5, "recovery": 22, "damage": 81, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": "special", "meterGain": 75, "launch": {"vx": 2, "vy": 9}, "hitbox": {"x": 5, "y": 66, "w": 66, "h": 99}},
      "lk": {"id": "blue.2lk", "name": "Ankle Tap", "pose": "crouchKick", "startup": 6, "active": 2, "recovery": 9, "damage": 24, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "low", "pushback": 18, "cancel": "special", "meterGain": 29, "hitbox": {"x": 10, "y": 0, "w": 84, "h": 20}},
      "mk": {"id": "blue.2mk", "name": "Long Low Kick", "pose": "lowKick", "startup": 8, "active": 3, "recovery": 14, "damage": 48, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "low", "pushback": 18, "cancel": "special", "meterGain": 48, "hitbox": {"x": 10, "y": 0, "w": 102, "h": 22}},
      "hk": {"id": "blue.2hk", "name": "Reach Sweep", "pose": "sweep", "startup": 11, "active": 4, "recovery": 24, "damage": 76, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "low", "pushback": 26, "cancel": null, "meterGain": 71, "knockdown": true, "hitbox": {"x": 10, "y": 0, "w": 120, "h": 24}}
    },
    "air": {
      "lp": {"id": "blue.jlp", "name": "Air Flick", "pose": "airPunch", "startup": 5, "active": 6, "recovery": 4, "damage": 29, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "overhead", "pushback": 18, "cancel": null, "meterGain": 33, "hitbox": {"x": 10, "y": 50, "w": 60, "h": 50}},
      "mp": {"id": "blue.jmp", "name": "Air Palm", "pose": "airPunch", "startup": 7, "active": 5, "recovery": 6, "damage": 48, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "overhead", "pushback": 18, "cancel": null, "meterGain": 48, "hitbox": {"x": 10, "y": 41, "w": 72, "h": 50}},
      "hp": {"id": "blue.jhp", "name": "Air Chop", "pose": "airPunch", "startup": 9, "active": 5, "recovery": 8, "damage": 76, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "overhead", "pushback": 26, "cancel": null, "meterGain": 71, "hitbox": {"x": 5, "y": 17, "w": 78, "h": 58}},
      "lk": {"id": "blue.jlk", "name": "Air Toe", "pose": "airKick", "startup": 5, "active": 7, "recovery": 4, "damage": 29, "chip": 0, "hitstun": 14, "blockstun": 10, "level": "overhead", "pushback": 18, "cancel": null, "meterGain": 33, "hitbox": {"x": 5, "y": 17, "w": 60, "h": 50}},
      "mk": {"id": "blue.jmk", "name": "Air Fence", "pose": "airKick", "startup": 7, "active": 5, "recovery": 6, "damage": 52, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "overhead", "pushback": 26, "cancel": null, "meterGain": 52, "hitbox": {"x": 5, "y": 0, "w": 78, "h": 50}},
      "hk": {"id": "blue.jhk", "name": "Air Heel", "pose": "airKick", "startup": 9, "active": 5, "recovery": 8, "damage": 81, "chip": 0, "hitstun": 18, "blockstun": 14, "level": "overhead", "pushback": 26, "cancel": null, "meterGain": 75, "hitbox": {"x": 5, "y": -10, "w": 90, "h": 58}}
    }
  },
  "specials": [
    {"command": "236P", "move": {"id": "blue.orb", "name": "Spark Orb", "pose": "projectile", "startup": 13, "active": 2, "recovery": 20, "damage": 55, "chip": 12, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": null, "meterGain": 54, "projectile": {"speed": 8, "life": 120, "w": 34, "h": 34, "y": 100, "kind": "spark"}}},
    {"command": "214P", "move": {"id": "blue.lob", "name": "High Arc", "pose": "projectile", "startup": 15, "active": 2, "recovery": 24, "damage": 50, "chip": 10, "hitstun": 18, "blockstun": 14, "level": "mid", "pushback": 26, "cancel": null, "meterGain": 50, "projectile": {"speed": 4, "life": 80, "w": 30, "h": 30, "y": 150, "kind": "arc"}}},
    {"command": "[2]8K", "move": {"id": "blue.flip", "name": "Moon Flip", "pose": "risingAttack", "startup": 4, "active": 8, "recovery": 24, "damage": 95, "chip": 10, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": null, "meterGain": 86, "invuln": [1, 5], "knockdown": true, "motion": [{"from": 1, "to": 10, "vx": 1, "vy": 11}], "hitbox": {"x": 0, "y": 70, "w": 60, "h": 110}}}
  ],
  "super": {"command": "236236P", "move": {"id": "blue.super", "name": "Spark Storm", "pose": "super", "startup": 8, "active": 3, "recovery": 34, "damage": 200, "chip": 30, "hitstun": 22, "blockstun": 17, "level": "mid", "pushback": 36, "cancel": null, "meterGain": 170, "projectile": {"speed": 10, "life": 90, "w": 60, "h": 60, "y": 95, "kind": "storm"}}}
});
