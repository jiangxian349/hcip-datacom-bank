(function () {
  "use strict";

  var api, wrap, panel, previousFocus, resetButton;

  function title(name, label) {
    return '<h3>' + api.icon(name) + label + '</h3>';
  }

  function field(key, label, hint, limits) {
    var id = 'pref-' + key;
    var v = api.App.settings[key];
    var desc = hint ? ' aria-describedby="' + id + '-hint"' : '';
    var control;
    if (limits) {
      control = '<span class="pref-number"><input type="number" id="' + id + '" data-num="' + key + '"'
        + ' min="' + limits[0] + '" max="' + limits[1] + '" step="' + limits[2] + '" value="' + api.esc(v) + '"' + desc + '>'
        + '<span>' + limits[3] + '</span></span>';
    } else {
      control = '<button type="button" role="switch" id="' + id + '" data-toggle="' + key + '" class="switch' + (v ? ' on' : '')
        + '" aria-checked="' + !!v + '" aria-labelledby="' + id + '-label"' + desc + '></button>';
    }
    return '<div class="pref-row"' + (key === 'multiAutoSubmitSec' ? ' id="multiAutoLimitField"' : '') + '>'
      + '<label for="' + id + '"><span id="' + id + '-label">' + label + '</span>'
      + (hint ? '<small id="' + id + '-hint">' + hint + '</small>' : '') + '</label>' + control + '</div>';
  }

  function typeStats() {
    var current = api.App.util.cur();
    var byType = {};
    var wrong = new Set(current.wrong);
    var fav = new Set(current.fav);
    api.App.subject.questions.forEach(function (q) {
      var group = byType[q.type] || (byType[q.type] = { total: 0, done: 0, wrong: 0, fav: 0 });
      if (q.answerStatus !== "pending") group.total++;
      if (current.answers[q.id]) group.done++;
      if (wrong.has(q.id)) group.wrong++;
      if (fav.has(q.id)) group.fav++;
    });
    return byType;
  }

  function resets() {
    var groups = typeStats();
    return '<p class="prefs-current"><span>当前科目</span><strong>' + api.esc(api.App.subject.name) + '</strong></p>'
      + '<div class="prefs-records-head"><span>题型</span><span>已答 / 总数</span></div>'
      + Object.keys(api.TYPES).filter(function (type) { return groups[type]; }).map(function (type) {
        var group = groups[type];
        var name = api.TYPES[type];
        return '<div class="prefs-reset-row"><span>' + name + '</span><span class="prefs-total">'
          + '<b>' + group.done + '</b> / ' + group.total + '</span>'
          + '<button type="button" class="prefs-reset" data-reset-type="' + type + '" aria-label="重置' + name + '记录">重置</button></div>';
      }).join('')
      + '<button type="button" class="prefs-reset-all" data-act="resetSubject" data-reset-type="ALL">重置当前科目全部记录</button>';
  }

  function content() {
    return '<div class="modal prefs" role="dialog" aria-modal="true" aria-labelledby="prefs-title" tabindex="-1">'
      + '<header class="prefs-head"><h2 id="prefs-title">设置</h2>'
      + '<span class="prefs-saved" role="status">' + api.icon('check') + '修改自动保存</span>'
      + '<button type="button" class="btn prefs-update" data-act="checkUpdate" aria-haspopup="dialog">' + api.icon('refresh') + '检查更新</button>'
      + '<button type="button" class="icon-btn" data-act="closeModal" aria-label="关闭设置" title="关闭设置 (Esc)">' + api.icon('close') + '</button></header>'
      + '<div class="prefs-body"><div class="prefs-grid">'
      + '<div class="prefs-column prefs-practice">'
      + '<section>' + title('tune', '练习设置')
      + field('shuffleOptions', '选项乱序', '判断题保持原序')
      + field('showReverseWarn', '反向审题提醒', '留意“不正确”等问法')
      + field('roundSize', '乱序和弱项题量', '填 0 练习全部题目', [0, 9999, 1, '题'])
      + '</section>'
      + '<section>' + title('timer', '自动跳题与提交')
      + field('autoNext', '答对自动下一题', '')
      + field('autoNextDelay', '跳题延迟', '', [0.2, 10, 0.1, '秒'])
      + field('multiAutoSubmit', '多选自动提交', '选全正确答案后提交')
      + field('multiAutoSubmitSec', '自动提交时限', '填 0 不限时', [0, 60, 0.1, '秒'])
      + '</section></div>'
      + '<div class="prefs-column">'
      + '<section>' + title('exam', '模拟考试')
      + field('examCount', '默认题量', '', [1, 999, 1, '题'])
      + field('examMinutes', '默认时长', '填 0 不限时', [0, 600, 1, '分钟'])
      + field('examAutoNext', '答后自动跳题', '仅单选题和判断题')
      + '</section>'
      + '<section>' + title('eye', '界面显示')
      + field('eye', '深色模式', '')
      + field('showSearch', '练习页常显搜索栏', '')
      + field('showExtraBanks', '显示资助知识题库', '')
      + field('fontSize', '正文字号', '相对默认字号调整', [-2, 6, 1, 'px'])
      + '</section></div>'
      + '<div class="prefs-column prefs-records"><section>' + title('reset', '按题型重置')
      + '<div id="prefs-reset-list">' + resets() + '</div></section>'
      + '<section class="prefs-backup">' + title('notes', '全部科目备份')
      + '<div><button type="button" class="btn tonal" data-act="exportRec">' + api.icon('download') + '导出 JSON</button>'
      + '<button type="button" class="btn tonal" data-act="importRec">' + api.icon('upload') + '导入 JSON</button>'
      + '</div></section></div></div></div></div>';
  }

  function sync() {
    wrap.querySelectorAll('[data-toggle]').forEach(function (button) {
      var on = !!api.App.settings[button.dataset.toggle];
      button.classList.toggle('on', on);
      button.setAttribute('aria-checked', String(on));
    });
    ['autoNextDelay', 'multiAutoSubmitSec'].forEach(function (key) {
      var input = wrap.querySelector('[data-num="' + key + '"]');
      input.disabled = !(key === 'autoNextDelay' ? api.App.settings.autoNext : api.App.settings.multiAutoSubmit);
      input.closest('.pref-row').classList.toggle('pref-disabled', input.disabled);
    });
  }

  function saveNumber(input) {
    if (!input || !input.matches('input[data-num]')) return;
    var key = input.dataset.num;
    var n = input.valueAsNumber;
    if (Number.isFinite(n)) {
      n = Math.max(+input.min, Math.min(+input.max, n));
      n = Number(n.toFixed(input.step === '1' ? 0 : 1));
      if (n !== api.App.settings[key]) api.update(key, n);
    }
    input.value = api.App.settings[key];
  }

  function confirmReset(button) {
    var type = button.dataset.resetType;
    var all = type === 'ALL';
    var group = typeStats()[type];
    var subject = api.esc(api.App.subject.name);
    var heading = all ? '重置当前科目全部记录？' : '重置' + api.TYPES[type] + '记录？';
    var copy = all
      ? '将清空「' + subject + '」的全部答题记录、错题、收藏和历史成绩。其他科目和未交卷考试会保留。'
      : '将删除「' + subject + '」中' + api.TYPES[type] + '的 ' + group.done + ' 条答题记录，移除本题型的 ' + group.wrong
        + ' 道错题。其他题型和考试记录会保留。';
    var option = !all && group.fav
      ? '<label class="prefs-fav"><input type="checkbox" id="prefs-clear-fav">同时取消本题型的 ' + group.fav + ' 个收藏</label>' : '';
    resetButton = button;
    panel.inert = true;
    wrap.insertAdjacentHTML('beforeend', '<div class="prefs-confirm-layer"><div class="prefs-confirm" role="alertdialog" aria-modal="true" tabindex="-1"'
      + ' aria-labelledby="prefs-confirm-title" aria-describedby="prefs-confirm-msg">'
      + '<h3 id="prefs-confirm-title">' + heading + '</h3><p id="prefs-confirm-msg">' + copy + '</p>' + option
      + '<div><button type="button" class="btn" data-act="cancelReset">取消</button>'
      + '<button type="button" class="btn filled" data-act="confirmReset">确认重置</button></div></div></div>');
    wrap.querySelector('[data-act=cancelReset]').focus({ preventScroll: true });
  }

  function dismissReset(doReset) {
    var type = resetButton.dataset.resetType;
    var checkbox = wrap.querySelector('#prefs-clear-fav');
    if (doReset) {
      api.reset(type, type === 'ALL' || !!(checkbox && checkbox.checked));
      wrap.querySelector('#prefs-reset-list').innerHTML = resets();
    }
    wrap.querySelector('.prefs-confirm-layer').remove();
    panel.inert = false;
    wrap.querySelector('[data-reset-type="' + type + '"]').focus({ preventScroll: true });
    resetButton = null;
  }

  function click(e) {
    e.stopPropagation();
    if (e.target === wrap) return resetButton ? dismissReset(false) : close();
    if (e.target.classList.contains('prefs-confirm-layer')) return dismissReset(false);
    var button = e.target.closest('button');
    if (!button) return;
    var act = button.dataset.act;
    if (resetButton) {
      if (act === 'confirmReset' || act === 'cancelReset') dismissReset(act === 'confirmReset');
      return;
    }
    if (act === 'closeModal') return close();
    if (act === 'checkUpdate') return window.QuizUpdate.open();
    if (act === 'exportRec') return api.exportRecords();
    if (act === 'importRec') return api.importRecords();
    if (button.dataset.resetType) return confirmReset(button);
    var key = button.dataset.toggle;
    if (key) {
      api.update(key, !api.App.settings[key]);
      if (key === 'showExtraBanks') wrap.querySelector('#prefs-reset-list').innerHTML = resets();
      sync();
    }
  }

  function change(e) {
    e.stopPropagation();
    saveNumber(e.target);
  }

  function keydown(e) {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (resetButton) dismissReset(false);
      else close();
    } else if (e.key === 'Enter' && e.target.matches('input[data-num]')) {
      e.preventDefault();
      saveNumber(e.target);
      e.target.select();
    } else if (e.key === 'Tab') {
      var active = resetButton ? wrap.querySelector('.prefs-confirm') : panel;
      var focus = active.querySelectorAll('button:enabled, input:enabled');
      var first = focus[0], last = focus[focus.length - 1];
      if (e.shiftKey ? e.target === first || e.target === active : e.target === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
  }

  function open(options) {
    if (wrap || !options.App.subject) return;
    api = options;
    previousFocus = document.activeElement;
    wrap = document.getElementById('modal');
    wrap.innerHTML = content();
    wrap.classList.add('show', 'prefs-open');
    panel = wrap.querySelector('.prefs');
    wrap.addEventListener('click', click);
    wrap.addEventListener('change', change);
    wrap.addEventListener('keydown', keydown);
    document.body.classList.add('prefs-visible');
    sync();
    panel.focus({ preventScroll: true });
  }

  function close() {
    if (!wrap) return;
    saveNumber(document.activeElement);
    wrap.removeEventListener('click', click);
    wrap.removeEventListener('change', change);
    wrap.removeEventListener('keydown', keydown);
    wrap.classList.remove('show', 'prefs-open');
    wrap.innerHTML = '';
    document.body.classList.remove('prefs-visible');
    var returnTo = previousFocus;
    if (!returnTo || !returnTo.isConnected || !returnTo.getClientRects().length || returnTo === document.body) {
      returnTo = (api.App.view === 'examRun' && document.querySelector('.exambar [data-act=settings]'))
        || document.querySelector('.topbar [data-act=settings]');
    }
    if (returnTo) returnTo.focus({ preventScroll: true });
    wrap = panel = api = resetButton = previousFocus = null;
  }

  function refreshRecords() {
    if (!wrap) return;
    // 另一个标签页更改了数量，先收起旧的确认提示，避免按过期信息操作。
    if (resetButton) dismissReset(false);
    var focused = document.activeElement.dataset.resetType;
    wrap.querySelector('#prefs-reset-list').innerHTML = resets();
    if (focused) wrap.querySelector('[data-reset-type="' + focused + '"]')?.focus({ preventScroll: true });
  }

  window.QuizSettings = { open: open, close: close, refreshRecords: refreshRecords };
})();
