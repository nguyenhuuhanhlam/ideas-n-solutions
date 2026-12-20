/* ============================================================
   Tracker UI v1.0 — JS đi kèm tracker-ui.css (vanilla, không phụ thuộc)
   API: window.TrackerUI = { version, scopes, spectrum, pattern,
                              tabs, dialog, readout }
   ============================================================ */
(function (global) {
  "use strict";

  function fitCanvas(cv) {
    var dpr = global.devicePixelRatio || 1;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return null;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    var g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g: g, w: w, h: h };
  }
  function cssVar(name, fallback) {
    var v = getComputedStyle(document.documentElement)
      .getPropertyValue(name).trim();
    return v || fallback;
  }

  /* Scope từng kênh kiểu FastTracker.
     opts: { channels, cols?, getAnalyser(i)->AnalyserNode|null,
             isPlaying()->bool, demo()->bool }
     Trả về { draw(), start(), stop() } — start tự chạy rAF. */
  function scopes(canvas, opts) {
    opts = opts || {};
    var raf = null, t = 0;
    function draw() {
      var f = fitCanvas(canvas); if (!f) return;
      var g = f.g, w = f.w, h = f.h;
      g.clearRect(0, 0, w, h);
      var n = opts.channels || 4;
      var cols = Math.min(n, opts.cols || 8), rows = Math.ceil(n / cols);
      var cw = w / cols, ch = h / rows;
      var green = cssVar("--ft-green", "#5dff6a");
      var faint = cssVar("--ft-faint", "#5b6a8c");
      g.font = "9px 'Courier New',monospace";
      t += 0.06;
      for (var i = 0; i < n; i++) {
        var x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
        g.strokeStyle = "#2a3040"; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        g.fillStyle = faint;
        g.fillText(String(i + 1).padStart(2, "0"), x + 3, y + 10);
        var an = opts.getAnalyser ? opts.getAnalyser(i) : null;
        var playing = opts.isPlaying ? opts.isPlaying() : !!an;
        g.strokeStyle = green; g.beginPath();
        if (an && playing) {
          var data = new Uint8Array(an.fftSize);
          an.getByteTimeDomainData(data);
          for (var j = 0; j < cw - 4; j++) {
            var v = data[Math.floor(j / (cw - 4) * data.length)] / 255;
            var py = y + 2 + v * (ch - 4);
            if (j === 0) g.moveTo(x + 2 + j, py); else g.lineTo(x + 2 + j, py);
          }
        } else if (opts.demo) {
          for (var k = 0; k < cw - 4; k++) {
            var ph = k / (cw - 4) * Math.PI * 2;
            var s = i % 3 === 0 ? Math.sign(Math.sin(ph * 3 + t * 4)) * 0.55
                  : i % 3 === 1 ? Math.sin(ph * 2 + t * 3 + i) * 0.7
                  : Math.sin(ph * 5 + t * 6 + i * 2) * 0.45;
            var py2 = y + ch / 2 - s * (ch / 2 - 4);
            if (k === 0) g.moveTo(x + 2 + k, py2); else g.lineTo(x + 2 + k, py2);
          }
        } else {
          g.moveTo(x + 2, y + ch / 2); g.lineTo(x + cw - 2, y + ch / 2);
        }
        g.stroke();
      }
    }
    return {
      draw: draw,
      start: function () {
        if (raf) return;
        var loop = function () { draw(); raf = requestAnimationFrame(loop); };
        loop();
      },
      stop: function () { cancelAnimationFrame(raf); raf = null; }
    };
  }

  /* Phổ tần số cột xanh/vàng.
     opts: { analyser, bars?, demo? } */
  function spectrum(canvas, opts) {
    opts = opts || {};
    var raf = null, t = 0;
    function draw() {
      var f = fitCanvas(canvas); if (!f) return;
      var g = f.g, w = f.w, h = f.h;
      g.clearRect(0, 0, w, h);
      var bars = opts.bars || 56, bw = w / bars;
      var data = null;
      if (opts.analyser) {
        data = new Uint8Array(opts.analyser.frequencyBinCount);
        opts.analyser.getByteFrequencyData(data);
      }
      t += 0.09;
      for (var i = 0; i < bars; i++) {
        var v;
        if (data) v = data[Math.floor(Math.pow(i / bars, 1.6) * data.length * 0.72)] / 255;
        else if (opts.demo)
          v = Math.max(0.04, (1 - i / bars * 0.75) *
              (0.45 + 0.4 * Math.sin(t * 2 + i * 0.55) *
                      Math.sin(t * 0.7 + i * 0.13)));
        else v = 0;
        var bh = Math.max(2, v * (h - 8));
        g.fillStyle = i % 8 === 0 ? cssVar("--ft-accent", "#ffe14d")
                                  : "#37d67a";
        g.globalAlpha = 0.35 + v * 0.65;
        g.fillRect(i * bw + 1, h - bh, bw - 2, bh);
      }
      g.globalAlpha = 1;
    }
    return {
      draw: draw,
      start: function () {
        if (raf) return;
        var loop = function () { draw(); raf = requestAnimationFrame(loop); };
        loop();
      },
      stop: function () { cancelAnimationFrame(raf); raf = null; }
    };
  }

  /* Pattern editor: rows = mảng dòng, mỗi dòng là mảng cell
     {note:"C-3", sample:"01", fx:"F8C"} (thiếu thì hiện ---/--).
     currentRow: dòng highlight. Trả về HTML đã render vào el. */
  function pattern(el, rows, currentRow) {
    var html = rows.map(function (cells, r) {
      var cellsHtml = cells.map(function (c) {
        return '<span class="ft-nt">' + (c.note || "---") + "</span> " +
               '<span class="ft-sm">' + (c.sample || "--") + "</span> " +
               '<span class="ft-fx">' + (c.fx || "---") + "</span>";
      }).join(' <span class="ft-sep">|</span> ');
      return '<span class="' + (r === currentRow ? "ft-cur" : "ft-rowline") + '">' +
        '<span class="ft-rn">' + String(r).padStart(2, "0") + "</span> " +
        '<span class="ft-sep">|</span> ' + cellsHtml + "</span>";
    }).join("");
    el.innerHTML = html;
    var lh = parseFloat(getComputedStyle(el).lineHeight) || 18.75;
    el.scrollTop = Math.max(0, (currentRow - 6) * lh);
  }

  /* Tabs: root chứa .ft-tab[data-page] và .ft-tabpage[id] */
  function tabs(root) {
    var btns = root.querySelectorAll(".ft-tab");
    btns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        btns.forEach(function (b) { b.classList.toggle("ft-cur", b === btn); });
        root.querySelectorAll(".ft-tabpage").forEach(function (p) {
          p.classList.toggle("ft-cur", p.id === btn.dataset.page);
        });
      });
    });
  }

  /* Dialog: backdrop .ft-dialog-backdrop, mở/đóng bằng class ft-open.
     Bấm nền hoặc nút [data-ft-close] để đóng. */
  function dialog(backdrop) {
    function open() { backdrop.classList.add("ft-open"); }
    function close() { backdrop.classList.remove("ft-open"); }
    backdrop.addEventListener("click", function (e) {
      if (e.target === backdrop || e.target.closest("[data-ft-close]")) close();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") close();
    });
    return { open: open, close: close };
  }

  /* Cập nhật readout: readout(el, "BPM", 140) — el là .ft-readout,
     tự tạo .ft-k/.ft-v nếu chưa có. */
  function readout(el, label, value) {
    var k = el.querySelector(".ft-k"), v = el.querySelector(".ft-v");
    if (!k) { k = document.createElement("span"); k.className = "ft-k"; el.appendChild(k); }
    if (!v) { v = document.createElement("span"); v.className = "ft-v"; el.appendChild(v); }
    if (label != null) k.textContent = label;
    if (value != null) v.textContent = value;
  }

  global.TrackerUI = {
    version: "1.0.0",
    scopes: scopes,
    spectrum: spectrum,
    pattern: pattern,
    tabs: tabs,
    dialog: dialog,
    readout: readout
  };
})(window);
