/*
 * Flash cards for the English study pages.
 * Reads the cards straight from a page's table (columns .col-phrase, .col-meaning,
 * optional .col-note, .col-example; group rows tr.group-row; new items tr.new-row).
 * The "all pages" scope fetches the other study pages and mixes their cards.
 * Progress is kept per source page in localStorage with a simple Leitner schedule,
 * so studying a card on its own page or in the mixed deck updates the same record.
 */
(function () {
  'use strict';

  var SOURCES = [
    { file: 'cum-tu-giao-tiep-b2.html', label: 'Cụm từ giao tiếp' },
    { file: 'trang-tu-b2.html', label: 'Trạng từ' },
    { file: 'collocations.html', label: 'Collocations' },
    { file: 'det-speaking.html', label: 'DET Speaking' },
    { file: 'det-writing.html', label: 'DET Writing' },
  ];
  var PAGE = location.pathname.split('/').pop() || 'index.html';
  var KEY_PREFIX = 'flashcards:v1:';
  var SETTINGS_KEY = KEY_PREFIX + 'settings';
  var DAY = 86400000;
  var INTERVALS = [0, 1, 3, 7, 14, 30]; // days until the next review, per box
  var MAX_BOX = INTERVALS.length - 1;
  var SIZES = [10, 20, 30, 50, 0]; // 0 = every card in the scope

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
  var stores = {}; // page -> { cardId: { box, due, reviews, lapses } }
  function store(page) {
    if (!stores[page]) stores[page] = readJson(KEY_PREFIX + page);
    return stores[page];
  }
  function prog(card) {
    return store(card.page)[card.id];
  }
  var settings = readJson(SETTINGS_KEY); // { size, direction, scope: { page: value } }

  function sourceLabel(page) {
    for (var i = 0; i < SOURCES.length; i++) if (SOURCES[i].file === page) return SOURCES[i].label;
    return page;
  }

  // ------------------------------------------------------------------ cards
  function readCards(doc, page) {
    var cards = [];
    var group = '';
    var rows = doc.querySelectorAll('table tbody tr');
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
        page: page,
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
  var LOCAL = readCards(document, PAGE); // cards of the page that is open (empty on index)
  var isSourcePage = SOURCES.some(function (s) { return s.file === PAGE; });
  if (!LOCAL.length && isSourcePage) return;

  // All pages, loaded on demand.
  var ALL = null; // array once loaded
  var allState = 'idle'; // idle | loading | ready | error
  var allError = '';
  var allWaiters = [];
  function loadAll(done) {
    if (allState === 'ready' || allState === 'error') {
      done();
      return;
    }
    allWaiters.push(done);
    if (allState === 'loading') return;
    allState = 'loading';
    var parts = SOURCES.map(function (s) {
      if (s.file === PAGE) return Promise.resolve(LOCAL);
      return fetch(s.file, { cache: 'no-cache' })
        .then(function (r) {
          if (!r.ok) throw new Error(s.file + ': HTTP ' + r.status);
          return r.text();
        })
        .then(function (html) {
          return readCards(new DOMParser().parseFromString(html, 'text/html'), s.file);
        });
    });
    Promise.all(parts)
      .then(function (lists) {
        ALL = [].concat.apply([], lists);
        allState = 'ready';
      })
      .catch(function (err) {
        allState = 'error';
        allError = String(err && err.message ? err.message : err);
      })
      .then(function () {
        var w = allWaiters;
        allWaiters = [];
        w.forEach(function (f) { f(); });
      });
  }

  // ------------------------------------------------------------------ scopes
  // 'all' = this page, 'new', 'group:<name>' = this page;
  // 'allpages', 'page:<file>' = loaded from all pages.
  function needsAll(scope) {
    return scope === 'allpages' || scope.indexOf('page:') === 0;
  }
  function scopeCards(scope) {
    if (needsAll(scope)) {
      if (allState !== 'ready') return null;
      if (scope === 'allpages') return ALL;
      var file = scope.slice(5);
      return ALL.filter(function (c) { return c.page === file; });
    }
    if (scope === 'new') return LOCAL.filter(function (c) { return c.isNew; });
    if (scope.indexOf('group:') === 0) {
      var g = scope.slice(6);
      return LOCAL.filter(function (c) { return c.group === g; });
    }
    return LOCAL;
  }
  function scopePages(scope) {
    if (scope === 'allpages') return SOURCES.map(function (s) { return s.file; });
    if (scope.indexOf('page:') === 0) return [scope.slice(5)];
    return [PAGE];
  }
  function localGroups() {
    var seen = [];
    LOCAL.forEach(function (c) {
      if (c.group && seen.indexOf(c.group) < 0) seen.push(c.group);
    });
    return seen;
  }
  function validScope(s) {
    if (!s) return false;
    if (s === 'allpages') return true;
    if (s.indexOf('page:') === 0) return !isSourcePage;
    if (!isSourcePage) return false;
    if (s === 'all') return true;
    if (s === 'new') return LOCAL.some(function (c) { return c.isNew; });
    if (s.indexOf('group:') === 0) return localGroups().indexOf(s.slice(6)) >= 0;
    return false;
  }
  function scopeValue() {
    var s = settings.scope && settings.scope[PAGE];
    return validScope(s) ? s : isSourcePage ? 'all' : 'allpages';
  }
  function sizeValue() {
    return SIZES.indexOf(settings.size) >= 0 ? settings.size : 20;
  }

  // -------------------------------------------------------------- scheduling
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
  function stats(cards) {
    var s = { total: 0, studied: 0, due: 0, unseen: 0, mastered: 0, known: 0 };
    var end = endOfToday();
    cards.forEach(function (c) {
      s.total++;
      var p = prog(c);
      if (!p) {
        s.unseen++;
        return;
      }
      s.studied++;
      if (p.known) {
        s.known++;
        s.mastered++;
        return;
      }
      if (p.due <= end) s.due++;
      if (p.box >= 4) s.mastered++;
    });
    return s;
  }
  // "Đã thuộc hoàn toàn": retired cards never come back in any session.
  function isKnown(c) {
    var p = prog(c);
    return !!(p && p.known);
  }
  // Interleave cards of different pages so a mixed session is not all one kind.
  function interleave(cards) {
    var byPage = {};
    var order = [];
    cards.forEach(function (c) {
      if (!byPage[c.page]) {
        byPage[c.page] = [];
        order.push(c.page);
      }
      byPage[c.page].push(c);
    });
    var out = [];
    for (var i = 0; out.length < cards.length; i++) {
      order.forEach(function (p) {
        if (i < byPage[p].length) out.push(byPage[p][i]);
      });
    }
    return out;
  }
  function buildSession(cards, size) {
    var end = endOfToday();
    cards = cards.filter(function (c) {
      return !isKnown(c);
    });
    var limit = size > 0 ? size : cards.length;
    var due = cards
      .filter(function (c) {
        var p = prog(c);
        return p && p.due <= end;
      })
      .sort(function (a, b) {
        return prog(a).due - prog(b).due;
      });
    var unseen = interleave(
      cards.filter(function (c) {
        return !prog(c);
      })
    );
    var picked = due.concat(unseen).slice(0, limit);
    var extra = false;
    if (!picked.length) {
      // Nothing due and nothing new: extra practice, weakest cards first.
      extra = true;
      picked = cards
        .slice()
        .sort(function (a, b) {
          var pa = prog(a);
          var pb = prog(b);
          return pa.box - pb.box || pa.due - pb.due;
        })
        .slice(0, limit);
    }
    return { cards: picked, extra: extra };
  }
  function nextBox(card, rating) {
    var p = prog(card);
    var box = p ? p.box : 0;
    if (rating === 1) return 0;
    if (rating === 2) return Math.min(box + 1, MAX_BOX);
    if (rating === 4) return MAX_BOX;
    return Math.min(box + 2, MAX_BOX);
  }
  function rateLabel(card, rating) {
    return rating === 4 ? 'không hiện nữa' : intervalLabel(nextBox(card, rating));
  }
  function intervalLabel(box) {
    var days = INTERVALS[box];
    if (days === 0) return 'ôn lại ngay';
    if (days === 1) return '1 ngày';
    return days + ' ngày';
  }
  function rate(card, rating) {
    var s = store(card.page);
    var p = s[card.id] || { box: 0, due: 0, reviews: 0, lapses: 0 };
    p.box = nextBox(card, rating);
    p.reviews++;
    if (rating === 1) p.lapses++;
    p.due = rating === 1 ? Date.now() : startOfToday() + INTERVALS[p.box] * DAY;
    if (rating === 4) p.known = true;
    else delete p.known;
    s[card.id] = p;
    writeJson(KEY_PREFIX + card.page, s);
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
    '.fc-open-btn{padding:9px 14px;background:#059669;color:#fff;border:none;border-radius:8px;font-size:.9rem;font-weight:600;cursor:pointer;font-family:inherit}' +
    '.fc-open-btn:hover{background:#047857}' +
    '.fc-overlay{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:12px;z-index:1000}' +
    '.fc-dialog{background:#fff;color:#1f2937;width:min(640px,100%);max-height:92vh;overflow:auto;border-radius:14px;box-shadow:0 20px 50px rgba(0,0,0,.25);font-family:inherit;line-height:1.5}' +
    '.fc-head{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e5e7eb}' +
    '.fc-head h2{margin:0;font-size:1.1rem}' +
    '.fc-x{background:none;border:none;font-size:1.6rem;line-height:1;cursor:pointer;color:#6b7280;padding:0 4px}' +
    '.fc-body{padding:18px;outline:none}' +
    '.fc-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px}' +
    '.fc-stat{background:#f6f8fa;border-radius:8px;padding:8px;text-align:center}' +
    '.fc-stat b{display:block;font-size:1.25rem;color:#1e3a8a}' +
    '.fc-stat span{font-size:.78rem;color:#6b7280}' +
    '.fc-field{display:block;margin-bottom:12px;font-size:.9rem;font-weight:600}' +
    '.fc-field select{display:block;width:100%;margin-top:4px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:.95rem;font-weight:400;background:#fff;color:#1f2937}' +
    '.fc-hint{font-size:.88rem;color:#4b5563;background:#eff6ff;border-left:4px solid #1d4ed8;border-radius:6px;padding:8px 12px;margin:4px 0 16px}' +
    '.fc-error{font-size:.88rem;color:#991b1b;background:#fef2f2;border-left:4px solid #dc2626;border-radius:6px;padding:8px 12px;margin:0 0 16px}' +
    '.fc-primary{width:100%;padding:12px;background:#1d4ed8;color:#fff;border:none;border-radius:10px;font-size:1rem;font-weight:600;cursor:pointer;font-family:inherit}' +
    '.fc-primary:hover{background:#1e40af}' +
    '.fc-primary:disabled{background:#94a3b8;cursor:default}' +
    '.fc-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:16px;font-size:.82rem;color:#6b7280;flex-wrap:wrap}' +
    '.fc-danger{background:none;border:1px solid #fca5a5;color:#b91c1c;border-radius:8px;padding:6px 10px;font-size:.85rem;cursor:pointer;font-family:inherit}' +
    '.fc-danger:hover{background:#fef2f2}' +
    '.fc-plain{background:none;border:1px solid #cbd5e1;color:#1f2937;border-radius:8px;padding:10px;font-size:.92rem;cursor:pointer;font-family:inherit}' +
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
    '.fc-rates{grid-template-columns:repeat(4,1fr)}' +
    '.fc-rate{padding:10px 6px;border:none;border-radius:10px;font-size:.92rem;font-weight:600;cursor:pointer;color:#fff;font-family:inherit}' +
    '.fc-rate small{display:block;font-weight:400;font-size:.75rem;opacity:.9}' +
    '.fc-r1{background:#dc2626}.fc-r2{background:#2563eb}.fc-r3{background:#059669}.fc-r4{background:#7c3aed}' +
    '.fc-known{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin:-8px 0 16px;font-size:.85rem;color:#5b21b6;background:#f5f3ff;border-radius:8px;padding:8px 10px}' +
    '.fc-known button{background:none;border:1px solid #c4b5fd;color:#5b21b6;border-radius:8px;padding:4px 10px;font-size:.82rem;cursor:pointer;font-family:inherit}' +
    '.fc-kbd{font-size:.75rem;color:#6b7280;text-align:center;margin-top:10px}' +
    '.fc-summary{text-align:center}' +
    '.fc-summary .fc-big{font-size:1.4rem;font-weight:700;margin-bottom:8px}' +
    '@media print{.fc-open-btn,.fc-overlay{display:none!important}}' +
    '@media (max-width:520px){.fc-stats,.fc-rates{grid-template-columns:repeat(2,1fr)}}';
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
  var session = null; // { queue, index, flipped, again, seen, total, extra, scope }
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

  function renderSetup() {
    session = null;
    body.innerHTML = '';
    var scope = scopeValue();
    var size = sizeValue();
    var direction = settings.direction || 'vi-en';

    var scopeSel = el('select', { id: 'fc-scope' });
    var addOpt = function (value, label) {
      var o = el('option', { value: value, text: label });
      if (value === scope) o.selected = true;
      scopeSel.appendChild(o);
    };
    if (isSourcePage) {
      addOpt('all', 'Tất cả thẻ trang này (' + LOCAL.length + ')');
      addOpt('allpages', 'Tất cả các trang: cụm từ + trạng từ + collocations');
      var newCount = LOCAL.filter(function (c) { return c.isNew; }).length;
      if (newCount) addOpt('new', 'Chỉ các mục mới, nền xanh (' + newCount + ')');
      localGroups().forEach(function (g) {
        var n = LOCAL.filter(function (c) { return c.group === g; }).length;
        addOpt('group:' + g, g + ' (' + n + ')');
      });
    } else {
      addOpt('allpages', 'Tất cả các trang: cụm từ + trạng từ + collocations');
      SOURCES.forEach(function (s) {
        addOpt('page:' + s.file, 'Chỉ ' + s.label);
      });
    }

    var sizeSel = el('select', { id: 'fc-size' });
    SIZES.forEach(function (n) {
      var o = el('option', { value: String(n), text: n ? n + ' thẻ' : 'Tất cả thẻ trong phạm vi' });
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
    var errorBox = el('p', { class: 'fc-error' });
    errorBox.style.display = 'none';
    var startBtn = el('button', { class: 'fc-primary', text: 'Bắt đầu' });
    var clearBtn = el('button', { class: 'fc-danger' });
    var footText = el('span');
    var knownText = el('span');
    var restoreBtn = el('button', { type: 'button', class: 'fc-restore', text: 'Đưa lại vào ôn tập' });
    var knownBox = el('div', { class: 'fc-known' }, [knownText, restoreBtn]);
    knownBox.style.display = 'none';

    restoreBtn.addEventListener('click', function () {
      var cards = scopeCards(scopeSel.value) || [];
      var known = cards.filter(isKnown);
      if (!known.length) return;
      if (!window.confirm('Đưa ' + known.length + ' thẻ "đã thuộc hoàn toàn" trở lại ôn tập? Chúng sẽ đến hạn ôn ngay.')) return;
      var touched = {};
      known.forEach(function (c) {
        var p = prog(c);
        delete p.known;
        p.box = 4;
        p.due = Date.now();
        touched[c.page] = true;
      });
      Object.keys(touched).forEach(function (page) {
        writeJson(KEY_PREFIX + page, store(page));
      });
      refresh();
    });

    function refresh() {
      var sc = scopeSel.value;
      var multi = scopePages(sc).length > 1;
      clearBtn.textContent = multi ? 'Xóa tiến độ cả 3 trang' : 'Xóa tiến độ học';
      var studied = scopePages(sc).reduce(function (n, p) {
        return n + Object.keys(store(p)).length;
      }, 0);
      footText.textContent = storageOk
        ? 'Tiến độ lưu trong trình duyệt này (' + studied + ' thẻ đã học' + (multi ? ' trên cả 3 trang' : ' trên trang') + ').'
        : 'Trình duyệt không cho lưu dữ liệu: tiến độ sẽ mất khi đóng trang.';

      var cards = scopeCards(sc);
      errorBox.style.display = 'none';
      knownBox.style.display = 'none';
      statsBox.innerHTML = '';
      if (!cards) {
        if (allState === 'error') {
          errorBox.textContent =
            'Không tải được dữ liệu các trang khác (' + allError + '). ' +
            'Chế độ "tất cả các trang" cần mở trang qua web (GitHub Pages hoặc một web server), không mở trực tiếp file trên máy.';
          errorBox.style.display = '';
          startBtn.disabled = true;
          startBtn.textContent = 'Không dùng được';
          return;
        }
        statsBox.appendChild(el('div', { class: 'fc-stat', text: 'Đang tải thẻ từ các trang…' }));
        statsBox.firstChild.style.gridColumn = '1 / -1';
        startBtn.disabled = true;
        startBtn.textContent = 'Đang tải…';
        loadAll(function () {
          if (overlay && !session && scopeSel.isConnected) refresh();
        });
        return;
      }
      var s = stats(cards);
      knownText.textContent = s.known + ' thẻ đã thuộc hoàn toàn (không hiện trong các lượt học).';
      knownBox.style.display = s.known ? '' : 'none';
      [
        [s.due, 'Đến hạn ôn'],
        [s.unseen, 'Chưa học'],
        [s.studied, 'Đã học'],
        [s.mastered, 'Đã thuộc'],
      ].forEach(function (x) {
        statsBox.appendChild(el('div', { class: 'fc-stat' }, [el('b', { text: String(x[0]) }), el('span', { text: x[1] })]));
      });
      var active = s.total - s.known;
      startBtn.disabled = !active;
      startBtn.textContent = !active
        ? 'Tất cả thẻ trong phạm vi đã thuộc hoàn toàn'
        : s.due || s.unseen
          ? 'Bắt đầu (' + active + ' thẻ trong phạm vi)'
          : 'Ôn thêm (hôm nay đã ôn hết)';
    }
    scopeSel.addEventListener('change', refresh);

    startBtn.addEventListener('click', function () {
      settings.size = parseInt(sizeSel.value, 10);
      settings.direction = dirSel.value;
      settings.scope = settings.scope || {};
      settings.scope[PAGE] = scopeSel.value;
      writeJson(SETTINGS_KEY, settings);
      startSession(scopeSel.value);
    });

    clearBtn.addEventListener('click', function () {
      var pages = scopePages(scopeSel.value);
      var n = pages.reduce(function (acc, p) {
        return acc + Object.keys(store(p)).length;
      }, 0);
      if (!n) {
        window.alert('Chưa có tiến độ nào để xóa.');
        return;
      }
      var what = pages.length > 1 ? 'của cả 3 trang' : 'của trang ' + sourceLabel(pages[0]);
      if (!window.confirm('Xóa toàn bộ tiến độ flash card ' + what + ' (' + n + ' thẻ đã học)?\nKhông thể hoàn tác.')) return;
      pages.forEach(function (p) {
        stores[p] = {};
        try {
          localStorage.removeItem(KEY_PREFIX + p);
        } catch (e) {
          storageOk = false;
        }
      });
      refresh();
    });

    body.appendChild(statsBox);
    body.appendChild(knownBox);
    body.appendChild(errorBox);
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
    body.appendChild(el('div', { class: 'fc-foot' }, [footText, clearBtn]));
    refresh();
  }

  function startSession(scope) {
    var cards = scopeCards(scope);
    if (!cards) return;
    var picked = buildSession(cards, sizeValue());
    session = {
      queue: picked.cards.slice(),
      index: 0,
      flipped: false,
      again: 0,
      known: 0,
      seen: {},
      total: picked.cards.length,
      extra: picked.extra,
      scope: scope,
      mixed: scopePages(scope).length > 1,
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
    var p = prog(card);

    var bar = el('div', { class: 'fc-bar' }, [el('i')]);
    bar.firstChild.style.width = Math.round((doneCount / session.total) * 100) + '%';
    body.appendChild(
      el('div', { class: 'fc-meta' }, [
        el('span', { text: 'Đã xong ' + doneCount + '/' + session.total + (session.extra ? ' · ôn thêm' : '') }),
        el('span', { text: p ? 'Hộp ' + p.box + '/' + MAX_BOX : 'Thẻ mới' }),
      ])
    );
    body.appendChild(bar);

    var front = viToEn
      ? [el('div', { class: 'fc-prompt', text: card.meaning }), el('div', { class: 'fc-sub', text: 'Nói to cụm từ tiếng Anh, rồi đặt một câu của bạn.' })]
      : [el('div', { class: 'fc-prompt', text: card.phrase }), el('div', { class: 'fc-sub', text: 'Nghĩa là gì? Dùng trong tình huống nào?' })];
    var origin = [session.mixed || card.page !== PAGE ? sourceLabel(card.page) : '', card.group].filter(Boolean).join(' · ');
    if (origin) front.push(el('div', { class: 'fc-sub', text: origin }));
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
      [4, 'fc-r4', 'Đã thuộc hoàn toàn'],
    ].forEach(function (r) {
      var b = el('button', { class: 'fc-rate ' + r[1] }, [r[2], el('small', { text: '(' + r[0] + ') ' + rateLabel(card, r[0]) })]);
      b.addEventListener('click', function () {
        answerCard(r[0]);
      });
      rates.appendChild(b);
    });
    body.appendChild(rates);
    body.appendChild(el('div', { class: 'fc-kbd', text: 'Phím tắt: 1 = chưa nhớ · 2 = nhớ · 3 = dễ · 4 = đã thuộc hoàn toàn · Esc = đóng' }));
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
      session.seen[card.page + '|' + card.id] = true;
      if (rating === 4) session.known++;
    }
    session.index++;
    session.flipped = false;
    renderCard();
  }

  function renderSummary() {
    var s = stats(scopeCards(session.scope));
    var again = el('button', { class: 'fc-primary', text: s.due || s.unseen ? 'Học lượt tiếp' : 'Ôn thêm' });
    var scope = session.scope;
    again.addEventListener('click', function () {
      startSession(scope);
    });
    var back = el('button', { class: 'fc-plain', text: 'Về màn hình chọn' });
    back.addEventListener('click', renderSetup);
    body.appendChild(
      el('div', { class: 'fc-summary' }, [
        el('div', { class: 'fc-big', text: session.total ? 'Xong lượt này! 🎉' : 'Không có thẻ nào trong phạm vi này.' }),
        el('p', {
          text:
            session.total + ' thẻ · ' + session.again + ' lần "chưa nhớ"' +
            (session.known ? ' · ' + session.known + ' thẻ đã thuộc hoàn toàn' : ''),
        }),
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
    } else if (session.flipped && (ev.key === '1' || ev.key === '2' || ev.key === '3' || ev.key === '4')) {
      ev.preventDefault();
      answerCard(parseInt(ev.key, 10));
    }
  }

  // ------------------------------------------------------------ open button
  var btn = el('button', { type: 'button', class: 'fc-open-btn', text: '🃏 Học flash card' });
  btn.addEventListener('click', open);
  var actions = document.querySelector('.meta-actions');
  var anchor = document.querySelector('[data-flashcards]');
  if (actions) actions.insertBefore(btn, actions.querySelector('.print-btn'));
  else if (anchor) anchor.appendChild(btn);
  else document.body.insertBefore(btn, document.body.firstChild);
})();
