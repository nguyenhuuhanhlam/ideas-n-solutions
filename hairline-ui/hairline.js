/* Hairline UI — shared JS helpers (starter kit, synced with File Watcher 0.11.4)
   Plain vanilla, no framework. Call Hairline.init({...}) or use pieces.
   Spec: hairline-ui/README.md */
(function (global) {
  "use strict";
  var LS_W = "hairline-side-w", LS_C = "hairline-side-collapsed", LS_T = "hairline-tint", LS_TO = "hairline-tint-opacity", LS_HL = "hairline-hover-lift", LS_S = "hairline-section-", LS_V = "hairline-strip-";
  var DEFAULT_W = 320, MIN_W = 160, MAX_W = 480;
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* Resizable + collapsible sidebar. opts: {app, resizer, toggle, onChange}
     Drag the handle (160–480px, max half screen), double-click -> 320px,
     arrows with handle focused (Shift = 50px), toggle button collapses. */
  function initSidebar(opts) {
    var app = opts.app, resizer = opts.resizer, toggle = opts.toggle;
    var w = parseInt(lsGet(LS_W, DEFAULT_W), 10) || DEFAULT_W;
    function clamp(x) { return Math.max(MIN_W, Math.min(MAX_W, Math.floor(window.innerWidth / 2), x)); }
    function apply(nw, save) { w = clamp(nw); app.style.setProperty("--side-w", w + "px"); if (save) lsSet(LS_W, w); if (opts.onChange) opts.onChange(w); }
    apply(w, false);
    if (lsGet(LS_C, "") === "1") app.classList.add("collapsed");
    if (toggle) toggle.addEventListener("click", function () {
      app.classList.toggle("collapsed");
      lsSet(LS_C, app.classList.contains("collapsed") ? "1" : "0");
    });
    if (resizer) {
      var dragging = false;
      resizer.addEventListener("pointerdown", function (e) { dragging = true; resizer.classList.add("dragging"); resizer.setPointerCapture(e.pointerId); });
      resizer.addEventListener("pointermove", function (e) { if (dragging) apply(e.clientX, true); });
      function up() { dragging = false; resizer.classList.remove("dragging"); }
      resizer.addEventListener("pointerup", up); resizer.addEventListener("pointercancel", up);
      resizer.addEventListener("dblclick", function () { apply(DEFAULT_W, true); });
      resizer.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault(); apply(w + (e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 50 : 10), true);
      });
    }
    return { getWidth: function () { return w; }, setWidth: apply };
  }

  /* Hidden-scrollbar fade indicators: fades show only when content exists above/below. */
  function initFades(scroller, topFade, botFade) {
    function update() {
      var max = scroller.scrollHeight - scroller.clientHeight;
      topFade.classList.toggle("show", scroller.scrollTop > 2);
      botFade.classList.toggle("show", scroller.scrollTop < max - 2);
    }
    scroller.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    if (window.ResizeObserver) new ResizeObserver(update).observe(scroller);
    update(); return update;
  }

  /* Tint picker: swatches + opacity 0–50% (default 10%). Sets --tint on .app.
     Sidebar fades are blended (tint over bg, light/dark aware) so no white seam.
     Lines inside tinted regions (from 0.9.3) shift a fixed lightness delta from
     the effective tinted bg, keeping the tint's hue/saturation. Button/tab
     hover inside tinted regions (kit 2026-11-14) shifts by the adjustable
     Hover lift (0–12pts, default 5), in the tint's hue. */
  var TINTS = { gray: "#787878", blue: "#2563eb", green: "#16a34a", amber: "#d97706", red: "#dc2626", purple: "#9333ea" };
  function hexRgb(hex) { return [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)]; }
  /* RGB [0-255] -> HSL [h 0-360, s 0-1, l 0-1]. */
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  /* HSL -> RGB [0-255] (rounded). */
  function hslToRgb(h, s, l) {
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    var m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }
  /* Shift a colour's lightness by deltaPoints (HSL, hue/saturation kept),
     clamped to 0–100. Shared by the tinted line and hover colours. */
  function shiftLightness(bg, deltaPoints) {
    var hsl = rgbToHsl(bg[0], bg[1], bg[2]);
    var l = Math.max(0, Math.min(1, hsl[2] + deltaPoints / 100));
    return hslToRgb(hsl[0], hsl[1], l);
  }
  /* Fixed lightness offset of tinted-region lines from their effective bg:
     14 points — slightly more than the default gap (white bg 100 -> line
     #e5e5e5 ~90) so lines stay visible on a coloured bg. Darker in light
     theme, lighter in dark theme; hue/saturation untouched. */
  var LINE_LIGHTNESS_DELTA = 14;
  function adaptLineColor(bg, dark) {
    return shiftLightness(bg, (dark ? 1 : -1) * LINE_LIGHTNESS_DELTA);
  }
  /* Hover lift inside tinted regions: a lightness shift from the effective
     tinted bg, hue/saturation kept — darker in light theme, lighter in
     dark theme (same direction as the lines). Adjustable 0–12 points via
     the Hover lift slider (default 5). History: the first version used the
     stock --hover token's own delta (light -1.96, dark +3.33, measured
     from #ffffff->#fafafa and #0b0b0c->#131315), but on a tinted bg that
     was too subtle to see, so the lift became a parameter instead. */
  var HOVER_LIFT_DEFAULT = 5, HOVER_LIFT_MIN = 0, HOVER_LIFT_MAX = 12;
  function adaptHoverColor(bg, dark, lift) {
    return shiftLightness(bg, (dark ? 1 : -1) * lift);
  }
  function initTint(app, swatchEls, opacityEl, opacityValEl, hoverEl, hoverValEl) {
    var name = lsGet(LS_T, ""), op = parseInt(lsGet(LS_TO, "10"), 10); if (isNaN(op)) op = 10;
    var lift = parseInt(lsGet(LS_HL, String(HOVER_LIFT_DEFAULT)), 10);
    if (isNaN(lift)) lift = HOVER_LIFT_DEFAULT;
    lift = Math.max(HOVER_LIFT_MIN, Math.min(HOVER_LIFT_MAX, lift));
    function isDark() { return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches); }
    /* Per-region --line override for the 6 tinted regions (same list as the
       --tint backgrounds in CSS); log region and app outer border keep the
       stock --line. No tint selected -> overrides removed. */
    function updateLineColors(tintedBg) {
      var val = "";
      if (tintedBg) {
        var c = adaptLineColor(tintedBg, isDark());
        val = "rgb(" + c[0] + ", " + c[1] + ", " + c[2] + ")";
      }
      app.querySelectorAll(".brand, .topbar, .sidewrap, .stats, .toolbar, .tabs").forEach(function (el) {
        if (tintedBg) el.style.setProperty("--line", val);
        else el.style.removeProperty("--line");
      });
    }
    /* Same 6 regions, --hover override: buttons/tabs hovered inside a
       tinted region show the tint's hue instead of neutral grey. The log
       region is untinted, so log-row hover keeps the stock --hover. */
    function updateHoverColors(tintedBg) {
      var val = "";
      if (tintedBg) {
        var c = adaptHoverColor(tintedBg, isDark(), lift);
        val = "rgb(" + c[0] + ", " + c[1] + ", " + c[2] + ")";
      }
      app.querySelectorAll(".brand, .topbar, .sidewrap, .stats, .toolbar, .tabs").forEach(function (el) {
        if (tintedBg) el.style.setProperty("--hover", val);
        else el.style.removeProperty("--hover");
      });
    }
    function apply() {
      var rgb = TINTS[name], bg = isDark() ? [11,11,12] : [255,255,255];
      var tinted = null;
      if (!rgb) { app.style.removeProperty("--tint"); app.style.removeProperty("--side-fade-solid"); app.style.removeProperty("--side-fade-from"); }
      else {
        var c = hexRgb(rgb), a = op / 100;
        app.style.setProperty("--tint", "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")");
        tinted = bg.map(function (b, i) { return Math.round(c[i] * a + b * (1 - a)); });
        app.style.setProperty("--side-fade-solid", "rgb(" + tinted.join(",") + ")");
        app.style.setProperty("--side-fade-from", "rgba(" + tinted.join(",") + ",0)");
      }
      updateLineColors(tinted);
      updateHoverColors(tinted);
      if (opacityEl) { opacityEl.disabled = !rgb; opacityEl.value = op; }
      if (opacityValEl) opacityValEl.textContent = op + "%";
      var holder = opacityEl && opacityEl.closest(".tint-opacity"); if (holder) holder.classList.toggle("disabled", !rgb);
      if (hoverEl) { hoverEl.disabled = !rgb; hoverEl.value = lift; }
      if (hoverValEl) hoverValEl.textContent = lift + " pts";
      var hoverHolder = hoverEl && hoverEl.closest(".tint-opacity"); if (hoverHolder) hoverHolder.classList.toggle("disabled", !rgb);
      swatchEls.forEach(function (el) { el.classList.toggle("selected", (el.getAttribute("data-tint") || "") === name); });
    }
    swatchEls.forEach(function (el) { el.addEventListener("click", function () { name = el.getAttribute("data-tint") || ""; lsSet(LS_T, name); apply(); }); });
    if (opacityEl) opacityEl.addEventListener("input", function () { op = parseInt(opacityEl.value, 10) || 0; lsSet(LS_TO, op); apply(); });
    if (hoverEl) hoverEl.addEventListener("input", function () { lift = parseInt(hoverEl.value, 10) || 0; lift = Math.max(HOVER_LIFT_MIN, Math.min(HOVER_LIFT_MAX, lift)); lsSet(LS_HL, lift); apply(); });
    if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", apply);
    apply(); return apply;
  }

  /* Collapsible sidebar sections (from File Watcher 0.9.9). Any
     <h6 data-section="id"> inside the sidebar becomes the toggle for
     its section: every sibling after it up to the next <h6> (so a
     section may hold a list plus a block, like Watched folders).
     The heading gets a Lucide chevron (right = closed, down =
     open), click or Enter/Space toggles, and the state persists
     in localStorage — default closed, unless data-default="open".
     opts: { spriteBase, storagePrefix, onToggle(id, open) }.
     spriteBase is the path to the Lucide sprite file; pass ""
     when the sprite is inlined in the page (File Watcher). A
     resize event is dispatched after each toggle (and once at
     init) so the fade indicators recompute. */
  function initCollapsibleSections(side, opts) {
    opts = opts || {};
    var spriteBase = opts.spriteBase == null ? "icons/lucide-sprite.svg" : opts.spriteBase;
    var prefix = opts.storagePrefix || LS_S;
    side.querySelectorAll("h6[data-section]").forEach(function (head) {
      var id = head.getAttribute("data-section");
      var body = [], el = head.nextElementSibling;
      while (el && el.tagName !== "H6") { body.push(el); el = el.nextElementSibling; }
      if (!body.length) return;
      var open = lsGet(prefix + id, head.getAttribute("data-default") === "open" ? "1" : "0") === "1";
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "hl-icon section-chevron");
      svg.setAttribute("aria-hidden", "true");
      var use = document.createElementNS("http://www.w3.org/2000/svg", "use");
      svg.appendChild(use);
      head.insertBefore(svg, head.firstChild);
      head.classList.add("section-head");
      head.setAttribute("tabindex", "0");
      head.setAttribute("role", "button");
      function apply(save) {
        use.setAttribute("href", spriteBase + "#hl-chevron-" + (open ? "down" : "right"));
        head.setAttribute("aria-expanded", open ? "true" : "false");
        body.forEach(function (b) { b.hidden = !open; });
        if (save) lsSet(prefix + id, open ? "1" : "0");
        if (opts.onToggle) opts.onToggle(id, open);
        window.dispatchEvent(new Event("resize"));
      }
      head.addEventListener("click", function () { open = !open; apply(true); });
      head.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open = !open; apply(true); }
      });
      apply(false);
    });
  }

  /* Show/hide toggles: each item { id, checkbox, target } binds a
     checkbox to a strip or region — unchecking hides the target
     (via the hidden property, so it leaves the layout and the
     remaining content expands), checking shows it again. State
     persists in localStorage ("1" visible / "0" hidden), default
     visible unless item.defaultVisible === false.
     opts: { storagePrefix, onToggle(id, visible) }. */
  function initVisibilityToggles(items, opts) {
    opts = opts || {};
    var prefix = opts.storagePrefix || LS_V;
    items.forEach(function (item) {
      if (!item.checkbox || !item.target) return;
      var visible = lsGet(prefix + item.id, item.defaultVisible === false ? "0" : "1") === "1";
      function apply(save) {
        item.target.hidden = !visible;
        item.checkbox.checked = visible;
        if (save) lsSet(prefix + item.id, visible ? "1" : "0");
        if (opts.onToggle) opts.onToggle(item.id, visible);
      }
      item.checkbox.addEventListener("change", function () { visible = item.checkbox.checked; apply(true); });
      apply(false);
    });
  }

  /* Contrast guard (2026-12-02, from TikTokLive Events): guarantee text on
     form fields stays readable. For every input/select/textarea under root,
     compute the WCAG contrast ratio between the computed text color and the
     effective background (alpha composited over the page bg). Below 4.5:1
     (AA, normal text) flip the text to black or white — whichever contrasts
     more; restore the stylesheet color once the pair passes again.
     The native dropdown popup is covered by CSS instead (color-scheme +
     option pairing in hairline.css); this guard covers the closed controls
     and any app-specific field background (e.g. a tinted --field-bg). */
  function parseRGB(s) {
    var m = String(s || "").match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    var p = m[1].split(",");
    return { r: parseFloat(p[0]), g: parseFloat(p[1]), b: parseFloat(p[2]), a: p.length > 3 ? parseFloat(p[3]) : 1 };
  }
  function relLuminance(c) {
    function f(v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function contrastRatio(c1, c2) {
    var l1 = relLuminance(c1), l2 = relLuminance(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function ensureContrast(root) {
    var scope = root || document;
    var pageBg = parseRGB(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    scope.querySelectorAll("input, select, textarea").forEach(function (el) {
      var cs = getComputedStyle(el);
      var fg = parseRGB(cs.color), bg = parseRGB(cs.backgroundColor);
      if (!fg || !bg) return;
      if (bg.a < 1) bg = { r: bg.r * bg.a + pageBg.r * (1 - bg.a), g: bg.g * bg.a + pageBg.g * (1 - bg.a), b: bg.b * bg.a + pageBg.b * (1 - bg.a), a: 1 };
      if (contrastRatio(fg, bg) < 4.5) {
        el.style.color = contrastRatio({ r: 0, g: 0, b: 0 }, bg) >= contrastRatio({ r: 255, g: 255, b: 255 }, bg) ? "#000" : "#fff";
      } else if (el.style.color) {
        el.style.color = "";
      }
    });
  }
  /* Run ensureContrast once, then again whenever the OS scheme flips. */
  function initContrastGuard(root) {
    ensureContrast(root);
    if (window.matchMedia) {
      var mq = window.matchMedia("(prefers-color-scheme: dark)");
      if (mq.addEventListener) mq.addEventListener("change", function () { setTimeout(function () { ensureContrast(root); }, 60); });
    }
  }

  function toast(el, msg, ms) {
    el.textContent = msg; el.classList.add("show");
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove("show"); }, ms || 1600);
  }

  global.Hairline = { initSidebar: initSidebar, initFades: initFades, initTint: initTint, initCollapsibleSections: initCollapsibleSections, initVisibilityToggles: initVisibilityToggles, ensureContrast: ensureContrast, initContrastGuard: initContrastGuard, contrastRatio: contrastRatio, toast: toast, DEFAULT_W: DEFAULT_W };
})(typeof window !== "undefined" ? window : this);
