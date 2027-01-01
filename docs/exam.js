(function () {
  "use strict";
  var App = window.App;
  var U = App.util;
  var KEY = "hcip3.exam";
  var timer = null;
  var examAutoTimer = null;
  var pendingReminder = "";
  var cfg = { count: null, minutes: null, types: null, shuffle: null, source: "ALL" };
  var examDragSel = { left: null, slot: null };
  var icon = U.icon;
  var AUTO_TYPES = ["SINGLE", "MULTIPLE", "JUDGE", "FILL_BLANK", "DRAG"];

  function subjectById(id) {
    return App.bank.subjects.find(function (s) { return s.id === id; });
  }
  function examQuestions(ex) {
    var s = subjectById(ex.sid);
    if (!s) return [];
    var map = {};
    s.questions.forEach(function (q) { map[q.id] = q; });
    return ex.ids.map(function (id) { return map[id]; }).filter(Boolean);
  }
  var memoryOnly = false;
  function samePaper(a, b) {
    return a === b || !!(a && b && a.sid === b.sid && a.startedAt === b.startedAt && a.ids.join(",") === b.ids.join(","));
  }
  function stopStaleExam() {
    clearExamAuto();
    clearInterval(timer);
    var dialog = document.querySelector(".exam-confirm[open]");
    if (dialog) dialog.close("cancel");
    App.exam = null;
    document.body.classList.remove("drawer-open");
    App.setView("examConfig");
    U.toast("其他页面已结束或更换这场考试");
  }
  // 多页共用同一份试卷，只写入本页改动的答案或标记，翻页不覆盖其他页的作答。
  function syncExam(ex, field, id) {
    if (memoryOnly) return true;
    var latest = loadExam();
    if (!samePaper(ex, latest)) { stopStaleExam(); return false; }
    latest.marks = latest.marks || {};
    if (field) {
      if (ex[field][id]) latest[field][id] = ex[field][id];
      else delete latest[field][id];
    }
    ex.answers = latest.answers;
    ex.marks = latest.marks;
    return true;
  }
  function saveExam(ex, field, id) {
    // 快速作答、翻页也不能越过考试截止时间。
    if (field !== "new" && remaining(ex) === 0) { refreshClock(); return false; }
    if (field !== "new" && !syncExam(ex, field, id)) return false;
    try { localStorage.setItem(KEY, JSON.stringify(ex)); memoryOnly = false; }
    catch (e) { memoryOnly = true; U.toast("浏览器未能保存考试，请先不要关闭页面"); }
    return true;
  }
  function loadExam() {
    try {
      var ex = JSON.parse(localStorage.getItem(KEY) || "null");
      return ex && Array.isArray(ex.ids) && ex.ids.length && ex.answers ? ex : null;
    } catch (e) { return null; }
  }
  App.hasPendingExam = function () { return !!(App.exam || loadExam()); };
  function clearExam() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function clearExamAuto() {
    if (examAutoTimer) { clearTimeout(examAutoTimer); examAutoTimer = null; }
  }
  function cfgState() {
    if (cfg.sid !== App.subject.id) {
      cfg.sid = App.subject.id;
      cfg.source = "ALL";
    }
    if (!cfg.types) {
      cfg.types = AUTO_TYPES.slice();
      cfg.count = App.settings.examCount;
      cfg.minutes = App.settings.examMinutes;
      cfg.shuffle = true;
    }
    return cfg;
  }
  App._syncExamDefaults = function (key) {
    if (key === "examCount") cfg.count = App.settings.examCount;
    if (key === "examMinutes") cfg.minutes = App.settings.examMinutes;
  };
  function remaining(ex) {
    if (!ex.minutes) return null;
    return Math.max(0, Math.ceil((ex.endsAt - Date.now()) / 1000));
  }
  function usedSec(ex) {
    var end = ex.minutes ? Math.min(ex.endsAt, Date.now()) : Date.now();
    return Math.max(0, Math.round((end - ex.startedAt) / 1000));
  }

  // 同一张卷中按科目、开考时间和原题 ID 固定选项。存档始终使用原标签。
  function examOrder(ex, q, count, start) {
    var order = Array.from({ length: count }, function (_, i) { return i + start; });
    if (!ex.shuffle || count < 2 || q.type === "JUDGE") return order;
    var seed = U.hashStr([ex.sid, ex.startedAt, q.id].join("/"));
    return U.shuffle(order, seed || 1);
  }
  function examPermFor(ex, q) {
    return examOrder(ex, q, q.options.length, 0);
  }
  function examDragOrderFor(ex, q) {
    return examOrder(ex, q, q.dragLayout ? q.dragLayout.left.length : 0, 1);
  }

  function confirmExam(title, message, confirmLabel, action) {
    var dialog = document.createElement("dialog");
    dialog.className = "exam-confirm";
    dialog.setAttribute("aria-labelledby", "examConfirmTitle");
    dialog.setAttribute("aria-describedby", "examConfirmMessage");
    dialog.innerHTML = '<form method="dialog">'
      + '<h2 id="examConfirmTitle">' + U.esc(title) + '</h2><p id="examConfirmMessage">' + U.esc(message) + '</p>'
      + '<div><button value="cancel" class="btn" autofocus>取消</button>'
      + '<button value="ok" data-act="examConfirm" class="btn filled">' + U.esc(confirmLabel) + '</button></div></form>';
    dialog.addEventListener("keydown", function (e) { e.stopPropagation(); });
    dialog.addEventListener("click", function (e) { e.stopPropagation(); });
    dialog.addEventListener("close", function () {
      dialog.remove();
      if (dialog.returnValue === "ok") action();
    }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  /* ============ 配置 ============ */
  function sourcePool(c) {
    return App.subject.questions.filter(function (q) {
      return q.answerStatus !== "pending" && (c.source === "ALL" || q.sourceId === c.source);
    });
  }
  function examPool(c) {
    return sourcePool(c).filter(function (q) { return c.types.indexOf(q.type) >= 0; });
  }
  function examSources(c) {
    if (!App.subject.sources) return "";
    var options = [{ id: "ALL", name: "全部来源" }].concat(App.subject.sources);
    var buttons = options.map(function (source) {
      var on = c.source === source.id;
      return '<button data-esource="' + U.esc(source.id) + '" aria-pressed="' + on + '" class="' + (on ? 'on' : '') + '">'
        + icon("check") + U.esc(source.name) + '</button>';
    }).join("");
    return '<div class="exam-types"><div class="exam-types-label"><h3>题目来源</h3></div>'
      + '<div id="cfgSources" role="group" aria-label="题目来源">' + buttons + '</div></div>';
  }
  function paperSummary(c, poolSize) {
    return "本卷 " + Math.min(c.count, poolSize) + " 题 · " + (c.minutes ? c.minutes + " 分钟" : "不限时");
  }
  function currentResult() {
    var result = App.examResult;
    if (!result || result.sid !== App.subject.id) return null;
    return U.cur().exams.some(function (item) { return item.ts === result.ts; }) ? result : null;
  }
  function historyHTML(history) {
    var result = currentResult();
    var rows = history.slice(0, 6).map(function (exam) {
      var date = new Date(exam.ts);
      var timestamp = (date.getMonth() + 1) + " 月 " + date.getDate() + " 日"
        + " " + String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
      return '<li><span>' + timestamp + '</span><span>' + Number(exam.score) + ' / ' + Number(exam.total)
        + '</span><b>' + Number(exam.rate) + '%</b></li>';
    }).join("");
    return '<section class="exam-history"><h3>最近考试</h3>'
      + (rows ? '<ol>' + rows + '</ol>' : '<p>暂无考试记录</p>')
      + (result ? '<button class="btn" data-act="examReview">查看本次成绩' + icon("arrowRight") + '</button>' : '')
      + '</section>';
  }
  function resumeHTML(ex) {
    if (!ex) return "";
    var sub = subjectById(ex.sid);
    var expired = remaining(ex) === 0;
    var time = expired ? "已到时" : ex.minutes ? "剩余 " + U.fmtSec(remaining(ex)) : "不限时";
    return '<section class="exam-resume"><div><h3>' + U.esc(sub ? sub.name : ex.sid) + (expired ? ' · 已到时' : ' · 未交卷')
      + '</h3><p>已答 ' + Object.keys(ex.answers).length + ' / ' + ex.ids.length
      + ' 题 · <span id="resumeTime">' + (expired ? "可查看已保存的作答成绩" : time) + '</span></p></div><div class="exam-actions">'
      + '<button class="btn" data-act="examDiscard">放弃考试</button>'
      + '<button class="btn filled" data-act="examResume">' + icon("play") + (expired ? "查看成绩" : "继续考试") + '</button></div></section>';
  }
  function watchPending(ex) {
    clearInterval(timer);
    if (!ex || !remaining(ex)) return;
    timer = setInterval(function () {
      var time = document.getElementById("resumeTime");
      if (!time) { clearInterval(timer); return; }
      var seconds = remaining(ex);
      if (seconds) time.textContent = "剩余 " + U.fmtSec(seconds);
      else {
        clearInterval(timer);
        time.closest(".exam-resume").outerHTML = resumeHTML(ex);
      }
    }, 1000);
  }
  function startButton(pending) {
    return '<button class="btn start ' + (pending ? 'outline' : 'filled') + '" data-act="examStart">'
      + (pending ? '开始新考试' : '开始考试') + icon("arrowRight") + '</button>';
  }
  App.Views.examConfig = {
    render: function () {
      clearExamAuto();
      var pending = loadExam();
      var toast = document.getElementById("toast");
      if (pendingReminder && toast.textContent === pendingReminder) toast.classList.remove("show");
      pendingReminder = "";
      watchPending(pending);
      var c = cfgState();
      var counts = {};
      sourcePool(c).forEach(function (q) { counts[q.type] = (counts[q.type] || 0) + 1; });
      var types = AUTO_TYPES.filter(function (t) { return counts[t]; });
      if (!types.some(function (t) { return c.types.includes(t); })) c.types = AUTO_TYPES.slice();
      var chips = types.map(function (t) {
        var on = c.types.includes(t);
        return '<button data-etype="' + t + '" aria-pressed="' + on + '" class="' + (on ? 'on' : '') + '">'
          + icon("check") + U.TYPES[t] + '<span>' + counts[t] + '</span></button>';
      }).join("");
      var poolSize = examPool(c).length;
      var capped = Math.min(poolSize, c.count);
      return '<div class="config exam-config">' + resumeHTML(pending)
        + '<div class="exam-setup"><section class="card exam-setup-main">'
        + '<header><h2>组卷设置</h2><p>' + U.esc(App.subject.name) + ' · 共 ' + App.subject.questions.length + ' 题</p></header>'
        + examSources(c)
        + '<div class="exam-types"><div class="exam-types-label"><h3>考试题型</h3>'
        + '<span>可选 ' + poolSize + ' 题</span></div>'
        + '<div id="cfgTypes" role="group" aria-label="考试题型，可多选">' + chips + '</div></div>'
        + '<div class="exam-fields"><div><label for="cfgCount">抽题数量</label>'
        + '<div><input type="number" id="cfgCount" min="1" max="' + poolSize + '" inputmode="numeric" value="' + capped + '"><span>题</span></div></div>'
        + '<div><label for="cfgMinutes">考试时长</label>'
        + '<div><input type="number" id="cfgMinutes" min="0" max="600" inputmode="numeric" value="' + c.minutes + '"><span>分钟</span></div></div></div>'
        + '<div class="exam-shuffle"><div><h3>选项乱序</h3><p>每场只打乱一次，判断题保持原序。</p></div>'
        + '<button class="switch ' + (c.shuffle ? 'on' : '') + '" data-toggle="examShuffle" role="switch" aria-checked="' + c.shuffle + '" aria-label="选项乱序"></button></div>'
        + '<footer><span id="paperSummary">' + paperSummary(c, poolSize) + '</span>'
        + startButton(pending) + '</footer>'
        + '</section><aside class="card exam-side">'
        + '<section class="exam-guide"><h3>考试说明</h3>'
        + '<p>时长填 0 表示不限时。限时考试到点自动交卷，退出后继续计时。</p>'
        + '<p>每题 1 分，部分答对不得分。作答自动保存，错题和未答题会加入错题本。</p>'
        + (App.subject.questions.some(function (q) { return q.answerStatus === "inferred"; }) ? '<p>免责声明　标有 AI 推算的题目按参考答案判分，可能有误，请以老师或官方答案为准。</p>' : '')
        + (App.subject.questions.some(function (q) { return q.answerStatus === "pending"; }) ? '<p>待核对的题目仅供练习时查阅，不参加组卷。</p>' : '')
        + (counts.CASE ? '<p>案例题请在「练习」中自评。</p>' : '')
        + '</section>' + historyHTML(U.cur().exams) + '</aside></div></div>';
    }
  };

  /* ============ 考试中 ============ */
  function answerOf(ex, qid) { return ex.answers[qid] || null; }

  function examCard(ex, q, total) {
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
        opts = '<div class="fillmulti"><div class="fillmulti-grid' + (q.fillLabels ? ' labeled' : '') + '">'
          + parts.map(function (_, i) {
            return '<div class="fillslot"><label for="examFill_' + i + '">' + U.esc(U.blankLabel(q, i)) + "</label>"
              + '<input id="examFill_' + i + '" class="exam-fill-inp" data-blank-idx="' + i + '" enterkeyhint="' + (i < parts.length - 1 ? "next" : "done") + '" placeholder="' + (q.fillLabels ? "填写答案" : "第 " + (i + 1) + " 空") + '"' + U.fillInputAttrs(q) + ' value="' + U.esc(vals[i] || "") + '"></div>';
          }).join("")
          + '</div></div>';
      } else {
        var hint = q.fillLabels ? U.esc(U.blankLabel(q, 0)) : q.fillIgnoreCase ? "输入答案" : q.fillAliases ? "输入答案（区分大小写）" : "输入答案（忽略大小写及空格）";
        opts = '<div class="fillrow"><input id="examFill" class="exam-fill-inp" data-blank-idx="0" enterkeyhint="done" aria-label="' + hint + '" placeholder="' + hint + '"' + U.fillInputAttrs(q) + ' value="' + U.esc(vals[0] || "") + '"></div>';
      }
    } else {
      perm.forEach(function (oi, pos) {
        var o = q.options[oi];
        var label = U.LETTERS[pos];
        var sel = picked.indexOf(o.label) >= 0;
        var imgMatch = o.value.match(/<img[^>]+src="([^"]+)"/i);
        var zoomBtn = imgMatch ? '<span class="zoom-chip" data-zoom-img="' + U.esc(imgMatch[1]) + '" title="放大图片">' + icon("zoomIn") + '</span>' : "";
        opts += '<button class="opt' + (sel ? " sel" : "") + '" aria-pressed="' + sel + '" data-disp="' + label + '" data-epick="' + U.esc(o.label) + '">'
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
    return '<div class="card" data-qtype="' + q.type + '" style="--fs:' + fs + 'px">'
      + '<div class="card-head"><div class="meta">'
      + '<span id="examProgress">第 ' + (ex.idx + 1) + ' / ' + total + ' 题</span>'
      + '<span class="pill">' + U.TYPES[q.type] + "</span>"
      + (q.answerStatus === "inferred" ? '<span class="pill warn">AI 推算答案，仅供参考</span>' : '')
      + '<span class="exam-source">' + U.esc(U.sourceLabel(q)) + "</span>"
      + '<span id="examAnsPill" style="' + (a ? "" : "display:none") + '">已作答</span>'
      + "</div>"
      + '<div class="toolrow">'
      + '<button data-act="examMark" class="' + (marks[q.id] ? 'on' : '') + '" aria-keyshortcuts="M" title="标记题目 (M)" aria-pressed="' + !!marks[q.id] + '">' + icon("flag") + (marks[q.id] ? "取消标记" : "标记") + "</button>"
      + "</div></div>"
      + '<div class="stem">' + (q.caseStem ? '<div class="casebox">' + q.caseStem + "</div>" : "") + U.stemForDisplay(q) + "</div>"
      + '<div class="options">' + opts + "</div>"
      + "</div>";
  }

  function examRail(ex, qs) {
    var cells = qs.map(function (q, i) {
      var cls = answerOf(ex, q.id) ? "ok" : "";
      if ((ex.marks || {})[q.id]) cls += " mark";
      if (i === ex.idx) cls += " cur";
      var label = "第 " + (i + 1) + " 题 · " + U.sourceLabel(q);
      return '<button class="' + cls + '" data-exjump="' + i + '" title="' + U.esc(label)
        + '" aria-label="' + U.esc(label) + '"' + (i === ex.idx ? ' aria-current="step"' : '') + '>' + (i + 1) + '</button>';
    }).join("");
    var answered = qs.filter(function (q) { return answerOf(ex, q.id); }).length;
    var marked = Object.keys(ex.marks || {}).length;
    return '<div class="drawer-mask" data-act="closeDrawer"></div>'
      + '<aside class="exam-rail" aria-label="答题卡"><section class="panel">'
      + '<h3>答题卡 <span id="examAnsStat">已答 ' + answered + ' / ' + qs.length + '</span>'
      + '<button type="button" class="icon-btn" data-act="closeDrawer" aria-label="关闭答题卡">' + icon("close") + '</button></h3>'
      + '<div class="exam-track" aria-hidden="true"><i id="examAnsBar" style="width:' + (answered / qs.length * 100) + '%"></i></div>'
      + '<div class="exam-legend"><span>已标记 <b>' + marked + '</b></span>'
      + '<span>未答 <b id="examLeftStat">' + (qs.length - answered) + '</b></span></div>'
      + '<div class="numbers" id="examNumbers">' + cells + '</div></section></aside>';
  }

  function patchExamAnswerIndicators(ex, syncAll) {
    var qs = examQuestions(ex);
    var q = qs[ex.idx];
    if (!q) return;
    var has = !!answerOf(ex, q.id);
    var pill = document.getElementById("examAnsPill");
    if (pill) pill.style.display = has ? "" : "none";
    var answered = qs.filter(function (x) { return answerOf(ex, x.id); }).length;
    var stat = document.getElementById("examAnsStat");
    if (stat) stat.textContent = "已答 " + answered + " / " + qs.length;
    var bar = document.getElementById("examAnsBar");
    if (bar) bar.style.width = (qs.length ? (answered / qs.length) * 100 : 0) + "%";
    var left = document.getElementById("examLeftStat");
    if (left) left.textContent = String(qs.length - answered);
    var cell = document.querySelector('#examNumbers [data-exjump="' + ex.idx + '"]');
    if (cell) cell.classList.toggle("ok", has);
    if (syncAll) {
      document.querySelector(".exam-legend b").textContent = Object.keys(ex.marks).length;
      document.querySelectorAll("#examNumbers button").forEach(function (button, i) {
        button.classList.toggle("ok", !!ex.answers[qs[i].id]);
        button.classList.toggle("mark", !!ex.marks[qs[i].id]);
      });
      var mark = document.querySelector('[data-act="examMark"]');
      mark.classList.toggle("on", !!ex.marks[q.id]);
      mark.setAttribute("aria-pressed", !!ex.marks[q.id]);
      mark.lastChild.textContent = ex.marks[q.id] ? "取消标记" : "标记";
    }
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
      if (!saveExam(ex, "answers", q.id)) return;
      refreshExamDragBoard(ex, q);
    },
    getSel: function () { return examDragSel; },
    setSel: function (left, slot) {
      examDragSel.left = left;
      examDragSel.slot = slot;
      if (App.exam && this.q) refreshExamDragBoard(App.exam, this.q);
    }
  };

  function timeClass(rem) {
    return "time" + (rem === null ? "" : rem < 60 ? " danger" : rem < 300 ? " warn" : "");
  }
  function refreshClock() {
    var clock = document.getElementById("examClock");
    var ex = App.exam;
    if (!clock || App.view !== "examRun" || !ex) {
      clearInterval(timer);
      timer = null;
      return;
    }
    var rem = remaining(ex);
    clock.textContent = U.fmtSec(rem === null ? usedSec(ex) : rem);
    clock.className = timeClass(rem);
    if (rem === 0) {
      var dialog = document.querySelector(".exam-confirm");
      if (dialog) dialog.close("cancel");
      U.toast("时间到，已自动交卷");
      submitExam(true);
    }
  }

  function examToolbar(ex, qs) {
    var rem = remaining(ex);
    var subject = subjectById(ex.sid);
    var name = U.esc(subject ? subject.name : ex.sid);
    var label = name.replace(/^HCIP[- ]Datacom\s*/i, "").trim() || name;
    var timeLabel = ex.minutes ? "剩余时间" : "已用时间";
    var last = ex.idx === qs.length - 1;
    return '<header class="exambar" aria-label="模拟考试">'
      + '<button class="btn exam-exit" data-act="examExit" title="保存并退出" aria-label="保存并退出">'
      + icon("arrowLeft") + '<span>保存并退出</span></button>'
      + '<h1 title="' + name + '">' + label + '</h1>'
      + '<div class="exam-clock" title="' + timeLabel + '">' + icon("timer")
      + '<span class="exam-time-label">' + timeLabel + '</span>'
      + '<span class="' + timeClass(rem) + '" id="examClock" role="timer" aria-label="' + timeLabel + '">' + U.fmtSec(rem === null ? usedSec(ex) : rem) + '</span></div>'
      + '<button data-act="examSubmit" class="btn submit ' + (last ? 'filled' : 'tonal') + '">交卷</button>'
      + '<button class="icon-btn" data-act="settings" aria-label="设置" title="设置" aria-haspopup="dialog">' + icon("settings") + '</button></header>';
  }
  function locateExamQuestion(focus) {
    var grid = document.getElementById("examNumbers");
    var current = grid && grid.querySelector(".cur");
    if (!current) return;
    if (grid.scrollHeight > grid.clientHeight) {
      grid.scrollTop = current.offsetTop - (grid.clientHeight - current.offsetHeight) / 2;
    }
    if (focus) current.focus({ preventScroll: true });
  }
  App.Views.examRun = {
    render: function () {
      var ex = App.exam;
      if (!ex) return '<div class="card"><div class="empty">没有进行中的考试</div></div>';
      var qs = examQuestions(ex);
      if (ex.idx >= qs.length) ex.idx = 0;
      var q = qs[ex.idx];
      if (!q) return '<div class="card"><div class="empty">题目已变更，请重新组卷。</div></div>';
      return '<div class="exam-run">' + examToolbar(ex, qs)
        + '<div class="exam-layout"><div class="exam-main">' + examCard(ex, q, qs.length)
        + '<nav class="actionbar" aria-label="试卷翻页">'
        + '<button class="btn tonal" data-act="examPrev" aria-keyshortcuts="ArrowLeft"' + (ex.idx === 0 ? ' disabled' : '') + '>' + icon("arrowLeft") + '上一题</button>'
        + '<button type="button" class="btn mob-drawer-btn" data-act="openDrawer" aria-controls="examNumbers">' + icon("grid") + '答题卡</button>'
        + '<button class="btn filled primary" data-act="examNext" aria-keyshortcuts="ArrowRight Enter"' + (ex.idx === qs.length - 1 ? ' disabled' : '') + '>下一题' + icon("arrowRight") + '</button></nav>'
        + '</div>' + examRail(ex, qs) + '</div></div>';
    },
    after: function () {
      clearInterval(timer);
      if (!App.exam) return;
      timer = setInterval(refreshClock, 1000);
      locateExamQuestion(false);
    }
  };
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && App.view === "examRun") refreshClock();
  });
  window.addEventListener("storage", function (e) {
    if ((e.key && e.key !== KEY) || !App.subject) return;
    if (App.view === "examConfig") {
      var pending = loadExam();
      var resume = document.querySelector(".exam-resume");
      if (resume) resume.outerHTML = resumeHTML(pending);
      else document.querySelector(".exam-config").insertAdjacentHTML("afterbegin", resumeHTML(pending));
      var start = document.querySelector('.exam-config [data-act="examStart"]');
      if (!!pending !== start.classList.contains("outline")) start.outerHTML = startButton(pending);
      document.querySelector(".exam-history").outerHTML = historyHTML(U.cur().exams);
      watchPending(pending);
    }
    var ex = App.exam;
    if (App.view !== "examRun" || !ex) return;
    var qid = ex.ids[ex.idx];
    var before = JSON.stringify(ex.answers[qid]);
    if (!syncExam(ex)) return;
    // 保留本页题号和正在输入的内容，其他题发生变化时只更新答题卡。
    if (before !== JSON.stringify(ex.answers[qid]) && !document.querySelector(".exam-fill-inp:focus")) App.render();
    else patchExamAnswerIndicators(ex, true);
  });

  /* ============ 结果 ============ */
  function reviewBodyHTML(x) {
    var q = x.q;
    var stem = '<div class="qtext">' + U.stemForDisplay(q) + '</div>';
    if (q.type === "DRAG") {
      return stem + U.renderDragAnswerBoard(q, x.pickedArr, { shuffle: true, leftOrder: x.order });
    }
    if (q.type === "FILL_BLANK") {
      if (!q.fillLabels) return stem;
      var answers = U.extractFillValues(x.pickedArr, q.fillLabels.length);
      return stem + '<div class="review-opts">' + U.fillParts(q).map(function (part, i) {
        var ok = U.matchOneBlank(answers[i], part, q.fillAliases && q.fillAliases[i], q.fillIgnoreCase);
        return '<div class="review-opt ' + (ok ? 'ok' : 'no') + '"><span>' + U.esc(U.blankLabel(q, i)) + '　'
          + U.esc(answers[i] || "未填") + (ok ? "" : " → " + U.esc(part)) + '</span>' + icon(ok ? "check" : "wrong") + '</div>';
      }).join("") + '</div>';
    }
    var rightSet = U.answerLetters(q.answer);
    return stem + '<div class="review-opts">' + x.order.map(function (oi, i) {
      var o = q.options[oi];
      var isRight = rightSet.includes(o.label);
      var isMine = x.pickedArr.includes(o.label);
      return '<div class="review-opt' + (isRight ? ' ok' : isMine ? ' no' : '') + '"><b>' + U.LETTERS[i] + '</b><span>' + o.value + '</span>'
        + (isMine ? '<small>已选</small>' : '') + (isRight ? icon("check") : isMine ? icon("close") : '') + '</div>';
    }).join("") + '</div>';
  }
  function reviewDetail(x) {
    var original = (x.q.sourceNumber || (x.q.sourceKey && x.q.type === "SINGLE")) && x.right !== x.q.answer ? U.answerLetters(x.q.answer).join("、") : "";
    var html = '<article class="review"><header><span class="pill">第 ' + x.position + ' 题</span>'
      + '<span>' + U.TYPES[x.q.type] + ' · ' + U.esc(U.sourceLabel(x.q)) + '</span>'
      + (x.blank ? '<span class="mine blank">未作答</span>' : x.q.fillLabels ? '' : '<span class="mine">你的答案 ' + U.esc(x.mine || "（空）") + '</span>')
      + (x.q.fillLabels ? '<span>逐空核对</span>' : '<span class="right">' + (x.q.answerStatus === "inferred" ? "参考答案（AI 推算） " : "正确答案 ") + U.esc(x.right) + '</span>')
      + (original ? '<small class="orig-tag">' + (x.q.answerStatus === "inferred" ? "按原选项顺序 " : x.q.sourceNumber ? "原卷答案 " : "原题答案 ") + U.esc(original) + '</small>' : '') + '</header>'
      + (x.q.caseStem ? '<div class="casebox">' + x.q.caseStem + '</div>' : '')
      + reviewBodyHTML(x)
      + (x.q.coach && U.coachHTML ? U.coachHTML(x.q) : "")
      + (x.q.explanation ? '<div class="qtext qtext-expl"><b>解析</b>' + x.q.explanation + '</div>' : '')
      + '</article>';
    return html.replace(/<img\s/gi, '<img loading="lazy" ');
  }
  function resultByType(perType) {
    return AUTO_TYPES.filter(function (t) { return perType[t]; }).map(function (t) {
      var o = perType[t];
      return '<div><span>' + U.TYPES[t] + '</span><span class="exam-track"><i style="width:' + (o.right / o.total * 100)
        + '%"></i></span><b>' + o.right + ' / ' + o.total + '</b></div>';
    }).join("");
  }
  // 重开成绩时，已经改对或主动重置的题不再列入重练。
  function retryIds(result) {
    var wrong = new Set(U.st(result.sid).wrong);
    return result.review.filter(function (x) { return !x.correct && wrong.has(x.q.id); })
      .map(function (x) { return x.q.id; });
  }
  App.Views.examResult = {
    render: function () {
      var r = App.examResult;
      if (!r) return '<div class="card"><div class="empty">没有成绩</div></div>';
      var wrongList = r.review.filter(function (x) { return !x.correct; });
      var retryCount = retryIds(r).length;
      var rows = wrongList.length ? wrongList.map(reviewDetail).join("")
        : '<div class="exam-perfect panel">' + icon("check") + '全部答对，本次没有错题。</div>';
      return '<div class="config wide exam-result" style="--fs:' + Number(App.settings.fontSize || 0) + 'px">'
        + '<section class="card result-overview"><div class="result-head"><section class="exam-summary">'
        + '<header><h2>考试成绩</h2><p>' + U.esc(r.name) + '</p></header>'
        + '<div class="result-score"><div class="exam-ring" style="--rate:' + r.rate + '%"><div><b>' + r.rate + '%</b><span>正确率</span></div></div>'
        + '<div><div class="score"><b>' + r.score + '</b><span> / ' + r.total + ' 分</span></div>'
        + '<p>用时 ' + U.fmtSec(r.used) + ' · 平均每题 ' + (Math.round(r.used / Math.max(1, r.total) * 10) / 10) + ' 秒</p></div></div>'
        + '<div class="result-grid"><span>答对 <b>' + r.right + '</b></span><span>答错 <b>' + r.wrong + '</b></span>'
        + '<span>未答 <b>' + r.blank + '</b></span></div></section>'
        + '<section class="exam-analysis"><h3>各题型得分</h3>' + resultByType(r.perType) + '</section></div>'
        + '<div class="exam-actions">'
        + (retryCount ? '<button data-act="examRetryWrong" class="btn filled">' + icon("refresh")
          + (retryCount === wrongList.length ? '重练本次错题' : '重练剩余错题') + '（' + retryCount + '）</button>' : "")
        + '<button data-act="examAgain" class="btn ' + (retryCount ? 'tonal' : 'filled') + '">' + icon("quiz") + '再考一次</button>'
        + '<button data-act="examBack" class="btn">返回练习</button></div></section>'
        + (wrongList.length ? '<section class="card review-list"><h3 class="review-title">错题回顾 <span>' + wrongList.length + ' 题</span></h3>' + rows + '</section>' : rows)
        + '</div>';
    }
  };

  /* ============ 流程 ============ */
  function launchExam() {
    var c = cfgState();
    var pool = examPool(c);
    if (!pool.length) { U.toast("请至少选择一种题型"); return; }
    var count = Math.max(1, Math.min(c.count, pool.length));
    var startedAt = Date.now();
    var picked = U.shuffle(pool, startedAt).slice(0, count);
    var minutes = Math.max(0, Number(c.minutes) || 0);
    examDragSel = { left: null, slot: null };
    App.exam = {
      sid: App.subject.id,
      ids: picked.map(function (q) { return q.id; }),
      answers: {},
      marks: {},
      idx: 0,
      startedAt: startedAt,
      endsAt: minutes ? startedAt + minutes * 60000 : 0,
      minutes: minutes,
      shuffle: !!c.shuffle
    };
    saveExam(App.exam, "new");
    App.setView("examRun");
    window.scrollTo(0, 0);
  }
  function startExam() {
    var pending = loadExam();
    if (pending) {
      return confirmExam("开始新考试？", "新试卷会替换上次未交卷的考试，原来的作答将无法恢复。", "开始新考试", function () {
        if (!samePaper(pending, loadExam())) return stopStaleExam();
        launchExam();
      });
    }
    launchExam();
  }
  function resumeExam() {
    var p = loadExam();
    if (!p) { U.toast("没有可继续的考试"); App.render(); return; }
    if (!subjectById(p.sid) || !examQuestions(p).length) {
      U.toast("原试卷的题库或题目已不存在，请重新组卷。");
      return;
    }
    if (p.sid !== App.subject.id) App.selectSubject(p.sid);
    memoryOnly = false;
    examDragSel = { left: null, slot: null };
    App.exam = p;
    if (remaining(p) === 0) { submitExam(true); return; }
    App.setView("examRun");
    window.scrollTo(0, 0);
  }
  function exitExam() {
    clearExamAuto();
    if (!App.exam || !saveExam(App.exam) || memoryOnly) return;
    App.exam = null;
    document.body.classList.remove("drawer-open");
    App.setView("examConfig");
    window.scrollTo(0, 0);
    var resume = document.querySelector('[data-act="examResume"]');
    if (resume) resume.focus({ preventScroll: true });
  }

  // 试卷和错题回顾使用同一显示顺序，避免把原选项字母误当作考试时所选的字母。
  function reviewItem(ex, q, i) {
    var a = answerOf(ex, q.id);
    var picked = (a && a.picked) || [];
    var item = { q: q, position: i + 1, correct: !!(a && U.isCorrect(q, picked)), blank: !a, pickedArr: picked.slice() };
    if (q.type === "FILL_BLANK") {
      var parts = U.fillParts(q);
      item.mine = U.extractFillValues(picked, parts.length).map(function (v) { return v || "（未填）"; }).join(" ｜ ");
      item.right = parts.join(" ｜ ");
    } else if (q.type === "DRAG") {
      item.order = examDragOrderFor(ex, q);
      function displayPairs(raw) {
        var display = U.parseDragPairs(raw).map(function (pair) {
          return (item.order.indexOf(pair[0]) + 1 || pair[0]) + "-" + pair[1];
        });
        return U.dragPairsDisplay(display);
      }
      item.mine = displayPairs(picked);
      item.right = displayPairs(q.answer) || U.plain(q.answerDisplay || q.answer);
    } else {
      item.order = examPermFor(ex, q);
      function displayLabels(labels) {
        return item.order.map(function (oi, pos) {
          return labels.includes(q.options[oi].label) ? U.LETTERS[pos] : "";
        }).join("");
      }
      item.mine = displayLabels(picked);
      item.right = displayLabels(U.answerLetters(q.answer));
    }
    return item;
  }

  function submitExam(auto, locked) {
    clearExamAuto();
    var ex = App.exam;
    if (!ex || !syncExam(ex)) return;
    var qs = examQuestions(ex);
    var answered = qs.filter(function (q) { return ex.answers[q.id]; }).length;
    if (!auto && answered < qs.length) {
      return confirmExam("现在交卷？", "还有 " + (qs.length - answered) + " 题未作答，交卷后这些题将计为未答并加入错题本。", "确认交卷", function () { submitExam(true); });
    }
    // 两个标签同时到时，第二个取得锁后须再次核对试卷。
    if (!locked && navigator.locks) {
      return navigator.locks.request(KEY, function () {
        if (App.exam === ex) submitExam(true, true);
      });
    }
    var perType = {};
    var right = 0;
    var review = qs.map(function (q, i) {
      var item = reviewItem(ex, q, i);
      if (!perType[q.type]) perType[q.type] = { total: 0, right: 0 };
      perType[q.type].total++;
      if (item.correct) { right++; perType[q.type].right++; }
      return item;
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
    document.body.classList.remove("drawer-open");
    U.closeModal();
    App.setView("examResult");
    window.scrollTo(0, 0);
  }

  function examGoTo(nextIdx) {
    clearExamAuto();
    if (!App.exam) return;
    examDragSel = { left: null, slot: null };
    App.exam.idx = nextIdx;
    if (!saveExam(App.exam)) return;
    App.render();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  /* ============ 事件 ============ */
  document.addEventListener("click", function (e) {
    // 放大选项图片时，公共灯箱已经处理点击，不要把它记成作答。
    if (e.defaultPrevented) return;
    var t = e.target.closest ? e.target.closest("[data-etype],[data-esource],[data-act],[data-epick],[data-exjump],[data-toggle]") : null;
    if (!t || !t.closest(".exam-config,.exam-run,.exam-result")) return;
    var c = cfgState();

    var source = t.getAttribute("data-esource");
    if (source) {
      if (source !== c.source) {
        c.source = source;
        App.render();
      }
      return;
    }
    var et = t.getAttribute("data-etype");
    if (et) {
      var i = c.types.indexOf(et);
      var avail = AUTO_TYPES.filter(function (x) {
        return sourcePool(c).some(function (q) { return q.type === x; });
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
      if (!saveExam(ex, "answers", q.id)) return;
      App.render();
      if (App.settings.examAutoNext && q.type !== "MULTIPLE" && ex.idx < qs.length - 1) {
        clearExamAuto();
        examAutoTimer = setTimeout(function () {
          examAutoTimer = null;
          if (App.view === "examRun" && App.exam && App.exam.idx < qs.length - 1 && !document.getElementById("lightbox").open) {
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
    if (act === "settings") { clearExamAuto(); return; }
    if (act === "openDrawer") { clearExamAuto(); locateExamQuestion(true); return; }
    if (act === "closeDrawer") {
      document.querySelector('.exam-main [data-act="openDrawer"]').focus({ preventScroll: true });
      return;
    }
    if (act === "examExit") return exitExam();
    if (act === "examReview") {
      if (!currentResult()) { App.render(); return; }
      App.setView("examResult", { review: true });
      window.scrollTo(0, 0);
      return;
    }
    if (act === "examStart") return startExam();
    if (act === "examResume") return resumeExam();
    if (act === "examDiscard") {
      var pending = loadExam();
      return confirmExam("放弃这场考试？", "本场作答和标记会被清除，其他考试记录将保留。", "确认放弃", function () {
        if (!samePaper(pending, loadExam())) return stopStaleExam();
        clearExam();
        App.exam = null;
        App.render();
      });
    }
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
      if (!saveExam(ex3, "marks", q3.id)) return;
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
      if (!saveExam(exM, "answers", qM.id)) return;
      App.render();
      return;
    }
    if (act === "examSubmit") return submitExam(false);
    if (act === "examRetryWrong") {
      var ids = retryIds(App.examResult);
      if (!ids.length) { App.render(); U.toast("本次考试的错题已清空"); return; }
      App.setPractice({ sid: App.examResult.sid, mode: "WRONG", ids: ids, type: "ALL", topic: "ALL", kw: "" });
      window.scrollTo(0, 0);
      U.toast("重练本次错题 · 共 " + App.practice.list.length + " 题");
      return;
    }
    if (act === "examAgain") { App.setView("examConfig"); window.scrollTo(0, 0); return; }
    if (act === "examBack") { App.setView("practice"); window.scrollTo(0, 0); return; }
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
    if (!saveExam(ex, "answers", q.id)) return;
    patchExamAnswerIndicators(ex);
  });

  function onConfigNumber(e) {
    var input = e.target;
    if (!input || (input.id !== "cfgCount" && input.id !== "cfgMinutes")) return;
    var value = Math.min(Number(input.max), Math.max(Number(input.min), Math.floor(Number(input.value) || 0)));
    var c = cfgState();
    if (input.id === "cfgCount") c.count = value;
    else c.minutes = value;
    if (e.type === "change") input.value = value;
    document.getElementById("paperSummary").textContent = paperSummary(c, examPool(c).length);
  }
  document.addEventListener("input", onConfigNumber);
  document.addEventListener("change", onConfigNumber);

  document.addEventListener("keydown", function (e) {
    if (App.view !== "examRun" || !App.exam || e.defaultPrevented || e.isComposing) return;
    if (e.key === "Escape" && e.target.closest(".exam-rail")) {
      document.querySelector('.exam-main [data-act="openDrawer"]').focus({ preventScroll: true });
      return;
    }
    if (document.querySelector(".exam-confirm[open], #modal.show, #lightbox.show") || document.body.classList.contains("drawer-open")) return;
    if (e.key === "Enter" && e.target && e.target.tagName === "BUTTON") return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (e.target.id === "search") return;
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

  App._bootHooks.push(function () {
    var p = loadExam();
    if (!p || !App.bank) return;
    pendingReminder = remaining(p) === 0 ? "上次考试已到时，可在「模拟考试」查看成绩" : "有一场未交卷的考试，可在「模拟考试」继续";
    U.toast(pendingReminder, 3600);
  });
})();
