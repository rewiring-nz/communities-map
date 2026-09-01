/* NZ Community Groups Map — MapLibre GL init
   Reads group data from a hidden Webflow CMS Collection List already
   rendered into the DOM (see README.md), then plots markers with
   click-to-open popups linking to each group. Safe to inline into a
   Webflow Embed alongside map.css. */

(function () {
  var NZ_CENTER = [172.8, -41.3];

  function readGroupsFromDOM(listSelector) {
    var items = document.querySelectorAll(listSelector);
    var features = [];
    items.forEach(function (el) {
      var lat = parseFloat(el.dataset.lat);
      var lng = parseFloat(el.dataset.lng);
      if (Number.isNaN(lat) || Number.isNaN(lng)) return;

      // Image fields can't be bound to a custom attribute in Webflow, so
      // the logo comes from a real <img> element inside the item instead
      // (see README.md).
      var logoEl = el.querySelector(".group-logo-img");
      var image = logoEl ? logoEl.getAttribute("src") || "" : "";

      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [lng, lat] },
        properties: {
          name: el.dataset.title || el.dataset.name || "Community Group",
          region: el.dataset.region || "",
          description: el.dataset.description || "",
          image: image,
          link: el.dataset.link || "",
          linkLabel: el.dataset.linkLabel || "Website",
          link2: el.dataset.link2 || "",
          link2Label: el.dataset.link2Label || "More",
          facebook: el.dataset.facebook || "",
          slug: el.dataset.slug || ""
        }
      });
    });
    return { type: "FeatureCollection", features: features };
  }

  function escapeHTML(str) {
    var div = document.createElement("div");
    div.textContent = str == null ? "" : String(str);
    return div.innerHTML;
  }

  // Strips macrons/diacritics so a plain-ASCII search ("wanaka") still
  // matches names that use them ("Wānaka") — common in NZ place names.
  // Built from char codes (rather than a literal regex) so the combining
  // marks stay unambiguous regardless of how this file's encoding is
  // handled when pasted elsewhere (e.g. into Webflow's code editor).
  var DIACRITIC_MARKS = new RegExp(
    "[" + String.fromCharCode(0x0300) + "-" + String.fromCharCode(0x036f) + "]",
    "g"
  );

  function normalizeText(str) {
    return (str || "")
      .normalize("NFD")
      .replace(DIACRITIC_MARKS, "")
      .toLowerCase();
  }

  function popupHTML(props, itemBasePath) {
    var logo = props.image
      ? '<img class="cgm-popup__logo" src="' + escapeHTML(props.image) + '" alt="">'
      : "";
    var region = props.region
      ? '<span class="cgm-popup__region">' + escapeHTML(props.region) + "</span>"
      : "";
    var description = props.description
      ? '<p class="cgm-popup__description">' + escapeHTML(props.description) + "</p>"
      : "";

    var links = "";
    if (props.link) {
      links +=
        '<a class="cgm-popup__link" href="' + escapeHTML(props.link) +
        '" target="_blank" rel="noopener noreferrer">' + escapeHTML(props.linkLabel) + "</a>";
    }
    if (props.link2) {
      links +=
        '<a class="cgm-popup__link" href="' + escapeHTML(props.link2) +
        '" target="_blank" rel="noopener noreferrer">' + escapeHTML(props.link2Label) + "</a>";
    }
    // Several groups already put their Facebook URL in Link 1/2 (labeled
    // "Facebook"), so only show the dedicated Facebook field if it isn't
    // just a duplicate of one of those.
    var normalizeUrl = function (u) {
      return (u || "").trim().replace(/\/+$/, "").toLowerCase();
    };
    var facebookIsDuplicate =
      props.facebook &&
      (normalizeUrl(props.facebook) === normalizeUrl(props.link) ||
        normalizeUrl(props.facebook) === normalizeUrl(props.link2));
    if (props.facebook && !facebookIsDuplicate) {
      links +=
        '<a class="cgm-popup__link" href="' + escapeHTML(props.facebook) +
        '" target="_blank" rel="noopener noreferrer">Facebook</a>';
    }

    // The obvious call to action on the card — its own full-width button
    // below the secondary links, not just another link lost among them.
    var cta = props.slug && itemBasePath
      ? '<a class="cgm-popup__cta" href="' + escapeHTML(itemBasePath + props.slug) + '">View community page →</a>'
      : "";

    return (
      '<div class="cgm-popup">' +
      '<div class="cgm-popup__header">' +
      logo +
      '<div><h3 class="cgm-popup__title">' + escapeHTML(props.name) + "</h3>" +
      region +
      "</div></div>" +
      description +
      (links ? '<div class="cgm-popup__links">' + links + "</div>" : "") +
      cta +
      "</div>"
    );
  }

  function createMarkerEl(name) {
    var el = document.createElement("div");
    el.className = "cgm-marker";
    // el (.cgm-marker) is the element MapLibre owns and positions — it
    // must carry NO styling of our own at all, not even `position`.
    // MapLibre's own stylesheet sets `.maplibregl-marker { position:
    // absolute }` on this same element (via a class it adds); if our
    // CSS also targets `.cgm-marker` with a `position` rule, cascade
    // order (not intent) decides which wins, and if ours does, the
    // marker stops being absolutely positioned, gets treated as a
    // normal in-flow block box that stretches to the map's full width,
    // and MapLibre's `translate(-50%, ...)` centering math — computed
    // against that wrong width — throws the marker far off to one side.
    // So all real styling/position lives on this inner wrapper instead.
    // Pin tip sits exactly at the bottom-center of the 28x38 box (14, 38),
    // lining up precisely with the marker's `anchor: "bottom"`.
    el.innerHTML =
      '<div class="cgm-marker__inner">' +
      '<svg class="cgm-marker__pin" width="28" height="38" viewBox="0 0 28 38" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M14 0C6.268 0 0 6.268 0 14c0 10.5 14 24 14 24s14-13.5 14-24C28 6.268 21.732 0 14 0z" fill="#ffc93c" stroke="#33484a" stroke-width="2"/>' +
      '<circle cx="14" cy="14" r="5" fill="#33484a"/>' +
      "</svg>" +
      '<span class="cgm-marker__label">' + escapeHTML(name) + "</span>" +
      "</div>";
    return el;
  }

  // Flies to an entry's marker and selects it (via onSelect — see
  // showGroupDetail() in initCommunityGroupsMap(), which opens the
  // floating popup on desktop or the mobile detail card on mobile).
  // Shared by the search box and the sidebar list so both behave
  // identically. scrollToMap is true for the sidebar list, so on mobile
  // — where the list/card overlays the map rather than sitting beside
  // it — selecting an item still brings the whole embed back into view
  // within the host page.
  function focusEntry(map, entry, scrollToMap, onSelect) {
    var flyOptions = {
      center: entry.feature.geometry.coordinates,
      zoom: Math.max(map.getZoom(), 11)
    };
    // On mobile, showGroupDetail's card is about to cover the bottom ~60%
    // of the map — bias this same flyTo with that padding so the marker
    // lands in the visible strip above the card, rather than starting a
    // second, competing map.easeTo() from inside showGroupDetail(). That
    // second animation immediately interrupted this flyTo (MapLibre always
    // replaces an in-progress camera animation with the newest one) and,
    // since it never carried a zoom, silently cancelled the zoom-in this
    // flyTo was doing — the map would pan to the marker but never actually
    // zoom.
    if (window.matchMedia("(max-width: 767px)").matches) {
      flyOptions.padding = { top: 0, bottom: map.getContainer().clientHeight * 0.6, left: 0, right: 0 };
    }
    map.flyTo(flyOptions);
    // true: told the caller this flyTo already accounted for the mobile
    // card's padding, so showGroupDetail (see onSelect below) shouldn't
    // start its own competing recenter on top of it.
    if (onSelect) onSelect(entry, true);
    if (scrollToMap) {
      map.getContainer().scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }

  // ---- Name-label collision handling -------------------------------
  // MapLibre symbol layers get this for free (text-allow-overlap: false),
  // but that requires a glyphs/font server for text rendering, which
  // means a new external dependency for a production embed. Since these
  // are plain HTML markers, this reimplements the same idea directly:
  // on every pan/zoom, greedily show each label (in feature order)
  // unless it would overlap an already-shown label or another pin. No
  // clustering — every pin always stays visible, only its text label
  // toggles, and more labels naturally fit as you zoom in.

  function rectsOverlap(a, b) {
    return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  }

  function updateLabelVisibility(entries) {
    var pinRects = entries.map(function (e) {
      return e.pinEl.getBoundingClientRect();
    });
    var acceptedRects = [];

    entries.forEach(function (entry, i) {
      var rect = entry.labelEl.getBoundingClientRect();

      var overlapsPin = pinRects.some(function (pinRect, j) {
        return j !== i && rectsOverlap(rect, pinRect);
      });
      var overlapsLabel = !overlapsPin && acceptedRects.some(function (r) {
        return rectsOverlap(rect, r);
      });

      if (!overlapsPin && !overlapsLabel) {
        entry.labelEl.style.visibility = "visible";
        acceptedRects.push(rect);
      } else {
        entry.labelEl.style.visibility = "hidden";
      }
    });
  }

  function watchLabelCollisions(map, entries) {
    var pending = null;
    function schedule() {
      if (pending) return;
      pending = requestAnimationFrame(function () {
        pending = null;
        updateLabelVisibility(entries);
      });
    }
    map.on("move", schedule);
    map.on("zoom", schedule);
    schedule();
  }

  // ---- Search control -------------------------------------------------

  function createSearchControl(map, entries, onSelect) {
    var container = document.createElement("div");
    container.className = "maplibregl-ctrl cgm-search";

    var input = document.createElement("input");
    input.type = "text";
    input.className = "cgm-search__input";
    input.placeholder = "Search groups…";
    input.setAttribute("aria-label", "Search community groups");

    var results = document.createElement("div");
    results.className = "cgm-search__results";

    container.appendChild(input);
    container.appendChild(results);

    function clearResults() {
      results.innerHTML = "";
      results.style.display = "none";
    }

    function selectEntry(entry) {
      focusEntry(map, entry, false, onSelect);
      input.value = entry.feature.properties.name;
      clearResults();
      input.blur();
    }

    input.addEventListener("input", function () {
      var query = normalizeText(input.value.trim());
      if (!query) {
        clearResults();
        return;
      }

      var matches = entries
        .filter(function (entry) {
          return entry.searchText.indexOf(query) !== -1;
        })
        .slice(0, 8);

      if (!matches.length) {
        clearResults();
        return;
      }

      results.innerHTML = "";
      matches.forEach(function (entry) {
        var props = entry.feature.properties;
        var item = document.createElement("button");
        item.type = "button";
        item.className = "cgm-search__result";
        item.innerHTML =
          '<span class="cgm-search__result-name">' + escapeHTML(props.name) + "</span>" +
          (props.region
            ? '<span class="cgm-search__result-region">' + escapeHTML(props.region) + "</span>"
            : "");
        item.addEventListener("click", function () {
          selectEntry(entry);
        });
        results.appendChild(item);
      });
      results.style.display = "block";
    });

    input.addEventListener("keydown", function (evt) {
      if (evt.key === "Enter") {
        var first = results.querySelector(".cgm-search__result");
        if (first) first.click();
      } else if (evt.key === "Escape") {
        clearResults();
        input.blur();
      }
    });

    document.addEventListener("click", function (evt) {
      if (!container.contains(evt.target)) clearResults();
    });

    return {
      onAdd: function () {
        return container;
      },
      onRemove: function () {
        if (container.parentNode) container.parentNode.removeChild(container);
      },
      element: container
    };
  }

  // ---- Sidebar list -----------------------------------------------------
  // Wraps the map container in a layout with a collapsible list beside it
  // (below it on mobile, via CSS — see map.css). Restructures the DOM
  // itself so the Webflow embed only ever needs the one plain map <div>.
  //
  // On mobile only, the sidebar also has a second view — one group's
  // card, full-width, in place of the list — toggled via the
  // .showing-detail class on .cgm-sidebar (see showGroupDetail()/
  // showGroupList() in initCommunityGroupsMap(); the CSS for this swap
  // is scoped to the mobile media query in map.css, so on desktop these
  // elements exist but never show — desktop keeps the floating popup).

  function buildSidebarLayout(mapContainer) {
    var layout = document.createElement("div");
    layout.className = "cgm-layout";

    var sidebar = document.createElement("div");
    sidebar.className = "cgm-sidebar";

    var header = document.createElement("div");
    header.className = "cgm-sidebar__header";

    var title = document.createElement("span");
    title.className = "cgm-sidebar__title";
    title.textContent = "Community Groups";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "cgm-sidebar__close";
    closeBtn.setAttribute("aria-label", "Hide group list");
    closeBtn.innerHTML = "✕";

    header.appendChild(title);
    header.appendChild(closeBtn);

    var list = document.createElement("ul");
    list.className = "cgm-sidebar__list";

    var detail = document.createElement("div");
    detail.className = "cgm-sidebar__detail";

    var backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "cgm-sidebar__back";
    backBtn.innerHTML = "← All groups";

    var detailBody = document.createElement("div");
    detailBody.className = "cgm-sidebar__detail-body";

    detail.appendChild(backBtn);
    detail.appendChild(detailBody);

    sidebar.appendChild(header);
    sidebar.appendChild(list);
    sidebar.appendChild(detail);

    mapContainer.parentNode.insertBefore(layout, mapContainer);
    layout.appendChild(sidebar);
    layout.appendChild(mapContainer);

    return {
      root: layout,
      sidebar: sidebar,
      title: title,
      closeBtn: closeBtn,
      list: list,
      detail: detail,
      detailBody: detailBody,
      backBtn: backBtn
    };
  }

  // A plain button, added as a map control (stacks under the search box
  // in the "top-left" corner automatically since both are added there).
  // Only visible while the sidebar is hidden.
  function createShowListControl(onClick) {
    var container = document.createElement("div");
    container.className = "maplibregl-ctrl cgm-show-list";

    var button = document.createElement("button");
    button.type = "button";
    button.className = "cgm-show-list__button";
    button.textContent = "Show group list";
    button.addEventListener("click", onClick);

    container.appendChild(button);

    return {
      onAdd: function () {
        return container;
      },
      onRemove: function () {
        if (container.parentNode) container.parentNode.removeChild(container);
      },
      element: container
    };
  }

  // Keeps the map canvas in sync while .cgm-sidebar's width/max-height
  // CSS-transitions open or closed — map.resize() only reads the
  // container's CURRENT size, so it has to be called repeatedly across
  // the transition, not just once at the end, or the map visibly lags
  // behind/snaps at the last frame instead of resizing smoothly with it.
  function animateMapResize(map, durationMs) {
    var start = performance.now();
    function tick(now) {
      map.resize();
      if (now - start < durationMs) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // Looks a few levels up from .cgm-layout for the nearest ancestor with
  // an explicit `max-height` (e.g. a div you've wrapped this embed in,
  // with `max-height: 70vh; overflow: hidden`) — that's what .cgm-layout
  // should fill on mobile, where the map needs to fill that whole
  // element rather than sharing it with the list.
  //
  // Only `max-height` is usable here, not `height`: getComputedStyle()
  // always returns a resolved pixel number for `height`, even when the
  // developer never set one — for an unstyled element that's just
  // auto-sized to fit its content (e.g. Webflow's own Embed wrapper div,
  // or a plain page wrapper with no height rule at all), that number is
  // simply whatever it rendered at, indistinguishable from a real
  // constraint. `max-height` doesn't have that ambiguity — it computes
  // to the literal keyword `"none"` when unset, so a length here always
  // means the developer actually set one, however many unstyled wrapper
  // levels sit between it and .cgm-layout.
  function findWrapperMaxHeightPx(startEl, maxLevels) {
    var node = startEl.parentElement;
    var found = null;
    for (var i = 0; i < maxLevels && node && node !== document.documentElement; i++) {
      var px = parseFloat(window.getComputedStyle(node).maxHeight);
      if (!isNaN(px) && px > 40 && (found === null || px < found)) found = px;
      node = node.parentElement;
    }
    return found;
  }

  // Applies that detected height to .cgm-layout so map.css's mobile
  // overlay layout (map fills .cgm-layout, list overlays on top of it)
  // actually fills the wrapper div rather than map.css's own 70vh
  // fallback, which only matches by coincidence. Re-run on resize since
  // a wrapper sized in vh moves with the viewport, and on desktop this
  // just clears back to that CSS fallback if nothing overrides it, so
  // one code path covers both breakpoints.
  function syncLayoutHeight(layout) {
    var px = findWrapperMaxHeightPx(layout, 6);
    layout.style.height = px ? px + "px" : "";
  }

  function initCommunityGroupsMap(options) {
    var opts = Object.assign(
      {
        containerId: "community-groups-map",
        dataSelector: ".group-item",
        // Base path for each group's own page on your Webflow site,
        // e.g. "/communities/" + slug. Set this to match your real
        // Collection Page URL, or "" to hide this link entirely.
        itemBasePath: "/communities/",
        // Requires holding Ctrl/⌘ to scroll-zoom, so scrolling the page
        // past the map doesn't hijack the scroll. Set false to restore
        // plain scroll-to-zoom (e.g. for a page where the map is the
        // main focus rather than embedded in a long scroll).
        cooperativeGestures: true,
        // Whether the group list sidebar starts open, on desktop
        // (`>=768px`). Set false to start with it hidden and only the
        // "Show group list" button visible.
        showListByDefault: true,
        // Same, but for mobile (`<768px`) specifically — kept separate
        // from showListByDefault because the list/card there overlays
        // the map (rather than sitting beside it), so starting it open
        // means the map itself is the first thing a mobile visitor
        // sees, not a list covering most of the screen.
        showListByDefaultOnMobile: false
      },
      options || {}
    );

    var container = document.getElementById(opts.containerId);
    if (!container || typeof maplibregl === "undefined") return null;

    var layout = buildSidebarLayout(container);
    syncLayoutHeight(layout.root);

    var map = new maplibregl.Map({
      container: opts.containerId,
      style: {
        version: 8,
        sources: {
          satellite: {
            type: "raster",
            tiles: [
              "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            ],
            tileSize: 256,
            attribution: "Imagery © Esri, Maxar, Earthstar Geographics"
          },
          labels: {
            type: "raster",
            tiles: [
              "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
            ],
            tileSize: 256
          }
        },
        layers: [
          { id: "satellite", type: "raster", source: "satellite" },
          { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": 0.9 } }
        ]
      },
      center: NZ_CENTER,
      zoom: 4.8,
      minZoom: 3,
      maxZoom: 18,
      // Scrolling the page past the map won't zoom it — scroll-zoom only
      // activates while holding Ctrl/⌘, so normal page scroll passes
      // through undisturbed. (Also requires two fingers to pan on touch.)
      // Override via the cooperativeGestures option.
      cooperativeGestures: opts.cooperativeGestures,
      // Without this, MapLibre's default attribution control renders as
      // a full text bar rather than collapsing to just the small "i"
      // icon — on mobile, wide enough to sit underneath (and block
      // taps on) the search box in the bottom-left corner.
      attributionControl: { compact: true }
    });

    // MapLibre's compact attribution starts open (full text bar) no
    // matter what — it only collapses to the icon once the visitor
    // drags the map. Collapse it immediately instead; the "i" button's
    // own native <details>/<summary> toggle still opens it on tap.
    function collapseAttribution() {
      var attribEl = map.getContainer().querySelector(".maplibregl-ctrl-attrib");
      if (attribEl) {
        attribEl.removeAttribute("open");
        attribEl.classList.remove("maplibregl-compact-show");
      }
    }
    collapseAttribution();

    // Re-detect the wrapper height on resize (a vh-based wrapper moves
    // with the viewport) and keep the map's own canvas in sync with it.
    window.addEventListener("resize", function () {
      syncLayoutHeight(layout.root);
      map.resize();
    });

    map.on("load", function () {
      // Belt-and-braces: if the attribution control mounted after the
      // synchronous call above ran, catch it here too.
      collapseAttribution();

      var geojson = readGroupsFromDOM(opts.dataSelector);
      if (!geojson.features.length) return;

      // Alphabetical by region (falling back to name for anything with
      // no region set) — the list itself shows region, not name (see
      // listItemButton below), so it needs to sort by the same field or
      // the order would look random relative to what's actually on screen.
      function sortKey(f) {
        return f.properties.region || f.properties.name;
      }
      geojson.features.sort(function (a, b) {
        return sortKey(a).localeCompare(sortKey(b), undefined, { sensitivity: "base" });
      });

      // Only one popup/card open (and one sidebar item highlighted) at a
      // time — selecting a new one closes/unhighlights whatever was
      // previously open, regardless of how it was opened (marker click,
      // search, or the sidebar list).
      var openPopup = null;
      var activeListItem = null;
      function setActiveListItem(el) {
        if (activeListItem) activeListItem.classList.remove("cgm-sidebar__item--active");
        if (el) el.classList.add("cgm-sidebar__item--active");
        activeListItem = el;
      }

      // The single "a group got selected" entry point — every path
      // (marker click, list click, search) goes through this, not
      // straight to marker.togglePopup(), so desktop/mobile only ever
      // need to branch in this one place. Desktop keeps the existing
      // floating popup; mobile shows the same card content full-width
      // at the bottom of the map instead (the popup would be easy to
      // miss there, cramped against a small map). setSidebarVisible is
      // a function declaration further down this same scope, so it's
      // hoisted and safe to reference here.
      function showGroupDetail(entry, alreadyPositioned) {
        if (window.matchMedia("(max-width: 767px)").matches) {
          layout.detailBody.innerHTML = popupHTML(entry.feature.properties, opts.itemBasePath);
          layout.sidebar.classList.add("showing-detail");
          setActiveListItem(entry.listItemEl);
          setSidebarVisible(true);

          // The card covers up to 60% of the map's own height (see
          // .cgm-sidebar's mobile max-height in map.css) — without this,
          // a marker that's already centered in the FULL map can end up
          // hidden behind the card the instant it appears, since the
          // actually-visible area shrinks to roughly the top 40%.
          // padding.bottom biases where MapLibre treats "the center" as
          // being, so the marker ends up centered in that remaining
          // visible strip instead. Only needed here for a direct marker
          // click (alreadyPositioned is falsy) — the marker was visible
          // when tapped, so nothing else moves the camera. When this was
          // reached via focusEntry() instead (list/search — alreadyPositioned
          // is true), that flyTo() already carried this same padding;
          // starting a second animation here would instantly replace it
          // (MapLibre always swaps to the newest one) and, lacking a zoom
          // of its own, silently cancel the zoom-in it was doing.
          if (!alreadyPositioned) {
            map.easeTo({
              center: entry.feature.geometry.coordinates,
              padding: { top: 0, bottom: map.getContainer().clientHeight * 0.6, left: 0, right: 0 },
              duration: 300
            });
          }
        } else {
          entry.marker.togglePopup();
        }
      }

      // Swaps the sidebar back to the full list — the "← All groups"
      // button inside the mobile card, and also the "Community Groups"
      // title (see its click handler below), call this.
      function showGroupList() {
        layout.sidebar.classList.remove("showing-detail");
        setActiveListItem(null);
      }

      layout.backBtn.addEventListener("click", showGroupList);

      var entries = geojson.features.map(function (feature) {
        var entry = { feature: feature };

        // focusAfterOpen: false — MapLibre's default (true) auto-focuses
        // the popup's first focusable element (usually a link) as soon as
        // it opens, and the browser's default focus behavior scrolls that
        // element into view. Since we call togglePopup() right after
        // starting flyTo() — before the camera has actually moved — the
        // popup is still positioned at the OLD, pre-animation screen
        // coordinates of a marker that may now be way outside the visible
        // map, so that focus-scroll can jump the whole page to a wild
        // position before our own animation settles it back. Disabling
        // it trades away that keyboard/screen-reader convenience for not
        // yanking the page around; the popup content (incl. its own close
        // button) is still fully reachable by tabbing to it normally.
        var popup = new maplibregl.Popup({
          offset: 18,
          maxWidth: "280px",
          focusAfterOpen: false
        }).setHTML(
          popupHTML(feature.properties, opts.itemBasePath)
        );
        popup.on("open", function () {
          if (openPopup && openPopup !== popup) openPopup.remove();
          openPopup = popup;
          setActiveListItem(entry.listItemEl);
        });

        var el = createMarkerEl(feature.properties.name);
        var marker = new maplibregl.Marker({ element: el, anchor: "bottom" })
          .setLngLat(feature.geometry.coordinates)
          .setPopup(popup)
          .addTo(map);

        // Attached explicitly rather than relying on the library's own
        // marker-click-to-popup binding, which doesn't fire reliably
        // across MapLibre versions. Doesn't fly/recenter — the marker's
        // already visible and clicked, so only the popup/card needs to
        // update.
        el.addEventListener("click", function (evt) {
          evt.stopPropagation();
          showGroupDetail(entry);
        });

        // The list shows region rather than group name — group names here
        // are mostly "Electrify <region>" boilerplate, so the region on
        // its own is the more scannable, non-redundant label. The map's
        // own marker labels (createMarkerEl above) still show the full
        // group name; only this list entry differs.
        var listItemButton = document.createElement("button");
        listItemButton.type = "button";
        listItemButton.className = "cgm-sidebar__item";
        listItemButton.innerHTML =
          '<span class="cgm-sidebar__item-name">' +
          escapeHTML(feature.properties.region || feature.properties.name) +
          "</span>";
        listItemButton.addEventListener("click", function () {
          focusEntry(map, entry, true, showGroupDetail);
        });
        var listItem = document.createElement("li");
        listItem.appendChild(listItemButton);
        layout.list.appendChild(listItem);

        entry.marker = marker;
        entry.pinEl = el.querySelector(".cgm-marker__pin");
        entry.labelEl = el.querySelector(".cgm-marker__label");
        entry.listItemEl = listItemButton;
        entry.searchText = normalizeText(feature.properties.name + " " + feature.properties.region);

        return entry;
      });

      // Zooms/pans back out to fit every marker (animated, since this
      // one's a deliberate user action, unlike the instant initial fit)
      // and swaps the mobile card back to the full list — acts like a
      // "home" control. fitToMarkers is a function declaration further
      // down this same scope, so it's hoisted and safe to reference here.
      layout.title.addEventListener("click", function () {
        fitToMarkers({ duration: 1000 });
        showGroupList();
      });

      watchLabelCollisions(map, entries);

      // Checked once at load time (not kept in sync on resize) — this is
      // about which corner controls start in for whichever device the
      // visitor is on, matching how showListByDefault(OnMobile) below is
      // also decided once up front rather than as a live layout rule.
      var startsOnMobile = window.matchMedia("(max-width: 767px)").matches;
      // On mobile the map fills the whole embed and controls anchored to
      // the top can end up under a thumb reaching up from the bottom of
      // the screen (and crowd the map's own name near the top) — bottom
      // matches where the list/card and its own controls already live.
      var controlCorner = startsOnMobile ? "bottom-left" : "top-left";

      var searchControl = createSearchControl(map, entries, showGroupDetail);
      map.addControl(searchControl, controlCorner);

      // Added after the search control so it stacks directly next to it
      // in the same corner. Only shown while the sidebar is hidden.
      var showListControl = createShowListControl(function () {
        showGroupList();
        setSidebarVisible(true);
      });
      map.addControl(showListControl, controlCorner);

      function setSidebarVisible(visible) {
        layout.sidebar.classList.toggle("is-hidden", !visible);
        showListControl.element.style.display = visible ? "none" : "";
        // On mobile, the list/card overlays the bottom of the map — and
        // now that the search box lives there too (see controlCorner
        // above), it would otherwise sit hidden underneath whichever of
        // those is showing. Desktop never hides it: the sidebar sits
        // beside the map there, so nothing ever covers it.
        if (startsOnMobile) {
          searchControl.element.style.display = visible ? "none" : "";
        }
        animateMapResize(map, 260);
      }

      // Set directly (no animation) for the starting state — the resize
      // loop is for user-triggered toggles after the map already has a
      // settled size, not the very first layout.
      var startVisible = startsOnMobile ? opts.showListByDefaultOnMobile : opts.showListByDefault;
      layout.sidebar.classList.toggle("is-hidden", !startVisible);
      showListControl.element.style.display = startVisible ? "none" : "";
      if (startsOnMobile) {
        searchControl.element.style.display = startVisible ? "none" : "";
      }

      layout.closeBtn.addEventListener("click", function () {
        setSidebarVisible(false);
      });

      // fitOptions lets callers opt into an animated transition (the
      // title click, so "zoom out to show everyone" is visibly a zoom);
      // internal calls (initial load, the resize-observer correction
      // below) stay instant by default.
      function fitToMarkers(fitOptions) {
        if (geojson.features.length <= 1) return;
        var first = geojson.features[0].geometry.coordinates;
        var bounds = geojson.features.reduce(function (b, f) {
          return b.extend(f.geometry.coordinates);
        }, new maplibregl.LngLatBounds(first, first));
        map.fitBounds(
          bounds,
          Object.assign({ padding: 60, maxZoom: 12, duration: 0 }, fitOptions || {})
        );
      }

      fitToMarkers();

      // On a CMS page, the container isn't always at its final size the
      // instant the map's own "load" event fires — page-load animations,
      // web fonts, and images above the map can still shift layout. If
      // that happens, fitBounds() above baked in a too-narrow width,
      // leaving the map permanently zoomed out and off-center relative
      // to what fitBounds should have produced. Re-sync once if the
      // container's real size changes shortly after load.
      if (typeof ResizeObserver !== "undefined") {
        var ro = new ResizeObserver(function () {
          map.resize();
          fitToMarkers();
        });
        ro.observe(container);
        setTimeout(function () {
          ro.disconnect();
        }, 3000);
      }
    });

    return map;
  }

  window.initCommunityGroupsMap = initCommunityGroupsMap;
})();
