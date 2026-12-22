(function () {
  "use strict";

  var KEY = { settings: "hcip3.settings", progress: "hcip3.progress", exam: "hcip3.exam" };
  var TYPES = { SINGLE: "单选题", MULTIPLE: "多选题", JUDGE: "判断题", FILL_BLANK: "填空题", DRAG: "配对题", CASE: "案例题" };
  var LETTERS = "ABCDEFGHIJ";
  var DEFAULT_SETTINGS = {
    shuffleOptions: true,
    showSearch: false,
    showExtraBanks: true,
    autoNext: true,
    autoNextDelay: 1.2,
    multiAutoSubmit: false,
    multiAutoSubmitSec: 3,
    roundSize: 0,
    examCount: 60,
    examMinutes: 60,
    examAutoNext: false,
    fontSize: 0,
    eye: false,
    showReverseWarn: true,
    subjectId: ""
  };
  var MODES = [
    { id: "SEQUENCE", label: "顺序" },
    { id: "RANDOM", label: "乱序" },
    { id: "UNANSWERED", label: "未答" },
    { id: "WRONG", label: "错题" },
    { id: "FAV", label: "收藏" },
    { id: "WEAK", label: "弱项" }
  ];

  var App = {
    Views: {},
    bank: null,
    subject: null,
    view: "practice",
    settings: null,
    data: { subjects: {} },
    practice: {
      mode: "SEQUENCE",
      type: "ALL",
      topic: "ALL",
      cheatOpen: false,
      kw: "",
      list: [],
      idx: 0,
      picked: [],
      judged: false,
      recite: false,
      timer: null,
      autoPending: false,
      redoing: {},
      randomSeed: Date.now(),
      visitId: 1,
      enteredAt: Date.now(),
      permCache: { qid: null, visitId: 0, shuffle: null, perm: null },
      lastPermByQid: {},
      dragOrderCache: { qid: null, visitId: 0, shuffle: null, order: null },
      lastDragOrderByQid: {},
      dragSelLeft: null,
      dragSelSlot: null
    },
    _bootHooks: []
  };

  /* ---------------- utils ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function plain(html) {
    return String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  }
  function answerLetters(ans) { return (String(ans || "").toUpperCase().match(/[A-Z0-9]/g) || []); }
  function normText(s) {
    return String(s == null ? "" : s).replace(/\s+/g, "").replace(/[，。；、,.;:：]/g, "").replace(/[（）()【】\[\]]/g, "").toLowerCase();
  }
  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000000) / 1000000; };
  }
  function shuffle(arr, seed) {
    var out = arr.slice();
    var r = rng(seed || Date.now());
    for (var i = out.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = out[i]; out[i] = out[j]; out[j] = t; }
    return out;
  }
  function fmtSec(n) {
    n = Math.max(0, Math.round(n));
    var m = Math.floor(n / 60), s = n % 60;
    return (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }
  function todayTag() {
    var d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  }
  function openLightbox(src) {
    if (!src) return;
    var lb = $("#lightbox");
    lb.querySelector("img").src = src;
    lb.classList.add("show");
  }

  /* ---------------- FILL_BLANK helpers ---------------- */
  function fillParts(q) {
    return String(q && q.answer ? q.answer : "").split(/[|｜]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function matchOneBlank(rawMine, rawTarget) {
    var mine = normText(rawMine);
    var target = normText(rawTarget);
    if (!mine || !target) return false;
    if (mine === target) return true;
    return target.length > 3 && mine.length >= 3 && (target.indexOf(mine) >= 0 || mine.indexOf(target) >= 0) && Math.abs(target.length - mine.length) <= 4;
  }
  function extractFillValues(picked, count) {
    var arr = Array.isArray(picked) ? picked : [];
    if (count <= 1) return [arr[0] || ""];
    if (arr.length >= count) return arr.slice(0, count);
    if (arr.length === 1 && typeof arr[0] === "string" && /[|｜,，、\s]/.test(arr[0])) {
      var split = arr[0].trim().split(/[|｜,，、\s]+/);
      var out = [];
      for (var i = 0; i < count; i++) out.push(split[i] || "");
      return out;
    }
    var padded = [];
    for (var j = 0; j < count; j++) padded.push(arr[j] || "");
    return padded;
  }

  /* ---------------- DRAG helpers ---------------- */
  function parseDragPairs(raw) {
    var items = Array.isArray(raw) ? raw : String(raw || "").replace(/<[^>]*>/g, "").split(",");
    var out = [];
    items.forEach(function (item) {
      var m = String(item || "").trim().match(/^(\d+)\s*[-→>]+\s*(\d+)$/);
      if (m) out.push([parseInt(m[1], 10), parseInt(m[2], 10)]);
    });
    return out;
  }
  function dragAnswerMap(q) {
    var map = {};
    parseDragPairs(q && q.answer).forEach(function (p) { map[p[1]] = p[0]; });
    return map;
  }
  function pickedToDragMap(picked) {
    var map = {};
    parseDragPairs(picked).forEach(function (p) { map[p[1]] = p[0]; });
    return map;
  }
  function dragMapToPicked(map) {
    return Object.keys(map || {})
      .map(function (k) { return parseInt(k, 10); })
      .filter(function (r) { return r > 0 && map[r] > 0; })
      .sort(function (a, b) { return a - b; })
      .map(function (r) { return map[r] + "-" + r; });
  }
  function dragPairsDisplay(pickedOrAns) {
    var pairs = parseDragPairs(pickedOrAns).sort(function (a, b) { return a[1] - b[1]; });
    return pairs.map(function (p) { return p[0] + " → " + p[1]; }).join(" ， ");
  }
  function stemForDisplay(q) {
    var html = q.stem || "";
    if (q.type === "DRAG" && q.dragLayout && q.dragLayout.img) {
      var escaped = q.dragLayout.img.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      html = html.replace(new RegExp("<p>\\s*<img[^>]+src=\"" + escaped + "\"[^>]*>\\s*<\\/p>", "i"), "");
      html = html.replace(new RegExp("<img[^>]+src=\"" + escaped + "\"[^>]*>", "i"), "");
      html = html.replace(/<p>\s*<br\s*\/?>\s*<\/p>\s*$/i, "");
    }
    return html;
  }
  function cropTileHTML(layout, box) {
    if (!layout || !box) return "";
    var x1 = Math.min(layout.w - 2, box[0] + 2);
    var y1 = Math.min(layout.h - 2, box[1] + 2);
    var x2 = Math.max(x1 + 8, box[2] - 2);
    var y2 = Math.max(y1 + 8, box[3] - 2);
    var bw = x2 - x1;
    var bh = y2 - y1;
    var wp = (layout.w / bw * 100).toFixed(4);
    var hp = (layout.h / bh * 100).toFixed(4);
    var lp = (-x1 / bw * 100).toFixed(4);
    var tp = (-y1 / bh * 100).toFixed(4);
    return '<span class="drag-crop" style="aspect-ratio:' + bw + "/" + bh + '">'
      + '<img src="' + esc(layout.img) + '" alt="" draggable="false" style="width:' + wp + "%;height:" + hp + "%;left:" + lp + "%;top:" + tp + '%">'
      + "</span>";
  }

  function randomPerm(n, prevPerm) {
    var arr = [];
    for (var i = 0; i < n; i++) arr.push(i);
    if (n < 2) return arr;
    var prevKey = prevPerm ? prevPerm.join(",") : "";
    for (var attempt = 0; attempt < 4; attempt++) {
      var out = arr.slice();
      for (var i2 = n - 1; i2 > 0; i2--) {
        var j = Math.floor(Math.random() * (i2 + 1));
        var t = out[i2]; out[i2] = out[j]; out[j] = t;
      }
      if (!prevKey || out.join(",") !== prevKey) return out;
    }
    return out;
  }
  function dragLeftOrderFor(q, opts) {
    var L = q && q.dragLayout && q.dragLayout.left ? q.dragLayout.left.length : 0;
    var base = [];
    for (var i = 1; i <= L; i++) base.push(i);
    var doShuffle = opts && typeof opts.shuffle === "boolean" ? opts.shuffle : !!App.settings.shuffleOptions;
    if (!doShuffle || L < 2) return base;
    if (opts && Array.isArray(opts.leftOrder) && opts.leftOrder.length === L) return opts.leftOrder;
    var c = App.practice.dragOrderCache;
    if (c.qid === q.id && c.visitId === App.practice.visitId && c.shuffle === doShuffle && c.order && c.order.length === L) {
      return c.order;
    }
    var prev = App.practice.lastDragOrderByQid[q.id] || null;
    var perm0 = randomPerm(L, prev ? prev.map(function (x) { return x - 1; }) : null);
    var order = perm0.map(function (x) { return x + 1; });
    App.practice.dragOrderCache = { qid: q.id, visitId: App.practice.visitId, shuffle: doShuffle, order: order };
    App.practice.lastDragOrderByQid[q.id] = order;
    return order;
  }

  function renderDragBoard(q, opts) {
    opts = opts || {};
    var layout = q.dragLayout;
    var scope = opts.scope || "practice";
    var locked = !!opts.locked;
    var showGrade = !!opts.showGrade;
    var map = opts.map || {};
    var selLeft = opts.selectedLeft || null;
    var selSlot = opts.selectedSlot || null;
    var ansMap = dragAnswerMap(q);

    if (!layout || !layout.left || !layout.right) {
      if (scope === "exam") {
        return '<div class="dragbox">此配对题缺少交互布局，无法在线拖拽。</div>';
      }
      return '<div class="dragbox">配对题：对照上方图片自行配对后点击「看答案」核对，再选择自评结果。</div>'
        + '<div class="selfrow">'
        + '<button data-self="1"' + (locked ? " disabled" : "") + ' class="yes">配对正确</button>'
        + '<button data-self="0"' + (locked ? " disabled" : "") + ">配对错误</button>"
        + "</div>";
    }

    var L = layout.left.length;
    var R = layout.right.length;
    var leftOrder = dragLeftOrderFor(q, opts);
    var dispOfLeft = {};
    for (var di = 0; di < leftOrder.length; di++) dispOfLeft[leftOrder[di]] = di + 1;

    var usedCounts = {};
    var filled = 0;
    for (var r0 = 1; r0 <= R; r0++) {
      var lv = map[r0];
      if (lv) {
        filled++;
        usedCounts[lv] = (usedCounts[lv] || 0) + 1;
      }
    }

    var leftHTML = "";
    for (var pos = 0; pos < L; pos++) {
      var l = leftOrder[pos];
      var disp = pos + 1;
      var cls = "drag-item";
      if (selLeft === l) cls += " sel";
      if (usedCounts[l]) cls += " used";
      if (locked) cls += " locked";
      leftHTML += '<div class="' + cls + '" draggable="' + (!locked ? "true" : "false") + '" data-drag-left="' + l + '" data-drag-scope="' + scope + '">'
        + '<span class="drag-idx">' + disp + "</span>"
        + cropTileHTML(layout, layout.left[l - 1])
        + (usedCounts[l] ? '<span class="drag-count">×' + usedCounts[l] + "</span>" : "")
        + "</div>";
    }

    var rightHTML = "";
    for (var r = 1; r <= R; r++) {
      var placed = map[r] || 0;
      var expected = ansMap[r] || 0;
      var rowCls = "drag-pair-row";
      if (showGrade) rowCls += (placed === expected ? " ok" : " no");

      var slotCls = "drag-slot " + (placed ? "filled" : "empty");
      if (locked) slotCls += " locked";
      if (!locked && (selSlot === r || (!placed && selLeft))) slotCls += " await";

      var slotInner = "";
      if (placed && layout.left[placed - 1]) {
        slotInner = '<span class="drag-idx">' + (dispOfLeft[placed] || placed) + "</span>"
          + cropTileHTML(layout, layout.left[placed - 1])
          + (!locked ? '<button type="button" class="drag-rm" data-drag-clear="' + r + '" data-drag-scope="' + scope + '" title="移除">×</button>' : "");
      } else {
        var ph = locked ? "未配对" : (selLeft ? "点击放入 #" + (dispOfLeft[selLeft] || selLeft) : (selSlot === r ? "请点击左侧选项" : "拖入 / 点击"));
        slotInner = "<span>" + ph + "</span>";
      }

      var fixHTML = "";
      if (showGrade && placed !== expected && expected && layout.left[expected - 1]) {
        fixHTML = '<div class="drag-fix"><span class="drag-fix-lbl">正确应配 <b>#' + (dispOfLeft[expected] || expected) + "</b></span>"
          + cropTileHTML(layout, layout.left[expected - 1]) + "</div>";
      }

      var linkMark = showGrade ? '<span class="drag-link-mark">' + (placed === expected ? "✓" : "✗") + "</span>" : "↔";

      rightHTML += '<div class="drag-pair-wrap">'
        + '<div class="' + rowCls + '">'
        + '<div class="' + slotCls + '" data-drag-slot="' + r + '" data-drag-scope="' + scope + '"'
        + (placed && !locked ? ' draggable="true" data-drag-from-slot="' + r + '"' : "") + ">"
        + slotInner + "</div>"
        + '<span class="drag-link" aria-hidden="true">' + linkMark + "<i>" + r + "</i></span>"
        + '<div class="drag-target' + (locked ? " locked" : "") + '" data-drag-target="' + r + '" data-drag-scope="' + scope + '">'
        + cropTileHTML(layout, layout.right[r - 1]) + "</div>"
        + "</div>"
        + fixHTML
        + "</div>";
    }

    var footHTML = "";
    if (!locked) {
      if (scope === "practice") {
        footHTML = '<div class="drag-foot">'
          + '<span class="hint">拖拽或点击配对 · 左侧选项可重复使用 · 数字键 1–' + L + " 快选</span>"
          + '<button type="button" class="drag-submit" data-act="submitDrag">提交配对（' + filled + "/" + R + "）</button>"
          + "</div>";
      } else {
        footHTML = '<div class="drag-foot">'
          + '<span class="hint">拖拽或点击配对 · 修改后自动保存，交卷时自动判分</span>'
          + '<span class="hint">已配 <b>' + filled + "/" + R + "</b></span>"
          + "</div>";
      }
    }

    return '<div class="drag-board' + (selLeft || selSlot ? " has-sel" : "") + '" id="dragBoard" data-drag-scope="' + scope + '">'
      + '<div class="drag-head">'
      + '<div class="drag-head-l"><span>已配对 <b>' + filled + " / " + R + "</b></span>"
      + (selLeft
        ? '<span class="pill">已选左侧 #' + (dispOfLeft[selLeft] || selLeft) + '，请点右侧槽位 <button type="button" class="drag-unsel" data-drag-unsel="' + scope + '">取消</button></span>'
        : (selSlot ? '<span class="pill">已选槽位 #' + selSlot + '，请点左侧选项 <button type="button" class="drag-unsel" data-drag-unsel="' + scope + '">取消</button></span>' : ""))
      + "</div>"
      + '<div class="drag-head-r">'
      + '<button type="button" data-zoom-img="' + esc(layout.img) + '">查看原图</button>'
      + (!locked && filled > 0 ? '<button type="button" data-drag-reset="' + scope + '">重置配对</button>' : "")
      + "</div></div>"
      + '<div class="drag-grid">'
      + '<div><div class="drag-col-title"><span>可选项（' + L + "）</span><span>拖动 / 点击</span></div>"
      + '<div class="drag-pool-list">' + leftHTML + "</div></div>"
      + '<div><div class="drag-col-title"><span>配对区（' + R + " 组）</span><span>槽位 ↔ 目标</span></div>"
      + '<div class="drag-pairs-list">' + rightHTML + "</div></div>"
      + "</div>"
      + footHTML
      + "</div>";
  }

  function renderDragAnswerBoard(q, minePicked, opts) {
    var layout = q.dragLayout;
    var ansMap = dragAnswerMap(q);
    var leftOrder = (layout && layout.left) ? dragLeftOrderFor(q, opts) : [];
    var dispOfLeft = {};
    for (var di = 0; di < leftOrder.length; di++) dispOfLeft[leftOrder[di]] = di + 1;
    var pairs = parseDragPairs(q.answer).sort(function (a, b) { return a[1] - b[1]; });
    var summary = '<div class="plainans">'
      + (pairs.length
        ? pairs.map(function (p) { return '<span class="blank-ans">' + (dispOfLeft[p[0]] || p[0]) + " → " + p[1] + "</span>"; }).join("")
        : esc(plain(q.answerDisplay || q.answer)))
      + "</div>";
    if (!layout || !layout.left || !layout.right) return summary;
    var R = layout.right.length;
    var hasMine = Array.isArray(minePicked) && parseDragPairs(minePicked).length > 0;
    var mineMap = hasMine ? pickedToDragMap(minePicked) : null;
    var rows = "";
    for (var r = 1; r <= R; r++) {
      var exp = ansMap[r];
      var expDisp = dispOfLeft[exp] || exp;
      var lCard = exp && layout.left[exp - 1]
        ? '<div class="drag-ans-card left"><span class="drag-idx">' + expDisp + "</span>" + cropTileHTML(layout, layout.left[exp - 1]) + "</div>"
        : '<div class="drag-ans-card"><span class="drag-ans-empty">—</span></div>';
      var rCard = '<div class="drag-ans-card"><span class="drag-idx">' + r + "</span>" + cropTileHTML(layout, layout.right[r - 1]) + "</div>";
      var mineLine = "";
      if (mineMap) {
        var got = mineMap[r] || 0;
        var ok = got === exp;
        if (!ok) {
          mineLine = '<div class="drag-ans-row" style="margin-top:2px;opacity:.92">'
            + (got && layout.left[got - 1]
              ? '<div class="drag-ans-card no"><span class="drag-idx">' + (dispOfLeft[got] || got) + "</span>" + cropTileHTML(layout, layout.left[got - 1]) + "</div>"
              : '<div class="drag-ans-card no"><span class="drag-ans-empty">你未配对</span></div>')
            + '<span class="drag-ans-arrow" style="color:var(--bad)">✗</span>'
            + '<div style="font-size:12px;color:var(--bad)">你的配对（应为 #' + expDisp + "）</div>"
            + "</div>";
        }
      }
      rows += '<div class="drag-ans-row">' + lCard + '<span class="drag-ans-arrow">→</span>' + rCard + "</div>" + mineLine;
    }
    return summary + '<div class="drag-ans-list">' + rows + "</div>";
  }

  /* ---------------- storage ---------------- */
  function loadSettings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(KEY.settings) || "{}"); } catch (e) {}
    App.settings = Object.assign({}, DEFAULT_SETTINGS, s);
    if (!App.settings._rsV2) {
      if (App.settings.roundSize === 60) App.settings.roundSize = 0;
      App.settings._rsV2 = 1;
      saveSettings();
    }
  }
  function saveSettings() { try { localStorage.setItem(KEY.settings, JSON.stringify(App.settings)); } catch (e) {} }
  function loadProgress() {
    try { App.data = JSON.parse(localStorage.getItem(KEY.progress) || '{"subjects":{}}'); } catch (e) { App.data = { subjects: {} }; }
    if (!App.data || !App.data.subjects) App.data = { subjects: {} };
  }
  function saveProgress() { try { localStorage.setItem(KEY.progress, JSON.stringify(App.data)); } catch (e) {} }
  function st(sid) {
    var s = App.data.subjects;
    if (!s[sid]) s[sid] = { answers: {}, fav: [], wrong: [], index: 0, exams: [] };
    var o = s[sid];
    if (!o.answers) o.answers = {};
    if (!o.fav) o.fav = [];
    if (!o.wrong) o.wrong = [];
    if (!o.exams) o.exams = [];
    return o;
  }
  function cur() { return st(App.subject.id); }

  /* ---------------- options order ---------------- */
  function permFor(q) {
    var n = q.options.length;
    var idx = [];
    for (var i = 0; i < n; i++) idx.push(i);
    if (!App.settings.shuffleOptions || n < 2) return idx;
    if (q.type === "JUDGE") return idx; /* 判断题保持 正确/错误 顺序 */
    var c = App.practice.permCache;
    if (c.qid === q.id && c.visitId === App.practice.visitId && c.shuffle === true && c.perm && c.perm.length === n) {
      return c.perm;
    }
    var prev = App.practice.lastPermByQid[q.id] || null;
    var out = randomPerm(n, prev);
    App.practice.permCache = { qid: q.id, visitId: App.practice.visitId, shuffle: true, perm: out };
    App.practice.lastPermByQid[q.id] = out;
    return out;
  }

  /* ---------------- judge ---------------- */
  function isCorrect(q, picked) {
    if (q.type === "FILL_BLANK") {
      var parts = fillParts(q);
      if (!parts.length) return false;
      var vals = extractFillValues(picked, parts.length);
      for (var i = 0; i < parts.length; i++) {
        if (!matchOneBlank(vals[i], parts[i])) return false;
      }
      return true;
    }
    if (q.type === "DRAG") {
      if (picked && picked.length === 1 && (picked[0] === "ok" || picked[0] === "no")) {
        return picked[0] === "ok";
      }
      var expected = dragAnswerMap(q);
      var expKeys = Object.keys(expected);
      if (!expKeys.length) return false;
      var got = pickedToDragMap(picked);
      if (Object.keys(got).length !== expKeys.length) return false;
      return expKeys.every(function (r) { return got[r] === expected[r]; });
    }
    if (q.type === "CASE") {
      return !!(picked && picked[0] === "ok");
    }
    var target = answerLetters(q.answer).sort().join("");
    var got2 = (picked || []).slice().sort().join("");
    return target === got2 && target.length > 0;
  }
  function answerText(q) {
    if (q.type === "FILL_BLANK") {
      var parts = fillParts(q);
      if (parts.length > 1) {
        return parts.map(function (p, i) { return '<span class="blank-ans"><em>空' + (i + 1) + "</em>" + esc(p) + "</span>"; }).join("");
      }
      return esc(parts[0] || q.answer || "");
    }
    if (q.type === "DRAG") return esc(dragPairsDisplay(q.answer) || plain(q.answerDisplay || q.answer));
    if (q.type === "CASE") {
      return String(q.answer || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean).map(function (line) {
        return '<p class="case-ans-line">' + esc(line) + "</p>";
      }).join("");
    }
    return "";
  }

  /* ---------------- timer / state helpers ---------------- */
  function clearAutoTimer() {
    if (App.practice.timer) {
      clearTimeout(App.practice.timer);
      App.practice.timer = null;
    }
    App.practice.autoPending = false;
  }
  function clearDragSelection() {
    App.practice.dragSelLeft = null;
    App.practice.dragSelSlot = null;
  }
  function shortSubName(s) {
    return String((s && s.name) || "").replace(/^HCIP[- ]Datacom\s*/i, "").trim() || "HCIP";
  }
  function visibleSubjects() {
    return ((App.bank && App.bank.subjects) || []).filter(function (s) {
      return !s.extra || App.settings.showExtraBanks;
    });
  }
  function subjectBtnsHTML() {
    return visibleSubjects().map(function (s) {
      return '<button type="button" data-sid="' + esc(s.id) + '" class="' + (App.subject && s.id === App.subject.id ? "on" : "") + '">'
        + esc(shortSubName(s)) + " · " + s.questions.length + "题</button>";
    }).join("");
  }
  function persistSeqIndex() {
    if (!App.subject) return;
    if (App.practice.mode === "SEQUENCE" && App.practice.type === "ALL" && App.practice.topic === "ALL" && !App.practice.kw && App.practice.list.length) {
      var c0 = cur();
      c0.index = App.practice.idx;
      saveProgress();
    }
  }
  function isUnlocked(q) {
    if (!q) return false;
    if (App.practice.judged) return false;
    if (App.practice.redoing[q.id]) return true;
    var st0 = cur().answers[q.id];
    if (App.practice.mode === "WRONG") return !(st0 && st0.correct);
    return !st0;
  }

  /* ---------------- toast / modal / lightbox ---------------- */
  var toastTimer = null;
  function toast(msg, ms) {
    var t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, ms || 2200);
  }
  function modal(html) {
    var w = $("#modal");
    w.innerHTML = '<div class="modal">' + html + "</div>";
    w.classList.add("show");
    return w;
  }
  function closeModal() { var w = $("#modal"); w.classList.remove("show"); w.innerHTML = ""; }

  /* ---------------- subject ---------------- */
  function setSubject(s, keepMode) {
    clearAutoTimer();
    clearDragSelection();
    persistSeqIndex();
    App.subject = s;
    App.settings.subjectId = s.id;
    saveSettings();
    App.practice.recite = !!s.defaultRecite;
    if (!keepMode) {
      App.practice.mode = "SEQUENCE";
      App.practice.type = "ALL";
      App.practice.topic = "ALL";
      App.practice.cheatOpen = false;
      App.practice.kw = "";
      var se = $("#search");
      if (se) se.value = "";
    }
    App.practice.redoing = {};
    buildList(true);
    App.practice.picked = [];
    App.practice.judged = false;
    if (App.view === "examRun") {
      toast("原考试进度已保存，可随时回「模拟考试」继续");
      App.view = "practice";
    } else if (App.view === "examResult") {
      App.view = "examConfig";
    }
    App.render();
  }

  /* ---------------- list ---------------- */
  function buildList(reset) {
    clearAutoTimer();
    clearDragSelection();
    var qs = App.subject.questions;
    var s = cur();
    var list = qs.filter(function (q) { return App.practice.type === "ALL" || q.type === App.practice.type; });
    if (App.practice.topic && App.practice.topic !== "ALL") {
      list = list.filter(function (q) { return q.topicId === App.practice.topic; });
    }
    if (App.practice.kw) {
      var kw = App.practice.kw.toLowerCase();
      list = list.filter(function (q) {
        var extra = (q.type === "CASE" || q.type === "FILL_BLANK") ? (" " + plain(q.answer)) : "";
        var coachTxt = q.coach ? (" " + (q.coach.tag || "") + " " + (q.coach.diag || "") + " " + (q.coach.tip || "")) : "";
        var hay = (q.topicName || "") + " " + plain(q.caseStem) + " " + plain(q.stem) + " " + q.options.map(function (o) { return plain(o.value); }).join(" ") + extra + coachTxt + " " + plain(q.explanation);
        return hay.toLowerCase().indexOf(kw) >= 0;
      });
    }
    if (App.practice.mode === "UNANSWERED") list = list.filter(function (q) { return !s.answers[q.id]; });
    if (App.practice.mode === "WRONG") list = list.filter(function (q) { return s.wrong.indexOf(q.id) >= 0; });
    if (App.practice.mode === "FAV") list = list.filter(function (q) { return s.fav.indexOf(q.id) >= 0; });
    if (App.practice.mode === "RANDOM") {
      list = shuffle(list, App.practice.randomSeed || Date.now());
      if (App.settings.roundSize > 0) list = list.slice(0, App.settings.roundSize);
    } else if (App.practice.mode === "WEAK") {
      list = list.slice().sort(function (a, b) {
        var ra = s.answers[a.id], rb = s.answers[b.id];
        var sa = ra ? (ra.correct ? 2 : 1) : 0; /* 未答=0 最优先, 答错=1, 答对=2 */
        var sb = rb ? (rb.correct ? 2 : 1) : 0;
        if (sa !== sb) return sa - sb;
        return (s.wrong.indexOf(b.id) - s.wrong.indexOf(a.id));
      });
      if (App.settings.roundSize > 0) list = list.slice(0, App.settings.roundSize);
    }
    App.practice.list = list;
    if (reset) {
      App.practice.idx = 0;
      if (App.practice.mode === "SEQUENCE" && !App.practice.kw && App.practice.type === "ALL" && App.practice.topic === "ALL") {
        var saved = s.index || 0;
        if (saved > 0 && saved < list.length) App.practice.idx = saved;
      }
    }
    if (App.practice.idx >= list.length) App.practice.idx = Math.max(0, list.length - 1);
    App.practice.picked = [];
    App.practice.judged = false;
    App.practice.visitId++;
    App.practice.enteredAt = Date.now();
  }

  /* ---------------- markdown export ---------------- */
  function mdOf(html) {
    var s = String(html || "");
    s = s.replace(/<img[^>]*src="([^"]+)"[^>]*>/gi, function (m, u) {
      var src = (window.__BLOB_TO_CDN__ && window.__BLOB_TO_CDN__[u]) || (u.indexOf("img/") === 0 && location.protocol !== "file:" ? location.origin + "/" + u : u);
      return "\n![](" + src + ")\n";
    });
    s = s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n").replace(/<[^>]+>/g, "");
    s = s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function exportMarkdown() {
    var list = App.practice.list;
    var head = "# " + App.subject.name + " · " + list.length + " 题\n\n生成时间：" + new Date().toLocaleString() + "\n\n";
    var body = list.map(function (q, i) {
      var out = "## " + (i + 1) + ". #" + (q.num || "") + " [" + (TYPES[q.type] || q.type) + "]" + (q.topicName ? " [" + q.topicName + "]" : "") + "\n\n";
      if (q.caseStem) out += "> " + mdOf(q.caseStem).split("\n").join("\n> ") + "\n\n";
      out += mdOf(q.stem) + "\n\n";
      if (q.type === "DRAG") {
        out += "**答案：** " + (dragPairsDisplay(q.answer) || plain(q.answerDisplay || q.answer)) + "\n\n";
      } else if (q.type === "FILL_BLANK") {
        var parts = fillParts(q);
        out += "**答案：** " + (parts.length > 1 ? parts.map(function (p, k) { return "空" + (k + 1) + ": " + p; }).join(" ｜ ") : (parts[0] || q.answer || "")) + "\n\n";
      } else if (q.type === "CASE") {
        out += "**参考回答要点：**\n\n" + String(q.answer || "").trim() + "\n\n";
      } else {
        q.options.forEach(function (o) { out += "- **" + o.label + ".** " + mdOf(o.value).split("\n").join(" ") + "\n"; });
        out += "\n**答案：** " + answerLetters(q.answer).join("") + "\n\n";
      }
      if (q.coach) {
        out += "**教练复盘（" + q.coach.tag + "）：** " + q.coach.diag + "\n\n";
        if (q.coach.tip) out += "**秒杀口诀：** " + q.coach.tip + "\n\n";
      }
      if (q.explanation) out += "**解析：** " + mdOf(q.explanation).split("\n").join("\n\n") + "\n\n";
      return out + "---\n";
    }).join("\n");
    download("hcip-" + App.subject.name.replace(/[^\w\u4e00-\u9fa5]+/g, "-") + "-" + list.length + "题-" + todayTag() + ".md", head + body, "text/markdown;charset=utf-8");
    toast("已导出 " + list.length + " 题 Markdown");
  }

  /* ---------------- side rail ---------------- */
  function railHTML() {
    var s = cur();
    var answers = Object.keys(s.answers).map(function (k) { return s.answers[k]; });
    var right = answers.filter(function (a) { return a.correct; }).length;
    var wrong = answers.length - right;
    var total = App.subject.questions.length;
    var rate = answers.length ? Math.round((right / answers.length) * 100) : 0;

    var typeRows = "";
    Object.keys(TYPES).forEach(function (t) {
      var qs = App.subject.questions.filter(function (q) { return q.type === t; });
      if (!qs.length) return;
      var done = 0, ok = 0;
      qs.forEach(function (q) { var r = s.answers[q.id]; if (r) { done++; if (r.correct) ok++; } });
      typeRows += "<tr><td>" + TYPES[t] + "</td><td>" + done + "/" + qs.length + "</td><td>" + (done ? Math.round((ok / done) * 100) + "%" : "—") + "</td></tr>";
    });

    var modes = MODES.map(function (m) {
      return '<button data-mode="' + m.id + '" class="' + (App.practice.mode === m.id ? "on" : "") + '">' + m.label + "</button>";
    }).join("");

    var chips = '<button data-type="ALL" class="' + (App.practice.type === "ALL" ? "on" : "") + '">全部</button>';
    var seen = {};
    App.subject.questions.forEach(function (q) {
      if (seen[q.type]) return;
      seen[q.type] = 1;
      chips += '<button data-type="' + q.type + '" class="' + (App.practice.type === q.type ? "on" : "") + '">' + (TYPES[q.type] || q.type) + "</button>";
    });

    var reshuffleBtn = App.practice.mode === "RANDOM"
      ? '<button class="reshuffle" data-act="reshuffle">换一批</button>'
      : "";

    var topicPanel = "";
    if (App.subject.topics && App.subject.topics.length) {
      var tBtns = '<button data-topic="ALL" class="' + (App.practice.topic === "ALL" ? "on" : "") + '">全部 · ' + total + "</button>";
      App.subject.topics.forEach(function (tp) {
        var cnt = App.subject.questions.filter(function (q) { return q.topicId === tp.id; }).length;
        tBtns += '<button data-topic="' + esc(tp.id) + '" class="' + (App.practice.topic === tp.id ? "on" : "") + '">'
          + esc(tp.short || tp.title) + " · " + cnt + "</button>";
      });
      topicPanel = '<section class="panel"><h3>专项专题'
        + '<button type="button" class="reshuffle" data-act="toggleCheat">' + (App.practice.cheatOpen ? "收起速记" : "速记卡") + "</button>"
        + '</h3><div class="btnrow">' + tBtns + "</div></section>";
    }

    return '' +
      '<div class="drawer-mask" data-act="closeDrawer"></div>' +
      '<aside class="rail">' +
        '<div class="drawer-bar"><b>筛选与题号</b><button type="button" data-act="closeDrawer">查看 ' + App.practice.list.length + ' 题 ✕</button></div>' +
        '<section class="panel"><h3>题库分类</h3><div class="btnrow">' + subjectBtnsHTML() + "</div></section>" +
        topicPanel +
        '<section class="panel"><h3>练习模式' + reshuffleBtn + '</h3><div class="btnrow">' + modes + "</div></section>" +
        '<section class="panel"><h3>题型</h3><div class="btnrow">' + chips + "</div></section>" +
        '<section class="panel"><h3>进度 <span>' + esc(App.subject.name.replace(/^HCIP[- ]Datacom\s*/i, "")) + "</span></h3>" +
          '<div class="bigstat"><b>' + answers.length + '</b><em>/ ' + total + " 已答</em></div>" +
          '<div class="pbar"><i style="width:' + (total ? (answers.length / total) * 100 : 0) + '%"></i></div>' +
          '<div class="minirow"><span>正确 <b>' + right + "</b></span><span>错误 <b>" + wrong + '</b></span><span>正确率 <b>' + rate + "%</b></span></div>" +
          '<div class="minirow"><span>收藏 <b>' + s.fav.length + "</b></span><span>错题本 <b>" + s.wrong.length + "</b></span></div>" +
          '<div class="minirow"><span>本次用时 <b id="sessionTime">' + fmtSec((Date.now() - App.sessionStart) / 1000) + "</b></span><span>总题 <b>" + App.subject.questions.length + "</b></span></div>" +
          (typeRows ? '<table class="bytype" style="margin-top:9px"><tr><th>题型</th><th>已答</th><th style="text-align:right">正确</th></tr>' + typeRows + "</table>" : "") +
        "</section>" +
        '<section class="panel" style="flex:1"><h3>题号 <span>' + App.practice.list.length + ' 题</span></h3><div class="numbers" id="numbers"></div>' +
          '<button class="mdbtn" data-act="exportMd">导出这 ' + App.practice.list.length + " 题为 Markdown</button></section>" +
      "</aside>";
  }

  function renderNumbers() {
    var box = $("#numbers");
    if (!box) return;
    var s = cur();
    var html = "";
    App.practice.list.forEach(function (q, i) {
      var r = s.answers[q.id];
      var cls = r ? (r.correct ? "ok" : "no") : "";
      if (i === App.practice.idx) cls += " cur";
      html += '<button class="' + cls + '" data-jump="' + i + '">' + (q.num || i + 1) + "</button>";
    });
    box.innerHTML = html || '<div style="color:var(--muted);font-size:12px">没有题目</div>';
    var c = box.querySelector(".cur");
    if (c && box.scrollHeight > box.clientHeight) {
      var top = c.offsetTop - box.offsetTop;
      if (top < box.scrollTop) box.scrollTop = Math.max(0, top - 4);
      else if (top + c.offsetHeight > box.scrollTop + box.clientHeight) {
        box.scrollTop = top + c.offsetHeight - box.clientHeight + 4;
      }
    }
  }

  /* ---------------- question card ---------------- */
  function coachHTML(q) {
    if (!q || !q.coach) return "";
    var firstStr = "";
    if (q.firstStatus === "UNANSWERED") firstStr = "首刷未作答";
    else if (Array.isArray(q.firstPicked) && q.firstPicked.length) {
      firstStr = q.type === "DRAG" ? dragPairsDisplay(q.firstPicked) : q.firstPicked.join(" / ");
    }
    var statusLabel = q.firstStatus === "FIXED_LATER" ? "曾错后改对" : (q.firstStatus === "UNANSWERED" ? "首刷遗漏" : "首刷选了");
    return '<div class="coach-box">'
      + '<div class="coach-head">'
      + '<span class="pill">教练复盘</span>'
      + (q.coach.tag ? '<span class="pill warn">' + esc(q.coach.tag) + "</span>" : "")
      + (firstStr ? '<span class="coach-first">' + statusLabel + "：<b>" + esc(firstStr) + "</b></span>" : "")
      + "</div>"
      + '<p class="coach-diag">' + esc(q.coach.diag) + "</p>"
      + (q.coach.tip ? '<div class="coach-tip"><b>秒杀口诀：</b>' + esc(q.coach.tip) + "</div>" : "")
      + "</div>";
  }

  function cheatBannerHTML(q) {
    var topics = App.subject && App.subject.topics;
    if (!topics || !topics.length) return "";
    var targetId = (App.practice.topic && App.practice.topic !== "ALL") ? App.practice.topic : (q && q.topicId);
    var tp = topics.filter(function (x) { return x.id === targetId; })[0] || topics[0];
    if (!tp || !tp.cheatHtml) return "";
    return '<div class="cheat-wrap' + (App.practice.cheatOpen ? " open" : "") + '">'
      + '<button type="button" class="cheat-toggle" data-act="toggleCheat">'
      + '<span class="cheat-title"><b>考前速记卡</b> · ' + esc(tp.title) + "</span>"
      + '<span class="cheat-meta">'
      + (tp.badge ? '<span class="pill gray">' + esc(tp.badge) + "</span>" : "")
      + '<span class="cheat-arrow">' + (App.practice.cheatOpen ? "收起 ▲" : "展开 ▼") + "</span>"
      + "</span></button>"
      + (App.practice.cheatOpen ? '<div class="cheat-body">' + tp.cheatHtml + "</div>" : "")
      + "</div>";
  }
  function cardHTML(q) {
    var s = cur();
    var st0 = s.answers[q.id];
    var unlocked = isUnlocked(q);
    var judged = !unlocked;
    var picked = unlocked ? App.practice.picked : (App.practice.picked.length ? App.practice.picked : (st0 && st0.picked ? st0.picked : []));
    var perm = permFor(q);
    var correctLetters = answerLetters(q.answer);
    var opts = "";

    if (q.type === "DRAG") {
      opts = renderDragBoard(q, {
        map: pickedToDragMap(picked),
        locked: judged,
        showGrade: judged,
        selectedLeft: unlocked ? App.practice.dragSelLeft : null,
        selectedSlot: unlocked ? App.practice.dragSelSlot : null,
        scope: "practice"
      });
    } else if (q.type === "FILL_BLANK") {
      var parts = fillParts(q);
      var vals = extractFillValues(picked, parts.length);
      if (parts.length > 1) {
        var slotsHTML = parts.map(function (target, i) {
          var v = vals[i] || "";
          var sc = "fillslot";
          if (judged) sc += (matchOneBlank(v, target) ? " ok" : " no");
          return '<div class="' + sc + '"><label for="fillBlank_' + i + '">空 ' + (i + 1) + "</label>"
            + '<input id="fillBlank_' + i + '" class="fill-blank-inp" data-blank-idx="' + i + '" enterkeyhint="' + (i < parts.length - 1 ? "next" : "done") + '" placeholder="填入第 ' + (i + 1) + ' 空"'
            + (judged ? " disabled" : "") + ' value="' + esc(v) + '"></div>';
        }).join("");
        opts = '<div class="fillmulti"><div class="fillmulti-grid">' + slotsHTML + "</div>"
          + '<div class="fillmulti-foot"><button data-act="submitFill"' + (judged ? " disabled" : "") + ">" + (judged ? "已作答" : "提交全部 " + parts.length + " 空") + "</button>"
          + (!judged ? '<span class="hint" style="font-size:12px;color:var(--muted)">按 Tab / Enter 切到下一空，最后一空回车提交</span>' : "")
          + "</div></div>";
      } else {
        var inpCls = judged ? (matchOneBlank(vals[0], parts[0]) ? "ok" : "no") : "";
        opts = '<div class="fillrow"><input id="fillInput" class="' + inpCls + '" enterkeyhint="done" placeholder="填入答案后回车"'
          + (judged ? " disabled" : "") + ' value="' + esc(vals[0] || "") + '">'
          + '<button data-act="submitFill"' + (judged ? " disabled" : "") + ">" + (judged ? "已作答" : "提交") + "</button></div>";
      }
    } else if (q.type === "CASE") {
      opts = '<div class="case-tip">案例题：先口述或默想回答要点，可点「看答案」或开启「背题」对照参考要点，再标记掌握情况。</div>'
        + '<div class="selfrow">'
        + '<button data-self="1"' + (judged ? " disabled" : "") + ' class="yes">已掌握</button>'
        + '<button data-self="0"' + (judged ? " disabled" : "") + ">需再背</button>"
        + "</div>";
    } else {
      perm.forEach(function (oi, pos) {
        var o = q.options[oi];
        var label = LETTERS[pos];
        var sel = picked.indexOf(o.label) >= 0;
        var cls = "opt";
        if (sel) cls += " sel";
        if (judged) {
          cls += " locked";
          if (correctLetters.indexOf(o.label) >= 0) cls += " ok";
          else if (sel) cls += " no";
        }
        var imgMatch = o.value.match(/<img[^>]+src="([^"]+)"/i);
        var zoomBtn = imgMatch ? '<span class="zoom-chip" data-zoom-img="' + esc(imgMatch[1]) + '" title="放大图片">🔍</span>' : "";
        opts += '<button class="' + cls + '" data-pick="' + esc(o.label) + '" data-disp="' + label + '">'
          + '<span class="k">' + label + '</span><span class="v">' + o.value + "</span>" + zoomBtn + "</button>";
      });
      if (q.type === "MULTIPLE" && !judged) {
        var allPicked = q.options.length > 0 && picked.length >= q.options.length;
        opts += '<div class="multi-actions">'
          + '<button type="button" class="multi-all-btn" id="multiAllBtn" data-act="toggleAllMulti">' + (allPicked ? "清空选择" : "全选") + "</button>"
          + '<button type="button" class="multi-submit-btn" id="multiSubmitBtn" data-act="submitMulti">提交答案' + (picked.length ? "（已选 " + picked.length + " 项）" : "") + "</button>"
          + "</div>";
      }
    }

    var verdict = "";
    if (judged && st0) {
      var okTag = q.type === "CASE" ? "已掌握" : "回答正确";
      var noTag = q.type === "CASE" ? "需再背" : "回答错误";
      verdict = '<div class="verdict show ' + (st0.correct ? "ok" : "no") + '">'
        + '<span class="tag">' + (st0.correct ? okTag : noTag) + "</span>"
        + '<span class="hint">' + (st0.correct ? "Enter 下一题" : "已进错题本，可点「重做」或切「错题」模式复习") + "</span>"
        + (App.practice.autoPending ? '<span class="cancel" data-act="cancelAuto">取消自动跳转</span>' : "")
        + "</div>";
    }

    /* Map displayed option letter when shuffled */
    var dispMap = {};
    perm.forEach(function (oi, pos) {
      if (q.options[oi]) dispMap[q.options[oi].label] = LETTERS[pos];
    });

    var ansContent = "";
    if (q.type === "DRAG") {
      ansContent = renderDragAnswerBoard(q, null);
    } else if (q.type === "FILL_BLANK") {
      ansContent = '<div class="plainans">' + answerText(q) + "</div>";
    } else if (q.type === "CASE") {
      ansContent = '<div class="case-ans">' + answerText(q) + "</div>";
    } else {
      ansContent = answerLetters(q.answer).map(function (L) {
        var o = q.options.filter(function (x) { return x.label === L; })[0];
        var dispL = dispMap[L] || L;
        var origTag = dispL !== L ? '<span class="orig-tag">原 ' + L + "</span>" : "";
        return '<div class="ansline"><b>' + dispL + "</b><span>" + origTag + (o ? o.value : "") + "</span></div>";
      }).join("");
    }

    var ansHeading = q.type === "CASE" ? "参考回答要点" : "正确答案";
    var coachBlock = coachHTML(q);
    var explBlock = (q.type === "CASE" && !q.explanation)
      ? ""
      : '<h4 style="margin-top:12px">' + (coachBlock ? "原题解析" : "解析") + '</h4><div class="expl">' + (q.explanation || "本题暂无解析。") + "</div>";
    var answerBlock = '<div class="answer' + (App.practice.recite || judged ? " show" : "") + '">'
      + "<h4>" + ansHeading + "</h4>"
      + ansContent
      + coachBlock
      + explBlock
      + "</div>";

    var fs = App.settings.fontSize || 0;
    var prevWrongPill = unlocked && st0 && !st0.correct ? '<span class="pill warn">上次答错 · 重练</span>' : "";
    var revPill = (q.reverseStem && App.settings.showReverseWarn) ? '<span class="pill bad">⚠ 注意反向审题</span>' : "";

    return '<div class="card" style="--fs:' + fs + 'px">'
      + '<div class="card-head"><div class="meta">'
      + '<span class="pill">' + (TYPES[q.type] || q.type) + "</span>"
      + '<span class="num">#' + (q.num || "") + "</span>"
      + "<span>第 " + (App.practice.idx + 1) + " / " + App.practice.list.length + " 题</span>"
      + (q.topicName ? '<span class="pill gray">' + esc(q.topicName) + "</span>" : "")
      + (q.firstStatus === "UNANSWERED" ? '<span class="pill warn">首刷未答</span>' : "")
      + revPill
      + prevWrongPill
      + (s.fav.indexOf(q.id) >= 0 ? '<span class="pill gray">已收藏</span>' : "")
      + "</div><div class=\"toolrow\">"
      + (judged ? '<button data-act="redo">↻ 重做</button>' : "")
      + '<button data-act="recite" class="' + (App.practice.recite ? "on" : "") + '">背题</button>'
      + '<button data-act="fav">' + (s.fav.indexOf(q.id) >= 0 ? "★ 已收藏" : "☆ 收藏") + "</button>"
      + '<button data-act="reveal">看答案</button>'
      + "</div></div>"
      + '<div class="stem">' + (q.caseStem ? '<div class="casebox">' + q.caseStem + "</div>" : "") + stemForDisplay(q) + "</div>"
      + '<div class="options">' + opts + "</div>"
      + verdict
      + answerBlock
      + "</div>";
  }

  function practiceHTML() {
    var q = App.practice.list[App.practice.idx];
    if (!q) {
      return railHTML()
        + '<div><div class="mob-bar"><div class="mob-bar-tags"><span class="pill gray">当前筛选 0 题</span></div>'
        + '<button type="button" class="mob-bar-btn" data-act="openDrawer">☰ 切换模式 / 题型</button></div>'
        + '<div class="card"><div class="empty">当前筛选下没有题目，换个模式 / 题型试试。</div></div></div>';
    }
    var hasInCardSubmit = isUnlocked(q) && (q.type === "MULTIPLE" || q.type === "DRAG" || q.type === "FILL_BLANK");
    var modeObj = MODES.filter(function (m) { return m.id === App.practice.mode; })[0];
    var mobBar = '<div class="mob-bar"><div class="mob-bar-tags">'
      + '<span class="pill gray">' + esc(shortSubName(App.subject)) + "</span>"
      + (App.practice.topic && App.practice.topic !== "ALL" && App.subject.topics
        ? (function () {
            var tp0 = App.subject.topics.filter(function (x) { return x.id === App.practice.topic; })[0];
            return tp0 ? '<span class="pill">' + esc(tp0.short || tp0.title) + "</span>" : "";
          })()
        : "")
      + '<span class="pill">' + (modeObj ? modeObj.label : App.practice.mode) + "</span>"
      + '<span class="pill gray">' + (App.practice.type === "ALL" ? "全部题型" : (TYPES[App.practice.type] || App.practice.type)) + "</span>"
      + (App.practice.kw ? '<span class="pill warn">搜: ' + esc(App.practice.kw) + "</span>" : "")
      + '</div><button type="button" class="mob-bar-btn" data-act="openDrawer">☰ 筛题 / 进度</button></div>';
    return railHTML()
      + "<div>"
      + mobBar
      + cheatBannerHTML(q)
      + cardHTML(q)
      + '<div class="actionbar">'
      + '<button data-act="prev">← 上一题</button>'
      + '<button type="button" class="mob-drawer-btn" data-act="openDrawer">☰ 题号 ' + (App.practice.idx + 1) + "/" + App.practice.list.length + "</button>"
      + '<span class="pos">' + (App.practice.idx + 1) + " / " + App.practice.list.length + "</span>"
      + '<span class="spacer"></span>'
      + '<button data-act="reveal">看答案</button>'
      + '<button data-act="fav">' + (cur().fav.indexOf(q.id) >= 0 ? "★" : "☆") + " 收藏</button>"
      + '<button class="' + (hasInCardSubmit ? "" : "primary") + '" data-act="next">下一题 →</button>'
      + "</div>"
      + '<div class="keyhint">'
      + (q.type === "FILL_BLANK"
        ? "<kbd>Tab</kbd> 聚焦 / 下一空 · <kbd>Enter</kbd> 下一空 / 提交 · <kbd>←</kbd><kbd>→</kbd> 翻页"
        : (q.type === "CASE"
          ? "<kbd>Enter</kbd> 看参考要点 / 下一题 · <kbd>←</kbd><kbd>→</kbd> 翻页"
          : "<kbd>A</kbd>–<kbd>F</kbd> 选项 · <kbd>Enter</kbd> 提交 / 下一题 · <kbd>←</kbd><kbd>→</kbd> 翻页"))
      + "</div>"
      + "</div>";
  }

  /* ---------------- actions ---------------- */
  function syncMultiBar(q) {
    if (!q || q.type !== "MULTIPLE") return;
    var allBtn = $("#multiAllBtn");
    var subBtn = $("#multiSubmitBtn");
    var cnt = App.practice.picked.length;
    if (allBtn) allBtn.textContent = (q.options.length > 0 && cnt >= q.options.length) ? "清空选择" : "全选";
    if (subBtn) subBtn.textContent = "提交答案" + (cnt ? "（已选 " + cnt + " 项）" : "");
  }
  function canMultiAutoSubmit(q) {
    if (!App.settings.multiAutoSubmit) return false;
    var limit = Number(App.settings.multiAutoSubmitSec);
    if (isNaN(limit)) limit = DEFAULT_SETTINGS.multiAutoSubmitSec;
    if (limit > 0) {
      var elapsed = (Date.now() - (App.practice.enteredAt || 0)) / 1000;
      if (elapsed > limit) return false;
    }
    return isCorrect(q, App.practice.picked);
  }
  function toggleAllMulti() {
    var q = App.practice.list[App.practice.idx];
    if (!q || q.type !== "MULTIPLE" || !isUnlocked(q)) return;
    var allSelected = q.options.length > 0 && App.practice.picked.length >= q.options.length;
    App.practice.picked = allSelected ? [] : q.options.map(function (o) { return o.label; });
    $all(".opt").forEach(function (b) {
      var lbl = b.getAttribute("data-pick");
      b.classList.toggle("sel", App.practice.picked.indexOf(lbl) >= 0);
    });
    syncMultiBar(q);
    if (canMultiAutoSubmit(q)) {
      commit();
    }
  }
  function pick(label) {
    var q = App.practice.list[App.practice.idx];
    if (!q || !isUnlocked(q)) return;
    if (q.type === "MULTIPLE") {
      var i = App.practice.picked.indexOf(label);
      if (i >= 0) App.practice.picked.splice(i, 1); else App.practice.picked.push(label);
      $all(".opt").forEach(function (b) {
        if (b.getAttribute("data-pick") === label) b.classList.toggle("sel", App.practice.picked.indexOf(label) >= 0);
      });
      syncMultiBar(q);
      if (canMultiAutoSubmit(q)) {
        commit();
      }
      return;
    }
    App.practice.picked = [label];
    commit();
  }
  function commit() {
    var q = App.practice.list[App.practice.idx];
    if (!q) return;
    clearAutoTimer();
    clearDragSelection();
    var s = cur();
    var ok = isCorrect(q, App.practice.picked);
    s.answers[q.id] = { picked: App.practice.picked.slice(), correct: ok, ts: Date.now() };
    if (ok) s.wrong = s.wrong.filter(function (x) { return x !== q.id; });
    else if (s.wrong.indexOf(q.id) < 0) s.wrong.push(q.id);
    delete App.practice.redoing[q.id];
    App.practice.judged = true;
    saveProgress();
    if (ok && App.settings.autoNext) scheduleAuto();
    App.render();
    if (!ok) toast(q.type === "CASE" ? "已标记为需再背，加入错题本" : "答错了，已加入错题本");
  }
  function scheduleAuto() {
    var delay = Math.max(0.2, Number(App.settings.autoNextDelay) || 1.2) * 1000;
    clearAutoTimer();
    App.practice.autoPending = true;
    App.practice.timer = setTimeout(function () {
      App.practice.timer = null;
      App.practice.autoPending = false;
      go(1, true);
    }, delay);
  }
  function cancelAuto() {
    clearAutoTimer();
    toast("已取消自动跳转");
    App.render();
  }
  function redoCurrent() {
    var q = App.practice.list[App.practice.idx];
    if (!q) return;
    clearAutoTimer();
    clearDragSelection();
    App.practice.redoing[q.id] = true;
    App.practice.picked = [];
    App.practice.judged = false;
    App.practice.visitId++;
    App.practice.enteredAt = Date.now();
    App.render();
  }
  function submitFill() {
    var q = App.practice.list[App.practice.idx];
    if (!q || !isUnlocked(q)) return;
    var parts = fillParts(q);
    if (parts.length > 1) {
      var inputs = $all(".fill-blank-inp");
      var vals = [];
      for (var i = 0; i < inputs.length; i++) {
        var v = (inputs[i].value || "").trim();
        if (!v) {
          inputs[i].focus();
          toast("请先填写第 " + (i + 1) + " 空");
          return;
        }
        vals.push(v);
      }
      App.practice.picked = vals;
      commit();
      return;
    }
    var input = $("#fillInput");
    if (!input) return;
    var v0 = (input.value || "").trim();
    if (!v0) { input.focus(); return; }
    App.practice.picked = [v0];
    commit();
  }
  function submitDrag() {
    var q = App.practice.list[App.practice.idx];
    if (!q || !isUnlocked(q) || !q.dragLayout) return;
    var R = q.dragLayout.right.length;
    var map = pickedToDragMap(App.practice.picked);
    var missing = [];
    for (var r = 1; r <= R; r++) if (!map[r]) missing.push(r);
    if (missing.length) {
      toast("还有 " + missing.length + " 个槽位未配对");
      missing.forEach(function (r2) {
        var slotEl = $('[data-drag-slot="' + r2 + '"]');
        if (slotEl) {
          slotEl.classList.remove("shake");
          void slotEl.offsetWidth;
          slotEl.classList.add("shake");
        }
      });
      return;
    }
    App.practice.picked = dragMapToPicked(map);
    commit();
  }
  function selfJudge(ok) {
    var q = App.practice.list[App.practice.idx];
    if (!q || !isUnlocked(q)) return;
    App.practice.picked = [ok ? "ok" : "no"];
    commit();
  }
  function go(delta, silent) {
    clearAutoTimer();
    clearDragSelection();
    var next = App.practice.idx + delta;
    if (next < 0 || next >= App.practice.list.length) {
      if (delta > 0 && !silent) toast("已经是最后一题");
      return;
    }
    App.practice.idx = next;
    App.practice.picked = [];
    App.practice.judged = false;
    App.practice.visitId++;
    App.practice.enteredAt = Date.now();
    persistSeqIndex();
    App.render();
    window.scrollTo({ top: 0, behavior: silent ? "auto" : "smooth" });
  }
  function toggleFav() {
    var q = App.practice.list[App.practice.idx];
    if (!q) return;
    var s = cur();
    var i = s.fav.indexOf(q.id);
    if (i >= 0) s.fav.splice(i, 1); else s.fav.push(q.id);
    saveProgress();
    App.render();
  }
  function jump(i) {
    clearAutoTimer();
    clearDragSelection();
    var target = Math.max(0, Math.min(i, App.practice.list.length - 1));
    if (target !== App.practice.idx) {
      App.practice.visitId++;
      App.practice.enteredAt = Date.now();
    }
    App.practice.idx = target;
    App.practice.picked = [];
    App.practice.judged = false;
    persistSeqIndex();
    App.render();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ---------------- DRAG interaction handlers (shared by practice & exam) ---------------- */
  var dragPayload = null;

  function getDragContext(scope) {
    if (scope === "exam") {
      if (!App.exam || !App._examDragOps) return null;
      return App._examDragOps;
    }
    var q = App.practice.list[App.practice.idx];
    if (!q || q.type !== "DRAG" || !q.dragLayout || !isUnlocked(q)) return null;
    return {
      q: q,
      getMap: function () { return pickedToDragMap(App.practice.picked); },
      setMap: function (map) {
        App.practice.picked = dragMapToPicked(map);
        refreshPracticeDragBoard(q);
      },
      getSel: function () { return { left: App.practice.dragSelLeft, slot: App.practice.dragSelSlot }; },
      setSel: function (left, slot) {
        App.practice.dragSelLeft = left;
        App.practice.dragSelSlot = slot;
        refreshPracticeDragBoard(q);
      }
    };
  }
  function refreshPracticeDragBoard(q) {
    var board = $("#dragBoard");
    if (!board) { App.render(); return; }
    var tmp = document.createElement("div");
    tmp.innerHTML = renderDragBoard(q, {
      map: pickedToDragMap(App.practice.picked),
      locked: !isUnlocked(q),
      showGrade: !isUnlocked(q),
      selectedLeft: App.practice.dragSelLeft,
      selectedSlot: App.practice.dragSelSlot,
      scope: "practice"
    });
    board.replaceWith(tmp.firstElementChild);
  }
  function nextEmptySlot(map, R, after) {
    for (var r = (after || 0) + 1; r <= R; r++) if (!map[r]) return r;
    for (var r2 = 1; r2 <= (after || 0); r2++) if (!map[r2]) return r2;
    return null;
  }

  document.addEventListener("dragstart", function (e) {
    var fromSlotEl = e.target.closest ? e.target.closest("[data-drag-from-slot]") : null;
    var leftEl = !fromSlotEl && e.target.closest ? e.target.closest("[data-drag-left]") : null;
    var el = fromSlotEl || leftEl;
    if (!el || el.getAttribute("draggable") !== "true") return;
    var scope = el.getAttribute("data-drag-scope") || "practice";
    var ctx = getDragContext(scope);
    if (!ctx) { e.preventDefault(); return; }
    var fromSlot = fromSlotEl ? parseInt(fromSlotEl.getAttribute("data-drag-from-slot"), 10) : 0;
    var left = fromSlot ? (ctx.getMap()[fromSlot] || 0) : parseInt(leftEl.getAttribute("data-drag-left"), 10);
    if (!left) { e.preventDefault(); return; }
    dragPayload = { scope: scope, left: left, fromSlot: fromSlot };
    el.classList.add("dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = fromSlot ? "move" : "copy";
      try { e.dataTransfer.setData("text/plain", left + ":" + fromSlot); } catch (err) {}
    }
  });

  document.addEventListener("dragend", function () {
    dragPayload = null;
    $all(".dragging").forEach(function (el) { el.classList.remove("dragging"); });
    $all(".drag-over").forEach(function (el) { el.classList.remove("drag-over"); });
  });

  document.addEventListener("dragover", function (e) {
    if (!dragPayload) return;
    var target = e.target.closest ? e.target.closest("[data-drag-slot],[data-drag-target]") : null;
    if (!target) return;
    if ((target.getAttribute("data-drag-scope") || "practice") !== dragPayload.scope) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = dragPayload.fromSlot ? "move" : "copy";
    var row = target.closest(".drag-pair-row");
    var slotEl = row ? row.querySelector(".drag-slot") : target;
    if (slotEl && !slotEl.classList.contains("drag-over")) {
      $all(".drag-over").forEach(function (el) { el.classList.remove("drag-over"); });
      slotEl.classList.add("drag-over");
    }
  });

  document.addEventListener("dragleave", function (e) {
    if (!dragPayload) return;
    var target = e.target.closest ? e.target.closest("[data-drag-slot],[data-drag-target]") : null;
    if (!target) return;
    if (e.relatedTarget && target.contains(e.relatedTarget)) return;
    var row = target.closest(".drag-pair-row");
    var slotEl = row ? row.querySelector(".drag-slot") : target;
    if (slotEl) slotEl.classList.remove("drag-over");
  });

  document.addEventListener("drop", function (e) {
    if (!dragPayload) return;
    var target = e.target.closest ? e.target.closest("[data-drag-slot],[data-drag-target]") : null;
    if (!target) return;
    var scope = target.getAttribute("data-drag-scope") || "practice";
    if (scope !== dragPayload.scope) return;
    e.preventDefault();
    $all(".drag-over").forEach(function (el) { el.classList.remove("drag-over"); });
    var r = parseInt(target.getAttribute("data-drag-slot") || target.getAttribute("data-drag-target"), 10);
    var ctx = getDragContext(scope);
    if (!ctx || !r) return;
    var map = ctx.getMap();
    if (dragPayload.fromSlot && dragPayload.fromSlot !== r) {
      var prev = map[r] || 0;
      map[r] = dragPayload.left;
      if (prev) map[dragPayload.fromSlot] = prev;
      else delete map[dragPayload.fromSlot];
    } else {
      map[r] = dragPayload.left;
    }
    dragPayload = null;
    ctx.setSel(null, null);
    ctx.setMap(map);
  });

  /* ---------------- settings modal ---------------- */
  function sw(key) {
    return '<button class="switch ' + (App.settings[key] ? "on" : "") + '" data-toggle="' + key + '"></button>';
  }
  function ensureImportInput() {
    if (App._importInput) return App._importInput;
    var input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.style.display = "none";
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var d = JSON.parse(String(r.result));
          if (!d.subjects) throw new Error("bad");
          Object.keys(d.subjects).forEach(function (k) {
            var t = d.subjects[k];
            var mine = st(k);
            Object.assign(mine.answers, t.answers || {});
            (t.fav || []).forEach(function (id) { if (mine.fav.indexOf(id) < 0) mine.fav.push(id); });
            (t.wrong || []).forEach(function (id) {
              var ans = mine.answers[id];
              if (!ans || !ans.correct) {
                if (mine.wrong.indexOf(id) < 0) mine.wrong.push(id);
              }
            });
            mine.wrong = mine.wrong.filter(function (id) {
              var ans = mine.answers[id];
              return !ans || !ans.correct;
            });
            if (Array.isArray(t.exams) && t.exams.length) {
              var seenTs = {};
              mine.exams.forEach(function (x) { seenTs[x.ts] = 1; });
              t.exams.forEach(function (x) { if (!seenTs[x.ts]) mine.exams.push(x); });
              mine.exams.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
              mine.exams = mine.exams.slice(0, 30);
            }
          });
          saveProgress();
          closeModal();
          buildList(false);
          App.render();
          toast("记录已导入");
        } catch (e) { toast("文件格式不对"); }
      };
      r.readAsText(f, "utf-8");
    });
    document.body.appendChild(input);
    App._importInput = input;
    return input;
  }

  function settingsModal() {
    var h = "<h3>设置</h3><p class=\"hint\">修改后立即生效并自动记住。</p>"
      + '<div class="modal-sec">题库与界面</div>'
      + '<div class="field"><label>切换科目</label><div class="ctl"><div class="btnrow" id="settingsSubRow">' + subjectBtnsHTML() + "</div></div></div>"
      + '<div class="field"><label>显示背题选项</label><div class="ctl">' + sw("showExtraBanks") + '<span class="unit">在科目切换中展示额外背题库（资助知识竞赛 26 题）</span></div></div>'
      + '<div class="field"><label>显示搜索栏</label><div class="ctl">' + sw("showSearch") + '<span class="unit">顶栏显示关键词搜索框（默认关闭）</span></div></div>'
      + '<div class="field"><label>正文字号</label><div class="ctl"><input type="number" min="-2" max="6" step="1" data-num="fontSize" value="' + App.settings.fontSize + '"><span class="unit">px 偏移</span></div></div>'
      + '<div class="modal-sec">刷题设置</div>'
      + '<div class="field"><label>选项乱序</label><div class="ctl">' + sw("shuffleOptions") + '<span class="unit">每次切题重新打乱选项顺序（判断题保持原序）</span></div></div>'
      + '<div class="field"><label>反向审题预警</label><div class="ctl">' + sw("showReverseWarn") + '<span class="unit">专项练习中遇到“错误/不属于/deny”等反向题干时高亮提醒</span></div></div>'
      + '<div class="field"><label>答对自动下一题</label><div class="ctl">' + sw("autoNext") + '<span class="unit">答错不跳，方便看解析</span></div></div>'
      + '<div class="field"><label>跳转延迟</label><div class="ctl"><input type="number" min="0.2" max="10" step="0.2" data-num="autoNextDelay" value="' + App.settings.autoNextDelay + '"><span class="unit">秒</span></div></div>'
      + '<div class="field"><label>多选自动提交 <span class="pill warn" style="font-size:10px;padding:1px 6px;margin-left:3px;vertical-align:1px">实验</span></label><div class="ctl">' + sw("multiAutoSubmit") + '<span class="unit">选中全部正确答案时自动提交，配合自动下一题连刷（仅练习模式）</span></div></div>'
      + '<div class="field" id="multiAutoLimitField" style="' + (App.settings.multiAutoSubmit ? "" : "display:none") + '"><label>限定时间</label><div class="ctl"><input type="number" min="0" max="60" step="0.5" data-num="multiAutoSubmitSec" value="' + App.settings.multiAutoSubmitSec + '"><span class="unit">秒（0 = 不限时）</span></div></div>'
      + '<div class="field"><label>乱序/弱项 题量</label><div class="ctl"><input type="number" min="0" max="9999" step="10" data-num="roundSize" value="' + App.settings.roundSize + '"><span class="unit">题（0 = 全部）</span></div></div>'
      + '<div class="modal-sec">模拟考试</div>'
      + '<div class="field"><label>考试默认题量</label><div class="ctl"><input type="number" min="1" max="999" step="5" data-num="examCount" value="' + App.settings.examCount + '"><span class="unit">题</span></div></div>'
      + '<div class="field"><label>考试默认时长</label><div class="ctl"><input type="number" min="0" max="600" step="5" data-num="examMinutes" value="' + App.settings.examMinutes + '"><span class="unit">分钟（0 = 不限时）</span></div></div>'
      + '<div class="field"><label>考试单选/判断自动跳</label><div class="ctl">' + sw("examAutoNext") + '<span class="unit">默认关，避免手滑</span></div></div>'
      + '<div class="modal-sec">数据管理</div>'
      + '<div class="field"><label>记录</label><div class="ctl"><button data-act="exportRec" style="padding:6px 12px;border:1px solid var(--line);border-radius:9px;background:var(--panel-2)">导出 JSON</button>'
      + '<button data-act="importRec" style="padding:6px 12px;border:1px solid var(--line);border-radius:9px;background:var(--panel-2)">导入 JSON</button></div></div>'
      + '<div class="field"><label>清空</label><div class="ctl"><button class="danger-btn" data-act="resetSubject" style="padding:6px 12px;border:1px solid #eec4c0;border-radius:9px;background:var(--bad-soft);color:var(--bad)">清空当前科目记录</button></div></div>'
      + '<div class="foot"><button data-act="closeModal">关闭</button></div>';
    modal(h);
    ensureImportInput();
  }

  function exportRecords() {
    var blob = new Blob([JSON.stringify(App.data, null, 1)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "hcip-记录-" + todayTag() + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast("已导出");
  }

  /* ---------------- render ---------------- */
  App.render = function () {
    var stage = $("#stage");
    var view = App.view;
    if (view === "practice") {
      stage.innerHTML = '<div class="grid2">' + practiceHTML() + "</div>";
      renderNumbers();
    } else if (App.Views[view]) {
      stage.innerHTML = App.Views[view].render();
      if (App.Views[view].after) App.Views[view].after();
    }
    var bt = $("#brandTitle");
    if (bt && App.subject) bt.textContent = shortSubName(App.subject);
    var bs = $("#brandSub");
    if (bs && App.subject) bs.textContent = App.subject.subtitle || "HCIP-Datacom";
    $all("[data-sid]").forEach(function (b) {
      b.classList.toggle("on", App.subject && b.getAttribute("data-sid") === App.subject.id);
    });
    $all("#viewSwitch button").forEach(function (b) {
      var v = b.getAttribute("data-view");
      b.classList.toggle("on", (v === "practice" && App.view === "practice") || (v !== "practice" && App.view !== "practice"));
    });
    var eyeBtn = $('[data-act="eye"]');
    if (eyeBtn) eyeBtn.classList.toggle("on", !!App.settings.eye);
  };

  App.setView = function (name) {
    clearAutoTimer();
    clearDragSelection();
    App.view = name;
    App.render();
  };

  App.setPractice = function (opts) {
    opts = opts || {};
    clearAutoTimer();
    clearDragSelection();
    if (opts.sid && App.subject.id !== opts.sid) {
      var found = App.bank.subjects.filter(function (x) { return x.id === opts.sid; })[0];
      if (found) {
        App.subject = found;
        App.settings.subjectId = found.id;
        saveSettings();
        App.practice.topic = "ALL";
      }
    }
    if (opts.mode) App.practice.mode = opts.mode;
    if (opts.type) App.practice.type = opts.type;
    if (opts.topic) App.practice.topic = opts.topic;
    if (typeof opts.kw === "string") {
      App.practice.kw = opts.kw;
      $("#search").value = opts.kw;
    }
    if (opts.mode === "RANDOM") App.practice.randomSeed = Date.now();
    App.practice.redoing = {};
    App.practice.picked = [];
    App.practice.judged = false;
    buildList(true);
    App.view = "practice";
    App.render();
  };

  /* ---------------- events ---------------- */
  document.addEventListener("click", function (e) {
    var zoomEl = e.target.closest ? e.target.closest("[data-zoom-img]") : null;
    if (zoomEl) {
      e.preventDefault();
      e.stopPropagation();
      openLightbox(zoomEl.getAttribute("data-zoom-img"));
      return;
    }

    var dragUnselEl = e.target.closest ? e.target.closest("[data-drag-unsel]") : null;
    if (dragUnselEl) {
      e.preventDefault();
      e.stopPropagation();
      var scU = dragUnselEl.getAttribute("data-drag-unsel") || "practice";
      var ctxU = getDragContext(scU);
      if (ctxU) ctxU.setSel(null, null);
      return;
    }

    var dragClearEl = e.target.closest ? e.target.closest("[data-drag-clear]") : null;
    if (dragClearEl) {
      e.preventDefault();
      e.stopPropagation();
      var sc0 = dragClearEl.getAttribute("data-drag-scope") || "practice";
      var ctx0 = getDragContext(sc0);
      if (!ctx0) return;
      var r0 = parseInt(dragClearEl.getAttribute("data-drag-clear"), 10);
      var m0 = ctx0.getMap();
      delete m0[r0];
      ctx0.setMap(m0);
      return;
    }

    var dragResetEl = e.target.closest ? e.target.closest("[data-drag-reset]") : null;
    if (dragResetEl) {
      e.preventDefault();
      var sc1 = dragResetEl.getAttribute("data-drag-reset") || "practice";
      var ctx1 = getDragContext(sc1);
      if (!ctx1) return;
      ctx1.setSel(null, null);
      ctx1.setMap({});
      return;
    }

    var dragLeftEl = e.target.closest ? e.target.closest("[data-drag-left]") : null;
    if (dragLeftEl) {
      var sc2 = dragLeftEl.getAttribute("data-drag-scope") || "practice";
      var ctx2 = getDragContext(sc2);
      if (!ctx2) return;
      var l2 = parseInt(dragLeftEl.getAttribute("data-drag-left"), 10);
      var sel2 = ctx2.getSel();
      if (sel2.slot) {
        var m2 = ctx2.getMap();
        m2[sel2.slot] = l2;
        var nextSlot = nextEmptySlot(m2, ctx2.q.dragLayout.right.length, sel2.slot);
        ctx2.setSel(null, nextSlot);
        ctx2.setMap(m2);
      } else {
        ctx2.setSel(sel2.left === l2 ? null : l2, null);
      }
      return;
    }

    var dragSlotTarget = e.target.closest ? e.target.closest("[data-drag-slot],[data-drag-target]") : null;
    if (dragSlotTarget) {
      var sc3 = dragSlotTarget.getAttribute("data-drag-scope") || "practice";
      var ctx3 = getDragContext(sc3);
      if (!ctx3) return;
      var r3 = parseInt(dragSlotTarget.getAttribute("data-drag-slot") || dragSlotTarget.getAttribute("data-drag-target"), 10);
      var sel3 = ctx3.getSel();
      if (sel3.left) {
        var m3 = ctx3.getMap();
        m3[r3] = sel3.left;
        ctx3.setSel(null, null);
        ctx3.setMap(m3);
      } else {
        ctx3.setSel(null, sel3.slot === r3 ? null : r3);
      }
      return;
    }

    var t = e.target.closest ? e.target.closest("[data-act],[data-mode],[data-type],[data-topic],[data-pick],[data-jump],[data-toggle],[data-num],[data-self],[data-view],[data-sid],.lightbox,.modal-wrap") : null;
    if (!t) return;

    if (t.classList.contains("lightbox")) { t.classList.remove("show"); return; }
    if (t.classList.contains("modal-wrap") && e.target === t) { closeModal(); return; }

    var act = t.getAttribute("data-act");
    if (act) {
      if (act === "openDrawer") { document.body.classList.add("drawer-open"); return; }
      if (act === "closeDrawer") { document.body.classList.remove("drawer-open"); return; }
      if (act === "settings") { document.body.classList.remove("drawer-open"); return settingsModal(); }
      if (act === "doSearch") { if (App._runSearch) App._runSearch(); return; }
      if (act === "eye") {
        App.settings.eye = !App.settings.eye;
        applyTheme(App.settings.eye);
        t.classList.toggle("on", App.settings.eye);
        saveSettings();
        toast(App.settings.eye ? "已切换到深色模式" : "已切换到浅色模式");
        return;
      }
      if (act === "home") { App.setView("practice"); return; }
      if (act === "prev") return go(-1);
      if (act === "next") return go(1);
      if (act === "fav") return toggleFav();
      if (act === "redo") return redoCurrent();
      if (act === "reshuffle") {
        App.practice.randomSeed = Date.now();
        buildList(true);
        App.render();
        toast("已重新打乱题目顺序");
        return;
      }
      if (act === "recite") { App.practice.recite = !App.practice.recite; return App.render(); }
      if (act === "toggleCheat") { App.practice.cheatOpen = !App.practice.cheatOpen; return App.render(); }
      if (act === "reveal") { var a = $(".answer"); if (a) a.classList.toggle("show"); return; }
      if (act === "submitFill") return submitFill();
      if (act === "submitDrag") return submitDrag();
      if (act === "toggleAllMulti") return toggleAllMulti();
      if (act === "submitMulti") {
        if (!App.practice.picked.length) return toast("先选选项");
        return commit();
      }
      if (act === "cancelAuto") return cancelAuto();
      if (act === "closeModal") return closeModal();
      if (act === "exportRec") return exportRecords();
      if (act === "exportMd") { document.body.classList.remove("drawer-open"); return exportMarkdown(); }
      if (act === "importRec") { ensureImportInput().click(); return; }
      if (act === "resetSubject") {
        if (!confirm("清空「" + App.subject.name + "」的全部答题记录、收藏、错题？")) return;
        App.data.subjects[App.subject.id] = { answers: {}, fav: [], wrong: [], index: 0, exams: [] };
        App.practice.redoing = {};
        saveProgress();
        closeModal();
        buildList(true);
        App.render();
        return;
      }
    }
    var mode = t.getAttribute("data-mode");
    if (mode) {
      persistSeqIndex();
      App.practice.mode = mode;
      if (mode === "RANDOM") App.practice.randomSeed = Date.now();
      App.practice.redoing = {};
      buildList(true);
      return App.render();
    }
    var type = t.getAttribute("data-type");
    if (type) {
      persistSeqIndex();
      App.practice.type = type;
      buildList(true);
      return App.render();
    }
    var topic = t.getAttribute("data-topic");
    if (topic) {
      persistSeqIndex();
      App.practice.topic = topic;
      App.practice.redoing = {};
      buildList(true);
      return App.render();
    }
    var pickL = t.getAttribute("data-pick");
    if (pickL) return pick(pickL);
    var jumpTo = t.getAttribute("data-jump");
    if (jumpTo != null && jumpTo !== "") { document.body.classList.remove("drawer-open"); return jump(parseInt(jumpTo, 10)); }
    var toggle = t.getAttribute("data-toggle");
    if (toggle) {
      if (toggle === "examShuffle") return; /* handled in exam.js */
      App.settings[toggle] = !App.settings[toggle];
      saveSettings();
      t.classList.toggle("on", App.settings[toggle]);
      if (toggle === "showExtraBanks") {
        if (!App.settings.showExtraBanks && App.subject && App.subject.extra) {
          var fallback = visibleSubjects()[0] || (App.bank && App.bank.subjects[0]);
          if (fallback) setSubject(fallback);
        }
        var subRow = $("#settingsSubRow");
        if (subRow) subRow.innerHTML = subjectBtnsHTML();
        App.render();
        return;
      }
      if (toggle === "showSearch") {
        applySearchVis(App.settings.showSearch);
        if (!App.settings.showSearch && App.practice.kw) {
          App.practice.kw = "";
          var se0 = $("#search");
          if (se0) se0.value = "";
          buildList(true);
          App.render();
        }
        return;
      }
      if (toggle === "multiAutoSubmit") {
        var lf = $("#multiAutoLimitField");
        if (lf) lf.style.display = App.settings.multiAutoSubmit ? "" : "none";
        return;
      }
      if (toggle === "shuffleOptions") App.practice.visitId++;
      if (toggle === "shuffleOptions" || toggle === "autoNext" || toggle === "showReverseWarn") App.render();
      return;
    }
    var self = t.getAttribute("data-self");
    if (self != null) return selfJudge(self === "1");
    var view = t.getAttribute("data-view");
    if (view) { document.body.classList.remove("drawer-open"); return App.setView(view); }
    var sid = t.getAttribute("data-sid");
    if (sid) {
      document.body.classList.remove("drawer-open");
      var s = App.bank.subjects.filter(function (x) { return x.id === sid; })[0];
      if (s) {
        setSubject(s);
        closeModal();
        toast("已切换到 " + shortSubName(s));
      }
      return;
    }
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var key = t.getAttribute("data-num");
    if (key) {
      var v = Number(t.value);
      if (isNaN(v)) v = DEFAULT_SETTINGS[key];
      App.settings[key] = v;
      saveSettings();
      if (key === "roundSize" && (App.practice.mode === "RANDOM" || App.practice.mode === "WEAK")) {
        buildList(true);
      }
      if ((key === "examCount" || key === "examMinutes") && App._syncExamDefaults) {
        App._syncExamDefaults();
      }
      if (key === "fontSize" || key === "roundSize" || key === "examCount" || key === "examMinutes") {
        App.render();
      }
    }
  });

  document.addEventListener("click", function (e) {
    var img = e.target.closest ? e.target.closest(".stem img,.answer img,.casebox img,.review .qtext img,.review-opt img") : null;
    if (!img || img.closest(".drag-crop")) return;
    openLightbox(img.src);
  }, true);

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      if ($("#lightbox").classList.contains("show")) { $("#lightbox").classList.remove("show"); return; }
      if ($("#modal").classList.contains("show")) { closeModal(); return; }
      if (document.body.classList.contains("drawer-open")) { document.body.classList.remove("drawer-open"); return; }
    }
    if (App.view !== "practice") return;
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!$("#modal").classList.contains("show") && !$("#lightbox").classList.contains("show") && !document.body.classList.contains("drawer-open") && (!e.target || e.target.id !== "search")) {
        var qTab = App.practice.list[App.practice.idx];
        if (qTab && qTab.type === "FILL_BLANK" && isUnlocked(qTab)) {
          var fInps = $all(".fill-blank-inp");
          if (!fInps.length) {
            var oneInp = $("#fillInput");
            if (oneInp) fInps = [oneInp];
          }
          fInps = fInps.filter(function (el) { return !el.disabled; });
          if (fInps.length) {
            e.preventDefault();
            var cIdx = fInps.indexOf(e.target);
            if (cIdx >= 0) {
              var nIdx = e.shiftKey ? (cIdx - 1 + fInps.length) % fInps.length : (cIdx + 1) % fInps.length;
              fInps[nIdx].focus();
            } else {
              var firstEmpty = fInps[0];
              for (var fi = 0; fi < fInps.length; fi++) {
                if (!String(fInps[fi].value || "").trim()) { firstEmpty = fInps[fi]; break; }
              }
              firstEmpty.focus();
            }
            return;
          }
        }
      }
    }
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (e.key === "Enter") {
        if (e.target.id === "fillInput") { e.preventDefault(); submitFill(); }
        else if (e.target.classList.contains("fill-blank-inp")) {
          e.preventDefault();
          var allInps = $all(".fill-blank-inp");
          var curIdx = allInps.indexOf(e.target);
          if (curIdx >= 0 && curIdx < allInps.length - 1) allInps[curIdx + 1].focus();
          else submitFill();
        }
      }
      if (e.key === "Escape") e.target.blur();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ($("#modal").classList.contains("show") || $("#lightbox").classList.contains("show")) return;
    var k = e.key;
    var q = App.practice.list[App.practice.idx];
    if (q && q.type === "DRAG" && q.dragLayout && isUnlocked(q) && /^[1-9]$/.test(k)) {
      var n = parseInt(k, 10);
      var leftOrder = dragLeftOrderFor(q);
      if (n <= leftOrder.length) {
        var origL = leftOrder[n - 1];
        var ctx = getDragContext("practice");
        if (ctx) {
          var sel = ctx.getSel();
          var targetSlot = sel.slot || nextEmptySlot(ctx.getMap(), q.dragLayout.right.length, 0);
          if (targetSlot) {
            var m = ctx.getMap();
            m[targetSlot] = origL;
            ctx.setSel(null, nextEmptySlot(m, q.dragLayout.right.length, targetSlot));
            ctx.setMap(m);
          } else {
            ctx.setSel(origL, null);
          }
        }
        return;
      }
    }
    if (/^[a-fA-F]$/.test(k)) {
      if (!q || q.type === "FILL_BLANK" || q.type === "DRAG" || q.type === "CASE") return;
      var perm = permFor(q);
      var pos = LETTERS.indexOf(k.toUpperCase());
      if (pos < 0 || pos >= perm.length) return;
      pick(q.options[perm[pos]].label);
      return;
    }
    if (k === "Enter") {
      e.preventDefault();
      if (!q) return;
      if (!isUnlocked(q)) go(1);
      else if (q.type === "MULTIPLE") { if (App.practice.picked.length) commit(); }
      else if (q.type === "DRAG" && q.dragLayout) submitDrag();
      else {
        var a2 = $(".answer");
        if (a2 && !a2.classList.contains("show")) a2.classList.add("show");
        else if (q.type === "CASE" || App.practice.recite) go(1);
      }
      return;
    }
    if (k === "ArrowRight") { e.preventDefault(); go(1); }
    if (k === "ArrowLeft") { e.preventDefault(); go(-1); }
  });

  function applyTheme(dark) {
    document.documentElement.classList.toggle("dark", !!dark);
    var meta = $("#themeColor");
    if (meta) meta.setAttribute("content", dark ? "#000000" : "#f6f5f1");
  }
  function applySearchVis(on) {
    document.documentElement.classList.toggle("show-search", !!on);
  }

  /* ---------------- boot ---------------- */
  App.boot = function () {
    loadSettings();
    loadProgress();
    App.sessionStart = Date.now();
    applyTheme(!!App.settings.eye);
    applySearchVis(!!App.settings.showSearch);

    setInterval(function () {
      var el = $("#sessionTime");
      if (el) el.textContent = fmtSec((Date.now() - App.sessionStart) / 1000);
    }, 1000);

    fetch("bank.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (bank) {
      App.bank = bank;
      var vis = visibleSubjects();
      var savedSub = App.settings.subjectId
        ? vis.filter(function (x) { return x.id === App.settings.subjectId; })[0]
        : null;
      App.subject = savedSub || vis[0] || bank.subjects[0];
      App.practice.recite = !!(App.subject && App.subject.defaultRecite);
      buildList(true);
      App.render();

      var search = $("#search");
      function runSearch() {
        persistSeqIndex();
        App.practice.kw = search.value.trim();
        App.practice.mode = "SEQUENCE";
        App.practice.type = "ALL";
        App.practice.topic = "ALL";
        App.view = "practice";
        buildList(true);
        App.render();
        search.blur();
        if (App.practice.kw) toast("搜索：" + App.practice.kw + " → " + App.practice.list.length + " 题");
      }
      App._runSearch = runSearch;
      search.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        runSearch();
      });
      search.addEventListener("search", function () {
        if (!search.value.trim() && App.practice.kw) {
          App.practice.kw = "";
          buildList(true);
          App.render();
        }
      });
      window.addEventListener("beforeunload", function () {
        persistSeqIndex();
        saveProgress();
      });
      App._bootHooks.forEach(function (fn) { try { fn(); } catch (e) {} });
    }).catch(function (err) {
      $("#stage").innerHTML = '<div class="card"><div class="empty">数据加载失败：' + esc(String(err)) + "</div></div>";
    });
  };

  App.util = {
    $: $, $all: $all, esc: esc, plain: plain, answerLetters: answerLetters, normText: normText,
    fillParts: fillParts, matchOneBlank: matchOneBlank, extractFillValues: extractFillValues,
    parseDragPairs: parseDragPairs, dragAnswerMap: dragAnswerMap, pickedToDragMap: pickedToDragMap,
    dragMapToPicked: dragMapToPicked, dragPairsDisplay: dragPairsDisplay, stemForDisplay: stemForDisplay,
    renderDragBoard: renderDragBoard, renderDragAnswerBoard: renderDragAnswerBoard, nextEmptySlot: nextEmptySlot,
    isCorrect: isCorrect, answerText: answerText, toast: toast, modal: modal, closeModal: closeModal,
    st: st, cur: cur, saveProgress: saveProgress, saveSettings: saveSettings, TYPES: TYPES, LETTERS: LETTERS,
    shuffle: shuffle, randomPerm: randomPerm, fmtSec: fmtSec, permFor: permFor, todayTag: todayTag, coachHTML: coachHTML
  };

  window.App = App;
})();
