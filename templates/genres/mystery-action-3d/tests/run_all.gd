extends SceneTree
## Headless runner for the mystery-action-3d game (replaces the godot-action3d run_all.gd):
##   godot --headless --path game --script res://tests/run_all.gd [-- <filter>]   (tools/run_tests.sh does this)
## Runs every test_*() method of res://tests/test_*.gd and of the suites in SUITES that work in a game repo.
## Not included: combat/ and boss/ (they need the factory's spec/v4/examples; run res://tests/run_combat.gd with FACTORY_SPEC_DIR set).
## The factory-only parity suites (ai3d, animgraph, locomotion/test_parity) are not copied into game repos.
## Prints PASS/FAIL lines and `RESULT n passed, m failed`; exit 1 on any failure or when nothing ran.

const SUITES := ["", "investigation", "locomotion", "level", "vfx"]

func _initialize() -> void:
	await process_frame
	var filter: String = ""
	var ua: PackedStringArray = OS.get_cmdline_user_args()
	if ua.size() > 0:
		filter = ua[0]
	var passed: int = 0
	var failed: int = 0
	for sub: String in SUITES:
		var dir: String = "res://tests" if sub == "" else "res://tests/" + sub
		if not DirAccess.dir_exists_absolute(dir):
			continue
		var files: Array = Array(DirAccess.get_files_at(dir)).filter(func(f: String) -> bool: return f.begins_with("test_") and f != "test_base.gd" and f.get_extension() in ["gd", "remap"])
		files.sort()
		for f: String in files:
			var label: String = f if sub == "" else sub + "/" + f
			var scr: GDScript = load(dir + "/" + f.trim_suffix(".remap")) as GDScript
			if scr == null:
				print("FAIL %s (load error)" % label)
				failed += 1
				continue
			for m: Dictionary in scr.get_script_method_list():
				var mn: String = m["name"]
				if not mn.begins_with("test_") or (filter != "" and filter not in label and filter not in mn):
					continue
				var inst: RefCounted = scr.new()
				inst.set("tree", self)
				await inst.call(mn)
				var fails: PackedStringArray = inst.get("failures")
				if fails.is_empty():
					print("PASS %s::%s" % [label, mn])
					passed += 1
				else:
					print("FAIL %s::%s" % [label, mn])
					for msg: String in fails:
						print("     - " + msg)
					failed += 1
	print("RESULT %d passed, %d failed" % [passed, failed])
	quit(1 if failed > 0 or passed == 0 else 0)
