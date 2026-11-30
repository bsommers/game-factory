#!/bin/sh
# game-factory CLI.  usage:
#   bin/factory new <dir> "<Game Title>"   scaffold a new Godot game repo with tooling, swarm tracker and templates
#   bin/factory new <dir> "<Game Title>" --web   scaffold a zero-dependency browser (Canvas/ES-module) game with serve/shot tools + tracker
#       [--with kits=art,audio,fx,character,docs,raytrace | kits=all] [--with libs=collision3d,bvh,... | libs=3d]   opt-in kits and engine libs (default: none; the 2D lib core is always copied)
#       [--solo]   no swarm tracker/SWARM.md/PLAYBOOK; marks package.json game.solo so `guide check` treats swarm gaps as info
#   bin/factory sync <dir>                 refresh tools/ and swarm/ in an existing game repo from this factory
set -eu
FACT="$(cd "$(dirname "$0")/.." && pwd)"
cmd="${1:-}"
sync_tools() { # $1 = target dir
  mkdir -p "$1/tools" "$1/tools/swarm-tracker"
  cp "$FACT"/tools/*.sh "$FACT"/tools/*.mjs "$1/tools/"
  cp -r "$FACT"/swarm/bin "$FACT"/swarm/dashboard "$1/tools/swarm-tracker/"
}
sync_web_pkg() { # $1 = target dir: build + desktop packaging + installers for web games
  mkdir -p "$1/tools"
  cp "$FACT"/tools/web/pkg/build-web.mjs "$FACT"/tools/web/pkg/package-desktop.mjs "$FACT"/tools/web/pkg/project-info.mjs "$1/tools/"
  rm -rf "$1/tools/desktop"; cp -r "$FACT/tools/web/pkg/desktop" "$1/tools/desktop"
}
# web scaffold helpers
KIT_NAMES="art character audio fx docs raytrace"
kit_dir() { echo "$1-kit"; }
kit_has() { case " $KITS " in *" $1 "*) return 0;; esac; return 1; }
kit_add() { kit_has "$1" || KITS="$KITS $1"; }
parse_kits() { # $1 = comma list; sets KITS (space separated, dependencies resolved)
  KITS=""
  for k in $(printf '%s' "$1" | tr ',' ' '); do
    k="${k%-kit}"
    case "$k" in
      all) for a in $KIT_NAMES; do kit_add "$a"; done;;
      none|"") ;;
      art|character|audio|fx|docs|raytrace) kit_add "$k";;
      *) echo "unknown kit \"$k\"; valid: $(echo $KIT_NAMES | tr ' ' ','),all" >&2; exit 2;;
    esac
  done
  # character-kit and fx-kit import art-kit
  if kit_has character || kit_has fx; then kit_add art; fi
}
finish_pkg() { # $1 = target dir; set package name/slug + solo flag (test script is scripts/test.mjs; unused kit tests pruned above)
  node --input-type=module -e '
    import { readFileSync, writeFileSync } from "node:fs";
    import { pathToFileURL } from "node:url";
    const fact = process.argv[1], dir = process.argv[2], title = process.argv[3], solo = process.argv[4] === "1";
    const { slugify } = await import(pathToFileURL(fact + "/factory-core/languages/scaffold.mjs").href);
    const p = dir + "/package.json";
    const j = JSON.parse(readFileSync(p, "utf8"));
    j.name = slugify(title);
    if (solo) { delete j.scripts.plan; delete j.scripts.tracker; j.game = { ...j.game, solo: true }; }
    writeFileSync(p, JSON.stringify(j, null, 2) + "\n");
  ' "$FACT" "$1" "$NAME" "$SOLO"
}
FILL="$FACT/scripts/fill-placeholders.mjs"

case "$cmd" in
  new)
    D="${2:?usage: factory new <dir> \"<Title>\" [--web] [--with kits=a,b] [--solo]}"; NAME="${3:-My Game}"
    [ -e "$D" ] && { echo "$D exists" >&2; exit 1; }
    WEB=0; SOLO=0; KITS=""; LIBS=""; [ $# -ge 3 ] && shift 3 || shift 2
    while [ $# -gt 0 ]; do
      case "$1" in
        --web) WEB=1;;
        --solo) SOLO=1;;
        --with) shift; [ $# -gt 0 ] || { echo "--with needs kits=a,b" >&2; exit 2; }; case "$1" in kits=*) parse_kits "${1#kits=}";; libs=*) LIBS="${1#libs=}";; *) echo "unknown --with value \"$1\" (use kits=a,b or libs=x,y)" >&2; exit 2;; esac;;
        --with=kits=*) parse_kits "${1#--with=kits=}";;
        --with=libs=*) LIBS="${1#--with=libs=}";;
        *) echo "unknown option $1" >&2; exit 2;;
      esac
      shift
    done
    if [ "$WEB" = 0 ] && { [ "$SOLO" = 1 ] || [ -n "${KITS# }" ] || [ -n "$LIBS" ]; }; then echo "--solo and --with kits=/libs=... apply to --web games only" >&2; exit 2; fi
    if [ "$WEB" = 1 ]; then
      node "$FACT/scripts/web-modules.mjs" check --kits "${KITS# }" --libs "$LIBS" || exit 2
      mkdir -p "$D/src" "$D/test" "$D/docs" "$D/tools"; [ "$SOLO" = 1 ] || mkdir -p "$D/docs/swarm"
      sync_tools "$D"; [ "$SOLO" = 1 ] && rm -rf "$D/tools/swarm-tracker"; (cd "$D/tools" && rm -f *.sh fetch_assets.mjs); cp "$FACT"/tools/web/*.sh "$D/tools/"; cp "$FACT"/tools/web/*.mjs "$D/tools/"
      mkdir -p "$D/scripts"
      cp "$FACT/templates/web-project/scripts/verify.sh" "$D/scripts/verify.sh"; chmod +x "$D/scripts/verify.sh"
      cp "$FACT/templates/web-project/scripts/test.mjs" "$D/scripts/test.mjs"
      for f in index.html style.css src/main.js; do cp "$FACT/templates/web-project/$f" "$D/$f"; done
      node "$FILL" --name "$NAME" --factory "$FACT" --write "$D/index.html" "$D/style.css" "$D/src/main.js"
      cp "$FACT/templates/web-project/package.json" "$D/package.json"; sync_web_pkg "$D"; cp -r "$FACT"/templates/web-project/test/* "$D/test/"
      # lib tests that read factory-root spec/ or test/helpers only make sense inside the factory; do not ship them
      grep -rlE "(\.\./){4}(spec|test)/" "$D/test" 2>/dev/null | xargs -r rm -f
      node "$FACT/scripts/web-modules.mjs" sync "$D" --kits "${KITS# }" --libs "$LIBS" >/dev/null; finish_pkg "$D"
      for sub in core levels ui sim; do cp -r "$FACT/templates/web-project/src/$sub" "$D/src/$sub"; done
      node "$FILL" --name "$NAME" --factory "$FACT" --write "$D"/src/core/*.js "$D"/src/ui/*.js
      cp "$FACT/docs/KITS.md" "$D/docs/KITS.md"
      [ -f "$FACT/templates/web-project/docs/BOTPLAY.md" ] && cp "$FACT/templates/web-project/docs/BOTPLAY.md" "$D/docs/BOTPLAY.md"
      cp "$FACT/swarm/templates/LEARNINGS.md" "$D/docs/LEARNINGS.md"
      if [ "$SOLO" = 1 ]; then
        printf '%s\n' '# Solo mode' '' 'This game was scaffolded with `--solo`: one author, no agent swarm. There is no swarm tracker, `docs/swarm/SWARM.md` or PLAYBOOK, and `package.json` has `"game": {"solo": true}`.' '`factory guide check` reports swarm gaps (tracker, ARCHITECTURE.md, manifest) as info instead of warnings.' '' 'To go multi-agent later: remove `game.solo` from package.json, run `factory sync .`, copy `swarm/templates/SWARM.md` to `docs/swarm/SWARM.md`, and read `PLAYBOOK.md`.' > "$D/docs/SOLO.md"
        printf '.tracker/\nout/\ndist/\nassets-cache/\n*.log\nnode_modules/\n' > "$D/.gitignore"
      else
        cp "$FACT/swarm/templates/SWARM.md" "$D/docs/swarm/SWARM.md"; cp "$FACT/swarm/templates/CHECKPOINT.md" "$D/docs/CHECKPOINT.md"; cp "$FACT/swarm/PLAYBOOK.md" "$D/docs/PLAYBOOK.md"
        printf '.tracker/\nout/\ndist/\nassets-cache/\n*.log\nnode_modules/\ndocs/CHECKPOINT.md\ndocs/swarm/prompts/\ndocs/swarm/progress/\n' > "$D/.gitignore"
      fi
      # AGENTS.md: literal fill (no sed of the title); swarm marker lines dropped for --solo
      if [ "$SOLO" = 1 ]; then node "$FILL" --name "$NAME" --factory "$FACT" --agents --solo --out "$D/AGENTS.md" "$FACT/templates/AGENTS.game.md"
      else node "$FILL" --name "$NAME" --factory "$FACT" --agents --out "$D/AGENTS.md" "$FACT/templates/AGENTS.game.md"
      fi
      KITLINE="none (opt-in: run \`factory call kits.add\` or re-scaffold with \`--with kits=art,audio,fx,character,docs\`)"; [ -n "${KITS# }" ] && KITLINE="$(echo $KITS | tr ' ' ',')"
      node --input-type=module -e '
        import { writeFileSync } from "node:fs";
        const [,,dir,name,fact,solo,kits]=process.argv;
        const lines = [`# ${name}`, ``, `Scaffolded by \`game-factory new --web${solo==="1"?" --solo":""}\`. \`npm start\` serves the game (port 4781), \`npm test\` runs the suites.`];
        if (solo !== "1") lines.push("\`npm run plan\` then \`npm run tracker\` opens the swarm tracker (port 4780).");
        lines.push("", `- Kits: ${kits}. Catalogue and API: \`docs/KITS.md\`. Reuse a kit before writing a new system.`, `- Not sure what exists? \`${fact}/bin/factory guide route "<goal>" --json\` ranks skills, capabilities, kits and assets. \`AGENTS.md\` has the full loop.`, "");
        writeFileSync(dir + "/README.md", lines.join("\n"));
      ' _ "$D" "$NAME" "$FACT" "$SOLO" "$KITLINE"
      (cd "$D" && git init -q -b main); echo "created web game $D"; exit 0
    fi
    mkdir -p "$D/game/autoload" "$D/game/tests" "$D/docs/swarm" "$D/assets-src"
    sync_tools "$D"
    cp "$FACT"/templates/godot-project/autoload/*.gd "$D/game/autoload/"
    cp "$FACT"/templates/godot-project/tests/* "$D/game/tests/"
    cp "$FACT/templates/godot-project/project.godot.tmpl" "$D/game/project.godot"
    node "$FILL" --name "$NAME" --write "$D/game/project.godot"
    cp "$FACT/swarm/templates/SWARM.md" "$D/docs/swarm/SWARM.md"
    cp "$FACT/swarm/templates/CHECKPOINT.md" "$D/docs/CHECKPOINT.md"
    cp "$FACT/swarm/templates/LEARNINGS.md" "$D/docs/LEARNINGS.md"
    cp "$FACT/swarm/PLAYBOOK.md" "$D/docs/PLAYBOOK.md"
    printf '.tools/\n.tracker/\n.godot/\nbuild/\ndist/\nout/\nassets-cache/\n*.log\nnode_modules/\ndocs/CHECKPOINT.md\ndocs/swarm/prompts/\ndocs/swarm/progress/\n' > "$D/.gitignore"
    node --input-type=module -e '
      import { writeFileSync } from "node:fs";
      const name = process.argv[1];
      writeFileSync(process.argv[2], `# ${name}\n\nScaffolded by game-factory. Next: tools/install_godot.sh, write ARCHITECTURE.md (the contract), edit docs/swarm/SWARM.md, then\n\`TRACKER_ROOT=\$PWD node tools/swarm-tracker/bin/swarm-plan.mjs\` and \`TRACKER_ROOT=\$PWD TRACKER_PORT=4790 node tools/swarm-tracker/dashboard/server.mjs\`.\n`);
    ' "$NAME" "$D/README.md"
    (cd "$D" && git init -q -b main)
    echo "created $D  (run: cd $D && tools/install_godot.sh)";;
  sync)
    D="${2:?usage: factory sync <dir>}"; sync_tools "$D"; [ -f "$D/index.html" ] && { (cd "$D/tools" && rm -f *.sh fetch_assets.mjs); cp "$FACT"/tools/web/*.sh "$FACT"/tools/web/*.mjs "$D/tools/"; sync_web_pkg "$D"; }; echo "synced tools into $D";;
  *) sed -n '2,5p' "$0"; exit 2;;
esac
