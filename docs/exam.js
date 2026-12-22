(function () {
  "use strict";
  var App = window.App;
  var U = App.util;
  var KEY = "hcip3.exam";
  var timer = null;
  var examAutoTimer = null;
  var cfg = { count: null, minutes: null, types: null, shuffle: null };
  var examDragSel = { left: null, slot: null };
  var examVisitId = 1;
  var examPermCache = { qid: null, visitId: 0, shuffle: null, perm: null };
  var examLastPerm = {};
  var examDragOrderCache = { qid: null, visitId: 0, shuffle: null, order: null };
  var examLastDragOrder = {};

  var AUTO_TYPES = ["SINGLE", "MULTIPLE", "JUDGE", "FILL_BLANK", "DRAG"];

  function subjectById(id) {
    return (App.bank.subjects || []).filter(function (s) { return s.id === id; })[0];
  }
  function examQuestions(ex) {
    var s = subjectById(ex.sid);
    if (!s) return [];
    var map = {};
    s.questions.forEach(function (q) { map[q.id] = q; });
    return ex.ids.map(function (id) { return map[id]; }).filter(Boolean);
  }
  function saveExam(ex) { try { localStorage.setItem(KEY, JSON.stringify(ex)); } catch (e) {} }
  function loadExam() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function clearExam() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function clearExamAuto() {
    if (examAutoTimer) { clearTimeout(examAutoTimer); examAutoTimer = null; }
  }
  function cfgState() {
    if (!cfg.types) {
      cfg.types = AUTO_TYPES.slice();
      cfg.count = App.settings.examCount;
      cfg.minutes = App.settings.examMinutes;
      cfg.shuffle = true;
    }
    return cfg;
  }
  App._syncExamDefaults = function () {
    cfg.count = App.settings.examCount;
    cfg.minutes = App.settings.examMinutes;
  };
  function remaining(ex) {
    if (!ex.minutes) return null;
    return Math.round((ex.endsAt - Date.now()) / 1000);
  }
  function usedSec(ex) { return Math.round((Date.now() - ex.startedAt) / 1000); }

  function examPermFor(ex, q) {
    var n = q.options.length, arr = [];
    for (var i = 0; i < n; i++) arr.push(i);
    if (!ex.shuffle || n < 2 || q.type === "JUDGE") return arr;
    if (examPermCache.qid === q.id && examPermCache.visitId === examVisitId && examPermCache.shuffle === true && examPermCache.perm && examPermCache.perm.length === n) {
      return examPermCache.perm;
    }
    var out = U.randomPerm(n, examLastPerm[q.id] || null);
    examPermCache = { qid: q.id, visitId: examVisitId, shuffle: true, perm: out };
    examLastPerm[q.id] = out;
    return out;
  }
  function examDragOrderFor(ex, q) {
    var L = q && q.dragLayout && q.dragLayout.left ? q.dragLayout.left.length : 0;
    var base = [];
    for (var i = 1; i <= L; i++) base.push(i);
    if (!ex.shuffle || L < 2) return base;
    if (examDragOrderCache.qid === q.id && examDragOrderCache.visitId === examVisitId && examDragOrderCache.shuffle === true && examDragOrderCache.order && examDragOrderCache.order.length === L) {
      return examDragOrderCache.order;
    }
    var prev = examLastDragOrder[q.id] || null;
    var perm0 = U.randomPerm(L, prev ? prev.map(function (x) { return x - 1; }) : null);
    var order = perm0.map(function (x) { return x + 1; });
    examDragOrderCache = { qid: q.id, visitId: examVisitId, shuffle: true, order: order };
    examLastDragOrder[q.id] = order;
    return order;
  }

  /* ============ 配置 ============ */
  App.Views.examConfig = {
    render: function () {
      clearExamAuto();
      var c = cfgState();
      var pending = loadExam();
      if (pending && pending.minutes && pending.endsAt && pending.endsAt <= Date.now()) {
        clearExam();
        pending = null;
      }
      var s = U.cur();
      var availTypes = AUTO_TYPES.filter(function (t) {
        return App.subject.questions.some(function (q) { return q.type === t; });
      });
      if (availTypes.length && !availTypes.some(function (t) { return c.types.indexOf(t) >= 0; })) {
        c.types = AUTO_TYPES.slice();
      }
      var showTypes = availTypes.length ? availTypes : AUTO_TYPES;
      var chips = showTypes.map(function (t) {
        return '<button data-etype="' + t + '" class="' + (c.types.indexOf(t) >= 0 ? "on" : "") + '">' + U.TYPES[t] + "</button>";
      }).join("");
      var pool = App.subject.questions.filter(function (q) { return c.types.indexOf(q.type) >= 0; }).length;
      var hasCase = App.subject.questions.some(function (q) { return q.type === "CASE"; });
      var noteTxt = hasCase
        ? "客观题支持自动判分；案例题为主观口述题，请回到「练习」页背诵。"
        : "全部 5 种题型（含配对题、多空填空题）均支持在线作答与自动判分。";

      var history = "";
      if (s.exams && s.exams.length) {
        history = '<section class="panel" style="margin-top:14px"><h3>最近考试 <span>' + s.exams.length + ' 次</span></h3>' + s.exams.slice(0, 8).map(function (e) {
          var d = new Date(e.ts);
          var t = d.getMonth() + 1 + "/" + d.getDate() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
          return '<div class="minirow" style="font-size:12.5px;padding:3px 0"><span>' + t + " · " + e.total + "题</span><span>得分 <b>" + e.score + "</b>（" + e.rate + "%）</span></div>";
        }).join("") + "</section>";
      }

      var pendingSub = pending ? subjectById(pending.sid) : null;
      var resume = pending
        ? '<div class="panel" style="margin-bottom:14px;border-color:var(--accent);background:var(--accent-soft)">'
          + '<div style="font-size:13.5px">有一场未交卷的考试（<b>' + U.esc(pendingSub ? pendingSub.name : pending.sid) + "</b>）：<b>" + pending.ids.length + " 题</b>"
          + (pending.minutes ? "，剩余 " + U.fmtSec(Math.max(0, remaining(pending))) : "，不限时") + "</div>"
          + '<div class="btnrow" style="margin-top:8px"><button data-act="examResume" class="on">继续考试</button><button data-act="examDiscard">放弃这场</button></div></div>'
        : "";

      return '<div class="config">' + resume
        + '<div class="card">'
        + "<h2>模拟考试</h2>"
        + '<p class="sub">' + U.esc(App.subject.name) + " · 共 " + App.subject.questions.length + " 题；当前题型可选 " + pool + " 题。交卷后自动判分，错题自动进错题本。</p>"
        + '<div class="field"><label>抽题数量</label><div class="ctl"><input type="number" id="cfgCount" min="1" max="999" step="5" value="' + c.count + '"><span class="unit">题</span></div></div>'
        + '<div class="field"><label>考试时长</label><div class="ctl"><input type="number" id="cfgMinutes" min="0" max="600" step="5" value="' + c.minutes + '"><span class="unit">分钟（0 = 不限时）</span></div></div>'
        + '<div class="field"><label>题型</label><div class="ctl"><div class="btnrow" id="cfgTypes">' + chips + "</div></div></div>"
        + '<div class="field"><label>选项乱序</label><div class="ctl"><button class="switch ' + (c.shuffle ? "on" : "") + '" data-toggle="examShuffle"></button><span class="unit">考试内每题单独乱序</span></div></div>'
        + '<div class="field"><label>说明</label><div class="ctl"><span class="unit">' + noteTxt + "</span></div></div>"
        + '<button class="start" data-act="examStart">开始考试</button>'
        + "</div>" + history + "</div>";
    }
  };

  /* ============ 考试中 ============ */
  function answerOf(ex, qid) { return ex.answers[qid] || null; }

  function examCard(ex, q, idx, total) {
    var a = answerOf(ex, q.id);
    var picked = (a && a.picked) || [];
    var marks = ex.marks || {};
    var perm = examPermFor(ex, q);

    var opts = "";
    if (q.type === "DRAG") {
      opts = U.renderDragBoard(q, {
        map: U.pickedToDragMap(picked),
        locked: false,
        showGrade: false,
        selectedLeft: examDragSel.left,
        selectedSlot: examDragSel.slot,
        shuffle: !!ex.shuffle,
        leftOrder: examDragOrderFor(ex, q),
        scope: "exam"
      });
    } else if (q.type === "FILL_BLANK") {
      var parts = U.fillParts(q);
      var vals = U.extractFillValues(picked, parts.length);
      if (parts.length > 1) {
        opts = '<div class="fillmulti"><div class="fillmulti-grid">'
          + parts.map(function (_, i) {
            return '<div class="fillslot"><label for="examFill_' + i + '">空 ' + (i + 1) + "</label>"
              + '<input id="examFill_' + i + '" class="exam-fill-inp" data-blank-idx="' + i + '" enterkeyhint="' + (i < parts.length - 1 ? "next" : "done") + '" placeholder="第 ' + (i + 1) + ' 空" value="' + U.esc(vals[i] || "") + '"></div>';
          }).join("")
          + '</div><div class="keyhint" style="text-align:left;margin-top:2px">输入自动保存，不需要提交</div></div>';
      } else {
        opts = '<div class="fillrow"><input id="examFill" class="exam-fill-inp" data-blank-idx="0" enterkeyhint="done" placeholder="填入答案（自动保存，不区分大小写/空格）" value="' + U.esc(vals[0] || "") + '"></div>';
      }
    } else {
      perm.forEach(function (oi, pos) {
        var o = q.options[oi];
        var label = U.LETTERS[pos];
        var sel = picked.indexOf(o.label) >= 0;
        var imgMatch = o.value.match(/<img[^>]+src="([^"]+)"/i);
        var zoomBtn = imgMatch ? '<span class="zoom-chip" data-zoom-img="' + U.esc(imgMatch[1]) + '" title="放大图片">🔍</span>' : "";
        opts += '<button class="opt' + (sel ? " sel" : "") + '" data-epick="' + U.esc(o.label) + '">'
          + '<span class="k">' + label + '</span><span class="v">' + o.value + "</span>" + zoomBtn + "</button>";
      });
      if (q.type === "MULTIPLE") {
        var allPicked = q.options.length > 0 && picked.length >= q.options.length;
        opts += '<div class="multi-actions exam-multi">'
          + '<button type="button" class="multi-all-btn" data-act="examToggleAllMulti">' + (allPicked ? "清空选择" : "全选") + "</button>"
          + '<span class="multi-note">已选 ' + picked.length + " / " + q.options.length + " 项 · 自动保存</span>"
          + "</div>";
      }
    }

    var fs = App.settings.fontSize || 0;
    return '<div class="card" style="--fs:' + fs + 'px">'
      + '<div class="card-head"><div class="meta">'
      + '<span class="pill">' + U.TYPES[q.type] + "</span>"
      + '<span class="num">#' + (q.num || "") + "</span><span>第 " + (idx + 1) + " / " + total + " 题</span>"
      + (marks[q.id] ? '<span class="pill gray">已标记</span>' : "")
      + '<span class="pill gray" id="examAnsPill" style="' + (a ? "" : "display:none") + '">已作答</span>'
      + "</div>"
      + '<div class="toolrow">'
      + '<button data-act="examMark">' + (marks[q.id] ? "取消标记" : "标记") + "</button>"
      + "</div></div>"
      + '<div class="stem">' + (q.caseStem ? '<div class="casebox">' + q.caseStem + "</div>" : "") + U.stemForDisplay(q) + "</div>"
      + '<div class="options">' + opts + "</div>"
      + "</div>";
  }

  function examRail(ex, qs) {
    var cells = qs.map(function (q, i) {
      var a = answerOf(ex, q.id);
      var cls = a ? "ok" : "";
      if ((ex.marks || {})[q.id]) cls += " mark";
      if (i === ex.idx) cls += " cur";
      return '<button class="' + cls + '" data-exjump="' + i + '">' + (q.num || i + 1) + "</button>";
    }).join("");
    var answered = qs.filter(function (q) { return answerOf(ex, q.id); }).length;
    var marked = Object.keys(ex.marks || {}).length;
    return '<div class="drawer-mask" data-act="closeDrawer"></div>'
      + '<aside class="rail"><div class="drawer-bar"><b>考试答题卡</b><button type="button" data-act="closeDrawer">完成 ✕</button></div>'
      + '<section class="panel"><h3>答题卡 <span id="examAnsStat">' + answered + "/" + qs.length + " 已答</span></h3>"
      + '<div class="pbar"><i id="examAnsBar" style="width:' + (qs.length ? (answered / qs.length) * 100 : 0) + '%"></i></div>'
      + '<div class="minirow"><span>已标记 <b>' + marked + '</b></span><span>未答 <b id="examLeftStat">' + (qs.length - answered) + "</b></span></div>"
      + '<div class="numbers" id="examNumbers" style="margin-top:9px">' + cells + "</div></section></aside>";
  }

  function patchExamAnswerIndicators(ex) {
    var qs = examQuestions(ex);
    var q = qs[ex.idx];
    if (!q) return;
    var has = !!answerOf(ex, q.id);
    var pill = document.getElementById("examAnsPill");
    if (pill) pill.style.display = has ? "" : "none";
    var answered = qs.filter(function (x) { return answerOf(ex, x.id); }).length;
    var stat = document.getElementById("examAnsStat");
    if (stat) stat.textContent = answered + "/" + qs.length + " 已答";
    var bar = document.getElementById("examAnsBar");
    if (bar) bar.style.width = (qs.length ? (answered / qs.length) * 100 : 0) + "%";
    var left = document.getElementById("examLeftStat");
    if (left) left.textContent = String(qs.length - answered);
    var cell = document.querySelector('#examNumbers [data-exjump="' + ex.idx + '"]');
    if (cell) cell.classList.toggle("ok", has);
  }

  function refreshExamDragBoard(ex, q) {
    var board = document.getElementById("dragBoard");
    if (!board) { App.render(); return; }
    var a = answerOf(ex, q.id);
    var tmp = document.createElement("div");
    tmp.innerHTML = U.renderDragBoard(q, {
      map: U.pickedToDragMap(a && a.picked),
      locked: false,
      showGrade: false,
      selectedLeft: examDragSel.left,
      selectedSlot: examDragSel.slot,
      shuffle: !!ex.shuffle,
      leftOrder: examDragOrderFor(ex, q),
      scope: "exam"
    });
    board.replaceWith(tmp.firstElementChild);
    patchExamAnswerIndicators(ex);
  }

  App._examDragOps = {
    get q() {
      if (!App.exam) return null;
      return examQuestions(App.exam)[App.exam.idx] || null;
    },
    getMap: function () {
      var ex = App.exam;
      var q = this.q;
      if (!ex || !q) return {};
      var a = answerOf(ex, q.id);
      return U.pickedToDragMap(a && a.picked);
    },
    setMap: function (map) {
      var ex = App.exam;
      var q = this.q;
      if (!ex || !q) return;
      var pairs = U.dragMapToPicked(map);
      if (pairs.length) ex.answers[q.id] = { picked: pairs };
      else delete ex.answers[q.id];
      saveExam(ex);
      refreshExamDragBoard(ex, q);
    },
    getSel: function () { return examDragSel; },
    setSel: function (left, slot) {
      examDragSel.left = left;
      examDragSel.slot = slot;
      if (App.exam && this.q) refreshExamDragBoard(App.exam, this.q);
    }
  };

  App.Views.examRun = {
    render: function () {
      var ex = App.exam;
      if (!ex) return '<div class="card"><div class="empty">没有进行中的考试</div></div>';
      var qs = examQuestions(ex);
      if (ex.idx >= qs.length) ex.idx = 0;
      var q = qs[ex.idx];
      if (!q) return '<div class="card"><div class="empty">题目丢失</div></div>';
      var rem = remaining(ex);
      var timeTxt = rem === null ? U.fmtSec(usedSec(ex)) : U.fmtSec(rem);
      var cls = rem === null ? "" : (rem < 60 ? " danger" : rem < 300 ? " warn" : "");
      var pct = ex.minutes ? Math.max(0, Math.min(100, (rem / (ex.minutes * 60)) * 100)) : 100;

      return '<div class="exambar"><span>模拟考试</span>'
        + '<span class="time' + cls + '" id="examClock">' + timeTxt + "</span>"
        + '<span style="opacity:.72;font-size:12px">' + (ex.minutes ? "剩余" : "已用时") + "</span>"
        + '<span class="bar"><i id="examBar" style="width:' + pct + '%"></i></span>'
        + '<span style="opacity:.72;font-size:12px" id="examProgress">' + (ex.idx + 1) + " / " + qs.length + "</span>"
        + '<button data-act="examSubmit" class="submit">交卷</button></div>'
        + '<div class="grid2 rev">'
        + '<div>' + examCard(ex, q, ex.idx, qs.length)
        + '<div class="actionbar">'
        + '<button data-act="examPrev">← 上一题</button>'
        + '<button type="button" class="mob-drawer-btn" data-act="openDrawer">☰ 答题卡 ' + (ex.idx + 1) + "/" + qs.length + "</button>"
        + '<span class="pos">' + (ex.idx + 1) + " / " + qs.length + "</span>"
        + '<span class="spacer"></span>'
        + '<button data-act="examMark">' + ((ex.marks || {})[q.id] ? "取消标记" : "标记") + "</button>"
        + '<button class="primary" data-act="examNext">下一题 →</button>'
        + "</div>"
        + '<div class="keyhint">'
        + (q.type === "FILL_BLANK"
          ? "<kbd>Tab</kbd> 聚焦 / 下一空 · <kbd>Esc</kbd> 退出输入 · <kbd>←</kbd><kbd>→</kbd> 翻页 · <kbd>M</kbd> 标记"
          : "<kbd>A</kbd>–<kbd>F</kbd> 选项 · <kbd>←</kbd><kbd>→</kbd> 翻页 · <kbd>M</kbd> 标记 · <kbd>Enter</kbd> 下一题")
        + "</div>"
        + "</div>" + examRail(ex, qs) + "</div>";
    },
    after: function () {
      if (timer) { clearInterval(timer); timer = null; }
      var ex = App.exam;
      if (!ex) return;
      timer = setInterval(function () {
        var clock = document.getElementById("examClock");
        var bar = document.getElementById("examBar");
        if (!clock) { clearInterval(timer); timer = null; return; }
        var rem = remaining(ex);
        if (rem === null) { clock.textContent = U.fmtSec(usedSec(ex)); return; }
        if (rem <= 0) {
          clock.textContent = "00:00";
          clearInterval(timer);
          timer = null;
          U.toast("时间到，自动交卷");
          submitExam(true);
          return;
        }
        clock.textContent = U.fmtSec(rem);
        clock.className = "time" + (rem < 60 ? " danger" : rem < 300 ? " warn" : "");
        if (bar && ex.minutes) bar.style.width = Math.max(0, Math.min(100, (rem / (ex.minutes * 60)) * 100)) + "%";
      }, 1000);
    }
  };

  /* ============ 结果 ============ */
  function reviewBodyHTML(x) {
    var q = x.q;
    if (q.type === "DRAG") {
      return '<div class="qtext">' + U.stemForDisplay(q) + "</div>"
        + '<div style="margin-top:8px">' + U.renderDragAnswerBoard(q, x.pickedArr, { shuffle: false }) + "</div>";
    }
    if (q.type === "FILL_BLANK") {
      return '<div class="qtext">' + q.stem + "</div>";
    }
    var rightSet = U.answerLetters(q.answer);
    var optsHTML = '<div class="review-opts">' + q.options.map(function (o) {
      var isRight = rightSet.indexOf(o.label) >= 0;
      var isMine = x.pickedArr.indexOf(o.label) >= 0;
      var cls = "review-opt" + (isRight ? " ok" : (isMine ? " no" : ""));
      return '<div class="' + cls + '"><b>' + U.esc(o.label) + "</b><span>" + o.value + "</span></div>";
    }).join("") + "</div>";
    return '<div class="qtext">' + q.stem + "</div>" + optsHTML;
  }

  App.Views.examResult = {
    render: function () {
      var r = App.examResult;
      if (!r) return '<div class="card"><div class="empty">没有成绩</div></div>';
      var wrongList = r.review.filter(function (x) { return !x.correct; });
      var rows = wrongList.length
        ? wrongList.map(function (x) {
            return '<div class="review"><header><span class="pill gray">#' + (x.q.num || "") + "</span><span>" + U.TYPES[x.q.type] + "</span>"
              + (x.blank ? '<span class="mine" style="color:var(--muted)">未作答</span>' : '<span class="mine">你的答案：' + U.esc(x.mine || "（空）") + "</span>")
              + '<span class="right">正确答案：' + U.esc(x.right) + "</span></header>"
              + reviewBodyHTML(x)
              + (x.q.coach && U.coachHTML ? U.coachHTML(x.q) : "")
              + (x.q.explanation ? '<div class="qtext qtext-expl"><b>解析：</b>' + x.q.explanation + "</div>" : "")
              + "</div>";
          }).join("")
        : '<div class="empty" style="padding:26px">全对，没有错题。</div>';

      var perType = Object.keys(r.perType).map(function (t) {
        var o = r.perType[t];
        return '<div><i>' + U.TYPES[t] + "</i><b>" + o.right + "/" + o.total + "</b></div>";
      }).join("");

      return '<div class="config wide"><div class="card">'
        + '<div class="result-head">'
        + '<div class="score"><b>' + r.score + "</b><span>/ " + r.total + " 分</span></div>"
        + '<div style="font-size:13.5px;color:var(--muted)">正确率 <b style="color:var(--ink)">' + r.rate + "%</b> · 用时 " + U.fmtSec(r.used) + " · " + U.esc(r.name) + "</div>"
        + "</div>"
        + '<div class="result-grid">'
        + '<div><i>答对</i><b style="color:var(--ok)">' + r.right + "</b></div>"
        + '<div><i>答错</i><b style="color:var(--bad)">' + r.wrong + "</b></div>"
        + "<div><i>未答</i><b>" + r.blank + "</b></div>"
        + "<div><i>平均每题</i><b>" + (Math.round((r.used / Math.max(1, r.total)) * 10) / 10) + "s</b></div>"
        + perType
        + "</div>"
        + '<div class="btnrow" style="margin:6px 0 2px">'
        + '<button data-act="examRetryWrong" class="on">重练本次错题（' + wrongList.length + "）</button>"
        + '<button data-act="examAgain">再考一次</button>'
        + '<button data-act="examBack">返回练习</button>'
        + "</div>"
        + "<hr>"
        + '<h3 style="font-size:10.5px;letter-spacing:.13em;text-transform:uppercase;color:var(--muted);margin:0 0 6px">错题回顾</h3>'
        + rows
        + "</div></div>";
    }
  };

  /* ============ 流程 ============ */
  function startExam() {
    var c = cfgState();
    var pool = App.subject.questions.filter(function (q) { return c.types.indexOf(q.type) >= 0; });
    if (!pool.length) { U.toast("先至少选一个题型"); return; }
    var count = Math.max(1, Math.min(Number(c.count) || 60, pool.length));
    var picked = U.shuffle(pool, Date.now()).slice(0, count);
    var minutes = Math.max(0, Number(c.minutes) || 0);
    examDragSel = { left: null, slot: null };
    examVisitId++;
    App.exam = {
      sid: App.subject.id,
      ids: picked.map(function (q) { return q.id; }),
      answers: {},
      marks: {},
      idx: 0,
      startedAt: Date.now(),
      endsAt: minutes ? Date.now() + minutes * 60000 : 0,
      minutes: minutes,
      shuffle: !!c.shuffle
    };
    saveExam(App.exam);
    App.setView("examRun");
  }

  function submitExam(auto) {
    clearExamAuto();
    var ex = App.exam;
    if (!ex) return;
    var qs = examQuestions(ex);
    var answered = qs.filter(function (q) { return ex.answers[q.id]; }).length;
    if (!auto && answered < qs.length) {
      var left = qs.length - answered;
      if (!confirm("还有 " + left + " 题未作答，确定交卷？")) return;
    }
    var perType = {};
    var review = [];
    var right = 0;
    qs.forEach(function (q) {
      var a = ex.answers[q.id];
      var pickedArr = (a && a.picked) || [];
      var ok = a ? U.isCorrect(q, pickedArr) : false;
      if (ok) right++;
      if (!perType[q.type]) perType[q.type] = { total: 0, right: 0 };
      perType[q.type].total++;
      if (ok) perType[q.type].right++;
      var mine = "";
      var rightTxt = "";
      if (q.type === "FILL_BLANK") {
        var parts = U.fillParts(q);
        mine = parts.length > 1 ? U.extractFillValues(pickedArr, parts.length).join(" ｜ ") : (pickedArr[0] || "");
        rightTxt = parts.length > 1 ? parts.join(" ｜ ") : (parts[0] || q.answer || "");
      } else if (q.type === "DRAG") {
        mine = U.dragPairsDisplay(pickedArr);
        rightTxt = U.dragPairsDisplay(q.answer) || U.plain(q.answerDisplay || q.answer);
      } else {
        mine = pickedArr.slice().sort().join("");
        rightTxt = U.answerLetters(q.answer).sort().join("");
      }
      review.push({ q: q, correct: ok, blank: !a, mine: mine, right: rightTxt, pickedArr: pickedArr.slice() });
    });
    var total = qs.length;
    var blank = total - answered;
    var result = {
      score: right, total: total, right: right, wrong: answered - right,
      blank: blank, rate: total ? Math.round((right / total) * 100) : 0,
      used: usedSec(ex), sid: ex.sid, name: (subjectById(ex.sid) || {}).name || "", perType: perType, review: review, ts: Date.now()
    };

    var s = U.st(ex.sid);
    review.forEach(function (x) {
      var qid = x.q.id;
      var had = !!ex.answers[qid];
      if (had) s.answers[qid] = { picked: ex.answers[qid].picked || [], correct: x.correct, ts: Date.now() };
      if (x.correct && had) s.wrong = s.wrong.filter(function (i) { return i !== qid; });
      else if (!x.correct && s.wrong.indexOf(qid) < 0) s.wrong.push(qid);
    });
    s.exams = s.exams || [];
    s.exams.unshift({ ts: result.ts, total: total, score: right, rate: result.rate, used: result.used });
    s.exams = s.exams.slice(0, 30);
    U.saveProgress();

    App.examResult = result;
    App.exam = null;
    clearExam();
    if (timer) { clearInterval(timer); timer = null; }
    App.setView("examResult");
  }

  function examGoTo(nextIdx) {
    clearExamAuto();
    if (!App.exam) return;
    if (nextIdx !== App.exam.idx) examVisitId++;
    examDragSel = { left: null, slot: null };
    App.exam.idx = nextIdx;
    saveExam(App.exam);
    App.render();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ============ 事件 ============ */
  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-etype],[data-act],[data-epick],[data-exjump],[data-toggle]") : null;
    if (!t) return;
    var c = cfgState();

    var et = t.getAttribute("data-etype");
    if (et) {
      var i = c.types.indexOf(et);
      var avail = AUTO_TYPES.filter(function (x) {
        return App.subject.questions.some(function (q) { return q.type === x; });
      });
      var activeVis = avail.filter(function (x) { return c.types.indexOf(x) >= 0; });
      if (i >= 0) { if (activeVis.length <= 1) { U.toast("至少留一个题型"); return; } c.types.splice(i, 1); }
      else c.types.push(et);
      App.render();
      return;
    }
    var toggle = t.getAttribute("data-toggle");
    if (toggle === "examShuffle") {
      c.shuffle = !c.shuffle;
      App.render();
      return;
    }
    var ep = t.getAttribute("data-epick");
    if (ep) {
      var ex = App.exam;
      if (!ex) return;
      var qs = examQuestions(ex);
      var q = qs[ex.idx];
      if (!q) return;
      var a = ex.answers[q.id] || { picked: [] };
      if (q.type === "MULTIPLE") {
        var k = a.picked.indexOf(ep);
        if (k >= 0) a.picked.splice(k, 1); else a.picked.push(ep);
        if (!a.picked.length) delete ex.answers[q.id]; else ex.answers[q.id] = a;
      } else {
        ex.answers[q.id] = { picked: [ep] };
      }
      saveExam(ex);
      App.render();
      if (App.settings.examAutoNext && q.type !== "MULTIPLE" && ex.idx < qs.length - 1) {
        clearExamAuto();
        examAutoTimer = setTimeout(function () {
          examAutoTimer = null;
          if (App.view === "examRun" && App.exam && App.exam.idx < qs.length - 1) {
            examGoTo(App.exam.idx + 1);
          }
        }, 350);
      }
      return;
    }
    var ej = t.getAttribute("data-exjump");
    if (ej != null && ej !== "") {
      if (!App.exam) return;
      document.body.classList.remove("drawer-open");
      examGoTo(parseInt(ej, 10));
      return;
    }
    var act = t.getAttribute("data-act");
    if (!act) return;
    if (act === "examStart") return startExam();
    if (act === "examResume") {
      var p = loadExam();
      if (!p) { U.toast("没有可继续的考试"); return; }
      if (p.minutes && p.endsAt && p.endsAt <= Date.now()) {
        clearExam();
        U.toast("该场考试已超时结束");
        App.render();
        return;
      }
      var sub = subjectById(p.sid);
      if (sub) App.subject = sub;
      examDragSel = { left: null, slot: null };
      examVisitId++;
      App.exam = p;
      App.setView("examRun");
      return;
    }
    if (act === "examDiscard") { clearExam(); App.render(); return; }
    if (act === "examPrev") { if (App.exam && App.exam.idx > 0) examGoTo(App.exam.idx - 1); return; }
    if (act === "examNext") {
      var ex2 = App.exam;
      if (!ex2) return;
      var list = examQuestions(ex2);
      if (ex2.idx < list.length - 1) examGoTo(ex2.idx + 1);
      else U.toast("最后一题，可以交卷了");
      return;
    }
    if (act === "examMark") {
      var ex3 = App.exam;
      if (!ex3) return;
      var q3 = examQuestions(ex3)[ex3.idx];
      if (!q3) return;
      ex3.marks = ex3.marks || {};
      if (ex3.marks[q3.id]) delete ex3.marks[q3.id]; else ex3.marks[q3.id] = 1;
      saveExam(ex3);
      App.render();
      return;
    }
    if (act === "examToggleAllMulti") {
      var exM = App.exam;
      if (!exM) return;
      var qM = examQuestions(exM)[exM.idx];
      if (!qM || qM.type !== "MULTIPLE") return;
      var curA = exM.answers[qM.id];
      var allSel = curA && curA.picked && curA.picked.length >= qM.options.length;
      if (allSel) delete exM.answers[qM.id];
      else exM.answers[qM.id] = { picked: qM.options.map(function (o) { return o.label; }) };
      saveExam(exM);
      App.render();
      return;
    }
    if (act === "examSubmit") return submitExam(false);
    if (act === "examRetryWrong") {
      var rid = (App.examResult && App.examResult.sid) || App.subject.id;
      App.setPractice({ sid: rid, mode: "WRONG", type: "ALL", topic: "ALL", kw: "" });
      U.toast("已切到错题模式：" + App.practice.list.length + " 题");
      return;
    }
    if (act === "examAgain") { App.setView("examConfig"); return; }
    if (act === "examBack") { App.setView("practice"); return; }
  });

  document.addEventListener("input", function (e) {
    var t = e.target;
    if (!t || !t.classList || !t.classList.contains("exam-fill-inp") || !App.exam) return;
    var ex = App.exam;
    var q = examQuestions(ex)[ex.idx];
    if (!q || q.type !== "FILL_BLANK") return;
    var inputs = U.$all(".exam-fill-inp");
    var vals = inputs.map(function (inp) { return String(inp.value || "").trim(); });
    var any = vals.some(function (v) { return v.length > 0; });
    if (any) ex.answers[q.id] = { picked: vals };
    else delete ex.answers[q.id];
    saveExam(ex);
    patchExamAnswerIndicators(ex);
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    var c = cfgState();
    if (t.id === "cfgCount") { c.count = Math.max(1, Number(t.value) || 1); }
    if (t.id === "cfgMinutes") { c.minutes = Math.max(0, Number(t.value) || 0); }
  });

  document.addEventListener("keydown", function (e) {
    if (App.view !== "examRun" || !App.exam) return;
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!document.getElementById("modal").classList.contains("show") && !document.getElementById("lightbox").classList.contains("show") && !document.body.classList.contains("drawer-open") && (!e.target || e.target.id !== "search")) {
        var qTab = examQuestions(App.exam)[App.exam.idx];
        if (qTab && qTab.type === "FILL_BLANK") {
          var eInps = U.$all(".exam-fill-inp");
          if (eInps.length) {
            e.preventDefault();
            var cIdx = eInps.indexOf(e.target);
            if (cIdx >= 0) {
              var nIdx = e.shiftKey ? (cIdx - 1 + eInps.length) % eInps.length : (cIdx + 1) % eInps.length;
              eInps[nIdx].focus();
            } else {
              var firstEmpty = eInps[0];
              for (var fi = 0; fi < eInps.length; fi++) {
                if (!String(eInps[fi].value || "").trim()) { firstEmpty = eInps[fi]; break; }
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
        e.preventDefault();
        var inps = U.$all(".exam-fill-inp");
        var pos0 = inps.indexOf(e.target);
        if (pos0 >= 0 && pos0 < inps.length - 1) inps[pos0 + 1].focus();
        else e.target.blur();
      } else if (e.key === "Escape") {
        e.target.blur();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.getElementById("modal").classList.contains("show") || document.getElementById("lightbox").classList.contains("show")) return;
    var k = e.key;
    var q = examQuestions(App.exam)[App.exam.idx];
    if (q && q.type === "DRAG" && q.dragLayout && /^[1-9]$/.test(k)) {
      var n = parseInt(k, 10);
      var leftOrder = examDragOrderFor(App.exam, q);
      if (n <= leftOrder.length) {
        var origL = leftOrder[n - 1];
        var ops = App._examDragOps;
        var targetSlot = examDragSel.slot || U.nextEmptySlot(ops.getMap(), q.dragLayout.right.length, 0);
        if (targetSlot) {
          var m = ops.getMap();
          m[targetSlot] = origL;
          examDragSel.left = null;
          examDragSel.slot = U.nextEmptySlot(m, q.dragLayout.right.length, targetSlot);
          ops.setMap(m);
        }
        return;
      }
    }
    if (/^[a-fA-F]$/.test(k)) {
      if (!q || q.type === "FILL_BLANK" || q.type === "DRAG") return;
      var els = document.querySelectorAll(".opt");
      var pos = U.LETTERS.indexOf(k.toUpperCase());
      if (pos >= 0 && els[pos]) els[pos].click();
      return;
    }
    if (k === "ArrowRight" || k === "Enter") { e.preventDefault(); var n2 = document.querySelector("[data-act=examNext]"); if (n2) n2.click(); }
    if (k === "ArrowLeft") { e.preventDefault(); var p = document.querySelector("[data-act=examPrev]"); if (p) p.click(); }
    if (k === "m" || k === "M") { var m2 = document.querySelector(".toolrow [data-act=examMark]"); if (m2) m2.click(); }
  });

  /* bank 加载完成后若存在未完成考试，提示 */
  App._bootHooks.push(function () {
    var p = loadExam();
    if (!p || !App.bank) return;
    if (p.minutes && p.endsAt && p.endsAt < Date.now()) { clearExam(); return; }
    U.toast("有一场未交卷的考试，可到「模拟考试」继续", 3600);
  });
})();
