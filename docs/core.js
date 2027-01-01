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
  // 范围与排序分别选择，mode 保留原有接口，方便考试错题重练。
  var SCOPES = { ALL: "全部题目", UNANSWERED: "未答题", WRONG: "错题本", FAV: "收藏夹" };
  var ORDERS = { SEQUENCE: "顺序", RANDOM: "乱序", WEAK: "弱项优先" };
  var drafts = new WeakMap();

  var App = {
    Views: {},
    bank: null,
    subject: null,
    view: "practice",
    settings: null,
    data: { subjects: {} },
    practice: {
      mode: "SEQUENCE",
      order: "SEQUENCE",
      revealed: null,
      type: "ALL",
      topic: "ALL",
      source: "ALL",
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
      randomSeed: 0,
      reviewIds: null,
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
  // 24px 图标随主题着色，离线使用不依赖图标字体。
  var ICONS = {
    book: 'M12 6.2C9 4 5.8 3.9 2.5 4.8v14c3.3-.9 6.5-.8 9.5 1.4 3-2.2 6.2-2.3 9.5-1.4v-14C18.2 3.9 15 4 12 6.2Zm0 0v14',
    exam: 'M9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3M9 3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3H9zM8 13l2.6 2.6L16 10',
    settings: 'M9.4 4.3 10 2h4l.6 2.3 2.4 1.4 2.3-.7 2 3.5-1.8 1.7v3.4l1.8 1.9-2 3.5-2.3-.7-2.4 1.4L14 22h-4l-.6-2.3L7 18.3l-2.3.7-2-3.5 1.8-1.9v-3.4L2.7 8.5l2-3.5 2.3.7z M15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 0 1 6.8 0Z',
    eye: 'M2 12Q6 4.8 12 4.8T22 12q-4 7.2-10 7.2T2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    dark: 'M20.5 14.2A9 9 0 0 1 9.8 3.5 9 9 0 1 0 20.5 14.2Z',
    light: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    tune: 'M3 6h5m4 0h9M3 12h11m4 0h3M3 18h3m4 0h11M8 4v4h4V4ZM14 10v4h4v-4zM6 16v4h4v-4z',
    close: 'M6 6l12 12M18 6 6 18',
    reset: 'M4.5 10A8 8 0 1 1 6 17M4 5v5h5M12 8v4l3 2',
    history: 'M4.5 10A8 8 0 1 1 6 17M4 5v5h5M12 8v4l3 2',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
    upload: 'M12 15V3m-5 5 5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
    check: 'm4 12 5 5L20 6',
    timer: 'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 10v4M9.5 2h5M18 8l2-2',
    quiz: 'M6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13A2.5 2.5 0 0 1 6.5 3ZM9.5 9a2.5 2.5 0 1 1 4 2Q12 12 12 13.5M12 17h.01',
    play: 'M7 4 20 12 7 20Z',
    flag: 'M5 21V4c5-4 9 3 15 0v10c-6 3-10-4-15 0',
    arrowLeft: 'M20 12H4m7 7-7-7 7-7',
    arrowRight: 'M4 12h16m-7-7 7 7-7 7',
    refresh: 'M20 10a8 8 0 1 0-.5 6M20 4.5V10h-5.5',
    list: 'M3.5 5.5h.2m-.2 6.5h.2m-.2 6.5h.2M8 5.5h12M8 12h12M8 18.5h12',
    zoomIn: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5L21 21M8 10.5h5M10.5 8v5',
    search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5L21 21',
    shuffle: 'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2.6 0 4.1-2.3 5.1-3.6M14 9.4c1.1-1.7 2.3-3.4 4-3.4h3m-3-3 3 3-3 3',
    star: 'M12 2.8l2.9 5.9 6.5 1-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5-4.7-4.6 6.5-1Z',
    warning: 'M12 3 1.8 21h20.4L12 3ZM12 9v5m0 3h.01',
    weak: 'M4 20v-4m5 4v-9m6 9v-6m5 6V5M4 10l5-5 6 4 5-6',
    rows: 'M4 5h16M4 12h16M4 19h16',
    network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
    terminal: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM6 9l3 3-3 3m6 0h5',
    school: 'M2 9l10-5 10 5-10 5-10-5ZM6 11v6q6 5 12 0v-6m4-2v7',
    grid: 'M4 4h6v6H4ZM14 4h6v6h-6ZM4 14h6v6H4ZM14 14h6v6h-6Z',
    circle: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
    wrong: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9.5 9.5l5 5m0-5-5 5',
    target: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
    notes: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8m-8 4h8m-8 4h5',
    down: 'm6 9 6 6 6-6',
    up: 'm6 15 6-6 6 6',
    more: 'M5 11.25a.75.75 0 1 0 .01 0ZM12 11.25a.75.75 0 1 0 .01 0ZM19 11.25a.75.75 0 1 0 .01 0Z',
    keyboard: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 4h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M9 15h6',
    chevron: 'm9 6 6 6-6 6',
    filter: 'M3 6h18M6 12h12m-8 6h4',
    library: 'M3 4h4v16H3zM8 4h4v16H8zM13 5l4-1 4 15-4 1z',
    chart: 'M3 3v18h18M7 16v-5m5 5V6m5 10V9'
  };
  function icon(name) {
    return '<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="' + ICONS[name] + '"/></svg>';
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function plain(html) {
    return String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  }
  function answerLetters(ans) { return (String(ans || "").toUpperCase().match(/[A-Z0-9]/g) || []); }
  function sourceLabel(q) {
    if (q.sourceKey) return [q.sourceName, q.topicName, q.sourceKey].filter(Boolean).join(" · ");
    return q.sourceNumber && q.topicName
      ? q.topicName + " · 原卷第 " + q.sourceNumber + " 题"
      : "原题 #" + q.num;
  }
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
    var r = rng(seed == null ? Date.now() : seed);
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
    if (App.view === "practice") pauseJump();
    var lb = $("#lightbox");
    lb.querySelector("img").src = src;
    lb.classList.add("show");
    if (!lb.open) lb.showModal();
  }
  function closeLightbox() {
    var lb = $("#lightbox");
    lb.classList.remove("show");
    if (lb.open) lb.close();
  }

  /* ---------------- FILL_BLANK helpers ---------------- */
  function fillParts(q) {
    return String(q && q.answer ? q.answer : "").split(/[|｜]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function fillInputAttrs(q) {
    return q.fillAliases ? ' autocapitalize="none" autocorrect="off" spellcheck="false"' : "";
  }
  function blankLabel(q, i) {
    var label = q.fillLabels && q.fillLabels[i];
    // 配置节选保留原空号，可能并不从 1 开始。
    if (label && /^第\s*\d+\s*空/.test(label)) return label;
    return "空 " + (i + 1) + (label ? " · " + label : "");
  }
  function matchOneBlank(rawMine, rawTarget, aliases, ignoreCase) {
    // 命令和路径按整项判分。每空可列出等价写法，空数组表示只接受标准答案。
    if (Array.isArray(aliases)) {
      var value = String(rawMine || "").normalize("NFKC").trim().replace(/\s+/g, " ");
      // 网络命令和协议名可忽略大小写，地址分隔符及参数仍须逐项匹配。
      if (ignoreCase) {
        var normalized = value.toLowerCase().replace(/\s*,\s*/g, ",");
        return !!normalized && [rawTarget].concat(aliases).some(function (target) {
          return normalized === target.toLowerCase().replace(/\s*,\s*/g, ",");
        });
      }
      return !!value && (value === rawTarget || aliases.indexOf(value) >= 0);
    }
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
    return html.replace(/(?:<p>\s*<br\s*\/?>\s*<\/p>\s*)+$/i, "");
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
    if (App.practice.order === "RANDOM") return roundOptions(q, base);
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
        footHTML = '<div class="drag-foot"><span class="hint">左侧选项可重复使用</span></div>';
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
  function saveSettings(key) {
    try {
      var next = App.settings;
      if (key) {
        // 多个窗口可以看不同科目，只写本页实际改动的设置。
        var stored = JSON.parse(localStorage.getItem(KEY.settings) || "null");
        if (stored) { stored[key] = App.settings[key]; next = stored; }
      }
      localStorage.setItem(KEY.settings, JSON.stringify(next));
    } catch (e) { toast("设置未能保存，请检查浏览器的站点存储权限"); }
  }
  function loadProgress() {
    try { App.data = JSON.parse(localStorage.getItem(KEY.progress) || '{"subjects":{}}'); } catch (e) { App.data = { subjects: {} }; }
    if (!App.data || !App.data.subjects) App.data = { subjects: {} };
  }
  function saveProgress() {
    try { localStorage.setItem(KEY.progress, JSON.stringify(App.data)); }
    catch (e) { toast("浏览器未能保存进度，请先在设置中导出记录", 5000); }
  }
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
    if (!App.settings.shuffleOptions || n < 2 || q.answerStatus === "pending") return idx;
    if (q.type === "JUDGE") return idx; /* 判断题保持 正确/错误 顺序 */
    if (App.practice.order === "RANDOM") return roundOptions(q, idx);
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
        if (!matchOneBlank(vals[i], parts[i], q.fillAliases && q.fillAliases[i], q.fillIgnoreCase)) return false;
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
        return parts.map(function (p, i) { return '<span class="blank-ans"><em>' + esc(blankLabel(q, i)) + "</em>" + esc(p) + "</span>"; }).join("");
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
    return String((s && s.name) || "").replace(/^HCIP[- ]Datacom\s*/i, "").trim().replace(/^H12-821 OSPF 网络类型专项$/, "OSPF 网络类型专项") || "HCIP";
  }
  function visibleSubjects() {
    return ((App.bank && App.bank.subjects) || []).filter(function (s) {
      return !s.extra || App.settings.showExtraBanks;
    });
  }
  function subjectBtnsHTML() {
    return visibleSubjects().map(function (s) {
      var label = shortSubName(s);
      var glyph = s.id === "linux-review-100" ? "terminal" : s.id === "ncre3-network" ? "network" : s.extra ? "school" : s.topicLabel === "章节" ? "book" : s.topics ? "target" : "network";
      return menuOption("sid", s.id, label, s.id === App.subject.id, s.questions.length, glyph);
    }).join("");
  }
  // 每科只维护一轮。先排好全部题目的 ID，再筛选，切换题型不会改变相对顺序。
  function roundOptions(q, arr) {
    return shuffle(arr, hashStr(App.subject.id + ":" + App.practice.randomSeed + ":" + q.id));
  }
  function newRound() {
    var prev = cur().random;
    var seed = Math.floor(Math.random() * 0xffffffff) || 1;
    if (prev && prev.seed === seed) seed++;
    var ids = shuffle(App.subject.questions.map(function (q) { return q.id; }), seed);
    if (prev && ids.length > 1 && String(ids) === String(prev.ids)) ids.push(ids.shift());
    cur().random = { seed: seed, ids: ids, positions: {}, active: true };
  }
  function practiceScope() {
    return SCOPES[App.practice.mode] ? App.practice.mode : "ALL";
  }
  function roundKey() {
    var p = App.practice;
    var parts = [p.type, p.topic, p.kw];
    if (p.source !== "ALL") parts.push("source:" + p.source);
    if (practiceScope() !== "ALL") parts.push(practiceScope());
    if (p.reviewIds) parts.push("exam");
    return JSON.stringify(parts);
  }
  function rememberFilters(round) {
    var p = App.practice;
    round.type = p.type;
    round.topic = p.topic;
    if (p.source !== "ALL") round.source = p.source;
    else delete round.source;
    round.kw = p.kw;
    round.scope = practiceScope();
    round.active = true;
    if (p.reviewIds) round.reviewIds = Array.from(p.reviewIds);
    else delete round.reviewIds;
  }
  function restorePractice() {
    var p = App.practice, saved = cur().random;
    var resume = saved && saved.active && Array.isArray(saved.ids);
    p.order = resume ? "RANDOM" : "SEQUENCE";
    p.mode = resume && Object.hasOwn(SCOPES, saved.scope) && saved.scope !== "ALL" ? saved.scope : p.order;
    p.type = resume && App.subject.questions.some(function (q) { return q.type === saved.type; }) ? saved.type : "ALL";
    p.topic = resume && (App.subject.topics || []).some(function (t) { return t.id === saved.topic; }) ? saved.topic : "ALL";
    p.source = resume && (App.subject.sources || []).some(function (v) { return v.id === saved.source; }) ? saved.source : "ALL";
    p.kw = resume && typeof saved.kw === "string" ? saved.kw : "";
    p.reviewIds = resume && p.mode === "WRONG" && Array.isArray(saved.reviewIds) ? new Set(saved.reviewIds) : null;
    p.cheatOpen = false;
    $("#search").value = p.kw;
    document.documentElement.classList.toggle("searching", !!p.kw);
  }
  function randomList(list, passive) {
    var s = cur(), p = App.practice;
    if (!s.random || !Array.isArray(s.random.ids)) newRound();
    var round = s.random;
    var pool = new Set(App.subject.questions.map(function (q) { return q.id; }));
    var ids = round.ids.filter(function (id) { return pool.delete(id); });
    // 更新题库后保留已有题目的顺序，新题追加到本轮末尾。
    round.ids = ids.concat(Array.from(pool));
    p.randomSeed = round.seed;
    if (!passive) rememberFilters(round);
    if (!round.positions) round.positions = {};
    var byId = new Map(list.map(function (q) { return [q.id, q]; }));
    var out = round.ids.map(function (id) { return byId.get(id); }).filter(Boolean);
    if (App.settings.roundSize > 0) out = out.slice(0, App.settings.roundSize);
    var at = round.positions[roundKey()];
    p.idx = Math.max(0, out.findIndex(function (q) { return q.id === at; }));
    if (!passive) saveProgress();
    return out;
  }
  function persistPosition() {
    if (!App.subject) return;
    var p = App.practice, s = cur(), q = p.list[p.idx];
    if (!q) return;
    if (p.order === "RANDOM" && s.random && s.random.seed === p.randomSeed) {
      rememberFilters(s.random);
      s.random.positions[roundKey()] = q.id;
    } else if (p.mode === "SEQUENCE" && p.type === "ALL" && p.topic === "ALL" && p.source === "ALL" && !p.kw) {
      s.index = p.idx;
    } else {
      return;
    }
    saveProgress();
  }
  function isUnlocked(q) {
    if (!q || q.answerStatus === "pending") return false;
    if (App.practice.judged) return false;
    if (App.practice.redoing[q.id]) return true;
    var st0 = cur().answers[q.id];
    if (App.practice.mode === "WRONG") return !(st0 && st0.correct) || cur().wrong.includes(q.id);
    return !st0;
  }

  /* ---------------- toast / modal / lightbox ---------------- */
  var toastTimer = null;
  function toast(msg, ms) {
    var t = $("#toast");
    var saved = $("#modal.show .prefs-saved");
    if (saved && saved.getClientRects().length && msg.length <= 16) {
      t.classList.remove("show");
      saved.innerHTML = icon("check") + esc(msg);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { saved.innerHTML = icon("check") + "修改自动保存"; }, ms || 2200);
      return;
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, ms || 2200);
  }
  function closeModal() { window.QuizSettings.close(); }

  /* ---------------- subject ---------------- */
  function setSubject(s, keepMode) {
    clearAutoTimer();
    clearDragSelection();
    App.subject = s;
    App.settings.subjectId = s.id;
    saveSettings("subjectId");
    App.practice.recite = !!s.defaultRecite;
    if (!keepMode) restorePractice();
    App.practice.redoing = {};
    buildList(true);
    if (App.view === "examRun") {
      toast("原考试进度已保存，可随时回「模拟考试」继续");
      App.view = "practice";
    } else if (App.view === "examResult") {
      App.view = "examConfig";
    }
    App.render();
  }

  // 草稿仅在当前页面内保存，按题目对象隔离多个题库；未提交时不写入已答记录。
  function saveDraft(q) {
    var p = App.practice;
    if (p.picked.some(function (v) { return String(v).trim(); })) drafts.set(q, p.picked.slice());
    else drafts.delete(q);
  }
  function enterQuestion() {
    var p = App.practice, q = p.list[p.idx];
    clearDragSelection();
    p.picked = q && drafts.has(q) ? drafts.get(q).slice() : [];
    if (p.picked.length && cur().answers[q.id]) p.redoing[q.id] = true;
    p.judged = false;
    p.revealed = null;
    p.cheatOpen = false;
    p.visitId++;
    p.enteredAt = Date.now();
  }
  /* ---------------- list ---------------- */
  var searchCache = new WeakMap();
  function matchesKeyword(q, keyword) {
    if (!keyword) return true;
    if (q.sourceKey && /^#[a-z]\d+(?:-\d+)?$/i.test(keyword)) {
      var code = q.sourceKey.toLowerCase(), key = keyword.slice(1).toLowerCase();
      return code === key || code.startsWith(key + "-");
    }
    if (!searchCache.has(q)) {
      var extra = q.type === "CASE" || q.type === "FILL_BLANK" ? plain(q.answer) : "";
      var coach = q.coach ? [q.coach.tag, q.coach.diag, q.coach.tip].join(" ") : "";
      var options = q.options.map(function (o) { return plain(o.value); }).join(" ");
      searchCache.set(q, [q.sourceKey, q.sourceName, q.topicName, (q.fillLabels || []).join(" "), plain(q.caseStem), plain(q.stem), options, extra, coach, plain(q.explanation)].join(" ").toLowerCase());
    }
    return searchCache.get(q).includes(keyword);
  }
  // 菜单数量只忽略当前菜单的限制。例如筛选了多选题后，专题里只统计多选题。
  function practiceFilter() {
    var p = App.practice, s = cur(), scope = practiceScope(), keyword = p.kw.toLowerCase();
    var wrong = new Set(s.wrong), fav = new Set(s.fav);
    var scopes = { ALL: 0, UNANSWERED: 0, WRONG: 0, FAV: 0 };
    var types = { ALL: 0 }, topics = { ALL: 0 }, sources = { ALL: 0 };
    var list = [];
    App.subject.questions.forEach(function (q) {
      if (!Object.hasOwn(types, q.type)) types[q.type] = 0;
      if (!matchesKeyword(q, keyword)) return;
      var inType = p.type === "ALL" || p.type === q.type;
      var inTopic = p.topic === "ALL" || p.topic === q.topicId;
      var inScope = scope === "ALL" || (scope === "WRONG" && wrong.has(q.id) && (!p.reviewIds || p.reviewIds.has(q.id)))
        || (scope === "UNANSWERED" && q.answerStatus !== "pending" && !s.answers[q.id]) || (scope === "FAV" && fav.has(q.id));
      if (inScope && inType && inTopic && q.sourceId) {
        sources.ALL++;
        sources[q.sourceId] = (sources[q.sourceId] || 0) + 1;
      }
      if (p.source !== "ALL" && p.source !== q.sourceId) return;
      if (inType && inTopic) {
        scopes.ALL++;
        if (q.answerStatus !== "pending" && !s.answers[q.id]) scopes.UNANSWERED++;
        if (wrong.has(q.id)) scopes.WRONG++;
        if (fav.has(q.id)) scopes.FAV++;
        if (inScope) list.push(q);
      }
      if (inScope && inTopic) { types.ALL++; types[q.type]++; }
      if (inScope && inType) {
        topics.ALL++;
        if (q.topicId) topics[q.topicId] = (topics[q.topicId] || 0) + 1;
      }
    });
    return { list: list, scopes: scopes, types: types, topics: topics, sources: sources };
  }
  function buildList(reset, keepCurrent, passive) {
    var p = App.practice, current = p.list[p.idx];
    clearAutoTimer();
    var s = cur(), list = practiceFilter().list;
    if (p.order === "RANDOM") list = randomList(list, passive);
    else if (!passive && s.random && s.random.active) {
      s.random.active = false;
      saveProgress();
    }
    if (p.order === "WEAK") {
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
    if (reset && p.order !== "RANDOM") {
      App.practice.idx = 0;
      if (p.mode === "SEQUENCE" && !p.kw && p.type === "ALL" && p.topic === "ALL" && p.source === "ALL") {
        var saved = s.index || 0;
        if (saved > 0 && saved < list.length) App.practice.idx = saved;
      }
    }
    if (App.practice.idx >= list.length) App.practice.idx = Math.max(0, list.length - 1);
    // 设置和其他题型的重置不应让手头这题的草稿、配对和计时丢失。
    if (keepCurrent && current) {
      var at = list.indexOf(current);
      if (at >= 0 && (!reset || at === p.idx || p.picked.length > 0)) {
        if (!passive && p.order === "RANDOM" && p.idx !== at) {
          s.random.positions[roundKey()] = current.id;
          saveProgress();
        }
        p.idx = at;
        return;
      }
    }
    enterQuestion();
  }

  /* ---------------- markdown export ---------------- */
  function mdOf(html) {
    var s = String(html || "");
    s = s.replace(/<img[^>]*src="([^"]+)"[^>]*>/gi, function (m, u) {
      var src = u.indexOf("img/") === 0 ? new URL(u, document.baseURI).href : u;
      return "\n![](" + src + ")\n";
    });
    s = s.replace(/<\/(?:td|th)>\s*(?=<(?:td|th)\b)/gi, " ｜ ");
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
      var out = "## " + (i + 1) + ". #" + (q.num || "") + " [" + (TYPES[q.type] || q.type) + "]" + (q.topicName ? " [" + q.topicName + "]" : "") + (q.sourceKey ? " [" + [q.sourceName, q.sourceKey].filter(Boolean).join(" · ") + "]" : "") + "\n\n";
      if (q.caseStem) out += "> " + mdOf(q.caseStem).split("\n").join("\n> ") + "\n\n";
      out += mdOf(q.stem) + "\n\n";
      if (q.type === "DRAG") {
        out += "**答案：** " + (dragPairsDisplay(q.answer) || plain(q.answerDisplay || q.answer)) + "\n\n";
      } else if (q.type === "FILL_BLANK") {
        var parts = fillParts(q);
        if (q.fillLabels) out += parts.map(function (_, k) { return "- " + blankLabel(q, k) + " ____"; }).join("\n") + "\n\n";
        out += "**答案：** " + (parts.length > 1 || q.fillLabels ? parts.map(function (p, k) {
          return (q.fillLabels ? blankLabel(q, k) : "空" + (k + 1)) + ": " + p;
        }).join(" ｜ ") : (parts[0] || q.answer || "")) + "\n\n";
      } else if (q.type === "CASE") {
        out += "**参考回答要点：**\n\n" + String(q.answer || "").trim() + "\n\n";
      } else {
        q.options.forEach(function (o) { out += "- **" + o.label + ".** " + mdOf(o.value).split("\n").join(" ") + "\n"; });
        out += q.answerStatus === "pending" ? "\n**待核对，不计分**\n\n"
          : (q.answerStatus === "inferred" ? "\n**参考答案（AI 推算）：** " : "\n**答案：** ") + answerLetters(q.answer).join("") + "\n\n";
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

  /* ---------------- 题库导航、练习筛选和答题卡 ---------------- */
  function picker(id, title, label, body, opts) {
    opts = opts || {};
    var selected = opts.active ? " selected" : "";
    return '<div class="picker ' + id + '-picker">'
      + '<button type="button" id="' + id + 'Trigger" popovertarget="' + id + 'Menu" aria-haspopup="menu"'
      + ' class="pick-trigger' + selected + '" aria-label="' + esc(title === label ? title : title + "，" + label) + '" title="' + esc(opts.hint || title) + '">'
      + (opts.glyph ? icon(opts.glyph) : "") + '<span>' + esc(label) + '</span>' + icon("down") + '</button>'
      + '<div class="pick-menu" role="menu" id="' + id + 'Menu" aria-label="' + esc(title) + '" popover>'
      + '<div class="menu-heading">' + esc(title) + '</div>' + body + '</div></div>';
  }
  // 原生 popover 提供 Esc、点击外部关闭、焦点回退和顶层显示。
  function closeMenus() {
    $all(".pick-menu:popover-open").forEach(function (menu) { menu.hidePopover(); });
  }
  function positionMenu(menu) {
    var trigger = $('[popovertarget="' + menu.id + '"]');
    if (!trigger || !menu.isConnected) return;
    var rect = trigger.getBoundingClientRect();
    var width = document.documentElement.clientWidth, height = window.innerHeight;
    var left = Math.max(8, Math.min(rect.left, width - menu.offsetWidth - 8));
    var below = height - rect.bottom - 16, above = rect.top - 16;
    var limit = menu.id === "rangeMenu" ? 396 : 600;
    var upward = below < Math.min(menu.scrollHeight, limit) && above > below;
    menu.style.maxHeight = Math.min(limit, Math.max(80, upward ? above : below)) + "px";
    menu.style.left = left + "px";
    menu.style.top = (upward ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6) + "px";
  }
  function alignMenu() {
    var menu = $(".pick-menu:popover-open");
    if (!menu) return;
    var trigger = $('[popovertarget="' + menu.id + '"]');
    if (!trigger || !trigger.offsetHeight) return menu.hidePopover();
    var rect = trigger.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) return menu.hidePopover();
    positionMenu(menu);
  }
  function fitPracticeSheet() {
    if (innerWidth > 840 && document.body.classList.contains("sheet-open")) closePracticeSheet();
    alignMenu();
  }
  function closePracticeSheet() {
    var wasOpen = document.body.classList.contains("drawer-open") && document.body.classList.contains("sheet-open");
    document.body.classList.remove("drawer-open", "sheet-open");
    if (wasOpen && $(".sheet-btn")) $(".sheet-btn").focus({ preventScroll: true });
  }
  document.addEventListener("click", function (e) {
    var trigger = e.target.closest("button[popovertarget]");
    if (!trigger) return;
    var menu = document.getElementById(trigger.getAttribute("popovertarget"));
    if (!menu || !menu.classList.contains("pick-menu")) return;
    // 同步定位并移交键盘焦点，快速按方向键时也不会落在页面上。
    e.preventDefault();
    if (menu.matches(":popover-open")) return menu.hidePopover();
    pauseJump();
    menu.showPopover({ source: trigger });
    positionMenu(menu);
    var selected = $('[aria-checked="true"]', menu) || $("button:enabled", menu);
    if (selected) {
      selected.focus({ preventScroll: true });
      menu.scrollTop = selected.offsetTop - (menu.clientHeight - selected.offsetHeight) / 2;
    }
  });
  document.addEventListener("keydown", function (e) {
    if (!e.target.closest) return;
    var menu = e.target.closest(".pick-menu");
    if (!menu) return;
    e.stopImmediatePropagation();
    if (e.key === "Tab") { menu.hidePopover(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    var items = $all("button:enabled", menu);
    var at = items.indexOf(e.target);
    var to = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : (at + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[to].focus();
  }, true);
  function updateBankSwitch() {
    var container = $("#bankSwitch");
    var key = JSON.stringify([App.subject.id, App.settings.showExtraBanks]);
    if (container.dataset.key === key) return;
    container.dataset.key = key;
    container.innerHTML = picker("bank", "切换题库", shortSubName(App.subject), subjectBtnsHTML());
  }
  function menuOption(attr, id, name, active, total, glyph, detail, hint) {
    return '<button type="button" data-' + attr + '="' + esc(id) + '" role="menuitemradio" aria-checked="' + active
      + '" class="' + (active ? "on" : "") + '"' + (hint ? ' title="' + esc(hint) + '"' : '') + '>' + (glyph ? icon(glyph) : "")
      + '<span>' + esc(name) + (detail ? '<small>' + esc(detail) + '</small>' : '') + '</span>'
      + (total != null ? '<small>' + total + '</small>' : "")
      + (active ? icon("check") : '<i class="check-space"></i>') + '</button>';
  }
  // 练习页按当前题单计算，学习进度按整科计算。每题只取最近一次已提交的记录。
  function answerStats(questions, byType) {
    var answers = cur().answers, done = 0, right = 0, total = 0;
    questions.forEach(function (q) {
      if (q.answerStatus === "pending") return;
      total++;
      var group = byType && (byType[q.type] || (byType[q.type] = { total: 0, done: 0, right: 0 }));
      if (group) group.total++;
      var record = answers[q.id];
      if (!record) return;
      done++;
      if (group) group.done++;
      if (record.correct) {
        right++;
        if (group) group.right++;
      }
    });
    return { total: total, done: done, right: right };
  }
  function percent(n, total) {
    if (!total) return "—";
    var raw = n * 100 / total;
    var value = raw > 0 && raw < 1 || raw > 99 && raw < 100 ? raw.toFixed(1) : Math.round(raw);
    return value + "%";
  }
  function accuracyHTML(stats) {
    var hint = stats.done ? "当前题单已答 " + stats.done + " 题，答对 " + stats.right + " 题。每题按最近一次作答计算。"
      : "当前题单还没有作答记录，未答题不计入正确率。";
    return '<span class="practice-accuracy" title="' + hint + '">正确率 <b>' + percent(stats.right, stats.done) + '</b></span>';
  }
  function practiceTools(stats) {
    var p = App.practice, filters = practiceFilter(), counts = filters.scopes;
    var glyphs = { ALL: "library", UNANSWERED: "circle", WRONG: "wrong", FAV: "star" };
    var scope = practiceScope();
    var scopes = Object.keys(SCOPES).map(function (key) {
      return menuOption("mode", key, SCOPES[key], key === scope && !p.reviewIds, counts[key], glyphs[key]);
    }).join("");
    if (p.reviewIds) scopes = menuOption("mode", "EXAM_WRONG", "本次考试错题", true, filters.list.length, "exam") + scopes;
    var types = ["ALL"].concat(Object.keys(TYPES)).map(function (key) {
      var n = filters.types[key];
      return n == null ? "" : menuOption("type", key, TYPES[key] || "全部题型", key === p.type, n);
    }).join("");
    var topics = "";
    if (App.subject.topics && App.subject.topics.length) {
      var topicLabel = App.subject.topicLabel || "专题";
      var topicOptions = [{ id: "ALL", short: "全部" + topicLabel }].concat(App.subject.topics);
      var selected = topicOptions.find(function (t) { return t.id === p.topic; }) || topicOptions[0];
      var items = topicOptions.map(function (t) {
        var n = filters.topics[t.id] || 0;
        return menuOption("topic", t.id, t.short || t.title, t.id === p.topic, n, null, null, t.title);
      }).join("");
      topics = picker("topic", topicLabel, p.topic === "ALL" ? topicLabel : selected.short || selected.title, items, {
        active: p.topic !== "ALL", hint: selected.title
      });
    }
    var sources = "";
    if (App.subject.sources) {
      var sourceOptions = [{ id: "ALL", name: "全部来源", short: "来源" }].concat(App.subject.sources);
      var currentSource = sourceOptions.find(function (v) { return v.id === p.source; }) || sourceOptions[0];
      sources = picker("source", "题目来源", currentSource.short || currentSource.name, sourceOptions.map(function (v) {
        return menuOption("source", v.id, v.name, v.id === p.source, filters.sources[v.id] || 0, null, v.detail);
      }).join(""), { active: p.source !== "ALL", hint: currentSource.name });
    }
    var order = [
      menuOption("mode", "SEQUENCE", "顺序", p.order === "SEQUENCE", null, "list", "按原题号排列"),
      menuOption("mode", "RANDOM", "乱序", p.order === "RANDOM", null, "shuffle", "记住这轮题序和位置"),
      menuOption("mode", "WEAK", "弱项优先", p.order === "WEAK", null, "weak", "先练未答题，再练错题")
    ].join("");
    if (p.order === "RANDOM") order += '<hr><button type="button" role="menuitem" data-act="reshuffle">' + icon("refresh") + '<span>换一批<small>重新打乱本科目题序</small></span></button>';
    return '<section class="practice-tools" aria-label="选择题目和练习方式">'
      + '<div class="filter-controls">'
      + picker("scope", "练习范围", p.reviewIds ? "本次考试错题" : (scope === "ALL" ? "练习范围" : SCOPES[scope]), scopes, {active: scope !== "ALL"})
      + picker("type", "题型", TYPES[p.type] || "题型", types, {active: p.type !== "ALL"})
      + topics + sources + '</div><div class="practice-options">'
      + picker("order", "出题顺序", ORDERS[p.order], order, { glyph: { SEQUENCE: "list", RANDOM: "shuffle", WEAK: "weak" }[p.order], active: p.order !== "SEQUENCE" })
      + (stats.total ? accuracyHTML(stats) : "")
      + '<button type="button" data-act="recite" role="switch" aria-checked="' + p.recite + '" aria-label="背题模式" class="recite-switch" title="背题模式，随题显示答案和解析">'
      + '<span>背题</span><span class="switch' + (p.recite ? ' on' : '') + '" aria-hidden="true"></span></button>'
      + '</div></section>';
  }
  function sheetHTML(stats) {
    var total = stats.total, done = stats.done, right = stats.right;
    var count = App.practice.list.length;
    var completion = total ? done * 100 / total : 0;
    return '<div class="drawer-mask" data-act="closeDrawer"></div><aside class="overview" id="practiceSheet" aria-label="本轮答题卡">'
      + '<div class="sheet-head"><h2>答题卡</h2>'
      + '<span class="sheet-time" title="本次使用时长">' + icon("timer") + '<time id="sessionTime">' + fmtSec((Date.now() - App.sessionStart) / 1000) + '</time></span>'
      + '<button type="button" class="icon-btn sheet-more" popovertarget="sheetMenu" title="更多操作" aria-label="答题卡更多操作" aria-haspopup="menu">' + icon("more") + '</button>'
      + '<div class="pick-menu" role="menu" aria-label="更多操作" id="sheetMenu" popover>'
      + '<button type="button" data-act="exportMd" role="menuitem"' + (count ? "" : " disabled") + '>' + icon("download") + '<span>导出本轮题目<small>' + count + ' 题 · Markdown</small></span></button>'
      + '<button type="button" data-act="shortcuts" role="menuitem">' + icon("keyboard") + '练习快捷键</button></div>'
      + '<button type="button" class="icon-btn sheet-close" data-act="closeDrawer" aria-label="关闭答题卡">' + icon("close") + '</button></div>'
      + '<div class="sheet-info"><span>已答 <strong>' + done + '</strong> / ' + total + (count > total ? ' · 待核对 ' + (count - total) : '') + '</span>' + accuracyHTML(stats) + '</div>'
      + '<div class="thin-track" role="progressbar" aria-label="本轮已答比例" aria-valuenow="' + Math.round(completion) + '"><i style="width:' + completion + '%"></i></div>'
      + '<div class="legend"><span class="right">正确 ' + right + '</span><span class="wrong">错误 ' + (done - right) + '</span><span>未答 ' + (total - done) + '</span></div>'
      + '<div class="numbers" id="numbers"></div><div id="sheetPager"></div></aside>';
  }
  function locateCurrent() {
    var box = $("#numbers");
    var current = box && $(".cur", box);
    if (!current || !box.clientHeight) return;
    var top = current.offsetTop, bottom = top + current.offsetHeight;
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, top - (box.clientHeight - current.offsetHeight) / 2);
    }
  }
  var PAGE_SIZE = 25;
  function renderNumbers(page) {
    var box = $("#numbers"), pager = $("#sheetPager"), p = App.practice, s = cur();
    if (!box || !pager) return;
    var pages = Math.ceil(p.list.length / PAGE_SIZE);
    var currentPage = Math.floor(p.idx / PAGE_SIZE);
    if (!Number.isInteger(page) || page < 0 || page >= pages) page = currentPage;
    var start = page * PAGE_SIZE;
    box.innerHTML = p.list.slice(start, start + PAGE_SIZE).map(function (q, position) {
      var i = start + position;
      var r = s.answers[q.id], current = i === p.idx;
      var cls = r ? (r.correct ? "ok" : "no") : "";
      var source = q.sourceKey || q.sourceNumber || i + 1 !== q.num ? "，" + sourceLabel(q) : "";
      var label = "第 " + (i + 1) + " 题" + esc(source) + (q.answerStatus === "pending" ? "，待核对，不计分" : r ? (r.correct ? "，正确" : "，错误") : "，未答");
      return '<button type="button" class="' + cls + (current ? " cur" : "") + '" data-jump="' + i + '" aria-label="' + label
        + '" title="' + label + '"' + (current ? ' aria-current="step"' : '') + '>' + (i + 1) + '</button>';
    }).join("") || '<p class="sheet-empty">暂无可练习的题目</p>';
    box.scrollTop = 0;
    if (pages > 1) {
      function range(n) {
        var from = n * PAGE_SIZE + 1;
        var to = Math.min(p.list.length, from + PAGE_SIZE - 1);
        return (from === to ? from : from + " – " + to) + " 题";
      }
      var items = Array.from({ length: pages }, function (_, n) {
        return menuOption("range", n, range(n), n === page, n === currentPage ? "当前题" : null);
      }).join("");
      pager.innerHTML = '<button class="icon-btn range-prev" aria-label="上一组题号" title="上一组题号" data-range="' + (page - 1) + '"' + (page ? "" : " disabled") + '>' + icon("chevron") + '</button>'
        + picker("range", "选择题号区间", range(page), items)
        + '<button class="icon-btn range-next" aria-label="下一组题号" title="下一组题号" data-range="' + (page + 1) + '"' + (page + 1 < pages ? "" : " disabled") + '>' + icon("chevron") + '</button>';
    } else pager.innerHTML = "";
    locateCurrent();
  }

  /* ---------------- 全科进度，独立于当前练习筛选 ---------------- */
  App.Views.progress = {
    render: function () {
      var qs = App.subject.questions, s = cur(), byType = {};
      var stats = answerStats(qs, byType), done = stats.done, right = stats.right;
      function metric(label, n, cls) {
        return '<div><dt>' + label + '</dt><dd class="' + (cls || "") + '">' + n + '</dd></div>';
      }
      function resume(mode, glyph, label, count) {
        return '<button data-start="' + mode + '" class="progress-link">' + icon(glyph) + label + '<span>' + count + ' 题</span>' + icon("chevron") + '</button>';
      }
      var rows = Object.keys(TYPES).filter(function (type) { return byType[type]; }).map(function (type) {
        var g = byType[type];
        return '<tr><th scope="row">' + TYPES[type] + '</th><td><div class="type-completion"><div class="thin-track"><i style="width:' + (100 * g.done / g.total) + '%"></i></div>'
          + '<span>' + g.done + ' / ' + g.total + '</span></div></td><td>' + g.right + '</td><td>' + percent(g.right, g.done)
          + '</td><td><button class="btn" data-practice-type="' + type + '" aria-label="练习' + TYPES[type] + '">练习' + icon("chevron") + '</button></td></tr>';
      }).join("");
      return '<div class="study-layout"><section class="study-main panel"><header><h1>学习进度</h1>'
        + '<button class="btn filled" ' + (App.practice.list.length ? 'data-view="practice"' : 'data-act="allQuestions"') + '>' + (App.practice.list.length && (done || App.practice.idx) ? "继续练习" : "开始练习") + icon("arrowRight") + '</button></header>'
        + (qs.length > stats.total ? '<p>有 ' + (qs.length - stats.total) + ' 题待核对，不计入学习进度。</p>' : '')
        + '<div class="study-summary"><div class="completion-ring" style="--pct:' + percent(done, stats.total) + '"><b>' + percent(done, stats.total) + '</b><span>完成度</span></div>'
        + '<dl>' + metric("已答", done + '<small> / ' + stats.total + '</small>') + metric("正确", right, "done-ok") + metric("错误", done - right, "done-bad") + metric("正确率", percent(right, done)) + '</dl></div>'
        + '<h2>各题型进度</h2><table class="study-table"><thead><tr><th>题型</th><th>已答 / 总数</th><th>答对</th><th>正确率</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></section>'
        + '<aside class="study-links panel"><h2>专项练习</h2>' + resume("UNANSWERED", "circle", "未答题", stats.total - done)
        + resume("WRONG", "wrong", "错题本", s.wrong.length) + resume("FAV", "star", "收藏夹", s.fav.length)
        + (s.wrong.length > done - right ? '<p>错题本还包括模拟考试中的未答题。</p>' : '') + '</aside></div>';
    }
  };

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
    var tp = (App.subject.topics || []).find(function (t) { return t.id === q.topicId; });
    if (!tp || !tp.cheatHtml) return "";
    return '<aside class="cheat-wrap open"><h2>' + esc(tp.title) + '</h2><div class="cheat-body">' + tp.cheatHtml + '</div></aside>';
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
          if (judged) sc += (matchOneBlank(v, target, q.fillAliases && q.fillAliases[i], q.fillIgnoreCase) ? " ok" : " no");
          return '<div class="' + sc + '"><label for="fillBlank_' + i + '">' + esc(blankLabel(q, i)) + "</label>"
            + '<input id="fillBlank_' + i + '" class="fill-blank-inp" data-blank-idx="' + i + '" enterkeyhint="' + (i < parts.length - 1 ? "next" : "done") + '" placeholder="' + (q.fillLabels ? "填写答案" : "填入第 " + (i + 1) + " 空") + '"' + fillInputAttrs(q)
            + (judged ? " disabled" : "") + ' value="' + esc(v) + '"></div>';
        }).join("");
        opts = '<div class="fillmulti"><div class="fillmulti-grid' + (q.fillLabels ? ' labeled' : '') + '">' + slotsHTML + '</div></div>';
      } else {
        var inpCls = judged ? (matchOneBlank(vals[0], parts[0], q.fillAliases && q.fillAliases[0], q.fillIgnoreCase) ? "ok" : "no") : "";
        var fillHint = q.fillLabels ? blankLabel(q, 0) : q.fillAliases && !q.fillIgnoreCase ? "填入答案，区分大小写" : "填入答案后回车";
        opts = '<div class="fillrow"><input id="fillInput" class="' + inpCls + '" enterkeyhint="done" placeholder="' + esc(fillHint) + '"' + fillInputAttrs(q)
          + (judged ? " disabled" : "") + ' aria-label="填写答案" value="' + esc(vals[0] || "") + '"></div>';
      }
    } else if (q.type === "CASE") {
      opts = judged || showingAnswer(q) ? "" : '<p class="case-tip">先试着说出操作步骤，再对照参考答案自评。</p>';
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
        var zoomBtn = imgMatch ? '<span class="zoom-chip" data-zoom-img="' + esc(imgMatch[1]) + '" title="放大图片">' + icon("zoomIn") + '</span>' : "";
        opts += '<button type="button" class="' + cls + '" aria-pressed="' + sel + '"'
          + (judged ? ' aria-disabled="true"' : '') + ' data-pick="' + esc(o.label) + '" data-disp="' + label + '">'
          + '<span class="k">' + label + '</span><span class="v">' + o.value + "</span>" + zoomBtn + "</button>";
      });
      if (q.type === "MULTIPLE" && !judged) {
        var allPicked = q.options.length > 0 && picked.length >= q.options.length;
        opts += '<div class="multi-actions"><span id="multiCount">已选 ' + picked.length + ' 项</span>'
          + '<button type="button" class="multi-all-btn" id="multiAllBtn" data-act="toggleAllMulti">' + (allPicked ? "清空选择" : "全选") + "</button></div>";
      }
    }

    var verdict = "";
    if (judged && st0) {
      var okTag = q.type === "CASE" ? "已掌握" : "回答正确";
      var noTag = q.type === "CASE" ? "需再背" : "回答错误";
      verdict = '<div class="verdict show ' + (st0.correct ? "ok" : "no") + '">'
        + '<span class="tag">' + (st0.correct ? okTag : noTag) + "</span>"
        + (!st0.correct ? '<span class="hint">已加入错题本</span>' : "")
        + '<button type="button" class="btn redo-btn" data-act="redo">' + icon("refresh") + '重做</button></div>';
    }

    var inferred = q.answerStatus === "inferred", pending = q.answerStatus === "pending";
    var ansHeading = pending ? "待核对 · 不计分" : inferred ? "参考答案（AI 推算）" : q.type === "CASE" ? "参考回答要点" : "正确答案";
    var ansContent = "", summary = "";
    if (q.type === "DRAG") {
      ansContent = renderDragAnswerBoard(q, null);
    } else if (q.type === "FILL_BLANK") {
      ansContent = '<div class="plainans">' + answerText(q) + "</div>";
    } else if (q.type === "CASE") {
      ansContent = '<div class="case-ans">' + answerText(q) + "</div>";
    } else {
      // 答案总是按屏幕上的字母排列。判分后选项已标出正误，多选只需汇总字母。
      var correct = perm.map(function (oi, pos) {
        return { option: q.options[oi], display: LETTERS[pos] };
      }).filter(function (item) { return correctLetters.includes(item.option.label); });
      var compact = judged && !App.practice.recite;
      var displayLetters = correct.map(function (item) { return item.display; }).join("");
      ansContent = correct.map(function (item) {
        var o = item.option, text = plain(o.value);
        var details = (o.label === item.display ? "" : "原题 " + o.label + "　") + text;
        var showText = !compact || (correct.length === 1 && text.length && text.length <= 38 && !/<img/i.test(o.value));
        return '<div class="ansline" title="' + esc(details) + '"><b>' + item.display + "</b>"
          + (showText ? '<span>' + o.value + '</span>' : '') + '</div>';
      }).join("");
      if (displayLetters !== correctLetters.join("")) {
        ansContent += '<span class="orig-tag">' + (inferred ? "按原选项顺序 " : q.sourceNumber ? "原卷答案 " : "原题答案 ") + esc(correctLetters.join("、")) + '</span>';
      }
      if (compact && correct.length) {
        summary = '<div class="answer-summary"><h4>' + ansHeading + '</h4>' + ansContent + '</div>';
      }
    }

    var coachBlock = coachHTML(q);
    var explBlock = (q.type === "CASE" && !q.explanation)
      ? ""
      : '<h4 style="margin-top:12px">' + (coachBlock ? "原题解析" : "解析") + '</h4><div class="expl">' + (q.explanation || "本题暂无解析。") + "</div>";
    var answerBlock = '<div id="answer" class="answer' + (showingAnswer(q) ? " show" : "") + '">'
      + (summary || "<h4>" + ansHeading + "</h4>" + ansContent)
      + coachBlock
      + explBlock
      + "</div>";

    var fs = App.settings.fontSize || 0;
    var prevWrongPill = unlocked && st0 && !st0.correct ? '<span class="pill warn">上次答错 · 重练</span>' : "";
    var revPill = (q.reverseStem && App.settings.showReverseWarn) ? '<span class="pill bad">注意反向审题</span>' : "";

    var p = App.practice;
    var meta = '<h1>第 ' + (p.idx + 1) + ' 题</h1><span class="qtype-label">' + esc(TYPES[q.type] || q.type) + '</span>';
    if (q.sourceKey) {
      meta += '<span class="source-number source-file" title="' + esc(sourceLabel(q)) + '">'
        + (p.topic === "ALL" ? '<span>' + esc(q.topicName) + ' · </span>' : '')
        + esc([q.sourceName, q.sourceKey].filter(Boolean).join(" · ")) + '</span>';
    } else if (q.sourceNumber && q.topicName) {
      var source = sourceLabel(q);
      var chapter = p.topic === "ALL" ? esc(q.topicName) : "";
      var original = q.sourceNumber !== p.idx + 1 ? "原卷第 " + q.sourceNumber + " 题" : "";
      if (chapter || original) {
        meta += '<span class="source-number source-file" title="' + esc(source) + '">'
          + (chapter ? '<span>' + chapter + (original ? ' · ' : '') + '</span>' : '') + original + '</span>';
      }
    } else if (q.num && (q.num !== p.idx + 1 || p.list.length !== App.subject.questions.length || p.order !== "SEQUENCE")) {
      meta += '<span class="source-number">原题 ' + q.num + '</span>';
    }
    var alert = (q.firstStatus === "UNANSWERED" ? '<span class="pill warn">首刷未答</span>' : "") + revPill + prevWrongPill;
    if (inferred) alert += '<span class="pill warn">AI 推算答案，仅供参考</span>';
    if (pending) alert += '<span class="pill warn">题干与选项不符，暂不判分</span>';
    var fav = s.fav.includes(q.id);
    var showCheat = q.topicId && App.subject.topics && App.subject.topics.length;
    return '<section class="card" data-qtype="' + q.type + '" style="--fs:' + fs + 'px">'
      + '<div class="card-head"><div class="meta">' + meta + "</div>"
      + '<div class="toolrow">'
      + (showCheat ? '<button class="cheat-toggle" type="button" data-act="toggleCheat" aria-expanded="' + p.cheatOpen + '" title="' + esc(q.topicName) + '速记卡">' + icon("book") + '速记卡</button>' : "")
      + '<button type="button" data-act="fav" aria-pressed="' + fav + '" aria-label="' + (fav ? "取消收藏" : "收藏本题") + '" title="' + (fav ? "取消收藏" : "收藏本题") + '" class="fav-btn' + (fav ? " on" : "") + '">' + icon("star") + '</button>'
      + '</div></div>'
      + (p.cheatOpen ? cheatBannerHTML(q) : "")
      + (alert ? '<div class="q-warning">' + alert + '</div>' : '')
      + '<div class="stem">' + (q.caseStem ? '<div class="casebox">' + q.caseStem + "</div>" : "") + stemForDisplay(q) + "</div>"
      + '<div class="options">' + opts + "</div>"
      + verdict + answerBlock
      + "</section>";
  }

  function practiceHTML() {
    var p = App.practice, q = p.list[p.idx];
    var stats = answerStats(p.list);
    var emptyLabel = p.kw ? "没有找到匹配的题目" : (p.type !== "ALL" || p.topic !== "ALL" || p.source !== "ALL") ? "当前筛选下没有题目"
      : p.reviewIds ? "本次考试的错题已全部订正" : p.mode === "WRONG" ? "错题本里暂时没有题目"
      : p.mode === "FAV" ? "还没有收藏题目" : p.mode === "UNANSWERED" ? "这门科目的题目已全部作答" : "暂无可练习的题目";
    var content = q ? cardHTML(q) + answerActions(q)
      : '<section class="card empty-state">' + icon("notes") + '<h2>' + emptyLabel + '</h2>'
        + '<button class="btn tonal" data-act="' + (p.kw ? "clearSearch" : "allQuestions") + '">' + (p.kw ? "清除搜索" : "清除筛选") + '</button></section>';
    return practiceTools(stats) + '<div class="practice-grid"><article class="practice-main">' + content + '</article>' + sheetHTML(stats) + '</div>';
  }

  function showingAnswer(q) {
    var p = App.practice;
    return p.revealed == null ? p.recite || !isUnlocked(q) : p.revealed;
  }
  function answerActions(q) {
    var p = App.practice, judged = !isUnlocked(q), last = p.idx === p.list.length - 1;
    var shown = showingAnswer(q), self = q.type === "CASE" && !judged;
    var submit = !judged && ({ MULTIPLE: "submitMulti", FILL_BLANK: "submitFill", DRAG: q.dragLayout ? "submitDrag" : "" })[q.type];
    var middle = '<button type="button" class="btn" data-act="reveal" aria-expanded="' + shown + '" aria-controls="answer">'
       + (shown ? "收起答案" : "看答案") + '</button>';
    if (p.autoPending) middle = '<button type="button" class="btn hold-btn" data-act="cancelAuto">取消自动跳题</button>';
    var primary = "";
    if (self) {
      if (shown) {
        primary = '<button class="btn outline" data-self="0">需再背</button><button class="btn filled" data-self="1">已掌握</button>';
      } else {
        primary = '<button class="btn filled" data-act="reveal" aria-controls="answer" aria-expanded="false">看参考答案</button>';
      }
      middle = "";
    } else if (submit) {
      primary = '<button type="button"' + (q.type === "MULTIPLE" ? ' id="multiSubmitBtn"' : '') + ' class="btn ' + (p.recite ? 'recite-submit' : 'filled') + '" data-act="' + submit + '">'
        + (q.type === "DRAG" ? "提交配对" : "提交答案") + '</button>';
    }
    var next = "";
    if (!last) {
      var skip = !judged && (!p.recite || self);
      next = '<button class="btn ' + (skip ? 'skip' : 'filled') + '" data-act="next">' + (skip ? '跳过' : '下一题') + icon("arrowRight") + '</button>';
    } else if (judged || (p.recite && !self)) {
      next = '<button class="btn filled" data-view="progress">查看进度' + icon("arrowRight") + '</button>';
    }
    if (p.recite && submit) {
      // 背题优先连续翻阅，仍可主动提交答案。
      middle += primary;
      primary = "";
    }
    return '<footer class="question-actions">'
      + '<button class="btn previous" data-act="prev" aria-label="上一题"' + (p.idx ? '' : ' disabled') + '>' + icon("arrowLeft") + '<span>上一题</span></button>'
      + '<button type="button" class="btn sheet-btn" data-act="openDrawer" data-sheet aria-label="答题卡" aria-controls="practiceSheet">' + icon("grid") + '<span>答题卡</span></button>'
      + '<div class="answer-actions">' + middle + next + primary + '</div></footer>';
  }

  function showAnswer() {
    var p = App.practice, q = p.list[p.idx];
    if (!q) return;
    clearAutoTimer();
    p.revealed = !showingAnswer(q);
    App.render();
    var target = p.revealed ? $("#answer") : $(".practice-main .card-head");
    if (target) {
      var height = window.innerHeight - $(".topbar").offsetHeight - $(".question-actions").offsetHeight - 32;
      target.scrollIntoView({ block: target.offsetHeight > height ? "start" : "nearest" });
    }
  }

  function pauseJump() {
    if (!App.practice.autoPending) return;
    clearAutoTimer();
    var bar = $(".question-actions");
    if (bar) bar.outerHTML = answerActions(App.practice.list[App.practice.idx]);
  }


  /* ---------------- actions ---------------- */
  function syncMultiBar(q) {
    if (!q || q.type !== "MULTIPLE") return;
    var allBtn = $("#multiAllBtn");
    var countLabel = $("#multiCount");
    var cnt = App.practice.picked.length;
    if (allBtn) allBtn.textContent = (q.options.length > 0 && cnt >= q.options.length) ? "清空选择" : "全选";
    if (countLabel) countLabel.textContent = "已选 " + cnt + " 项";
    saveDraft(q);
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
      var active = App.practice.picked.indexOf(lbl) >= 0;
      b.classList.toggle("sel", active);
      b.setAttribute("aria-pressed", active);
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
        if (b.getAttribute("data-pick") !== label) return;
        var active = App.practice.picked.indexOf(label) >= 0;
        b.classList.toggle("sel", active);
        b.setAttribute("aria-pressed", active);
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
    if (!q || q.answerStatus === "pending") return;
    clearAutoTimer();
    clearDragSelection();
    var s = cur();
    drafts.delete(q);
    App.practice.revealed = null;
    var ok = isCorrect(q, App.practice.picked);
    s.answers[q.id] = { picked: App.practice.picked.slice(), correct: ok, ts: Date.now() };
    if (ok) s.wrong = s.wrong.filter(function (x) { return x !== q.id; });
    else if (s.wrong.indexOf(q.id) < 0) s.wrong.push(q.id);
    delete App.practice.redoing[q.id];
    App.practice.judged = true;
    saveProgress();
    if (ok && App.settings.autoNext && App.practice.idx + 1 < App.practice.list.length) scheduleAuto();
    App.render();
    if (!App.practice.autoPending) {
      var verdict = $(".practice-main .verdict");
      if (verdict) verdict.scrollIntoView({ block: "nearest" });
    }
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
    drafts.delete(q);
    App.practice.revealed = null;
    App.practice.redoing[q.id] = true;
    App.practice.picked = [];
    App.practice.judged = false;
    App.practice.visitId++;
    App.practice.enteredAt = Date.now();
    App.render();
  }
  document.addEventListener("input", function (e) {
    if (App.view !== "practice" || !e.target.matches("#fillInput, .fill-blank-inp")) return;
    var q = App.practice.list[App.practice.idx];
    if (!q || q.type !== "FILL_BLANK" || !isUnlocked(q)) return;
    App.practice.picked = $all("#fillInput, .fill-blank-inp").map(function (input) { return input.value; });
    saveDraft(q);
  });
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
          toast(q.fillLabels ? "请先填写" + blankLabel(q, i) : "请先填写第 " + (i + 1) + " 空");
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
    enterQuestion();
    persistPosition();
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
    var target = Math.max(0, Math.min(i, App.practice.list.length - 1));
    if (target === App.practice.idx) return;
    clearAutoTimer();
    App.practice.idx = target;
    enterQuestion();
    persistPosition();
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
        saveDraft(q);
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
          if (!d || !d.subjects || typeof d.subjects !== "object" || Array.isArray(d.subjects)) throw new Error("bad");
          var imported = App.bank.subjects.filter(function (s) { return Object.hasOwn(d.subjects, s.id); });
          if (!imported.length) throw new Error("empty");
          var recoverPosition = false;
          // 先校验并在副本中合并，损坏的文件不能留下半份记录。
          var next = structuredClone(App.data);
          imported.forEach(function (subject) {
            var k = subject.id, t = d.subjects[k];
            if (!t || typeof t !== "object" || Array.isArray(t) ||
                (t.answers && (typeof t.answers !== "object" || Array.isArray(t.answers))) ||
                ![t.fav, t.wrong, t.exams].every(function (v) { return v == null || Array.isArray(v); })) throw new Error("bad");
            var mine = next.subjects[k] || { answers: {}, fav: [], wrong: [], index: 0, exams: [] };
            next.subjects[k] = mine;
            var ids = new Set(subject.questions.map(function (q) { return q.id; }));
            var wrong = new Set(mine.wrong || []);
            mine.answers = mine.answers || {};
            Object.keys(t.answers || {}).forEach(function (id) {
              if (!ids.has(Number(id))) return;
              var answer = t.answers[id];
              if (!answer || !Array.isArray(answer.picked) || typeof answer.correct !== "boolean") throw new Error("answer");
              mine.answers[id] = answer;
              if (answer.correct) wrong.delete(Number(id));
              else wrong.add(Number(id));
            });
            // 考试留空也会进入错题本，即使之前有练习答对的记录。
            (t.wrong || []).forEach(function (id) { if (ids.has(id)) wrong.add(id); });
            mine.wrong = Array.from(wrong);
            mine.fav = Array.from(new Set((mine.fav || []).concat(t.fav || []))).filter(function (id) { return ids.has(id); });
            var byTime = new Map();
            (mine.exams || []).concat(t.exams || []).forEach(function (exam) {
              if (!exam || !Number.isFinite(exam.ts)) throw new Error("exam");
              byTime.set(exam.ts, exam);
            });
            mine.exams = Array.from(byTime.values()).sort(function (a, b) { return b.ts - a.ts; }).slice(0, 30);
            // 已在刷的本轮优先，首次导入可直接恢复原来的题序和位置。
            if (!mine.index && Number.isInteger(t.index) && t.index >= 0 && t.index < ids.size) {
              mine.index = t.index;
              if (k === App.subject.id && !mine.random && App.practice.mode === "SEQUENCE") recoverPosition = true;
            }
            if (!mine.random && t.random && Array.isArray(t.random.ids) && Number.isFinite(t.random.seed)) {
              mine.random = t.random;
              if (!mine.random.positions || typeof mine.random.positions !== "object" || Array.isArray(mine.random.positions)) {
                mine.random.positions = {};
              }
              if (k === App.subject.id && mine.random.active) recoverPosition = true;
            }
          });
          imported.forEach(function (subject) {
            subject.questions.forEach(function (q) { if (d.subjects[subject.id].answers?.[q.id]) drafts.delete(q); });
            if (App.examResult && App.examResult.sid === subject.id) {
              App.examResult = null;
              if (App.view === "examResult") App.view = "examConfig";
            }
          });
          App.data = next;
          saveProgress();
          closeModal();
          if (recoverPosition) restorePractice();
          buildList(recoverPosition);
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

  function resetPractice(type, clearFavorites) {
    var p = App.practice, s = cur(), all = type === "ALL";
    App.subject.questions.forEach(function (q) { if (all || q.type === type) drafts.delete(q); });
    var current = p.list[p.idx];
    if (all) {
      if (App.examResult && App.examResult.sid === App.subject.id) {
        App.examResult = null;
        if (App.view === "examResult") App.view = "examConfig";
      }
      App.data.subjects[App.subject.id] = { answers: {}, fav: [], wrong: [], index: 0, exams: [] };
      restorePractice();
      p.redoing = {};
    } else {
      var ids = new Set(App.subject.questions.filter(function (q) { return q.type === type; }).map(function (q) { return q.id; }));
      if (!ids.size) return;
      ids.forEach(function (id) {
        delete s.answers[id];
        delete p.redoing[id];
      });
      s.wrong = s.wrong.filter(function (id) { return !ids.has(id); });
      if (clearFavorites) s.fav = s.fav.filter(function (id) { return !ids.has(id); });
      if (s.random && s.random.positions) {
        Object.keys(s.random.positions).forEach(function (key) {
          if (key.startsWith('["' + type + '",')) delete s.random.positions[key];
        });
      }
    }
    saveProgress();
    // 重置一种题型不挪动其他题型的书签或本轮顺序。
    if (all || p.type === "ALL" || p.type === type) {
      buildList(all || p.type === type, !all && current && current.type !== type);
    }
    App.render();
    toast(all ? "已重置当前科目" : "已重置" + TYPES[type] + "记录");
  }

  function updateSetting(key, value) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) return;
    App.settings[key] = value;
    saveSettings(key);
    if (key === "eye") { applyTheme(value); return; }
    if (key === "showExtraBanks" && !value && App.subject.extra) {
      setSubject(visibleSubjects()[0]);
      return;
    }
    if (key === "showSearch") {
      document.documentElement.classList.toggle("searching", !!App.practice.kw);
      applySearchVis(value);
      return;
    }
    if (key === "shuffleOptions") App.practice.visitId++;
    if (key === "autoNext" && !value) clearAutoTimer();
    if (key === "roundSize" && App.practice.order !== "SEQUENCE") buildList(true, true);
    if (key === "examCount" || key === "examMinutes") {
      if (App._syncExamDefaults) App._syncExamDefaults(key);
      if (App.view !== "examConfig") return;
    }
    if (key === "fontSize") {
      var card = $(".card[data-qtype], .exam-result");
      if (card) card.style.setProperty("--fs", value + "px");
      return;
    }
    if (["autoNextDelay", "multiAutoSubmit", "multiAutoSubmitSec", "examAutoNext"].indexOf(key) >= 0) return;
    App.render();
  }

  function settingsModal() {
    if (App.practice.autoPending) { clearAutoTimer(); App.render(); }
    $("#toast").classList.remove("show");
    window.QuizSettings.open({
      App: App, esc: esc, icon: icon, TYPES: TYPES, subjects: visibleSubjects,
      selectSubject: App.selectSubject, update: updateSetting, reset: resetPractice,
      exportRecords: exportRecords, importRecords: function () { ensureImportInput().click(); }
    });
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
    stage.dataset.view = view;
    document.body.dataset.view = view;
    $(".topbar").hidden = view === "examRun";
    updateBankSwitch();
    if (view === "practice") {
      stage.innerHTML = practiceHTML();
      renderNumbers();
    } else if (App.Views[view]) {
      stage.innerHTML = App.Views[view].render();
      if (App.Views[view].after) App.Views[view].after();
    }
    if (App.subject) document.title = shortSubName(App.subject) + " · 本地题库";
    $all("[data-sid]").forEach(function (b) {
      b.classList.toggle("on", App.subject && b.getAttribute("data-sid") === App.subject.id);
    });
    $all("#viewSwitch button").forEach(function (b) {
      var v = b.getAttribute("data-view");
      var active = v === App.view || (v === "examConfig" && App.view.startsWith("exam"));
      b.classList.toggle("on", active);
      if (active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    var eyeBtn = $('[data-act="eye"]');
    if (eyeBtn) eyeBtn.classList.toggle("on", !!App.settings.eye);
  };

  function refreshPracticeRecords(changedIds, passive) {
    var p = App.practice, current = p.list[p.idx];
    changedIds.forEach(function (id) { delete p.redoing[id]; });
    App.subject.questions.forEach(function (q) { if (changedIds.has(q.id)) drafts.delete(q); });
    if (current && changedIds.has(current.id)) {
      clearAutoTimer();
      clearDragSelection();
      p.picked = [];
      p.judged = false;
      p.revealed = null;
    }
    if (["WRONG", "UNANSWERED", "FAV", "WEAK"].includes(p.mode)) buildList(false, true, passive);
  }

  App.setView = function (name, options) {
    if (App.view === name) return;
    if ($("#lightbox").open) closeLightbox();
    document.body.classList.remove("drawer-open", "sheet-open");
    window.scrollTo(0, 0);
    clearAutoTimer();
    clearDragSelection();
    if (name === "examResult" && !(options && options.review) && App.examResult && App.examResult.sid === App.subject.id) {
      // 实际作答的题使用新判分。试卷留空的题仍沿用原来的练习记录。
      var answered = App.examResult.review.filter(function (item) { return !item.blank; });
      refreshPracticeRecords(new Set(answered.map(function (item) { return item.q.id; })));
    }
    App.view = name;
    App.render();
  };

  App.selectSubject = function (sid) {
    var s = App.bank.subjects.find(function (item) { return item.id === sid; });
    if (!s) return;
    setSubject(s);
    window.scrollTo(0, 0);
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
        saveSettings("subjectId");
        App.practice.topic = "ALL";
      }
    }
    if (opts.mode) {
      App.practice.mode = opts.mode;
      App.practice.order = ORDERS[opts.mode] ? opts.mode : ORDERS[opts.order] ? opts.order : "SEQUENCE";
    }
    if (opts.type) App.practice.type = opts.type;
    if (opts.topic) App.practice.topic = opts.topic;
    App.practice.source = opts.source || "ALL";
    if (typeof opts.kw === "string") {
      App.practice.kw = opts.kw;
      $("#search").value = opts.kw;
      document.documentElement.classList.toggle("searching", !!opts.kw);
    }
    App.practice.reviewIds = Array.isArray(opts.ids) ? new Set(opts.ids) : null;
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

    var t = e.target.closest ? e.target.closest("[data-act],[data-mode],[data-type],[data-topic],[data-source],[data-pick],[data-jump],[data-toggle],[data-num],[data-self],button[data-view],[data-sid],[data-start],[data-practice-type],[data-range],.lightbox,.modal-wrap") : null;
    if (!t) return;
    if (t.closest(".pick-menu")) closeMenus();

    if (t.classList.contains("lightbox")) return closeLightbox();
    if (t.classList.contains("modal-wrap") && e.target === t) { closeModal(); return; }

    var act = t.getAttribute("data-act");
    if (act) {
      if (act === "openDrawer") {
        $("#toast").classList.remove("show");
        document.body.classList.toggle("sheet-open", t.hasAttribute("data-sheet"));
        document.body.classList.add("drawer-open");
        if (t.hasAttribute("data-sheet")) {
          pauseJump();
          renderNumbers();
          $(".sheet-close").focus({ preventScroll: true });
        }
        return;
      }
      if (act === "closeDrawer") return closePracticeSheet();
      if (act === "settings") { closePracticeSheet(); return settingsModal(); }
      if (act === "shortcuts") {
        closePracticeSheet();
        $("#shortcuts").showModal(); return;
      }
      if (act === "exportMd") { closePracticeSheet(); return exportMarkdown(); }
      if (act === "doSearch") { if (App._runSearch) App._runSearch(); return; }
      if (act === "expandSearch") {
        pauseJump();
        document.documentElement.classList.add("searching");
        $("#search").focus();
        return;
      }
      if (act === "clearSearch") {
        $("#toast").classList.remove("show");
        document.documentElement.classList.remove("searching");
        $("#search").value = "";
        if (App.practice.kw) { App.practice.kw = ""; buildList(true); App.render(); }
        return;
      }
      if (act === "allQuestions") {
        App.setPractice({ mode: App.practice.order, type: "ALL", topic: "ALL", kw: "" });
        window.scrollTo(0, 0);
        return;
      }
      if (act === "eye") {
        updateSetting("eye", !App.settings.eye);
        return;
      }
      if (act === "home") { App.setView("practice"); return; }
      if (act === "prev") return go(-1);
      if (act === "next") return go(1);
      if (act === "fav") return toggleFav();
      if (act === "redo") return redoCurrent();
      if (act === "reshuffle") {
        newRound();
        buildList(true);
        App.render();
        toast("已重新打乱题目顺序");
        return;
      }
      if (act === "recite") {
        clearAutoTimer();
        App.practice.recite = !App.practice.recite;
        App.practice.revealed = null;
        return App.render();
      }
      if (act === "toggleCheat") { clearAutoTimer(); App.practice.cheatOpen = !App.practice.cheatOpen; return App.render(); }
      if (act === "reveal") return showAnswer();
      if (act === "submitFill") return submitFill();
      if (act === "submitDrag") return submitDrag();
      if (act === "toggleAllMulti") {
        if (e.detail > 0) t.blur();
        return toggleAllMulti();
      }
      if (act === "submitMulti") {
        if (!App.practice.picked.length) return toast("先选选项");
        return commit();
      }
      if (act === "cancelAuto") return cancelAuto();
    }
    if (t.hasAttribute("data-range")) {
      pauseJump();
      var dest = t.classList.contains("range-prev") ? ".range-prev" : t.classList.contains("range-next") ? ".range-next" : "#rangeTrigger";
      renderNumbers(Number(t.dataset.range));
      var focus = $(dest);
      if (!focus || focus.disabled) focus = $("#rangeTrigger");
      if (focus) focus.focus({ preventScroll: true });
      return;
    }
    if (t.dataset.start || t.dataset.practiceType) {
      App.setPractice({ mode: t.dataset.start || App.practice.order, order: App.practice.order, type: t.dataset.practiceType || "ALL", topic: "ALL", kw: "" });
      window.scrollTo(0, 0);
      return;
    }
    var p = App.practice;
    var mode = t.dataset.mode, type = t.dataset.type, topic = t.dataset.topic, sourceId = t.dataset.source;
    if (mode === "EXAM_WRONG") return;
    if (mode || type || topic || sourceId) {
      if (mode && ORDERS[mode]) {
        if (mode === p.order) return;
        if (practiceScope() === "ALL") p.mode = mode;
        p.order = mode;
      } else if (mode) {
        if (mode === "ALL" && practiceScope() === "ALL" && !p.reviewIds) return;
        p.mode = mode === "ALL" ? p.order : mode;
        p.reviewIds = null;
      } else if (type) {
        if (type === p.type) return;
        p.type = type;
      } else if (sourceId) {
        if (sourceId === p.source) return;
        p.source = sourceId;
      } else {
        if (topic === p.topic) return;
        p.topic = topic;
      }
      buildList(true);
      App.render();
      window.scrollTo(0, 0);
      return;
    }
    var pickL = t.getAttribute("data-pick");
    if (pickL) {
      // 鼠标选择后 Enter 应当提交多选。用 Tab 定位选项则保留按钮的原生 Enter 行为。
      if (e.detail > 0) t.blur();
      return pick(pickL);
    }
    var jumpTo = t.getAttribute("data-jump");
    if (jumpTo != null && jumpTo !== "") { closePracticeSheet(); return jump(parseInt(jumpTo, 10)); }
    var self = t.getAttribute("data-self");
    if (self != null) return selfJudge(self === "1");
    var view = t.getAttribute("data-view");
    if (view) return App.setView(view);
    var sid = t.getAttribute("data-sid");
    if (sid) {
      document.body.classList.remove("drawer-open");
      if (sid !== App.subject.id) App.selectSubject(sid);
    }
  });

  document.addEventListener("click", function (e) {
    var img = e.target.closest ? e.target.closest(".stem img,.answer img,.casebox img,.review .qtext img,.review-opt img") : null;
    if (!img || img.closest(".drag-crop")) return;
    openLightbox(img.src);
  }, true);

  document.addEventListener("keydown", function (e) {
    if ($("#shortcuts").open || $(".pick-menu:popover-open")) return;
    if (e.key === "Escape") {
      if ($("#lightbox").open) { e.preventDefault(); return closeLightbox(); }
      if ($("#modal").classList.contains("show")) { closeModal(); return; }
      if (document.body.classList.contains("drawer-open")) return closePracticeSheet();
    }
    if (App.view !== "practice") return;
    if (e.key === "Tab" && document.body.classList.contains("sheet-open")) {
      var buttons = $all("#practiceSheet button:enabled").filter(function (el) { return el.offsetWidth; });
      var first = buttons[0], last = buttons[buttons.length - 1];
      if (first && (!$("#practiceSheet").contains(e.target) || (e.shiftKey ? e.target === first : e.target === last))) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
      return;
    }
    // Tab 交给浏览器处理，键盘用户可以移出填空区，继续访问设置、答题卡等控件。
    if (e.defaultPrevented || e.isComposing || document.body.classList.contains("drawer-open")) return;
    if (e.key === "Enter" && e.target.matches("button,summary")) return;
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
    if (!q) return;
    if (k.toLowerCase() === "s") return showAnswer();
    if (e.shiftKey && k.toLowerCase() === "b") { toggleFav(); return; }
    if (e.shiftKey && k.toLowerCase() === "d") { $('[data-act="recite"]').click(); return; }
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
      if (!isUnlocked(q) || (App.practice.recite && q.type !== "CASE" && !App.practice.picked.length)) {
        var next = $(".question-actions [data-act=next], .question-actions [data-view=progress]");
        if (next) next.click();
      } else if (q.type === "MULTIPLE") {
        if (App.practice.picked.length) commit();
        else toast("请先选择答案");
      } else if (q.type === "FILL_BLANK") submitFill();
      else if (q.type === "DRAG" && q.dragLayout) submitDrag();
      else if (q.type === "CASE" && !showingAnswer(q)) showAnswer();
      return;
    }
    if (k === "ArrowRight") { e.preventDefault(); go(1); }
    if (k === "ArrowLeft") { e.preventDefault(); go(-1); }
  });

  function applyTheme(dark) {
    document.documentElement.classList.toggle("dark", !!dark);
    var meta = $("#themeColor");
    if (meta) meta.setAttribute("content", dark ? "#111318" : "#f0f4f9");
    var eye = $('[data-act="eye"]');
    eye.innerHTML = icon(dark ? "light" : "dark");
    eye.title = dark ? "切换浅色模式" : "切换深色模式";
    eye.setAttribute("aria-label", eye.title);
    eye.classList.toggle("on", dark);
  }
  function applySearchVis(on) {
    document.documentElement.classList.toggle("show-search", !!on);
  }

  /* ---------------- boot ---------------- */
  // 一个浏览器只占用一条长连接，更多标签页排队接管，不占满本机 HTTP 连接池。
  function followDesktopSession() {
    if (!window.EventSource || location.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(location.hostname)) return;
    var controller = null;
    function open() {
      if (controller) return;
      controller = new AbortController();
      var signal = controller.signal;
      function hold() {
        if (signal.aborted) return;
        var stream = new EventSource("/__session");
        return new Promise(function (release) {
          signal.addEventListener("abort", function () {
            stream.close();
            release();
          }, { once: true });
        });
      }
      if (navigator.locks) {
        navigator.locks.request("hcip3.desktop", { signal: signal }, hold).catch(function () {
          if (!signal.aborted) hold();
        });
      } else hold();
    }
    window.addEventListener("pagehide", function () {
      if (controller) controller.abort();
      controller = null;
    });
    window.addEventListener("pageshow", open);
    open();
  }

  App.boot = function () {
    window.addEventListener("scroll", alignMenu, { passive: true });
    window.addEventListener("resize", fitPracticeSheet);
    $("#lightbox").addEventListener("cancel", function () {
      this.classList.remove("show");
    });
    followDesktopSession();
    $all("[data-icon]").forEach(function (el) { el.outerHTML = icon(el.dataset.icon); });
    loadSettings();
    loadProgress();
    App.sessionStart = Date.now();
    applyTheme(!!App.settings.eye);
    applySearchVis(!!App.settings.showSearch);

    setInterval(function () {
      var el = $("#sessionTime");
      if (el) el.textContent = fmtSec((Date.now() - App.sessionStart) / 1000);
    }, 1000);

    var controller = new AbortController();
    var bankRequest = fetch("bank.json", { cache: "no-cache", signal: controller.signal }).then(function (r) {
      App.desktop = r.headers.get("X-Quiz-Desktop") === "1";
      App.generation = r.headers.get("X-Quiz-Generation");
      App.bankStamp = r.headers.get("Last-Modified") || r.headers.get("ETag");
      if (!r.ok) throw new Error("找不到题库文件");
      return r.json();
    });
    if (location.hostname === "jiangxian349.github.io" && window.QuizUpdate?.loadOnlineBank) {
      bankRequest = window.QuizUpdate.loadOnlineBank(bankRequest, controller);
    }
    bankRequest.then(function (bank) {
      App.bank = bank;
      loadProgress();
      var vis = visibleSubjects();
      var savedSub = App.settings.subjectId
        ? vis.filter(function (x) { return x.id === App.settings.subjectId; })[0]
        : null;
      App.subject = savedSub || vis[0] || bank.subjects[0];
      App.practice.recite = !!(App.subject && App.subject.defaultRecite);
      restorePractice();
      buildList(true, false, true);
      App.render();

      var search = $("#search");
      function runSearch() {
        if (App.view !== "practice") return;
        var kw = search.value.trim();
        search.blur();
        if (kw === App.practice.kw) return;
        App.practice.kw = kw;
        buildList(true);
        App.render();
        window.scrollTo(0, 0);
      }
      App._runSearch = runSearch;
      search.addEventListener("focus", pauseJump);
      search.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          e.preventDefault();
          $(".search-close").click();
          return;
        }
        if (e.key !== "Enter") return;
        if (e.isComposing) return;
        runSearch();
      });
      search.addEventListener("search", function () {
        if (!search.value.trim() && App.practice.kw) {
          App.practice.kw = "";
          buildList(true);
          App.render();
        }
      });
      // 翻页和答题时已即时保存。关闭旧标签页时不要再用旧副本覆盖另一页的进度。
      window.addEventListener("storage", function (e) {
        if (e.key !== KEY.progress) return;
        var old = cur(), p = App.practice;
        loadProgress();
        var latest = cur();
        var changed = new Set();
        App.subject.questions.forEach(function (q) {
          if (JSON.stringify(old.answers[q.id]) !== JSON.stringify(latest.answers[q.id])) changed.add(q.id);
        });
        var recordsChanged = changed.size || String(old.fav) !== String(latest.fav) || String(old.wrong) !== String(latest.wrong);
        var historyChanged = JSON.stringify(old.exams) !== JSON.stringify(latest.exams);
        var switched = p.order === "RANDOM" && (!latest.random || p.randomSeed !== latest.random.seed);
        var current = p.list[p.idx], active = document.activeElement;
        var focus = active.matches("#fillInput,.fill-blank-inp") ? [active.id, active.selectionStart, active.selectionEnd] : null;
        if (switched) {
          // 仅其他页主动换批或重置整科才替换本页的题序，普通翻页互不打扰。
          App.subject.questions.forEach(function (q) { if (!latest.random || changed.has(q.id)) drafts.delete(q); });
          restorePractice();
          p.redoing = {};
          buildList(true, false, true);
        } else if (recordsChanged) refreshPracticeRecords(changed, true);
        if (historyChanged && App.examResult && App.examResult.sid === App.subject.id &&
            !latest.exams.some(function (item) { return item.ts === App.examResult.ts; })) {
          App.examResult = null;
          if (App.view === "examResult") App.view = "examConfig";
        }
        if ((switched || recordsChanged) && (App.view === "practice" || App.view === "progress")) {
          App.render();
          if (focus && current === p.list[p.idx]) {
            var input = document.getElementById(focus[0]);
            if (input && !input.disabled) {
              input.focus({ preventScroll: true });
              input.setSelectionRange(focus[1], focus[2]);
            }
          }
        } else if ((historyChanged && App.view === "examConfig") || ((recordsChanged || historyChanged) && App.view === "examResult")) {
          App.render();
        }
        if (recordsChanged && $("#modal.show")) window.QuizSettings.refreshRecords();
      });
      App._bootHooks.forEach(function (fn) { try { fn(); } catch (e) {} });
    }).catch(function (err) {
      console.error(err);
      var repair = App.desktop && window.QuizUpdate;
      $("#stage").innerHTML = '<div class="card"><div class="empty"><p>题库加载失败。'
        + (repair ? '可以从 GitHub 检查并补齐文件。' : '请检查网络后重试。') + '</p><br>'
        + '<button class="btn tonal" type="button" id="retryBank">' + icon("refresh") + (repair ? "检查更新" : "重新加载") + '</button></div></div>';
      $("#retryBank").onclick = function () { if (repair) window.QuizUpdate.open(); else location.reload(); };
    });
  };

  App.hasDrafts = function () {
    return !!App.bank?.subjects?.some(function (s) { return s.questions.some(function (q) { return drafts.has(q); }); });
  };

  App.util = {
    $: $, $all: $all, esc: esc, plain: plain, answerLetters: answerLetters, sourceLabel: sourceLabel, normText: normText,
    fillParts: fillParts, fillInputAttrs: fillInputAttrs, blankLabel: blankLabel, matchOneBlank: matchOneBlank, extractFillValues: extractFillValues,
    parseDragPairs: parseDragPairs, dragAnswerMap: dragAnswerMap, pickedToDragMap: pickedToDragMap,
    dragMapToPicked: dragMapToPicked, dragPairsDisplay: dragPairsDisplay, stemForDisplay: stemForDisplay,
    renderDragBoard: renderDragBoard, renderDragAnswerBoard: renderDragAnswerBoard, nextEmptySlot: nextEmptySlot,
    isCorrect: isCorrect, answerText: answerText, toast: toast, icon: icon, closeModal: closeModal,
    st: st, cur: cur, saveProgress: saveProgress, saveSettings: saveSettings, TYPES: TYPES, LETTERS: LETTERS,
    hashStr: hashStr, shuffle: shuffle, randomPerm: randomPerm, fmtSec: fmtSec, permFor: permFor, todayTag: todayTag, coachHTML: coachHTML
  };

  window.App = App;
})();
