#!/bin/sh
# Thin shim → bin/factory.mjs (RN-10). Prefer `bin/factory new|sync`.
# Kept for scripts/docs that still invoke this path. Genres route by their engine: web genres need --web,
# Godot genres (templates/genres/<id>/genre.json "engine": "godot", e.g. mystery-action-3d) take no --web.
set -eu
FACT="$(cd "$(dirname "$0")/.." && pwd)"
FACTORY="$FACT/bin/factory.mjs"
cmd="${1:-}"
case "$cmd" in
  new)
    shift
    D="${1:?usage: factory-scaffold.sh new <dir> \"<Title>\" [--web] [--with kits=a,b] [--solo] [--genre <id>]}"
    shift
    NAME="${1:-My Game}"
    [ $# -gt 0 ] && shift
    exec node "$FACTORY" new "$D" "$NAME" "$@"
    ;;
  sync)
    shift
    D="${1:?usage: factory-scaffold.sh sync <dir>}"
    exec node "$FACTORY" sync "$D"
    ;;
  *)
    echo "usage:" >&2
    echo "  bin/factory-scaffold.sh new <dir> \"<Title>\" [--web] [--with kits=a,b] [--solo] [--genre <id>]" >&2
    echo "  bin/factory-scaffold.sh sync <dir>" >&2
    echo "(prefer: bin/factory new|sync)" >&2
    exit 2
    ;;
esac
