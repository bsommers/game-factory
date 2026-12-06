extends "res://tests/test_base.gd"
## mystery-action-3d skeleton: casebook against the demo case, look/v1 applier, demo district loads.

const CasebookScript: GDScript = preload("res://scripts/investigation/casebook.gd")
const LookApply: GDScript = preload("res://scripts/look/look_apply.gd")


func _casebook() -> Node:
	var cb: Node = CasebookScript.new()
	tree.root.add_child(cb)
	return cb


func test_demo_case_is_solvable() -> void:
	var cb: Node = _casebook()
	check(cb.load_case("res://data/cases/demo_case.json"), "demo case loads")
	check(cb.has_fact("has_coin"), "initial fact has_coin")
	check(not cb.try_deduce("d_not_cholera"), "deduction needs its clues")
	for c in ["no_pump_water", "metal_cup", "shabby_gentleman", "new_coins"]:
		cb.add_clue(c)
	check(cb.try_deduce("d_not_cholera") and cb.has_fact("not_cholera"), "not_cholera deduced")
	check(not cb.can_accuse("accuse_slade"), "accusation needs both facts")
	check(cb.try_deduce("d_paid_agent"), "paid_agent deduced")
	check(cb.can_accuse("accuse_slade"), "accusation possible")
	cb.queue_free()


func test_conditions_and_effects() -> void:
	var cb: Node = _casebook()
	cb.apply("item:+coin")
	check(cb.check("item:coin"), "item added")
	cb.apply("item:-coin")
	check(cb.check("!item:coin"), "item spent")
	cb.apply("clue:metal_cup")
	check(cb.check("clue:metal_cup") and not cb.check("fact:metal_cup") and not cb.check("bogus"), "prefixes")
	var seen: Array = []
	cb.clue_added.connect(func(id: String) -> void: seen.append(id))
	cb.add_clue("new_coins")
	cb.add_clue("new_coins")
	check(seen == ["new_coins"], "clue_added fires once, got %s" % [seen])
	cb.queue_free()


func test_dialog_parses() -> void:
	var d = JSON.parse_string(FileAccess.get_file_as_string("res://data/dialog/demo.dialog.json"))
	check(typeof(d) == TYPE_DICTIONARY and d.get("schema", "") == "dialog/v1", "dialog/v1 parses")
	check(d["nodes"].has(d["start"]), "start node exists")


func test_look_applies_to_environment() -> void:
	var look: Dictionary = LookApply.load_look("res://data/look/victorian-gaslight.json")
	check(not look.is_empty(), "look/v1 loads")
	var env := Environment.new()
	LookApply.apply_look(env, look)
	check(env.volumetric_fog_enabled and is_equal_approx(env.volumetric_fog_density, 0.035), "fog density")
	check(is_equal_approx(env.volumetric_fog_anisotropy, 0.6), "fog anisotropy")
	check(env.glow_enabled and env.glow_blend_mode == Environment.GLOW_BLEND_MODE_SOFTLIGHT, "glow softlight")
	check(env.get_glow_level(1) > 0.0 and env.get_glow_level(0) == 0.0, "glow levels 2-5")
	check(env.tonemap_mode == 4 and is_equal_approx(env.tonemap_white, 6.0), "AgX tonemap, white 6")
	check(env.ssr_enabled and env.ssao_enabled and env.sdfgi_enabled, "SSR/SSAO/SDFGI on")


func test_district_demo_loads() -> void:
	var ps: PackedScene = load("res://scenes/district_demo.tscn") as PackedScene
	check(ps != null, "district_demo.tscn loads")
	if ps == null:
		return
	var scene: Node = ps.instantiate()
	tree.root.add_child(scene)
	await tree.process_frame
	var lamps: int = 0
	for n in scene.get_children():
		if n is OmniLight3D:
			lamps += 1
			check(is_equal_approx((n as OmniLight3D).light_volumetric_fog_energy, 2.5), "lamp fog energy")
	check(lamps == 2, "two gas lamps, got %d" % lamps)
	check(scene.get_node_or_null("PlayerSpawn") is Marker3D, "player spawn")
	check(scene.get_node_or_null("FogBank") is FogVolume, "fog volume")
	var we: WorldEnvironment = scene.get_node("WorldEnvironment")
	check(we.environment != null and is_equal_approx(we.environment.glow_hdr_threshold, 0.9), "look applied in _ready")
	scene.queue_free()
	await tree.process_frame
