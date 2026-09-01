# NZ Community Groups Map

A satellite-style MapLibre GL map for community groups across New Zealand,
paired with an alphabetical, collapsible list of every group (left of the
map on desktop, below it on mobile). Clicking a marker or a list entry
opens a popup with the group's name, region, a short description, logo,
and links to the group's socials — with "View community page" as the
card's obvious call-to-action button — and the list stays in sync,
highlighting whichever group's popup is currently open. No API keys
required — the basemap uses free Esri World Imagery tiles.

**Why `.cgm-marker` has no styling of its own — read this before touching
marker CSS.** Markers were badly mispositioned in production (correct
data, correct code, but scattered off the coastline, worse at lower zoom)
for a genuinely obscure reason: MapLibre's own stylesheet sets
`.maplibregl-marker { position: absolute }` on the element passed to
`new Marker({element})` — it adds that class itself. Our CSS also
targeted `.cgm-marker` (same element) with `position: relative`, so it
could anchor the name label. Same specificity, and ours loaded later in
the cascade, so **ours silently won**, without either of us intending a
conflict. That turned the marker into a normal in-flow block box, which
defaults to stretching to the full width of its container (the whole
map) — confirmed directly: `getBoundingClientRect()` on a live marker
showed `width: 650` (the map's width) instead of `28` (the pin's own
width). MapLibre's `translate(-50%, ...)` centering math, computed
against that wrong width, threw every marker roughly a quarter of the
map's width off to one side.

Fix: `.cgm-marker` (the element MapLibre owns) now carries **zero** CSS
of ours — no `position`, no `transform`, nothing. All real styling (pin
look, hover scale, the label, cursor) lives on a child, `.cgm-marker__inner`,
which MapLibre never touches. Keep it that way — anything added back onto
`.cgm-marker` itself risks silently colliding with MapLibre's own rules
again, in a way that's easy to miss in review since both the CSS and the
marker data are individually "correct."

(MapLibre GL JS is pinned to `@5` rather than `@4.7.1` in both `index.html`
and `webflow-embed.html` — no known reason to downgrade, but this wasn't
actually a version-specific bug; it reproduces on `@4.7.1` too.)

