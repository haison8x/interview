/*
 * Flash cards for the English study pages.
 * Reads the cards straight from the page's table (columns .col-phrase, .col-meaning,
 * optional .col-note, .col-example; group rows tr.group-row; new items tr.new-row).
 * Progress is kept per page in localStorage with a simple Leitner schedule.
 */
(function () {
  'use strict';

  var PAGE = location.pathname.split('/').pop() || 'index.html';
  var STORE_KEY = 'flashcards:v1:' + PAGE;
  var SETTINGS_KEY = 'flashcards:v1:settings';
  var DAY = 86400000;
  var INTERVALS = [0, 1, 3, 7, 14, 30]; // days until the next review, per box
  var MAX_BOX = INTERVALS.length - 1;

  // ---------------------------------------------------------------- storage
  var storageOk = true;
  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      storageOk = false;
      return {};
    }
  }
  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      storageOk = false;
    }
  }
  var progress = readJson(STORE_KEY); // { cardId: { box, due, reviews, lapses } }
  var settings = readJson(SETTINGS_KEY); // { size, direction, scope:{page:value} }

  // ------------------------------------------------------------------ cards
  function readCards() {
    var cards = [];
    var group = '';
    var rows = document.querySelectorAll('table tbody tr');
    for (var i = 0; i < rows.length; i++) {
      var tr = rows[i];
      if (tr.classList.contains('group-row')) {
        group = tr.textContent.trim();
        continue;
      }
      var cell = function (cls) {
        var td = tr.querySelector('.' + cls);
        return td ? td.textContent.trim() : '';
      };
      var phrase = cell('col-phrase');
      if (!phrase) continue;
      cards.push({
        id: phrase.toLowerCase(),
        no: cell('col-stt'),
        phrase: phrase,
        meaning: cell('col-meaning'),
        note: cell('col-note'),
        example: cell('col-example'),
        group: group,
        isNew: tr.classList.contains('new-row'),
      });
    }
    return cards;
  }
  var CARDS = readCards();
  if (!CARDS.length) return;

  function groups() {
    var seen = [];
    CARDS.forEach(function (c) {
      if (c.group && seen.indexOf(c.group) < 0) seen.push(c.group);
    });
    return seen;
  }
  function inScope(card, scope) {
    if (scope === 'new') return card.isNew;
    if (scope.indexOf('group:') === 0) return card.group === scope.slice(6);
    return true;
  }
  function endOfToday() {
    var d = new Date();
    d.setHours(23, 59, 59, 999);
    return d.getTime();
  }
  function startOfToday() {
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  function stats(scope) {
    var s = { total: 0, studied: 0, due: 0, unseen: 0, mastered: 0 };
    var end = endOfToday();
    CARDS.forEach(function (c) {
      if (!inScope(c, scope)) return;
      s.total++;
      var p = progress[c.id];
      if (!p) {
        s.unseen++;
        return;
      }
      s.studied++;
      if (p.due <= end) s.due++;
      if (p.box >= 4) s.mastered++;
    });
    return s;
  }
  function buildSession(scope, size) {
    var end = endOfToday();
    var scoped = CARDS.filter(function (c) {
      return inScope(c, scope);
    });
    var due = scoped
      .filter(function (c) {
        return progress[c.id] && progress[c.id].due <= end;
      })
      .sort(function (a, b) {
        return progress[a.id].due - progress[b.id].due;
      });
    var unseen = scoped.filter(function (c) {
      return !progress[c.id];
    });
    var picked = due.concat(unseen).slice(0, size);
    var extra = false;
    if (!picked.length) {
      // Nothing due and nothing new: extra practice, weakest cards first.
      extra = true;
      picked = scoped
        .slice()
        .sort(function (a, b) {
          var pa = progress[a.id];
          var pb = progress[b.id];
          return pa.box - pb.box || pa.due - pb.due;
        })
        .slice(0, size);
    }
    return { cards: picked, extra: extra };
  }
  function nextBox(card, rating) {
    var box = progress[card.id] ? progress[card.id].box : 0;
    if (rating === 1) return 0;
    if (rating === 2) return Math.min(box + 1, MAX_BOX);
    return Math.min(box + 2, MAX_BOX);
  }
  function intervalLabel(box) {
    var days = INTERVALS[box];
    if (days === 0) return 'ôn lại ngay';
    if (days === 1) return '1 ngày';
    return days + ' ngày';
  }
  function rate(card, rating) {
    var p = progress[card.id] || { box: 0, due: 0, reviews: 0, lapses: 0 };
    p.box = nextBox(card, rating);
    p.reviews++;
    if (rating === 1) p.lapses++;
    p.due = rating === 1 ? Date.now() : startOfToday() + INTERVALS[p.box] * DAY;
    progress[card.id] = p;
    writeJson(STORE_KEY, progress);
  }

  // ----------------------------------------------------------------- speech
  var canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  function speakable(text) {
    return text
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\s*\+[^.,?!]*/g, ' ')
      .replace(/\.\.\.|…/g, ' ')
      .replace(/\s*\/\s*/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function speak(text) {
    if (!canSpeak) return;
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(speakable(text));
    u.lang = 'en-US';
    u.rate = 0.95;
    var voices = window.speechSynthesis.getVoices();
    for (var i = 0; i < voices.length; i++) {
      if (/^en[-_]US/i.test(voices[i].lang)) {
        u.voice = voices[i];
        break;
      }
    }
    window.speechSynthesis.speak(u);
  }

  // ----------------------------------------------------------------- styles
  var css =
    '.fc-open-btn{padding:9px 14px;background:#059669;color:#fff;border:none;border-radius:8px;font-size:.9rem;font-weight:600;cursor:pointer}' +
    '.fc-open-btn:hover{background:#047857}' +
    '.fc-overlay{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:12px;z-index:1000}' +
    '.fc-dialog{background:#fff;color:#1f2937;width:min(640px,100%);max-height:92vh;overflow:auto;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-family:inherit}' +
    '.fc-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e5e7eb}' +
    '.fc-head h2{margin:0;font-size:1.1rem}' +
    '.fc-x{background:none;border:none;font-size:1.6rem;line-height:1;cursor:pointer;color:#6b7280;padding:0 4px}' +
    '.fc-body{padding:18px;outline:none}' +
    '.fc-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px}' +
    '.fc-stat{background:#f6f8fa;border-radius:8px;padding:8px;text-align:center}' +
    '.fc-stat b{display:block;font-size:1.25rem;color:#1e3a8a}' +
    '.fc-stat span{font-size:.78rem;color:#6b7280}' +
    '.fc-field{display:block;margin-bottom:12px;font-size:.9rem;font-weight:600}' +
    '.fc-field select{display:block;width:100%;margin-top:4px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:.95rem;font-weight:400;background:#fff}' +
    '.fc-hint{font-size:.88rem;color:#4b5563;background:#eff6ff;border-left:4px solid #1d4ed8;border-radius:6px;padding:8px 12px;margin:4px 0 16px}' +
    '.fc-primary{width:100%;padding:12px;background:#1d4ed8;color:#fff;border:none;border-radius:10px;font-size:1rem;font-weight:600;cursor:pointer}' +
    '.fc-primary:hover{background:#1e40af}' +
    '.fc-primary:disabled{background:#94a3b8;cursor:default}' +
    '.fc-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:16px;font-size:.82rem;color:#6b7280;flex-wrap:wrap}' +
    '.fc-danger{background:none;border:1px solid #fca5a5;color:#b91c1c;border-radius:8px;padding:6px 10px;font-size:.85rem;cursor:pointer}' +
    '.fc-danger:hover{background:#fef2f2}' +
    '.fc-meta{display:flex;justify-content:space-between;font-size:.82rem;color:#6b7280;margin-bottom:10px;gap:8px}' +
    '.fc-bar{height:4px;background:#e5e7eb;border-radius:2px;margin-bottom:14px;overflow:hidden}' +
    '.fc-bar i{display:block;height:100%;background:#1d4ed8}' +
    '.fc-card{border:1px solid #e5e7eb;border-radius:12px;padding:22px 18px;min-height:150px;text-align:center;background:#f8fafc}' +
    '.fc-prompt{font-size:1.25rem;font-weight:600;color:#0f172a}' +
    '.fc-sub{margin-top:8px;font-size:.85rem;color:#6b7280}' +
    '.fc-answer{margin-top:16px;padding-top:16px;border-top:1px dashed #cbd5e1}' +
    '.fc-answer .fc-big{font-size:1.25rem;font-weight:700;color:#1e3a8a}' +
    '.fc-answer p{margin:8px 0 0}' +
    '.fc-note{font-size:.88rem;color:#4b5563}' +
    '.fc-ex{font-style:italic;color:#374151}' +
    '.fc-say{background:none;border:1px solid #cbd5e1;border-radius:6px;cursor:pointer;font-size:.85rem;padding:2px 8px;margin-left:6px;vertical-align:middle}' +
    '.fc-actions{display:grid;gap:8px;margin-top:14px}' +
    '.fc-rates{grid-template-columns:repeat(3,1fr)}' +
    '.fc-rate{padding:10px 6px;border:none;border-radius:10px;font-size:.92rem;font-weight:600;cursor:pointer;color:#fff}' +
    '.fc-rate small{display:block;font-weight:400;font-size:.75rem;opacity:.9}' +
    '.fc-r1{background:#dc2626}.fc-r2{background:#2563eb}.fc-r3{background:#059669}' +
    '.fc-kbd{font-size:.75rem;color:#6b7280;text-align:center;margin-top:10px}' +
    '.fc-summary{text-align:center}' +
    '.fc-summary .fc-big{font-size:1.4rem;font-weight:700;margin-bottom:8px}' +
    '@media print{.fc-open-btn,.fc-overlay{display:none!important}}' +
    '@media (max-width:520px){.fc-stats{grid-template-columns:repeat(2,1fr)}}';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // --------------------------------------------------------------- DOM utils
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'text') node.textContent = attrs[k];
        else if (k === 'onclick') node.addEventListener('click', attrs[k]);
        else node.setAttribute(k, attrs[k]);
      });
    }
    (children || []).forEach(function (c) {
      if (c) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  // ----------------------------------------------------------------- dialog
  var overlay = null;
  var body = null;
  var session = null; // { queue, index, flipped, again, good, done, total, extra }
  var lastFocus = null;

  function open() {
    if (overlay) return;
    lastFocus = document.activeElement;
    body = el('div', { class: 'fc-body', tabindex: '-1' });
    var closeBtn = el('button', { class: 'fc-x', 'aria-label': 'Đóng', text: '×', onclick: close });
    var dialog = el('div', { class: 'fc-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Flash card' }, [
      el('div', { class: 'fc-head' }, [el('h2', { text: 'Flash card' }), closeBtn]),
      body,
    ]);
    overlay = el('div', { class: 'fc-overlay' }, [dialog]);
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) close();
    });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    renderSetup();
    closeBtn.focus();
  }

  function close() {
    if (!overlay) return;
    if (canSpeak) window.speechSynthesis.cancel();
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    overlay = null;
    session = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function scopeValue() {
    var s = (settings.scope && settings.scope[PAGE]) || 'all';
    if (s === 'new' && !CARDS.some(function (c) { return c.isNew; })) return 'all';
    if (s.indexOf('group:') === 0 && groups().indexOf(s.slice(6)) < 0) return 'all';
    return s;
  }

  function renderSetup() {
    session = null;
    body.innerHTML = '';
    var scope = scopeValue();
    var size = settings.size || 20;
    var direction = settings.direction || 'vi-en';

    var scopeSel = el('select', { id: 'fc-scope' });
    var addOpt = function (value, label) {
      var o = el('option', { value: value, text: label });
      if (value === scope) o.selected = true;
      scopeSel.appendChild(o);
    };
    addOpt('all', 'Tất cả (' + CARDS.length + ')');
    var newCount = CARDS.filter(function (c) { return c.isNew; }).length;
    if (newCount) addOpt('new', 'Chỉ các mục mới, nền xanh (' + newCount + ')');
    groups().forEach(function (g) {
      var n = CARDS.filter(function (c) { return c.group === g; }).length;
      addOpt('group:' + g, g + ' (' + n + ')');
    });

    var sizeSel = el('select', { id: 'fc-size' });
    [10, 20, 30, 50].forEach(function (n) {
      var o = el('option', { value: String(n), text: n + ' thẻ' });
      if (n === size) o.selected = true;
      sizeSel.appendChild(o);
    });

    var dirSel = el('select', { id: 'fc-dir' });
    [
      ['vi-en', 'Việt → Anh: nhìn nghĩa, tự nói câu tiếng Anh (luyện nói)'],
      ['en-vi', 'Anh → Việt: nhìn tiếng Anh, nhớ nghĩa'],
    ].forEach(function (d) {
      var o = el('option', { value: d[0], text: d[1] });
      if (d[0] === direction) o.selected = true;
      dirSel.appendChild(o);
    });

    var statsBox = el('div', { class: 'fc-stats' });
    var startBtn = el('button', { class: 'fc-primary', text: 'Bắt đầu' });

    function refresh() {
      var s = stats(scopeSel.value);
      statsBox.innerHTML = '';
      [
        [s.due, 'Đến hạn ôn'],
        [s.unseen, 'Chưa học'],
        [s.studied, 'Đã học'],
        [s.mastered, 'Đã thuộc'],
      ].forEach(function (x) {
        statsBox.appendChild(el('div', { class: 'fc-stat' }, [el('b', { text: String(x[0]) }), el('span', { text: x[1] })]));
      });
      startBtn.textContent = s.due || s.unseen ? 'Bắt đầu' : 'Ôn thêm (hôm nay đã ôn hết)';
    }
    scopeSel.addEventListener('change', refresh);
    refresh();

    startBtn.addEventListener('click', function () {
      settings.size = parseInt(sizeSel.value, 10);
      settings.direction = dirSel.value;
      settings.scope = settings.scope || {};
      settings.scope[PAGE] = scopeSel.value;
      writeJson(SETTINGS_KEY, settings);
      startSession(scopeSel.value, settings.size);
    });

    var studiedTotal = Object.keys(progress).length;
    var clearBtn = el('button', { class: 'fc-danger', text: 'Xóa tiến độ học' });
    clearBtn.addEventListener('click', function () {
      var n = Object.keys(progress).length;
      if (!n) {
        window.alert('Chưa có tiến độ nào để xóa.');
        return;
      }
      if (!window.confirm('Xóa toàn bộ tiến độ flash card của trang này (' + n + ' thẻ đã học)?\nKhông thể hoàn tác.')) return;
      progress = {};
      try {
        localStorage.removeItem(STORE_KEY);
      } catch (e) {
        storageOk = false;
      }
      renderSetup();
    });

    body.appendChild(statsBox);
    body.appendChild(el('label', { class: 'fc-field', for: 'fc-scope' }, ['Phạm vi', scopeSel]));
    body.appendChild(el('label', { class: 'fc-field', for: 'fc-size' }, ['Số thẻ mỗi lượt', sizeSel]));
    body.appendChild(el('label', { class: 'fc-field', for: 'fc-dir' }, ['Chiều học', dirSel]));
    body.appendChild(
      el('p', {
        class: 'fc-hint',
        text:
          'Mẹo: chọn Việt → Anh. Nhìn nghĩa, nói TO cụm từ và tự đặt một câu của riêng bạn, rồi mới lật thẻ để so. ' +
          'Thẻ chưa nhớ sẽ quay lại ngay trong lượt; thẻ đã nhớ sẽ được hẹn ôn sau 1, 3, 7, 14, 30 ngày.',
      })
    );
    body.appendChild(startBtn);
    body.appendChild(
      el('div', { class: 'fc-foot' }, [
        el('span', {
          text: storageOk
            ? 'Tiến độ lưu trong trình duyệt này (' + studiedTotal + ' thẻ đã học trên trang).'
            : 'Trình duyệt không cho lưu dữ liệu: tiến độ sẽ mất khi đóng trang.',
        }),
        clearBtn,
      ])
    );
  }

  function startSession(scope, size) {
    var picked = buildSession(scope, size);
    session = {
      queue: picked.cards.slice(),
      index: 0,
      flipped: false,
      again: 0,
      good: 0,
      seen: {},
      total: picked.cards.length,
      extra: picked.extra,
    };
    renderCard();
  }

  function renderCard() {
    body.innerHTML = '';
    if (session.index >= session.queue.length) {
      renderSummary();
      return;
    }
    var card = session.queue[session.index];
    var viToEn = (settings.direction || 'vi-en') === 'vi-en';
    var doneCount = Object.keys(session.seen).length;
    var box = progress[card.id] ? progress[card.id].box : null;

    var bar = el('div', { class: 'fc-bar' }, [el('i')]);
    bar.firstChild.style.width = Math.round((doneCount / session.total) * 100) + '%';
    body.appendChild(
      el('div', { class: 'fc-meta' }, [
        el('span', { text: 'Đã xong ' + doneCount + '/' + session.total + (session.extra ? ' · ôn thêm' : '') }),
        el('span', { text: box === null ? 'Thẻ mới' : 'Hộp ' + box + '/' + MAX_BOX }),
      ])
    );
    body.appendChild(bar);

    var front = viToEn
      ? [el('div', { class: 'fc-prompt', text: card.meaning }), el('div', { class: 'fc-sub', text: 'Nói to cụm từ tiếng Anh, rồi đặt một câu của bạn.' })]
      : [el('div', { class: 'fc-prompt', text: card.phrase }), el('div', { class: 'fc-sub', text: 'Nghĩa là gì? Dùng trong tình huống nào?' })];
    if (card.group) front.push(el('div', { class: 'fc-sub', text: card.group }));
    var cardBox = el('div', { class: 'fc-card' }, front);
    body.appendChild(cardBox);

    if (!session.flipped) {
      var flipBtn = el('button', { class: 'fc-primary', text: 'Lật thẻ' });
      flipBtn.addEventListener('click', flip);
      body.appendChild(el('div', { class: 'fc-actions' }, [flipBtn]));
      body.appendChild(el('div', { class: 'fc-kbd', text: 'Phím tắt: Space = lật thẻ · Esc = đóng' }));
      body.focus(); // keep focus off the buttons so Space/1/2/3 only go through onKey
      return;
    }

    var answer = el('div', { class: 'fc-answer' });
    var big = el('div', { class: 'fc-big' }, [viToEn ? card.phrase : card.meaning]);
    if (canSpeak) big.appendChild(el('button', { class: 'fc-say', title: 'Nghe phát âm', text: '🔊', onclick: function () { speak(card.phrase); } }));
    answer.appendChild(big);
    if (!viToEn) answer.appendChild(el('p', { class: 'fc-note', text: card.phrase }));
    if (card.note) answer.appendChild(el('p', { class: 'fc-note', text: card.note }));
    if (card.example) {
      var ex = el('p', { class: 'fc-ex' }, [card.example]);
      if (canSpeak) ex.appendChild(el('button', { class: 'fc-say', title: 'Nghe câu ví dụ', text: '🔊', onclick: function () { speak(card.example); } }));
      answer.appendChild(ex);
    }
    cardBox.appendChild(answer);

    var rates = el('div', { class: 'fc-actions fc-rates' });
    [
      [1, 'fc-r1', 'Chưa nhớ'],
      [2, 'fc-r2', 'Nhớ'],
      [3, 'fc-r3', 'Dễ'],
    ].forEach(function (r) {
      var b = el('button', { class: 'fc-rate ' + r[1] }, [r[2], el('small', { text: '(' + r[0] + ') ' + intervalLabel(nextBox(card, r[0])) })]);
      b.addEventListener('click', function () {
        answerCard(r[0]);
      });
      rates.appendChild(b);
    });
    body.appendChild(rates);
    body.appendChild(el('div', { class: 'fc-kbd', text: 'Phím tắt: 1 = chưa nhớ · 2 = nhớ · 3 = dễ · Esc = đóng' }));
    body.focus();
  }

  function flip() {
    if (!session || session.flipped) return;
    session.flipped = true;
    renderCard();
  }

  function answerCard(rating) {
    if (!session || !session.flipped) return;
    var card = session.queue[session.index];
    rate(card, rating);
    if (rating === 1) {
      session.again++;
      // Show it again a few cards later in this session.
      var pos = Math.min(session.index + 4, session.queue.length);
      session.queue.splice(pos, 0, card);
    } else {
      session.good++;
      session.seen[card.id] = true;
    }
    session.index++;
    session.flipped = false;
    renderCard();
  }

  function renderSummary() {
    var s = stats(scopeValue());
    var again = el('button', { class: 'fc-primary', text: s.due || s.unseen ? 'Học lượt tiếp' : 'Ôn thêm' });
    again.addEventListener('click', function () {
      startSession(scopeValue(), settings.size || 20);
    });
    var back = el('button', { class: 'fc-danger', text: 'Về màn hình chọn' });
    back.style.borderColor = '#cbd5e1';
    back.style.color = '#1f2937';
    back.addEventListener('click', renderSetup);
    body.appendChild(
      el('div', { class: 'fc-summary' }, [
        el('div', { class: 'fc-big', text: session.total ? 'Xong lượt này! 🎉' : 'Không có thẻ nào trong phạm vi này.' }),
        el('p', { text: session.total + ' thẻ · ' + session.again + ' lần "chưa nhớ"' }),
        el('p', { class: 'fc-note', text: 'Còn lại trong phạm vi: ' + s.due + ' thẻ đến hạn, ' + s.unseen + ' thẻ chưa học.' }),
      ])
    );
    body.appendChild(el('div', { class: 'fc-actions' }, [again, back]));
    again.focus();
  }

  function onKey(ev) {
    if (!overlay) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      close();
      return;
    }
    if (!session || ev.target.tagName === 'SELECT') return;
    if (!session.flipped && (ev.key === ' ' || ev.key === 'Enter') && session.index < session.queue.length) {
      ev.preventDefault();
      flip();
    } else if (session.flipped && (ev.key === '1' || ev.key === '2' || ev.key === '3')) {
      ev.preventDefault();
      answerCard(parseInt(ev.key, 10));
    }
  }

  // ------------------------------------------------------------ open button
  var btn = el('button', { type: 'button', class: 'fc-open-btn', text: '🃏 Học flash card' });
  btn.addEventListener('click', open);
  var actions = document.querySelector('.meta-actions');
  if (actions) actions.insertBefore(btn, actions.querySelector('.print-btn'));
  else document.body.insertBefore(btn, document.body.firstChild);
})();
