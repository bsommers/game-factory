extends WorldEnvironment
## Reads a look/v1 JSON (data/look/*.json) and writes it onto this WorldEnvironment's Environment:
## background/ambient, volumetric fog, glow, tonemap, SSR, SSAO, SSIL, SDFGI. Missing keys keep the Environment's values.
## Use: attach to a WorldEnvironment and set look_path, or call the static `apply_look(env, look)` from code.

@export_file("*.json") var look_path: String = "res://data/look/victorian-gaslight.json"

const GLOW_BLEND := { "additive": Environment.GLOW_BLEND_MODE_ADDITIVE, "screen": Environment.GLOW_BLEND_MODE_SCREEN,
	"softlight": Environment.GLOW_BLEND_MODE_SOFTLIGHT, "replace": Environment.GLOW_BLEND_MODE_REPLACE, "mix": Environment.GLOW_BLEND_MODE_MIX }
const TONEMAP := { "linear": Environment.TONE_MAPPER_LINEAR, "reinhard": Environment.TONE_MAPPER_REINHARDT,
	"filmic": Environment.TONE_MAPPER_FILMIC, "aces": Environment.TONE_MAPPER_ACES, "agx": 4 }  # 4 = TONE_MAPPER_AGX (Godot 4.4+)

func _ready() -> void:
	if look_path == "":
		return
	var look := load_look(look_path)
	if look.is_empty():
		return
	if environment == null:
		environment = Environment.new()
	apply_look(environment, look)

static func load_look(path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("look_apply: cannot open %s" % path)
		return {}
	var parsed = JSON.parse_string(f.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY or parsed.get("schema", "") != "look/v1":
		push_error("look_apply: %s is not look/v1" % path)
		return {}
	return parsed

static func _col(v, fallback: Color) -> Color:
	return Color.html(v) if typeof(v) == TYPE_STRING and Color.html_is_valid(v) else fallback

static func apply_look(env: Environment, look: Dictionary) -> void:
	var bg: Dictionary = look.get("background", {})
	if bg.get("mode", "") == "color":
		env.background_mode = Environment.BG_COLOR
		env.background_color = _col(bg.get("color"), env.background_color)
	var amb: Dictionary = look.get("ambient", {})
	if amb.get("source", "") == "color":
		env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		env.ambient_light_color = _col(amb.get("color"), env.ambient_light_color)
	if amb.has("energy"):
		env.ambient_light_energy = float(amb["energy"])

	var fog: Dictionary = look.get("volumetric_fog", {})
	if not fog.is_empty():
		env.volumetric_fog_enabled = bool(fog.get("enabled", true))
		env.volumetric_fog_density = float(fog.get("density", env.volumetric_fog_density))
		env.volumetric_fog_albedo = _col(fog.get("albedo"), env.volumetric_fog_albedo)
		env.volumetric_fog_anisotropy = float(fog.get("anisotropy", env.volumetric_fog_anisotropy))
		env.volumetric_fog_length = float(fog.get("length", env.volumetric_fog_length))
		env.volumetric_fog_detail_spread = float(fog.get("detail_spread", env.volumetric_fog_detail_spread))
		env.volumetric_fog_temporal_reprojection_enabled = bool(fog.get("temporal_reprojection", true))

	var glow: Dictionary = look.get("glow", {})
	if not glow.is_empty():
		env.glow_enabled = bool(glow.get("enabled", true))
		if glow.has("levels"):
			var on: Array[int] = []
			for v in glow["levels"]:
				on.append(int(v))  # JSON numbers parse as float; Array.has(2) would miss 2.0
			for i in range(1, 8):  # Godot glow levels are 1..7 (index 0..6)
				env.set_glow_level(i - 1, 1.0 if on.has(i) else 0.0)
		env.glow_intensity = float(glow.get("intensity", env.glow_intensity))
		env.glow_strength = float(glow.get("strength", env.glow_strength))
		env.glow_bloom = float(glow.get("bloom", env.glow_bloom))
		env.glow_blend_mode = GLOW_BLEND.get(glow.get("blend_mode", "softlight"), Environment.GLOW_BLEND_MODE_SOFTLIGHT)
		env.glow_hdr_threshold = float(glow.get("hdr_threshold", env.glow_hdr_threshold))
		env.glow_hdr_scale = float(glow.get("hdr_scale", env.glow_hdr_scale))

	var tm: Dictionary = look.get("tonemap", {})
	if not tm.is_empty():
		env.tonemap_mode = TONEMAP.get(tm.get("mode", "aces"), Environment.TONE_MAPPER_ACES)
		env.tonemap_exposure = float(tm.get("exposure", env.tonemap_exposure))
		env.tonemap_white = float(tm.get("white", env.tonemap_white))

	var ssr: Dictionary = look.get("ssr", {})
	if not ssr.is_empty():
		env.ssr_enabled = bool(ssr.get("enabled", true))
		env.ssr_max_steps = int(ssr.get("max_steps", env.ssr_max_steps))
		env.ssr_fade_in = float(ssr.get("fade_in", env.ssr_fade_in))
		env.ssr_fade_out = float(ssr.get("fade_out", env.ssr_fade_out))
		env.ssr_depth_tolerance = float(ssr.get("depth_tolerance", env.ssr_depth_tolerance))
	var ssao: Dictionary = look.get("ssao", {})
	if not ssao.is_empty():
		env.ssao_enabled = bool(ssao.get("enabled", true))
		env.ssao_radius = float(ssao.get("radius", env.ssao_radius))
		env.ssao_intensity = float(ssao.get("intensity", env.ssao_intensity))
		env.ssao_power = float(ssao.get("power", env.ssao_power))
	var ssil: Dictionary = look.get("ssil", {})
	if not ssil.is_empty():
		env.ssil_enabled = bool(ssil.get("enabled", true))
	var sdfgi: Dictionary = look.get("sdfgi", {})
	if not sdfgi.is_empty():
		env.sdfgi_enabled = bool(sdfgi.get("enabled", true))
		env.sdfgi_use_occlusion = bool(sdfgi.get("use_occlusion", env.sdfgi_use_occlusion))
		env.sdfgi_cascades = int(sdfgi.get("cascades", env.sdfgi_cascades))
		env.sdfgi_min_cell_size = float(sdfgi.get("min_cell_size", env.sdfgi_min_cell_size))
