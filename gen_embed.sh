#!/bin/bash
# Regenerates webflow-embed.html from map.js + map.css.
#
# map.js/map.css are the source of truth for local dev (index.html loads
# them as separate files); webflow-embed.html is a generated artifact —
# the same code inlined into one <style>+<script> block for pasting into
# a Webflow Embed element. Never hand-edit webflow-embed.html directly;
# edit map.js/map.css and re-run this script instead.
#
# Usage: ./gen_embed.sh   (run from the communities-map directory)
set -euo pipefail
cd "$(dirname "$0")"

OUT=webflow-embed.html
TMP=$(mktemp)

python3 - > /tmp/_map_script_part.txt << 'PYEOF'
with open("map.js") as f:
    lines = f.read().split("\n")
if lines[-1] == "":
    lines = lines[:-1]
assert lines[-1] == "})();", lines[-1]
assert lines[-2].strip() == "window.initCommunityGroupsMap = initCommunityGroupsMap;", lines[-2]
assert lines[-3] == "", lines[-3]
body = lines[:-3]
closing = lines[-1]
# The trailing export line + blank line before it get dropped and
# replaced with a direct init call, spliced in just before the IIFE's
# closing "})();" — see webflow-embed.html's own end for the result.
init_call = """
  initCommunityGroupsMap({
    // Adjust to match your real Collection Page URL for Communities
    itemBasePath: "/communities/",
    // Set false to allow plain scroll-to-zoom (no Ctrl/⌘ needed)
    cooperativeGestures: true,
    // Set false to start with the group list hidden
    showListByDefault: true,
    // Set true to start with the group list open on mobile too
    // (it starts closed by default so visitors see the map first)
    showListByDefaultOnMobile: false
  });""".split("\n")
out_lines = body + init_call + [closing]
indented = ["  " + l if l else l for l in out_lines]
print("\n".join(indented))
PYEOF

{
cat << 'HEADER'
<!--
  Rewiring Aotearoa — Communities Map — Webflow Embed snippet
  =============================================================
  Paste this whole block into a Webflow "Embed" element on the page
  where the map should appear. It must sit on the SAME page as the
  hidden Collection List described in README.md (the script reads
  that list's .group-item elements directly from the DOM).

  Nothing here needs an API key. Customize colors in the <style> block,
  or the center/zoom/itemBasePath/cooperativeGestures in the script at
  the bottom. The script builds a sidebar list around this <div> itself
  at init time (see map.js's buildSidebarLayout) — you don't need to add
  anything else to the page for that.
-->

<div id="community-groups-map" class="cgm-map"></div>

<link href="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css" rel="stylesheet">

<style>
HEADER

sed 's/^/  /' map.css

cat << 'MIDDLE'
</style>

<script src="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.js"></script>
<script>
MIDDLE

cat /tmp/_map_script_part.txt
echo ""
echo "</script>"
} > "$TMP"

rm -f /tmp/_map_script_part.txt
mv "$TMP" "$OUT"
echo "Wrote $(wc -l < "$OUT" | tr -d ' ') lines to $OUT"