**Why the attribution control is force-collapsed on load.** MapLibre's
default attribution renders as a small "i" icon once collapsed, but it
always *starts* expanded as a full text bar — it only auto-collapses once
the visitor drags the map (`_updateCompactMinimize` is wired to the
`drag` event only, nothing earlier — this is MapLibre's own behavior, not
a bug in this map). On a narrow embed that full-width bar sits directly
on top of the bottom-left search box/list button on mobile (both render
white, so the overlap isn't even visually obvious) and silently eats taps
meant for the search box. Fix: `map.js` collapses it itself right after
the map is constructed (and again as a fallback on `load`, in case the
control mounts a tick later) by removing the `open` attribute and
`maplibregl-compact-show` class MapLibre adds — the icon's own
click-to-expand behavior is untouched, so visitors can still tap it open.

## Files

- `map.js` / `map.css` — the map logic and styling, split out for local dev.
  This is the source of truth — edit these, not `webflow-embed.html`.
- `index.html` — standalone preview with placeholder sample data. Open this
  to test locally, or view it live at the GitHub Pages URL below.
- `webflow-embed.html` — the same logic/styles inlined into one block,
  fully commented, for reading/reviewing. **Generated, not hand-edited** —
  after changing `map.js`/`map.css`, regenerate both this and the file
  below with `./gen_embed.sh` (from this directory) rather than
  copy-pasting by hand.
- `webflow-embed.min.html` — the same code with comments and indentation
  stripped (a small string-literal-aware tokenizer, not a blind regex, so
  the `https://...` URLs and one regex literal in `map.js` survive
  intact — plain minification/renaming isn't applied, just whitespace).
  **This is the one to actually paste into Webflow** — the fully-commented
  version above is well over the Embed element's character limit
  (commonly ~10,000).

## How data flows from Webflow

The map does **not** call the Webflow API. Instead it reads a hidden
Collection List that's already rendered on the same page:

1. Webflow renders your CMS collection into the page HTML (as it always
   does for a Collection List).
2. That list is set to "Hide" in the Designer, so visitors never see it —
   it's just data sitting in the DOM.
3. The map's script queries that hidden list on page load, turns each item
   into a marker, and builds the popup content from its fields.

This means: no API token to protect, nothing to host, and the map updates
automatically whenever the Webflow page is republished. The tradeoff is
that data only refreshes on republish, not live — fine for a directory of
community groups that doesn't change minute to minute.

**Important:** the map's `<script>` and the hidden Collection List must be
on the *same* Webflow page. The map can't read CMS data through an iframe
pointing at a different site (cross-origin), so this only works when the
whole thing lives inside Webflow's own page as native Embed/Collection List
elements.

**If a marker looks like it's in the wrong spot** (e.g. on the property
next door instead of the actual building), the map is very likely
rendering exactly the Lat/Lng in that CMS item — markers are placed
using the coordinate as given, with no rounding or approximation. The
fix is a more precise coordinate for that item: open Google Maps,
right-click exactly on the correct building, and the coordinates shown
at the top of the context menu can be copied straight into the CMS
item's Lat/Long fields.

## Sidebar list

The Embed's HTML is just the one plain `<div id="community-groups-map">` —
`map.js` builds the sidebar itself at init time (`buildSidebarLayout`),
wrapping that div in a flex layout and inserting the list beside it. You
don't add anything extra to the Webflow page for this.

- **Desktop** (`≥768px`): list on the left, map on the right, both the
  same height (`.cgm-layout { height: 100% }` by default — see the
  height-detection note below). Selecting a group (marker, list, or
  search) opens the familiar small floating popup next to its marker.
- **Mobile** (`<768px`, matching Webflow's own "Mobile landscape"
  breakpoint): the map fills the *entire* layout, and the list is an
  overlay docked to the bottom that grows up from the bottom edge when
  shown (internally scrollable, capped at `max-height: 60%` of the
  layout) rather than a second element stacked below the map — so the
  map's own size never changes as the list opens/closes. **Selecting a
  group here swaps that same overlay to a full-width card for that
  group** instead of opening the floating popup — a small popup crowded
  against a small map is easy to miss on a phone. A **"← All groups"**
  link stays pinned at the top of the card (even as its content scrolls)
  to get back to the list; the "Community Groups" title does the same
  and also re-fits the map to show every group. Card content is
  identical to the desktop popup (same `popupHTML()`), just given a
  white card background of its own so its text — colored for sitting on
  white — stays readable against the sidebar's green.
- The list shows each group's **region**, not its name — most group
  names are "Electrify \<region\>" boilerplate, so the region alone is
  more scannable — and is sorted alphabetically by that same region (a
  group with no region falls back to using its name for both display and
  sorting). The map's own marker labels still show the full group name;
  only this list differs. Search (the search box, not the list) still
  matches and displays by name, since that's what a visitor typing a
  known group's name is looking for.

**How the map knows how tall to be.** `.cgm-layout` defaults to
`height: 100%` (in `map.css`), but at init `map.js` also looks a few
levels up the DOM from the embed for the nearest ancestor with an
explicit `max-height` — e.g. a div you've wrapped this embed in with
`max-height: 70vh; overflow: hidden`, a normal way to give an embedded
map a hard size cap on a page — and uses that instead, keeping it in
sync on window resize. This is what makes the mobile map fill *your*
wrapper rather than map.css's own 50/50 split with the list. It
specifically looks for `max-height`, not `height`: an ancestor with no
`height` set still reports *some* resolved pixel number for it (however
it happened to render), so there's no way to tell "set on purpose" from
"just auto-sized to content" — `max-height` doesn't have that ambiguity,
since it reports the literal `none` when nobody set one. It also has to
look past the immediate parent, since Webflow's own Embed wrapper div
(and any other unstyled `<div>`s in between) has no `max-height` of its
own. Nothing to configure: this runs automatically, and if it doesn't
find an explicit `max-height` anywhere above the embed, `.cgm-layout`
falls back to plain CSS `height: 100%` — which only actually resolves to
something if *some* ancestor up the chain has an explicit height (a
percentage height needs one to compute against); if none of your page's
wrapper elements do, the map collapses to 0px tall. Give the embed's
parent (or any ancestor) an explicit `height` or `max-height` to avoid
that — the same wrapper div mentioned above works for either.
- The **✕** in the list's header fully hides it — `width: 0` on desktop
  (map reclaims that space), `max-height: 0` on mobile (both animated via
  CSS transition, kept in sync frame-by-frame with `map.resize()` so the
  map doesn't lag behind the animation). A **"Show group list"** button
  then appears as a map control — click it to bring the list back. The
  button is hidden while the list is already showing.
- **Control corner (search box + "Show group list"):** both live in the
  same map corner, decided once at load and not re-checked on resize —
  `top-left` on desktop, `bottom-left` on mobile (thumb reach, and it
  keeps them clear of the map's own name near the top). On mobile the
  search box is also hidden automatically whenever the list or a card is
  showing, since it would otherwise render underneath.
- Clicking a list entry or a marker both call the same `focusEntry()`
  function — fly to the marker, open its popup/card, and (list only)
  scroll the map into view, since on mobile the list sits below it. On
  mobile, opening a card also biases the fly-to with `padding.bottom`
  (via `map.easeTo`) equal to the card's own ~60%-of-height cap, so the
  marker lands in the strip of map still visible *above* the card instead
  of ending up hidden behind it. Only one popup/card is ever open at a
  time, and the list keeps its highlighted entry in sync with whichever
  one that is, however it was opened (marker, list, or search).
- Set `showListByDefault: false` in the `initCommunityGroupsMap({...})`
  call to start with the list hidden (and the "Show group list" button
  visible) instead of open, on **desktop**. On **mobile** this is a
  separate option, `showListByDefaultOnMobile` — it defaults to `false`
  (list starts closed, map first) regardless of `showListByDefault`,
  since a visitor's first mobile view is usually the map itself, not a
  scrolling list. Set it to `true` to start with the list open on mobile
  too.
- Clicking the **"Community Groups"** header itself re-fits the map to show
  every group (an animated zoom-out, `fitToMarkers({ duration: 1000 })`).
  The header no longer shows a `(N)` count next to it — just the plain
  title.

**Why popups don't auto-focus their contents (`focusAfterOpen: false`).**
Clicking a far-away list entry could make the *whole page* jump to a wild
scroll position for an instant before snapping back — a genuinely
confusing bug to chase, since our own code never told the page to scroll
there. Root cause: MapLibre's `Popup` defaults to auto-focusing its first
focusable element (usually a link) the moment it opens, for
keyboard/screen-reader users. We open the popup and start `flyTo()` in the
same tick, so at the instant that focus happens the popup is still sitting
at the *old* marker's screen position — possibly far outside the visible
map — and the browser's native "scroll focused element into view"
behavior jumps the page there before our own camera animation (and the
`scrollIntoView` that follows it) settles things back. Fix: `focusAfterOpen:
false` on the `Popup` constructor in `map.js`. Trade-off: the popup no
longer auto-focuses for accessibility, but its content (including the
close button) is still fully reachable by tabbing to it normally.

**A note on box-sizing:** `.cgm-layout` and everything inside it are
scoped to `box-sizing: border-box`, rather than assuming the host page
already has that reset. Without it, an element that combines `width` and
`padding` (like the sidebar header) gets the padding added on top of that
width instead of included within it, silently overflowing its own
parent — which is exactly what was clipping the header's close button
before this was added. If you add new sidebar markup, keep it inside
`.cgm-layout` so it inherits this, rather than assuming border-box is a
given.

To adjust: sidebar width is `.cgm-sidebar { width: 240px }`, the
desktop/mobile breakpoint is the `@media (max-width: 767px)` query, and
overall map height is `.cgm-layout { height: ... }` (was `.cgm-map` before
the sidebar existed — update that selector if you're customizing height
from an older version of this file).

## Webflow setup

### 1. CMS collection fields

This is built against your actual **Communities** collection
(`rewiring.nz/communities`). Status as of the current live hidden list:
Lat/Long, Name, Region, Description, and both Links are already bound and
working for all published items ✅. Still to add: the Group Logo image
and Facebook.

**The Image field needs a different technique.** Webflow's Custom
Attributes panel only accepts scalar fields (text/link/number) — an Image
field is an asset object, so it can't be bound to a `data-*` attribute.
Instead, bind it the normal way an Image element gets bound (element's
image source, via the CMS field picker), just inside the hidden item:

| Element | Bind to CMS field | Notes |
|---|---|---|
| `<img>` with class `group-logo-img` | Group Logo | 64×64 thumbnail next to the name |

(There's no popup banner image anymore — it was removed by design for a
cleaner look, so the `Custom background image` field isn't used here.)

Everything else is a Custom Attribute on the Collection Item itself:

| Attribute | Bind to CMS field | Notes |
|---|---|---|
| `data-title` | Group Title | Popup heading (e.g. "Electrify Grey Lynn") — takes priority over `data-name` if both are present |
| `data-name` | Name | Already bound live; used as a fallback heading if `data-title` is empty |
| `data-region` | Group Location | Small caps label under the name |
| `data-description` | Group Subtitle | Popup body (short — avoid binding the long "Group Information" rich text field here) |
| `data-lat` | Lat | Marker position |
| `data-lng` | Long | Marker position |
| `data-link` | Link 1 URL | First link button |
| `data-link-label` | Link 1 Name | Label for that button (e.g. "Website", "Facebook") |
| `data-link2` | Link 2 Url | Second link button (optional) |
| `data-link2-label` | Link 2 Name | Label for that button |
| `data-facebook` | Facebook Page URL | Adds a "Facebook" link button |
| `data-slug` | Slug | Builds the card's "View community page →" button, linking to `itemBasePath + slug` |

Fields intentionally left out for now (easy to add later the same way):
`Group Information` (long rich text — better as a "read more" on the item
page than crammed into a popup), `Gallery`, `Show Events?`, `Code`,
`Feature on Regional Report`. `Primary Contact` and `Key Contact Email
Address` were deliberately removed from the card (previously
`data-contact`/`data-email`) — they made the card harder to scan,
especially on mobile, and cluttered a card whose main job is getting a
visitor to "View community page" for the group's own full contact
details.

### 2. Add the hidden Collection List

On the page with the map (already done on `rewiring.nz/communities` for
most scalar fields — this just adds `data-title`, the logo image, and the
remaining attributes to the existing hidden list):

1. Collection List bound to the Communities collection, with the
   Collection Item set to **Hide** and given the class `group-item`.
   (No wrapper ID is required — the script matches on `.group-item`
   directly.)
2. On that Collection Item, open **Element Settings → Custom Attributes**
   and add/complete the attributes from the table above, binding each
   value to the matching CMS field (click the CMS icon next to the value
   field).
3. Inside the Collection Item, add an **Image** element (it can stay
   tiny/invisible — the item itself is already hidden), class
   `group-logo-img`, image source bound to Group Logo.

**Why not a Custom Code Embed inside the list item instead?** Webflow's
Embed element renders whatever code you type verbatim — it has no
merge-tag mechanism (`{{Field}}`) to substitute CMS values into custom
code. CMS binding only works through the Designer's visual panels (text
content, image source, link href, and Custom Attributes on standard
elements). The good news: you don't need per-item code anyway. A
Collection List has one template, bound **once**, that Webflow
automatically re-stamps for every item (current and future) at publish
time — so steps 2–3 above are a one-time setup, not something you repeat
per group.

The end result should match the structure in `index.html`:

```html
<div id="cms-groups-data" style="display:none">
  <div class="group-item"
       data-title="..."
       data-name="..."
       data-region="..."
       data-description="..."
       data-lat="..."
       data-lng="..."
       data-link="..."
       data-link-label="..."
       data-link2="..."
       data-link2-label="..."
       data-facebook="..."
       data-slug="...">
    <img class="group-logo-img" src="...">
  </div>
  <!-- one per CMS item, repeated automatically by the Collection List -->
</div>
```

### 3. Add the map

1. Add an **Embed** element anywhere else on the same page (below the
   hidden list works well).
2. Paste the full contents of `webflow-embed.min.html` into it (the
   character-limit-friendly version — see the "Files" section above).
3. Publish the page.

### 4. Customize

- **Marker color / popup styling** — edit `map.css` (`.cgm-marker`,
  `.cgm-popup*` classes) and regenerate with `./gen_embed.sh`.
- **Item page link** — edit `itemBasePath` at the bottom of the script to
  match your real Collection Page URL (e.g. `/communities/`), or set it to
  `""` to hide the "View community page" link.
- **Scroll-zoom gesture lock** — by default, scrolling the page past the
  map doesn't zoom it (you need to hold Ctrl/⌘). Set `cooperativeGestures:
  false` in the `initCommunityGroupsMap({...})` call at the bottom of the
  script to restore plain scroll-to-zoom instead — e.g. if the map is the
  main focus of the page rather than one element in a long scroll.
- **Initial center/zoom** — edit `NZ_CENTER` and `zoom` in the script. By
  default the map auto-fits to whatever markers are present, so this only
  matters before data loads or with a single marker.
- **Map/sidebar height & width** — see the "Sidebar list" section above.
- **Basemap** — currently Esri World Imagery (satellite) with an Esri
  reference-labels overlay. Swap the `tiles` URLs in the `satellite`/
  `labels` sources for a different provider (e.g. MapTiler, which needs a
  free API key) if you want different imagery or higher zoom levels in
  remote areas.

## Local preview

```bash
cd communities-map
python3 -m http.server 8000
```

Then open `http://localhost:8000/`.

## Hosting

This repo is published via GitHub Pages, auto-deploying on every push to
`main` — no build step. Live at:
https://rewiring-nz.github.io/communities-map/
