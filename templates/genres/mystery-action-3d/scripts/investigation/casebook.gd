extends Node
## Casebook autoload (registered as "Casebook" in project.godot by `factory new --genre mystery-action-3d`).
## Holds what the player knows: clues (found), facts (deduced or given) and items.
## Ids are bare ("metal_cup"); conditions use the prefixed form from mystery/v1 and dialog/v1 ("clue:metal_cup", "fact:not_cholera").
## Wave-0 skeleton: storage, conditions, signals and deduction checks against a loaded case. No UI here.

signal clue_added(id: String)
signal fact_added(id: String)
signal item_changed(id: String, count: int)
signal deduction_made(id: String, fact: String)

var clues: Dictionary = {}   # id -> true
var facts: Dictionary = {}   # id -> true
var items: Dictionary = {}   # id -> count
var case_data: Dictionary = {}

func load_case(path: String) -> bool:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("casebook: cannot open %s" % path)
		return false
	var parsed = JSON.parse_string(f.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY or parsed.get("schema", "") != "mystery/v1":
		push_error("casebook: %s is not mystery/v1" % path)
		return false
	case_data = parsed
	for fid in case_data.get("facts", {}):
		if case_data["facts"][fid].get("initial", false):
			add_fact(fid)
	return true

func reset() -> void:
	clues.clear(); facts.clear(); items.clear(); case_data = {}

func add_clue(id: String) -> void:
	if clues.has(id):
		return
	clues[id] = true
	clue_added.emit(id)

func has_clue(id: String) -> bool:
	return clues.has(id)

func add_fact(id: String) -> void:
	if facts.has(id):
		return
	facts[id] = true
	fact_added.emit(id)

func has_fact(id: String) -> bool:
	return facts.has(id)

func add_item(id: String, delta: int = 1) -> void:
	var n: int = max(0, int(items.get(id, 0)) + delta)
	items[id] = n
	item_changed.emit(id, n)

func has_item(id: String) -> bool:
	return int(items.get(id, 0)) > 0

## "clue:x" / "fact:x" / "item:x" / "!fact:x" (negated). Unknown prefixes are false.
func check(cond: String) -> bool:
	if cond.begins_with("!"):
		return not check(cond.substr(1))
	var parts := cond.split(":", true, 1)
	if parts.size() != 2:
		return false
	match parts[0]:
		"clue": return has_clue(parts[1])
		"fact": return has_fact(parts[1])
		"item": return has_item(parts[1])
	return false

func check_all(conds: Array) -> bool:
	for c in conds:
		if not check(String(c)):
			return false
	return true

## Apply a dialog/v1 effect or reveal: "clue:x", "fact:x", "item:+x" / "item:-x".
func apply(effect: String) -> void:
	var parts := effect.split(":", true, 1)
	if parts.size() != 2:
		return
	match parts[0]:
		"clue": add_clue(parts[1])
		"fact": add_fact(parts[1])
		"item":
			var id: String = parts[1]
			if id.begins_with("-"):
				add_item(id.substr(1), -1)
			else:
				add_item(id.trim_prefix("+"), 1)

## Try one deduction from the loaded case; on success the yielded fact is added.
func try_deduce(deduction_id: String) -> bool:
	for d in case_data.get("deductions", []):
		if d.get("id", "") != deduction_id:
			continue
		if not check_all(d.get("requires", [])):
			return false
		var y: String = String(d.get("yields", ""))
		apply(y)
		deduction_made.emit(deduction_id, y.trim_prefix("fact:"))
		return true
	return false

func can_accuse(accusation_id: String) -> bool:
	for a in case_data.get("accusations", []):
		if a.get("id", "") == accusation_id:
			return check_all(a.get("requires", []))
	return false

func snapshot() -> Dictionary:
	return { "clues": clues.keys(), "facts": facts.keys(), "items": items.duplicate() }
