// Godot-backed tests skip when Godot is missing, but never silently:
// the reason is printed, and FACTORY_REQUIRE_GODOT=1 turns a missing Godot into a failure.
export function godotSkip(installed, file = '') {
  if (installed) return false;
  const msg = 'Godot not installed (set GODOT_BIN or GODOT_TOOLS; see docs/GODOT.md)';
  if (process.env.FACTORY_REQUIRE_GODOT === '1') throw new Error(`FACTORY_REQUIRE_GODOT=1 but ${msg}${file ? ` [${file}]` : ''}`);
  console.error(`# SKIP${file ? ` ${file}` : ''}: ${msg}`);
  return msg;
}
