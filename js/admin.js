/* Coco Mogu and Fried Noodles — admin dashboard (js/admin.js)
   Front-end demonstration. All data comes from window.CM.api (js/store.js),
   which stores it in this browser for now and can be swapped for a backend.
   NOTE: the login below is a demo only. Real authentication and
   role-based access must be done on the server later. */

(function () {
  'use strict';
  var CM = window.CM;
  var fmt = CM.format;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var peso = fmt.peso;
  function sum(list, fn) { return list.reduce(function (s, x) { return s + (fn ? fn(x) : x); }, 0); }
  function pct(a, b) { return b ? Math.round(a / b * 1000) / 10 + '%' : '0%'; }

  // ---------------- Demo auth ----------------
  var DEMO_USER = 'admin';
  var DEMO_PASS = 'cocomogu';
  var SESSION_KEY = 'cm.admin.session';
  function session() { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return memSession; } }
  var memSession = null;
  function setSession(v) { memSession = v; try { if (v) sessionStorage.setItem(SESSION_KEY, JSON.stringify(v)); else sessionStorage.removeItem(SESSION_KEY); } catch (e) {} }

  // ---------------- Dates ----------------
  function dayStart(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function weekStart(d) { var x = dayStart(d); var wd = (x.getDay() + 6) % 7; return addDays(x, -wd); }
  function monthStart(d) { var x = dayStart(d); x.setDate(1); return x; }
  function ymd(d) { return fmt.ymd(new Date(d)); }
  function shortDay(d) { return new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }); }
  function inRange(iso, from, to) { var t = new Date(iso).getTime(); return t >= from.getTime() && t < to.getTime(); }
  function presetRange(p) {
    var today = dayStart(new Date());
    var end = addDays(today, 1);
    if (p === 'today') return { from: today, to: end };
    if (p === '7') return { from: addDays(today, -6), to: end };
    if (p === '30') return { from: addDays(today, -29), to: end };
    if (p === 'week') return { from: weekStart(today), to: end };
    if (p === 'month') return { from: monthStart(today), to: end };
    return { from: new Date(2000, 0, 1), to: addDays(end, 365) };
  }

  // ---------------- State ----------------
  var EXPENSE_CATEGORIES = ['Ingredients', 'Packaging', 'Utilities', 'Rent', 'Equipment', 'Transportation', 'Salaries', 'Other'];
  var PROCESSING = ['confirmed', 'preparing', 'ready'];
  var VIEWS = {
    dashboard: { title: 'Dashboard', sub: 'Your business at a glance' },
    orders: { title: 'Orders', sub: 'Review, confirm and update customer orders' },
    payments: { title: 'GCash payments', sub: 'Reference numbers and screenshots sent by customers' },
    feedback: { title: 'Feedback', sub: 'Star ratings, comments and ideas from customers' },
    products: { title: 'Products', sub: 'Manage the menu customers see' },
    accounting: { title: 'Accounting', sub: 'Sales, expenses and profit' },
    reports: { title: 'Reports', sub: 'Filter by date and export' }
  };
  var S = {
    orders: [], expenses: [], products: [], categories: [],
    view: 'dashboard',
    of: { status: 'all', q: '', date: 'all', pay: 'all', limit: 25 },
    pf: { cat: 'all', q: '' },
    acct: { range: '30', expCat: 'all', txLimit: 25, expLimit: 12 },
    rep: { type: 'sales', preset: '30', from: null, to: null },
    pay: { filter: 'new', list: null, error: '' },
    fb: { filter: 'all', list: null, error: '' }
  };
  function readPref(k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function writePref(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function load() {
    return CM.api.syncDraft().then(function (st) { S.menuLive = st.live; return CM.api.menuChanges(); }).then(function (ch) { S.menuChanges = ch; }).then(function () { return Promise.all([
      CM.api.listOrders(),
      CM.api.listExpenses(),
      CM.api.listProducts(),
      CM.api.listCategories()
    ]).then(function (r) {
      S.orders = r[0]; S.expenses = r[1]; S.products = r[2]; S.categories = r[3];
      var pending = S.orders.filter(function (o) { return o.status === 'pending'; }).length;
      var badge = $('#pending-badge');
      badge.hidden = !pending; badge.textContent = pending;
      refreshPayments();
      refreshFeedback();
    }); });
  }

  // ---------------- Feedback (Supabase) ----------------
  var STAR_PATH = 'M12 2.8l2.82 5.72 6.31.92-4.57 4.45 1.08 6.29L12 17.21l-5.64 2.97 1.08-6.29L2.87 9.44l6.31-.92z';
  function starRow(n, size) {
    var full = Math.round(n * 2) / 2, out = '';
    for (var i = 1; i <= 5; i++) {
      var cls = full >= i ? 'on' : (full >= i - 0.5 ? 'half' : '');
      out += '<svg class="st ' + cls + '" viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" aria-hidden="true"><path d="' + STAR_PATH + '"/></svg>';
    }
    return '<span class="star-row" role="img" aria-label="' + n + ' out of 5 stars">' + out + '</span>';
  }
  function setFbBadge() {
    var n = (S.fb.list || []).filter(function (f) { return f.status === 'new'; }).length;
    var b = $('#fb-badge'); b.hidden = !n; b.textContent = n;
  }
  function refreshFeedback() {
    if (!CM.cloud.enabled() || !CM.cloud.session()) return Promise.resolve();
    return CM.cloud.listFeedback().then(function (list) { S.fb.list = list; S.fb.error = ''; setFbBadge(); })
      .catch(function (e) { S.fb.error = e.message || 'Could not load feedback'; });
  }
  function renderFeedback() {
    var v = $('#view');
    if (!CM.cloud.enabled()) {
      v.innerHTML = '<div class="panel"><div class="panel-head"><div><h2>Feedback arrives by email for now</h2>' +
        '<p>Each rating from the Rate us section is emailed to you, with the stars in the subject line. Once your Supabase database is connected, every rating also appears here with your average score and the ideas customers send.</p></div></div></div>';
      return;
    }
    var list = S.fb.list || [];
    var n = list.length, sum = 0, counts = [0, 0, 0, 0, 0, 0];
    list.forEach(function (f) { sum += f.rating; counts[f.rating]++; });
    var avg = n ? sum / n : 0;
    var ideas = list.filter(function (f) { return f.idea; }).length, unread = list.filter(function (f) { return f.status === 'new'; }).length;
    var tabs = [['all', 'All', n], ['ideas', 'With ideas', ideas], ['new', 'Unread', unread], ['low', '1–2 stars', counts[1] + counts[2]]];
    var shown = list.filter(function (f) {
      return S.fb.filter === 'all' || (S.fb.filter === 'ideas' && f.idea) || (S.fb.filter === 'new' && f.status === 'new') || (S.fb.filter === 'low' && f.rating <= 2);
    });
    v.innerHTML =
      '<div class="fb-summary panel">' +
        '<div class="fb-avg"><b>' + (n ? avg.toFixed(1) : '–') + '</b>' + starRow(avg, 22) + '<span>' + n + ' rating' + (n === 1 ? '' : 's') + '</span></div>' +
        '<div class="fb-bars">' + [5, 4, 3, 2, 1].map(function (s) {
          var pct = n ? Math.round(counts[s] / n * 100) : 0;
          return '<div class="fb-bar"><span class="lbl">' + s + ' ★</span><span class="track"><span class="fill" style="width:' + pct + '%"></span></span><span class="num">' + counts[s] + '</span></div>';
        }).join('') + '</div>' +
      '</div>' +
      (S.fb.error ? '<p class="form-error" style="margin-top:14px">' + esc(S.fb.error) + '</p>' : '') +
      '<div class="toolbar panel" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-top:16px">' +
        '<div class="seg" role="group" aria-label="Filter feedback">' + tabs.map(function (t) {
          return '<button type="button" class="' + (S.fb.filter === t[0] ? 'on' : '') + '" data-ffilter="' + t[0] + '">' + t[1] + '<span class="n">' + t[2] + '</span></button>';
        }).join('') + '</div>' +
        '<button type="button" class="btn btn-outline btn-small" data-frefresh>Refresh</button>' +
      '</div>' +
      (shown.length ? '<div class="fb-list">' + shown.map(function (f) {
        return '<article class="fb-card' + (f.status === 'new' ? ' unread' : '') + '" data-fb="' + f.id + '">' +
          '<div class="fb-top">' + starRow(f.rating, 18) + '<span class="fb-word">' + esc(CM.starWords[f.rating - 1] || '') + '</span>' +
            (f.status === 'new' ? '<span class="pill st-pending">New</span>' : '') + '</div>' +
          (f.comment ? '<p class="fb-comment">' + esc(f.comment) + '</p>' : '') +
          (f.idea ? '<div class="fb-idea"><span class="k">Idea / advice</span><p>' + esc(f.idea) + '</p></div>' : '') +
          '<p class="fb-meta">' + esc(f.name || 'Anonymous') + (f.order_id ? ' · ' + esc(f.order_id) : '') + ' · ' + esc(new Date(f.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })) + '</p>' +
          (f.status === 'new' ? '<button type="button" class="btn btn-outline btn-small" data-fread>Mark as read</button>' : '') +
        '</article>';
      }).join('') + '</div>'
        : '<div class="panel" style="margin-top:16px"><p class="empty">' + (n ? 'Nothing here.' : 'No feedback yet. Ratings from the Rate us section on your website will show up here.') + '</p></div>');
    v.onclick = function (e) {
      var f = e.target.closest('[data-ffilter]');
      if (f) { S.fb.filter = f.dataset.ffilter; renderFeedback(); return; }
      if (e.target.closest('[data-frefresh]')) { refreshFeedback().then(renderFeedback).then(function () { toast('Feedback updated'); }); return; }
      var r = e.target.closest('[data-fread]');
      if (r) {
        var id = r.closest('[data-fb]').dataset.fb; r.disabled = true;
        CM.cloud.setFeedbackStatus(id, 'read').then(function () {
          (S.fb.list || []).forEach(function (x) { if (String(x.id) === id) x.status = 'read'; });
          setFbBadge(); renderFeedback();
        }).catch(function (err) { r.disabled = false; toast('Could not update: ' + (err.message || 'try again')); });
      }
    };
  }

  // ---------------- GCash payments (Supabase) ----------------
  function setPayBadge() {
    var n = (S.pay.list || []).filter(function (p) { return p.status === 'new'; }).length;
    var b = $('#pay-badge'); b.hidden = !n; b.textContent = n;
  }
  function refreshPayments() {
    if (!CM.cloud.enabled() || !CM.cloud.session()) return Promise.resolve();
    return CM.cloud.listPayments().then(function (list) { S.pay.list = list; S.pay.error = ''; setPayBadge(); })
      .catch(function (e) {
        S.pay.error = e.message || 'Could not load payments';
        if (e.status === 401 || /not signed in|jwt|refresh/i.test(S.pay.error)) { CM.cloud.signOut(); setSession(null); showLogin('Please sign in again.'); }
      });
  }
  function payStatusPill(st) {
    var map = { 'new': ['st-pending', 'New'], verified: ['st-completed', 'Verified'], rejected: ['st-cancelled', 'Rejected'] };
    var m = map[st] || map['new'];
    return '<span class="pill ' + m[0] + '">' + m[1] + '</span>';
  }
  function renderPayments() {
    var v = $('#view');
    if (!CM.cloud.enabled()) {
      v.innerHTML = '<div class="panel"><div class="panel-head"><div><h2>Payment storage isn’t connected yet</h2>' +
        '<p>Once your Supabase project is set up and connected, GCash reference numbers and screenshots from customers appear here.</p></div></div></div>';
      return;
    }
    var list = S.pay.list || [];
    var counts = { 'new': 0, verified: 0, rejected: 0 };
    list.forEach(function (p) { counts[p.status] = (counts[p.status] || 0) + 1; });
    var tabs = [['new', 'New'], ['verified', 'Verified'], ['rejected', 'Rejected'], ['all', 'All']];
    var shown = list.filter(function (p) { return S.pay.filter === 'all' || p.status === S.pay.filter; });
    v.innerHTML =
      '<div class="toolbar panel" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between">' +
        '<div class="seg" role="group" aria-label="Payment status">' + tabs.map(function (t) {
          var n = t[0] === 'all' ? list.length : (counts[t[0]] || 0);
          return '<button type="button" class="' + (S.pay.filter === t[0] ? 'on' : '') + '" data-pfilter="' + t[0] + '">' + t[1] + '<span class="n">' + n + '</span></button>';
        }).join('') + '</div>' +
        '<button type="button" class="btn btn-outline btn-small" data-prefresh>Refresh</button>' +
      '</div>' +
      (S.pay.error ? '<p class="form-error" style="margin-top:14px">' + esc(S.pay.error) + '</p>' : '') +
      '<p class="hint-text" style="margin:14px 2px">A reference number or screenshot is only what the customer says. Find the same reference number in your GCash app before you prepare the order.</p>' +
      (shown.length ? '<div class="pay-list">' + shown.map(function (p) {
        var local = S.orders.filter(function (o) { return o.id === p.order_id; })[0];
        return '<article class="pay-card" data-pay="' + p.id + '">' +
          (p.screenshot_path ? '<button type="button" class="pay-shot" data-shot="' + esc(p.screenshot_path) + '" aria-label="View screenshot for ' + esc(p.order_id) + '"><span class="pay-shot-loading">Loading…</span></button>'
            : '<div class="pay-shot none">No screenshot</div>') +
          '<div class="pay-info">' +
            '<div class="pay-top"><b>' + esc(p.order_id) + '</b>' + payStatusPill(p.status) + '</div>' +
            '<p class="pay-amount">' + peso(Number(p.amount) || 0) + '</p>' +
            '<p><span class="k">Ref. no.</span> ' + (p.reference_no ? '<b class="mono">' + esc(p.reference_no) + '</b>' : '<span class="sub" style="display:inline">not given</span>') + '</p>' +
            (p.gcash_name ? '<p><span class="k">GCash name</span> ' + esc(p.gcash_name) + '</p>' : '') +
            '<p><span class="k">Customer</span> ' + esc(p.customer_name || '') + (p.customer_phone ? ' · <a href="tel:' + esc(String(p.customer_phone).replace(/\s/g, '')) + '">' + esc(p.customer_phone) + '</a>' : '') + '</p>' +
            '<p class="sub">' + esc(fmt.dateTime ? fmt.dateTime(p.created_at) : new Date(p.created_at).toLocaleString('en-PH')) + '</p>' +
            '<div class="pay-actions">' +
              (p.status === 'new'
                ? '<button type="button" class="btn btn-small" data-pset="verified">Mark verified</button><button type="button" class="btn btn-danger btn-small" data-pset="rejected">Reject</button>'
                : '<button type="button" class="btn btn-outline btn-small" data-pset="new">Move back to New</button>') +
              (local ? '<button type="button" class="link-btn" data-open-order="' + esc(local.id) + '">Open order</button>' : '') +
            '</div>' +
          '</div></article>';
      }).join('') + '</div>'
        : '<div class="panel"><p class="empty">' + (list.length ? 'Nothing here.' : 'No GCash payments sent yet. When a customer sends a reference number or screenshot, it shows up here.') + '</p></div>');

    // load screenshot thumbnails
    $$('.pay-shot[data-shot]', v).forEach(function (b) {
      CM.cloud.imageUrl(b.dataset.shot).then(function (url) {
        b.dataset.url = url; b.innerHTML = '<img src="' + esc(url) + '" alt="GCash screenshot">';
      }).catch(function () { b.innerHTML = '<span class="pay-shot-loading">Couldn’t load</span>'; });
    });
    v.onclick = function (e) {
      var f = e.target.closest('[data-pfilter]');
      if (f) { S.pay.filter = f.dataset.pfilter; renderPayments(); return; }
      if (e.target.closest('[data-prefresh]')) { refreshPayments().then(renderPayments).then(function () { toast('Payments updated'); }); return; }
      var shot = e.target.closest('.pay-shot[data-url]');
      if (shot) {
        modal('Payment screenshot', '<img class="shot-full" src="' + esc(shot.dataset.url) + '" alt="GCash screenshot"><p style="margin-top:10px"><a href="' + esc(shot.dataset.url) + '" target="_blank" rel="noopener">Open full size</a></p>');
        return;
      }
      var oo = e.target.closest('[data-open-order]');
      if (oo) { openOrder(oo.dataset.openOrder); return; }
      var set = e.target.closest('[data-pset]');
      if (set) {
        var card = set.closest('[data-pay]'), id = card.dataset.pay, st = set.dataset.pset;
        var p = list.filter(function (x) { return String(x.id) === id; })[0];
        set.disabled = true;
        CM.cloud.setPaymentStatus(id, st).then(function () {
          if (p) p.status = st;
          var local = p && S.orders.filter(function (o) { return o.id === p.order_id; })[0];
          return (local && st === 'verified' && local.payment.status !== 'paid') ? CM.api.setPaymentStatus(local.id, 'paid').then(load) : null;
        }).then(function () {
          setPayBadge(); renderPayments();
          toast(st === 'verified' ? 'Marked as verified' : st === 'rejected' ? 'Marked as rejected' : 'Moved back to New');
        }).catch(function (err) { set.disabled = false; toast('Could not update: ' + (err.message || 'try again')); });
      }
    };
  }

  // ---------------- Small UI helpers ----------------
  function pill(o) { return '<span class="pill st-' + o.status + '">' + esc(CM.statusLabel(o.status, o.fulfillment && o.fulfillment.type)) + '</span>'; }
  function itemsSummary(o) { return o.items.map(function (i) { return i.qty + '× ' + i.name.replace('Coco Mogu ', '').replace('HK-Style Fried Noodles with Siomai', 'HK Noodles'); }).join(', '); }
  function kpi(label, value, note, cls, href, dot) {
    var tag = href ? 'a' : 'div';
    return '<' + tag + ' class="kpi ' + (cls || '') + '"' + (href ? ' href="' + href + '"' : '') + '>' +
      (dot ? '<span class="dot" style="background:' + dot + '"></span>' : '') +
      '<span class="k-label">' + esc(label) + '</span><span class="k-value">' + value + '</span>' +
      (note ? '<span class="k-note">' + note + '</span>' : '') + '</' + tag + '>';
  }
  function hbars(rows, money) {
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1]));
    if (!rows.length) return '<p class="empty">Nothing to show yet.</p>';
    return '<div class="hbars">' + rows.map(function (r) {
      return '<div class="hbar"><span>' + esc(r.label) + '</span><span class="track"><span class="fill" style="width:' + (r.value / max * 100).toFixed(1) + '%;' + (r.color ? 'background:' + r.color : '') + '"></span></span><b>' + (money ? peso(r.value) : r.value) + (r.extra ? ' <span class="sub" style="display:inline;color:var(--muted);font-weight:500">' + r.extra + '</span>' : '') + '</b></div>';
    }).join('') + '</div>';
  }
  var toastTimer;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 2800);
  }

  // Bar chart (grouped). Redraws at real pixel size when its box resizes.
  function barChart(el, labels, series, opts) {
    opts = opts || {};
    function draw() {
      var W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      var pad = { l: opts.money ? 58 : 34, r: 8, t: 10, b: 26 };
      var iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
      var max = 0;
      series.forEach(function (s) { s.values.forEach(function (v) { if (v > max) max = v; }); });
      max = niceMax(max || (opts.money ? 1000 : 4));
      var n = labels.length, g = series.length;
      var band = iw / Math.max(n, 1);
      var bw = Math.max(2, Math.min(28, band * 0.7 / g));
      var svg = '<g class="grid">';
      for (var i = 0; i <= 4; i++) {
        var y = pad.t + ih - ih * i / 4;
        svg += '<line x1="' + pad.l + '" x2="' + (W - pad.r) + '" y1="' + y + '" y2="' + y + '"/>';
      }
      svg += '</g><g class="axis">';
      for (i = 0; i <= 4; i++) {
        var yy = pad.t + ih - ih * i / 4;
        var val = max * i / 4;
        svg += '<text x="' + (pad.l - 6) + '" y="' + (yy + 4) + '" text-anchor="end">' + (opts.money ? shortPeso(val) : Math.round(val)) + '</text>';
      }
      var every = Math.ceil(n / Math.max(1, Math.floor(iw / 54)));
      labels.forEach(function (lb, k) {
        if (k % every) return;
        svg += '<text x="' + (pad.l + band * k + band / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(lb) + '</text>';
      });
      svg += '</g><g>';
      labels.forEach(function (lb, k) {
        series.forEach(function (s, j) {
          var v = s.values[k] || 0;
          var h = ih * v / max;
          var x = pad.l + band * k + band / 2 - (bw * g) / 2 + j * bw;
          svg += '<rect x="' + x.toFixed(1) + '" y="' + (pad.t + ih - h).toFixed(1) + '" width="' + (bw - 1).toFixed(1) + '" height="' + Math.max(0, h).toFixed(1) + '" rx="3" fill="' + s.color + '"><title>' + esc(lb + ' · ' + s.name + ': ' + (opts.money ? peso(v) : v)) + '</title></rect>';
        });
      });
      svg += '</g>';
      el.innerHTML = '<svg role="img" aria-label="' + esc(opts.label || 'Chart') + '">' + svg + '</svg>';
    }
    if (el._ro) el._ro.disconnect();
    el._ro = new ResizeObserver(draw);
    el._ro.observe(el);
    draw();
  }
  function niceMax(v) { var p = Math.pow(10, Math.floor(Math.log10(v))); var m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
  function shortPeso(v) { return v >= 1000 ? '₱' + (Math.round(v / 100) / 10) + 'k' : '₱' + Math.round(v); }
  function legend(series) { return '<div class="legend">' + series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>'; }

  // ---------------- Overlays ----------------
  var lastFocus = null;
  function openOverlay(el) {
    lastFocus = document.activeElement;
    el.hidden = false; document.body.classList.add('locked');
    requestAnimationFrame(function () { el.classList.add('open'); });
    setTimeout(function () { var f = el.querySelector('input, select, textarea, button:not([data-close])') || el.querySelector('[data-close]'); if (f) f.focus(); }, 60);
  }
  function closeOverlay(el) {
    el.classList.remove('open');
    setTimeout(function () {
      el.hidden = true;
      if (!$$('.overlay').some(function (o) { return !o.hidden; })) document.body.classList.remove('locked');
      if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
    }, 180);
  }
  $$('.overlay').forEach(function (ov) {
    ov.addEventListener('click', function (e) { if (e.target === ov || e.target.closest('[data-close]')) closeOverlay(ov); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = $$('.overlay').filter(function (o) { return !o.hidden; }).pop();
    if (open) closeOverlay(open);
  });
  function modal(title, html, mount) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = html;
    openOverlay($('#modal'));
    if (mount) mount($('#modal-body'));
  }
  function confirmBox(message, okLabel, danger) {
    return new Promise(function (resolve) {
      modal('Please confirm', '<p>' + message + '</p><div class="modal-actions"><button type="button" class="btn btn-outline" data-no>Keep it</button><button type="button" class="btn ' + (danger ? 'btn-danger' : '') + '" data-yes>' + esc(okLabel) + '</button></div>', function (body) {
        $('[data-no]', body).onclick = function () { closeOverlay($('#modal')); resolve(false); };
        $('[data-yes]', body).onclick = function () { closeOverlay($('#modal')); resolve(true); };
      });
    });
  }

  // ---------------- Dashboard ----------------
  function renderDashboard() {
    var o = S.orders;
    var count = function (st) { return o.filter(function (x) { return x.status === st; }).length; };
    var processing = o.filter(function (x) { return PROCESSING.indexOf(x.status) >= 0; });
    var completed = o.filter(function (x) { return x.status === 'completed'; });
    var active = o.filter(function (x) { return x.status !== 'cancelled'; });
    var today = presetRange('today');
    var todaySales = sum(completed.filter(function (x) { return inRange(x.createdAt, today.from, today.to); }), function (x) { return x.total; });
    var pending = count('pending');

    var days = [];
    for (var i = 13; i >= 0; i--) days.push(addDays(dayStart(new Date()), -i));
    var series = [{ name: 'Completed sales', color: '#2F6B3A', values: days.map(function (d) {
      return sum(completed.filter(function (x) { return inRange(x.createdAt, d, addDays(d, 1)); }), function (x) { return x.total; });
    }) }];

    var r30 = presetRange('30');
    var prod = productStats(o.filter(function (x) { return x.status !== 'cancelled' && inRange(x.createdAt, r30.from, r30.to); }));

    var html = '';
    if (pending) html += '<div class="callout"><span><b>' + pending + ' new ' + (pending === 1 ? 'order is' : 'orders are') + ' waiting</b><br>Review and confirm them so customers know their order is coming.</span><a class="btn" href="#orders" data-goto-status="pending">Review pending orders</a></div>';
    html += '<div class="kpis">' +
      kpi('Total orders', o.length, 'All time', '', '#orders', null) +
      kpi('Pending', pending, 'Waiting to be confirmed', '', '#orders', '#E0A93B') +
      kpi('Processing', processing.length, 'Confirmed, preparing or ready', '', '#orders', '#3F7FBF') +
      kpi('Completed', completed.length, pct(completed.length, o.length) + ' of all orders', '', '#orders', '#2F6B3A') +
      kpi('Cancelled', count('cancelled'), pct(count('cancelled'), o.length) + ' of all orders', '', '#orders', '#A3341A') +
      '</div><div class="kpis">' +
      kpi('Total sales', peso(sum(completed, function (x) { return x.total; })), 'Completed orders', 'feature') +
      kpi('Estimated revenue', peso(sum(active, function (x) { return x.total; })), 'Completed + in progress', 'money') +
      kpi("Today's sales", peso(todaySales), completed.filter(function (x) { return inRange(x.createdAt, today.from, today.to); }).length + ' completed today', 'money') +
      kpi('Average order', peso(active.length ? Math.round(sum(active, function (x) { return x.total; }) / active.length) : 0), 'Per non-cancelled order', 'money') +
      '</div>';
    html += '<div class="cols"><div class="panel"><div class="panel-head"><div><h2>Sales, last 14 days</h2><p>Completed orders per day</p></div></div><div class="chart" id="ch-sales"></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Orders by status</h2><p>All orders</p></div></div>' +
      hbars(CM.statuses.map(function (st) { return { label: st.id === 'ready' ? 'Ready / Out for delivery' : st.label, value: count(st.id) }; })) +
      '<div class="panel-head" style="margin-top:22px"><div><h2>Top products</h2><p>Items sold, last 30 days</p></div></div>' +
      hbars(prod.map(function (p) { return { label: p.name.replace('Coco Mogu ', 'Coco Mogu · '), value: p.qty }; })) + '</div></div>';
    html += '<div class="panel"><div class="panel-head"><div><h2>Recent transactions</h2><p>Latest orders. Click one to review it.</p></div><a class="btn btn-outline btn-small" href="#orders">All orders</a></div>' +
      ordersTable(o.slice(0, 8)) + '</div>';
    $('#view').innerHTML = html;
    barChart($('#ch-sales'), days.map(shortDay), series, { money: true, label: 'Completed sales for the last 14 days' });
  }

  function productStats(orders) {
    var map = {};
    orders.forEach(function (o) {
      o.items.forEach(function (i) {
        var m = map[i.name] || (map[i.name] = { name: i.name, qty: 0, sales: 0 });
        m.qty += i.qty; m.sales += i.lineTotal;
      });
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.qty - a.qty; });
  }

  function ordersTable(list) {
    if (!list.length) return '<p class="empty">No orders match.</p>';
    return '<div class="table-wrap"><table><thead><tr><th>Order ID</th><th>Date &amp; time</th><th>Customer</th><th>Items</th><th class="num">Qty</th><th class="num">Total</th><th>Payment</th><th>Status</th></tr></thead><tbody>' +
      list.map(function (o) {
        return '<tr class="clickable" data-order="' + esc(o.id) + '" tabindex="0"><td class="nowrap"><b>' + esc(o.id) + '</b></td>' +
          '<td class="nowrap">' + fmt.dateTime(o.createdAt) + '</td>' +
          '<td>' + esc(o.customer.name) + '<span class="sub">' + esc(o.customer.phone) + '</span></td>' +
          '<td>' + esc(itemsSummary(o)) + '<span class="sub">' + (o.fulfillment.type === 'delivery' ? 'Delivery' : 'Pickup') + '</span></td>' +
          '<td class="num">' + o.itemCount + '</td><td class="num"><b>' + peso(o.total) + '</b></td>' +
          '<td class="nowrap">' + esc(CM.paymentLabel(o.payment.method).replace(' / pickup', '')) + '<span class="sub pay-' + o.payment.status + '">' + (o.payment.status === 'paid' ? 'Paid' : 'Unpaid') + '</span></td>' +
          '<td>' + pill(o) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---------------- Orders ----------------
  function filteredOrders() {
    var f = S.of;
    var r = presetRange(f.date);
    var q = f.q.trim().toLowerCase();
    return S.orders.filter(function (o) {
      if (f.status !== 'all' && o.status !== f.status) return false;
      if (f.pay !== 'all' && o.payment.method !== f.pay) return false;
      if (f.date !== 'all' && !inRange(o.createdAt, r.from, r.to)) return false;
      if (q && (o.id + ' ' + o.customer.name + ' ' + o.customer.phone).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function renderOrders() {
    var counts = { all: S.orders.length };
    S.orders.forEach(function (o) { counts[o.status] = (counts[o.status] || 0) + 1; });
    var tabs = [{ id: 'all', label: 'All' }].concat(CM.statuses.map(function (s) { return { id: s.id, label: s.id === 'ready' ? 'Ready / Out' : s.label }; }));
    var list = filteredOrders();
    var html = '<div class="panel"><div class="seg" id="status-tabs">' + tabs.map(function (t) {
      return '<button type="button" class="' + (S.of.status === t.id ? 'on' : '') + '" data-status="' + t.id + '">' + t.label + '<span class="n">' + (counts[t.id] || 0) + '</span></button>';
    }).join('') + '</div>' +
      '<div class="toolbar" style="margin-top:12px"><input class="grow" type="search" id="o-q" placeholder="Search order ID, name or number" value="' + esc(S.of.q) + '" aria-label="Search orders">' +
      '<select id="o-date" aria-label="Date"><option value="all">All dates</option><option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>' +
      '<select id="o-pay" aria-label="Payment"><option value="all">All payments</option><option value="gcash">GCash</option><option value="cod">Cash</option></select></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>' + list.length + (list.length === 1 ? ' order' : ' orders') + '</h2><p>Click an order to review details and update its status.</p></div></div>' +
      ordersTable(list.slice(0, S.of.limit)) +
      (list.length > S.of.limit ? '<div class="more"><button type="button" class="btn btn-outline btn-small" id="o-more">Show more (' + (list.length - S.of.limit) + ' left)</button></div>' : '') + '</div>';
    $('#view').innerHTML = html;
    $('#o-date').value = S.of.date; $('#o-pay').value = S.of.pay;
    $('#status-tabs').onclick = function (e) { var b = e.target.closest('[data-status]'); if (b) { S.of.status = b.dataset.status; S.of.limit = 25; renderOrders(); } };
    $('#o-q').oninput = debounce(function () { S.of.q = $('#o-q').value; S.of.limit = 25; renderOrders(); var i = $('#o-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
    $('#o-date').onchange = function () { S.of.date = this.value; renderOrders(); };
    $('#o-pay').onchange = function () { S.of.pay = this.value; renderOrders(); };
    if ($('#o-more')) $('#o-more').onclick = function () { S.of.limit += 25; renderOrders(); };
  }
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }

  var NEXT_LABEL = { confirmed: 'Confirm order', preparing: 'Start preparing', completed: 'Mark completed' };
  function openOrder(id) {
    var o = S.orders.filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    var next = CM.nextStatus[o.status];
    var nextLabel = next === 'ready' ? (o.fulfillment.type === 'delivery' ? 'Mark out for delivery' : 'Mark ready for pickup') : NEXT_LABEL[next];
    var done = o.status === 'completed' || o.status === 'cancelled';
    $('#drawer-title').textContent = o.id;
    $('#drawer-body').innerHTML =
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">' + pill(o) + '<span class="sub" style="color:var(--muted)">Placed ' + fmt.dateTime(o.createdAt) + '</span></div>' +
      '<div class="d-actions no-print">' +
      (next ? '<button type="button" class="btn btn-block" data-set="' + next + '">' + esc(nextLabel) + '</button>' : '<p style="margin:0"><b>' + (o.status === 'completed' ? 'This order is completed.' : 'This order was cancelled.') + '</b></p>') +
      '<div class="row"><label class="field" style="margin:0"><span>Change status</span><select id="d-status">' + CM.statuses.map(function (s) {
        return '<option value="' + s.id + '"' + (s.id === o.status ? ' selected' : '') + '>' + esc(CM.statusLabel(s.id, o.fulfillment.type)) + '</option>';
      }).join('') + '</select></label></div>' +
      '<div class="row">' + (done ? '' : '<button type="button" class="btn btn-danger btn-small" data-cancel>Cancel order</button>') +
      '<button type="button" class="btn btn-outline btn-small" data-pay>' + (o.payment.status === 'paid' ? 'Mark as unpaid' : 'Mark as paid') + '</button></div></div>' +
      '<div class="d-sec"><h3>Customer</h3><p><b>' + esc(o.customer.name) + '</b></p><p><a href="tel:' + esc(o.customer.phone.replace(/\s/g, '')) + '">' + esc(o.customer.phone) + '</a> · <a href="sms:' + esc(o.customer.phone.replace(/\s/g, '')) + '">Text</a></p></div>' +
      '<div class="d-sec"><h3>' + (o.fulfillment.type === 'delivery' ? 'Delivery' : 'Pickup') + '</h3><p>' + (o.fulfillment.type === 'delivery' ? esc(o.fulfillment.address) : 'Customer picks up at the stall') + '</p>' +
      (o.schedule === 'next-open' ? '<p style="margin-top:6px"><b>When:</b> ' + esc(o.scheduledFor) + ' (ordered while closed)</p>' : '') +
      (o.notes ? '<p style="margin-top:6px"><b>Instructions:</b> ' + esc(o.notes) + '</p>' : '') + '</div>' +
      '<div class="d-sec"><h3>Items (' + o.itemCount + ')</h3><div class="d-items">' + o.items.map(function (i) {
        return '<div class="d-item"><img src="' + esc(i.image) + '" alt=""><div><b>' + i.qty + ' × ' + esc(i.name) + '</b><small>' + esc(i.optionsText || '') + '</small><small>' + peso(i.price) + ' each</small></div><b>' + peso(i.lineTotal) + '</b></div>';
      }).join('') + '</div><div class="d-total"><span>Total</span><span>' + peso(o.total) + '</span></div></div>' +
      '<div class="d-sec"><h3>Payment</h3><p>' + esc(CM.paymentLabel(o.payment.method)) + ' · <span class="pay-' + o.payment.status + '">' + (o.payment.status === 'paid' ? 'Paid' : 'Unpaid') + '</span></p>' +
      (o.payment.reference ? '<p style="margin-top:4px"><b>GCash ref.:</b> ' + esc(o.payment.reference) + (o.payment.senderName ? ' · from ' + esc(o.payment.senderName) : '') + '</p>' : '') +
      (o.payment.method === 'gcash' ? '<p class="sub" style="color:var(--muted);font-size:13px;margin-top:4px">Online GCash payment and verification will connect here once the backend is ready.</p>' : '') + '</div>' +
      '<div class="d-sec"><h3>Status history</h3><ol class="timeline">' + (o.history || []).map(function (h) {
        return '<li><span>' + esc(CM.statusLabel(h.status, o.fulfillment.type)) + '</span><span>' + fmt.dateTime(h.at) + '</span></li>';
      }).join('') + '</ol></div>';
    var body = $('#drawer-body');
    if ($('[data-set]', body)) $('[data-set]', body).onclick = function () { setStatus(o.id, this.dataset.set); };
    $('#d-status').onchange = function () {
      var v = this.value;
      if (v === 'cancelled') confirmBox('Cancel order <b>' + esc(o.id) + '</b> from ' + esc(o.customer.name) + '?', 'Cancel order', true).then(function (ok) { if (ok) setStatus(o.id, v); else openOrder(o.id); });
      else setStatus(o.id, v);
    };
    if ($('[data-cancel]', body)) $('[data-cancel]', body).onclick = function () {
      confirmBox('Cancel order <b>' + esc(o.id) + '</b> from ' + esc(o.customer.name) + '? The customer should be told by call or text.', 'Cancel order', true).then(function (ok) { if (ok) setStatus(o.id, 'cancelled'); });
    };
    $('[data-pay]', body).onclick = function () {
      CM.api.setPaymentStatus(o.id, o.payment.status === 'paid' ? 'unpaid' : 'paid').then(refreshAfterChange(o.id, 'Payment updated'));
    };
    if ($('#drawer').hidden) openOverlay($('#drawer'));
  }
  function setStatus(id, status) {
    CM.api.updateOrderStatus(id, status).then(refreshAfterChange(id, 'Order ' + id + ': ' + CM.statusLabel(status, (S.orders.filter(function (x) { return x.id === id; })[0] || { fulfillment: {} }).fulfillment.type)));
  }
  function refreshAfterChange(id, msg) {
    return function () { return load().then(function () { renderView(); openOrder(id); toast(msg); }); };
  }

  // ---------------- Products ----------------
  function renderProducts() {
    var q = S.pf.q.trim().toLowerCase();
    var list = S.products.filter(function (p) {
      return (S.pf.cat === 'all' || p.category === S.pf.cat) && (!q || (p.name + ' ' + p.description).toLowerCase().indexOf(q) >= 0);
    });
    var html = livePanel() +
      '<div class="panel"><div class="toolbar"><input class="grow" type="search" id="p-q" placeholder="Search products" value="' + esc(S.pf.q) + '" aria-label="Search products">' +
      '<select id="p-cat" aria-label="Category"><option value="all">All categories</option>' + S.categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="btn btn-outline" id="p-cats">Manage categories</button><button type="button" class="btn" id="p-add">+ Add product</button></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>' + list.length + (list.length === 1 ? ' product' : ' products') + '</h2><p>' + S.products.filter(function (p) { return p.available; }).length + ' available on the menu</p></div></div>' +
      (list.length ? '<div class="prod-list">' + list.map(function (p) {
        return '<div class="prod' + (p.available ? '' : ' off') + '"><img src="' + esc(p.image) + '" alt=""><div><h4>' + esc(p.name) + '</h4>' +
          '<p class="meta">' + esc(p.category) + ' · ' + esc((CM.optionPresets[p.optionPreset] || CM.optionPresets.none).label.split(' (')[0]) + '</p>' +
          '<span class="price">' + esc(CM.hasSizes(p) ? p.sizes.map(function (s) { return s.name + ' ' + peso(s.price); }).join(' · ') : peso(p.price)) + '</span>' +
          '<div class="prod-actions"><label class="avail"><input type="checkbox" data-avail="' + esc(p.id) + '"' + (p.available ? ' checked' : '') + '><span class="track"></span>' + (p.available ? 'Available' : 'Unavailable') + '</label>' +
          '<button type="button" class="btn btn-outline btn-small" data-edit="' + esc(p.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-danger btn-small" data-del="' + esc(p.id) + '">Delete</button></div></div></div>';
      }).join('') + '</div>' : '<p class="empty">No products match.</p>') + '</div>';
    $('#view').innerHTML = html;
    $('#p-cat').value = S.pf.cat;
    $('#p-q').oninput = debounce(function () { S.pf.q = $('#p-q').value; renderProducts(); var i = $('#p-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
    $('#p-cat').onchange = function () { S.pf.cat = this.value; renderProducts(); };
    $('#p-add').onclick = function () { productForm(null); };
    $('#p-cats').onclick = categoriesForm;
    bindLivePanel();
    $('#view').onclick = function (e) {
      var ed = e.target.closest('[data-edit]'); if (ed) productForm(ed.dataset.edit);
      var de = e.target.closest('[data-del]');
      if (de) {
        var p = S.products.filter(function (x) { return x.id === de.dataset.del; })[0];
        confirmBox('Delete <b>' + esc(p.name) + '</b> from the menu?', 'Delete product', true).then(function (ok) {
          if (ok) CM.api.deleteProduct(p.id).then(load).then(function () { renderView(); toast(p.name + ' deleted'); });
        });
      }
    };
    $('#view').onchange = function (e) {
      var av = e.target.closest('[data-avail]');
      if (!av) return;
      var p = S.products.filter(function (x) { return x.id === av.dataset.avail; })[0];
      p.available = av.checked;
      CM.api.saveProduct(p).then(load).then(function () { renderView(); toast(p.name + (p.available ? ' is available' : ' marked unavailable')); });
    };
  }

  // ---- Live menu: publish the draft to the website ----
  var CHANGE_VERB = { added: 'Added', edited: 'Edited', removed: 'Removed', categories: 'Changed' };
  function changeItems(ch) {
    return ch.map(function (c) { return '<li>' + CHANGE_VERB[c.type] + ' <b>' + esc(c.name) + '</b></li>'; }).join('');
  }
  function livePanel() {
    var ch = S.menuChanges || [];
    var connected = CM.publisher.isConnected();
    var list = changeItems(ch.slice(0, 6)) + (ch.length > 6 ? '<li>and ' + (ch.length - 6) + ' more</li>' : '');
    return '<div class="panel live-panel' + (ch.length ? ' has-changes' : '') + '"><div class="panel-head"><div><h2>Live menu</h2><p>' +
      (S.menuLive ? 'The menu customers see on the website.' : 'The live menu file could not be loaded here. Publishing will create it.') + '</p></div>' +
      '<span class="gh-status ' + (connected ? 'on' : '') + '">' + (connected ? 'GitHub connected · ' + esc(CM.publisher.repoName()) : 'GitHub not connected') + '</span></div>' +
      (ch.length
        ? '<p class="live-msg"><b>' + ch.length + (ch.length === 1 ? ' unpublished change' : ' unpublished changes') + '.</b> Customers won’t see ' + (ch.length === 1 ? 'it' : 'them') + ' until you publish.</p><ul class="change-list">' + list + '</ul>'
        : '<p class="live-msg">Everything here is live on the website. Add or edit products below, then publish.</p>') +
      '<div class="toolbar">' +
      (connected
        ? '<button type="button" class="btn" id="m-publish"' + (ch.length || !S.menuLive ? '' : ' disabled') + '>Publish to website</button>' +
          (ch.length ? '<button type="button" class="btn btn-outline" id="m-discard">Discard changes</button>' : '') +
          '<button type="button" class="link-btn" id="m-disconnect">Disconnect GitHub</button>'
        : '<button type="button" class="btn" id="m-connect">Connect GitHub to publish</button>' +
          (ch.length ? '<button type="button" class="btn btn-outline" id="m-discard">Discard changes</button>' : '') +
          '<span class="hint-text">Only someone with your GitHub key can change the live menu.</span>') +
      '</div></div>';
  }
  function bindLivePanel() {
    if ($('#m-connect')) $('#m-connect').onclick = connectForm;
    if ($('#m-disconnect')) $('#m-disconnect').onclick = function () {
      confirmBox('Disconnect GitHub on this device? You will need the token again to publish.', 'Disconnect', true).then(function (ok) {
        if (ok) { CM.publisher.disconnect(); renderView(); toast('GitHub disconnected on this device'); }
      });
    };
    if ($('#m-discard')) $('#m-discard').onclick = function () {
      confirmBox('Throw away your unpublished menu changes and go back to the live menu?', 'Discard changes', true).then(function (ok) {
        if (ok) CM.api.discardMenuChanges().then(load).then(function () { renderView(); toast('Changes discarded'); });
      });
    };
    if ($('#m-publish')) $('#m-publish').onclick = publishFlow;
  }
  function connectForm() {
    modal('Connect GitHub to publish the menu',
      '<p style="margin-top:0">Publishing saves the menu to your website on GitHub. GitHub only allows it with a private key (a <b>token</b>) from your account. You only do this once on each device.</p>' +
      '<ol class="steps-list">' +
      '<li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → New fine-grained token</a> (signed in as Nateman1829).</li>' +
      '<li><b>Token name:</b> Coco Mogu menu. <b>Expiration:</b> your choice, e.g. 90 days.</li>' +
      '<li><b>Repository access:</b> Only select repositories → <b>coconoodles</b>.</li>' +
      '<li><b>Permissions → Repository permissions → Contents:</b> Read and write.</li>' +
      '<li>Click <b>Generate token</b>, copy it, and paste it below.</li></ol>' +
      '<form id="gh-form" novalidate><div class="field"><label for="gh-token">GitHub token</label><input id="gh-token" type="password" autocomplete="off" spellcheck="false" placeholder="github_pat_…"></div>' +
      '<p class="hint-text" style="margin:8px 0 0">The token stays only in this browser. Never share it, and log out of the dashboard on shared devices.</p>' +
      '<p class="form-error" id="gh-err" hidden></p><div class="modal-actions"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn">Connect</button></div></form>',
      function (body) {
        $('#gh-form', body).onsubmit = function (e) {
          e.preventDefault();
          var btn = $('button[type=submit]', body), err = $('#gh-err', body);
          btn.disabled = true; btn.textContent = 'Checking…'; err.hidden = true;
          CM.publisher.connect($('#gh-token', body).value).then(function () {
            closeOverlay($('#modal')); renderView(); toast('GitHub connected. You can publish the menu now.');
          }).catch(function (ex) {
            err.textContent = ex && ex.message && ex.message !== 'Failed to fetch' ? ex.message : 'Could not reach GitHub. Check your internet and try again.';
            err.hidden = false; btn.disabled = false; btn.textContent = 'Connect';
          });
        };
      });
  }
  function publishFlow() {
    var ch = S.menuChanges || [];
    modal('Publish the menu',
      '<p style="margin-top:0">This updates the menu for every customer on your website.</p>' +
      (ch.length ? '<ul class="change-list">' + changeItems(ch) + '</ul>' : '') +
      '<p class="hint-text" id="pub-step" aria-live="polite"></p><p class="form-error" id="pub-err" hidden></p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="button" class="btn" id="pub-go">Publish now</button></div>',
      function (body) {
        $('#pub-go', body).onclick = function () {
          var btn = this; btn.disabled = true; btn.textContent = 'Publishing…';
          $('#pub-err', body).hidden = true;
          CM.publisher.publish(function (t) { $('#pub-step', body).textContent = t; }).then(load).then(function () {
            closeOverlay($('#modal')); renderView();
            toast('Menu published! Customers will see it in about 1–2 minutes.');
          }).catch(function (ex) {
            var e = $('#pub-err', body);
            e.textContent = ex && ex.message && ex.message !== 'Failed to fetch' ? ex.message : 'Could not reach GitHub. Check your internet and try again. Your changes are still saved here.';
            e.hidden = false; btn.disabled = false; btn.textContent = 'Try again';
          });
        };
      });
  }

  function productForm(id) {
    var p = id ? S.products.filter(function (x) { return x.id === id; })[0] : { name: '', category: S.categories[0] || '', price: '', description: '', image: 'images/logo-1024.png', available: true, optionPreset: 'none' };
    var html = '<form id="pf" novalidate>' +
      '<div class="field"><label for="pf-name">Product name</label><input id="pf-name" required value="' + esc(p.name) + '"></div>' +
      '<div class="field-grid"><div class="field"><label for="pf-cat">Category</label><select id="pf-cat">' + S.categories.map(function (c) { return '<option' + (c === p.category ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="pf-price">Price (₱)</label><input id="pf-price" type="number" min="0" step="1" inputmode="decimal" required value="' + esc(p.price) + '"></div></div>' +
      '<div class="field"><label for="pf-sizes">Sizes <span style="font-weight:400;color:var(--muted)">(optional)</span></label>' +
        '<textarea id="pf-sizes" rows="2" placeholder="One per line, e.g.&#10;28 pcs = 300&#10;52 pcs = 580">' + esc(CM.hasSizes(p) ? p.sizes.map(function (s) { return s.name + ' = ' + s.price; }).join('\n') : '') + '</textarea>' +
        '<small style="color:var(--muted)">Leave empty for one price. With sizes, customers pick a size and pay its price.</small></div>' +
      '<div class="field"><label for="pf-desc">Short description</label><textarea id="pf-desc" rows="2">' + esc(p.description) + '</textarea></div>' +
      '<div class="field"><label for="pf-preset">Customer options</label><select id="pf-preset">' + Object.keys(CM.optionPresets).map(function (k) {
        return '<option value="' + k + '"' + (k === p.optionPreset ? ' selected' : '') + '>' + esc(CM.optionPresets[k].label) + '</option>';
      }).join('') + '</select></div>' +
      '<div class="img-pick"><img id="pf-preview" src="' + esc(p.image) + '" alt="Product photo preview"><div class="field" style="margin:0"><label for="pf-img">Product photo</label><input id="pf-img" type="file" accept="image/*"><small style="color:var(--muted)">Cropped to a 4:5 photo, like the other menu items.</small></div></div>' +
      '<label class="avail" style="margin-top:14px"><input type="checkbox" id="pf-avail"' + (p.available ? ' checked' : '') + '><span class="track"></span>Available on the menu</label>' +
      '<p class="form-error" id="pf-err" hidden></p>' +
      '<div class="modal-actions"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn">' + (id ? 'Save changes' : 'Add product') + '</button></div></form>';
    modal(id ? 'Edit product' : 'Add product', html, function (body) {
      var image = p.image;
      $('#pf-img', body).onchange = function () {
        var file = this.files && this.files[0];
        if (!file) return;
        resizeImage(file, 640, 800).then(function (data) { image = data; $('#pf-preview').src = data; })
          .catch(function () { var e = $('#pf-err'); e.textContent = 'That file could not be read as an image.'; e.hidden = false; });
      };
      $('#pf', body).onsubmit = function (e) {
        e.preventDefault();
        var name = $('#pf-name').value.trim();
        var price = Number($('#pf-price').value);
        var err = $('#pf-err');
        var sizes = [], bad = '';
        $('#pf-sizes').value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean).forEach(function (l) {
          var m = l.match(/^(.+?)\s*(?:[=:\-]\s*₱?|₱)\s*(\d+(?:\.\d+)?)\s*$/);
          if (m) sizes.push({ name: m[1].trim(), price: Number(m[2]) }); else bad = bad || l;
        });
        if (bad) { err.textContent = 'Write each size as "name = price", for example "28 pcs = 300". This line could not be read: ' + bad; err.hidden = false; return; }
        if (sizes.length) price = Math.min.apply(null, sizes.map(function (s) { return s.price; }));
        if (!name || !(price >= 0) || (!sizes.length && $('#pf-price').value === '')) { err.textContent = 'Please enter a product name and a price (or sizes).'; err.hidden = false; return; }
        var saved = Object.assign({}, p, {
          name: name, category: $('#pf-cat').value, price: price, description: $('#pf-desc').value.trim(),
          optionPreset: $('#pf-preset').value, available: $('#pf-avail').checked, image: image
        });
        if (sizes.length) saved.sizes = sizes; else delete saved.sizes;
        CM.api.saveProduct(saved).then(load).then(function () {
          closeOverlay($('#modal')); renderView(); toast(name + (id ? ' updated' : ' added to the menu'));
        }).catch(function (ex) { err.textContent = ex.message; err.hidden = false; });
      };
    });
  }

  function resizeImage(file, W, H) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = reject;
      reader.onload = function () {
        var img = new Image();
        img.onerror = reject;
        img.onload = function () {
          var c = document.createElement('canvas'); c.width = W; c.height = H;
          var scale = Math.max(W / img.width, H / img.height);
          var w = img.width * scale, h = img.height * scale;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#FBF4E6'; ctx.fillRect(0, 0, W, H);
          ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
          resolve(c.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function categoriesForm() {
    function rows() {
      return S.categories.map(function (c, i) {
        var used = S.products.filter(function (p) { return p.category === c; }).length;
        return '<div class="cat-row"><input class="input" data-cat-i="' + i + '" value="' + esc(c) + '" aria-label="Category name"><small>' + used + (used === 1 ? ' product' : ' products') + '</small>' +
          '<button type="button" class="btn btn-danger btn-small" data-cat-del="' + i + '"' + (used ? ' disabled title="Move or delete its products first"' : '') + '>Delete</button></div>';
      }).join('');
    }
    modal('Manage categories', '<p style="color:var(--muted);margin-top:0">Rename a category to update all its products. Categories with products cannot be deleted.</p><div id="cat-rows">' + rows() + '</div>' +
      '<div class="toolbar" style="margin-top:12px"><input class="input grow" id="cat-new" placeholder="New category name" aria-label="New category name"><button type="button" class="btn btn-outline" id="cat-add">Add</button></div>' +
      '<p class="form-error" id="cat-err" hidden></p><div class="modal-actions"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="button" class="btn" id="cat-save">Save categories</button></div>', function (body) {
      var cats = S.categories.slice();
      var renames = {};
      function redraw() { $('#cat-rows', body).innerHTML = cats.map(function (c, i) {
        var orig = Object.keys(renames).filter(function (k) { return renames[k] === c; })[0] || c;
        var used = S.products.filter(function (p) { return p.category === orig; }).length;
        return '<div class="cat-row"><input class="input" data-cat-i="' + i + '" value="' + esc(c) + '" aria-label="Category name"><small>' + used + (used === 1 ? ' product' : ' products') + '</small>' +
          '<button type="button" class="btn btn-danger btn-small" data-cat-del="' + i + '"' + (used ? ' disabled title="Move or delete its products first"' : '') + '>Delete</button></div>';
      }).join(''); }
      body.oninput = function (e) {
        var inp = e.target.closest('[data-cat-i]'); if (!inp) return;
        var i = Number(inp.dataset.catI); var before = cats[i];
        var orig = Object.keys(renames).filter(function (k) { return renames[k] === before; })[0] || before;
        cats[i] = inp.value; renames[orig] = inp.value;
      };
      body.onclick = function (e) {
        var d = e.target.closest('[data-cat-del]');
        if (d && !d.disabled) { cats.splice(Number(d.dataset.catDel), 1); redraw(); }
        if (e.target.closest('#cat-add')) {
          var v = $('#cat-new', body).value.trim();
          if (v && cats.indexOf(v) < 0) { cats.push(v); $('#cat-new', body).value = ''; redraw(); }
        }
        if (e.target.closest('#cat-save')) {
          var clean = cats.map(function (c) { return c.trim(); });
          var err = $('#cat-err', body);
          if (clean.some(function (c) { return !c; }) || clean.some(function (c, i) { return clean.indexOf(c) !== i; })) { err.textContent = 'Category names must be filled in and different from each other.'; err.hidden = false; return; }
          var jobs = [];
          S.products.forEach(function (p) {
            var nn = renames[p.category];
            if (nn && nn.trim() && nn.trim() !== p.category) { var cp = Object.assign({}, p, { category: nn.trim() }); jobs.push(CM.api.saveProduct(cp)); }
          });
          Promise.all(jobs).then(function () { return CM.api.saveCategories(clean); }).then(load).then(function () {
            closeOverlay($('#modal')); renderView(); toast('Categories saved');
          });
        }
      };
    });
  }

  // ---------------- Accounting ----------------
  function finance(range) {
    var orders = S.orders.filter(function (o) { return inRange(o.createdAt, range.from, range.to); });
    var expenses = S.expenses.filter(function (e) { return inRange(e.date + 'T12:00:00', range.from, range.to); });
    var completed = orders.filter(function (o) { return o.status === 'completed'; });
    var active = orders.filter(function (o) { return o.status !== 'cancelled'; });
    var revenue = sum(completed, function (o) { return o.total; });
    var gross = sum(active, function (o) { return o.total; });
    var exp = sum(expenses, function (e) { return e.amount; });
    var byCat = {};
    expenses.forEach(function (e) { byCat[e.category] = (byCat[e.category] || 0) + e.amount; });
    return { orders: orders, completed: completed, active: active, expenses: expenses, revenue: revenue, gross: gross, inProgress: gross - revenue,
      cancelled: sum(orders.filter(function (o) { return o.status === 'cancelled'; }), function (o) { return o.total; }),
      expTotal: exp, net: revenue - exp, byCat: byCat };
  }
  function plTable(f) {
    var cats = Object.keys(f.byCat).sort(function (a, b) { return f.byCat[b] - f.byCat[a]; });
    return '<table class="pl"><tbody>' +
      '<tr><td>Gross sales <span class="sub">All orders except cancelled</span></td><td class="num">' + peso(f.gross) + '</td></tr>' +
      '<tr><td class="indent">Less: not yet completed (pending / in progress)</td><td class="num">− ' + peso(f.inProgress) + '</td></tr>' +
      '<tr><td><b>Revenue</b> <span class="sub">Completed orders</span></td><td class="num"><b>' + peso(f.revenue) + '</b></td></tr>' +
      '<tr><td><b>Expenses</b></td><td></td></tr>' +
      cats.map(function (c) { return '<tr><td class="indent">' + esc(c) + '</td><td class="num">− ' + peso(f.byCat[c]) + '</td></tr>'; }).join('') +
      '<tr><td>Total expenses</td><td class="num">− ' + peso(f.expTotal) + '</td></tr>' +
      '<tr class="total"><td>Net income</td><td class="num" style="color:' + (f.net < 0 ? 'var(--danger)' : 'var(--green)') + '">' + (f.net < 0 ? '− ' : '') + peso(Math.abs(f.net)) + '</td></tr>' +
      '<tr><td class="indent">Net margin</td><td class="num">' + pct(f.net, f.revenue) + '</td></tr>' +
      '</tbody></table>';
  }

  function renderAccounting() {
    var A = S.acct;
    var range = presetRange(A.range);
    var f = finance(range);
    var periodSales = ['today', 'week', 'month'].map(function (p) {
      var ff = finance(presetRange(p));
      return { label: p === 'today' ? 'Sales today' : p === 'week' ? 'Sales this week' : 'Sales this month', value: ff.revenue, n: ff.completed.length };
    });
    // weekly revenue vs expenses, last 8 weeks
    var weeks = [];
    for (var i = 7; i >= 0; i--) weeks.push(addDays(weekStart(new Date()), -7 * i));
    var wRev = weeks.map(function (w) { return finance({ from: w, to: addDays(w, 7) }).revenue; });
    var wExp = weeks.map(function (w) { return finance({ from: w, to: addDays(w, 7) }).expTotal; });
    var series = [{ name: 'Revenue', color: '#2F6B3A', values: wRev }, { name: 'Expenses', color: '#B5602B', values: wExp }];

    var expList = S.expenses.filter(function (e) { return A.expCat === 'all' || e.category === A.expCat; });
    var tx = f.completed.map(function (o) { return { date: o.createdAt, type: 'Sale', desc: o.id + ' · ' + o.customer.name, amount: o.total }; })
      .concat(f.expenses.map(function (e) { return { date: e.date + 'T12:00:00', type: 'Expense', desc: e.name + ' · ' + e.category, amount: -e.amount }; }))
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    var rangeLabel = { month: 'This month', '30': 'Last 30 days', all: 'All time' }[A.range];
    var html = '<div class="toolbar"><div class="seg" id="acct-range">' + [['30', 'Last 30 days'], ['month', 'This month'], ['all', 'All time']].map(function (r) {
      return '<button type="button" data-r="' + r[0] + '" class="' + (A.range === r[0] ? 'on' : '') + '">' + r[1] + '</button>';
    }).join('') + '</div></div>' +
      '<div class="kpis">' + kpi('Total revenue', peso(f.revenue), rangeLabel + ' · completed orders', 'feature') +
      kpi('Gross sales', peso(f.gross), 'All orders except cancelled', 'money') +
      kpi('Total expenses', peso(f.expTotal), f.expenses.length + ' expenses recorded', '') +
      kpi('Net income', (f.net < 0 ? '− ' : '') + peso(Math.abs(f.net)), 'Revenue − expenses · ' + pct(f.net, f.revenue) + ' margin', f.net < 0 ? 'loss' : 'money') + '</div>' +
      '<div class="kpis">' + periodSales.map(function (p) { return kpi(p.label, peso(p.value), p.n + ' completed ' + (p.n === 1 ? 'order' : 'orders'), 'money'); }).join('') + '</div>' +
      '<div class="cols"><div class="panel"><div class="panel-head"><div><h2>Revenue vs expenses</h2><p>Weekly, last 8 weeks</p></div></div><div class="chart" id="ch-week"></div>' + legend(series) + '</div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Expenses by category</h2><p>' + rangeLabel + '</p></div></div>' +
      hbars(Object.keys(f.byCat).sort(function (a, b) { return f.byCat[b] - f.byCat[a]; }).map(function (c) { return { label: c, value: f.byCat[c], color: '#B5602B' }; }), true) + '</div></div>' +
      '<div class="cols"><div class="panel"><div class="panel-head"><div><h2>Record an expense</h2><p>Add costs as you spend them</p></div></div>' + expenseForm() + '</div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Profit and loss</h2><p>' + rangeLabel + '</p></div></div>' + plTable(f) + '</div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Expenses</h2><p>' + expList.length + ' recorded</p></div><select id="exp-cat" aria-label="Filter by category" class="input" style="width:auto"><option value="all">All categories</option>' +
      EXPENSE_CATEGORIES.map(function (c) { return '<option' + (A.expCat === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></div>' + expenseTable(expList.slice(0, A.expLimit)) +
      (expList.length > A.expLimit ? '<div class="more"><button type="button" class="btn btn-outline btn-small" id="exp-more">Show more (' + (expList.length - A.expLimit) + ' left)</button></div>' : '') + '</div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Transaction history</h2><p>' + rangeLabel + ' · sales in, expenses out</p></div></div>' +
      (tx.length ? '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Description</th><th class="num">Amount</th></tr></thead><tbody>' +
        tx.slice(0, A.txLimit).map(function (t) {
          return '<tr><td class="nowrap">' + fmt.dateTime(t.date) + '</td><td>' + t.type + '</td><td>' + esc(t.desc) + '</td><td class="num ' + (t.amount < 0 ? 'minus' : 'plus') + '"><b>' + (t.amount < 0 ? '− ' : '+ ') + peso(Math.abs(t.amount)) + '</b></td></tr>';
        }).join('') + '</tbody></table></div>' + (tx.length > A.txLimit ? '<div class="more"><button type="button" class="btn btn-outline btn-small" id="tx-more">Show more (' + (tx.length - A.txLimit) + ' left)</button></div>' : '')
        : '<p class="empty">No transactions in this period.</p>') + '</div>';
    $('#view').innerHTML = html;
    barChart($('#ch-week'), weeks.map(function (w) { return shortDay(w); }), series, { money: true, label: 'Weekly revenue and expenses' });
    $('#acct-range').onclick = function (e) { var b = e.target.closest('[data-r]'); if (b) { A.range = b.dataset.r; A.txLimit = 25; renderAccounting(); } };
    $('#exp-cat').onchange = function () { A.expCat = this.value; A.expLimit = 12; renderAccounting(); };
    if ($('#tx-more')) $('#tx-more').onclick = function () { A.txLimit += 25; renderAccounting(); };
    if ($('#exp-more')) $('#exp-more').onclick = function () { A.expLimit += 20; renderAccounting(); };
    bindExpenseForm();
    $('#view').onclick = function (e) {
      var d = e.target.closest('[data-exp-del]');
      if (!d) return;
      var x = S.expenses.filter(function (y) { return y.id === d.dataset.expDel; })[0];
      confirmBox('Delete the expense <b>' + esc(x.name) + '</b> (' + peso(x.amount) + ')?', 'Delete expense', true).then(function (ok) {
        if (ok) CM.api.deleteExpense(x.id).then(load).then(function () { renderView(); toast('Expense deleted'); });
      });
    };
  }
  function expenseForm() {
    return '<form id="exp-form" novalidate><div class="field-grid">' +
      '<div class="field"><label for="e-name">Expense name</label><input id="e-name" placeholder="e.g. Noodles restock" required></div>' +
      '<div class="field"><label for="e-cat">Category</label><select id="e-cat">' + EXPENSE_CATEGORIES.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="e-amount">Amount (₱)</label><input id="e-amount" type="number" min="0" step="0.01" inputmode="decimal" required></div>' +
      '<div class="field"><label for="e-date">Date</label><input id="e-date" type="date" value="' + ymd(new Date()) + '" required></div></div>' +
      '<div class="field"><label for="e-notes">Description or notes <span style="font-weight:400;color:var(--muted)">(optional)</span></label><input id="e-notes"></div>' +
      '<p class="form-error" id="e-err" hidden></p><div class="modal-actions"><button type="submit" class="btn">Add expense</button></div></form>';
  }
  function bindExpenseForm() {
    $('#exp-form').onsubmit = function (e) {
      e.preventDefault();
      var name = $('#e-name').value.trim(), amount = Number($('#e-amount').value), date = $('#e-date').value;
      var err = $('#e-err');
      if (!name || !(amount > 0) || !date) { err.textContent = 'Please enter a name, an amount above ₱0 and a date.'; err.hidden = false; return; }
      CM.api.addExpense({ name: name, category: $('#e-cat').value, amount: amount, date: date, notes: $('#e-notes').value.trim() })
        .then(load).then(function () { renderView(); toast('Expense added: ' + name + ' · ' + peso(amount)); });
    };
  }
  function expenseTable(list) {
    if (!list.length) return '<p class="empty">No expenses recorded.</p>';
    return '<div class="table-wrap"><table><thead><tr><th>Date</th><th>Expense</th><th>Category</th><th>Notes</th><th class="num">Amount</th><th></th></tr></thead><tbody>' +
      list.map(function (e) {
        return '<tr><td class="nowrap">' + fmt.date(e.date + 'T12:00:00') + '</td><td><b>' + esc(e.name) + '</b>' + '</td><td>' + esc(e.category) + '</td><td>' + esc(e.notes || '') + '</td>' +
          '<td class="num minus"><b>' + peso(e.amount) + '</b></td><td class="num"><button type="button" class="link-btn" data-exp-del="' + esc(e.id) + '">Delete</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  // ---------------- Reports ----------------
  var REPORTS = [['sales', 'Sales'], ['orders', 'Orders'], ['products', 'Product performance'], ['revenue', 'Revenue'], ['expenses', 'Expenses'], ['pl', 'Profit and loss']];
  function reportRange() {
    var R = S.rep;
    if (R.preset === 'custom' && R.from && R.to) return { from: dayStart(R.from + 'T00:00:00'), to: addDays(dayStart(R.to + 'T00:00:00'), 1) };
    return presetRange(R.preset);
  }
  function renderReports() {
    var R = S.rep;
    var range = reportRange();
    var f = finance(range);
    var shownTo = addDays(range.to, -1);
    var label = R.preset === 'all' ? 'All time' : fmt.date(range.from) + ' – ' + fmt.date(shownTo);
    var out = buildReport(R.type, f, range);
    var html = '<div class="panel no-print"><div class="report-filters">' +
      '<div class="seg" id="rep-preset">' + [['today', 'Today'], ['7', '7 days'], ['30', '30 days'], ['month', 'This month'], ['all', 'All time']].map(function (p) {
        return '<button type="button" data-p="' + p[0] + '" class="' + (R.preset === p[0] ? 'on' : '') + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '<label class="field"><span>From</span><input type="date" id="rep-from" value="' + (R.preset === 'all' ? '' : ymd(range.from)) + '"></label>' +
      '<label class="field"><span>To</span><input type="date" id="rep-to" value="' + (R.preset === 'all' ? '' : ymd(shownTo)) + '"></label>' +
      '<span style="margin-left:auto;display:flex;gap:8px"><button type="button" class="btn btn-outline btn-small" id="rep-csv">Download CSV</button><button type="button" class="btn btn-outline btn-small" id="rep-print">Print / Save PDF</button></span></div>' +
      '<div class="seg" id="rep-type" style="margin-top:12px">' + REPORTS.map(function (r) { return '<button type="button" data-t="' + r[0] + '" class="' + (R.type === r[0] ? 'on' : '') + '">' + r[1] + '</button>'; }).join('') + '</div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>' + esc(REPORTS.filter(function (r) { return r[0] === R.type; })[0][1]) + ' report</h2><p>' + esc(label) + '</p></div></div>' +
      (out.kpis ? '<div class="kpis" style="margin-bottom:16px">' + out.kpis + '</div>' : '') +
      (out.chart ? '<div class="chart" id="rep-chart" style="margin-bottom:12px"></div>' + (out.chart.series.length > 1 ? legend(out.chart.series) : '') : '') +
      (out.extra || '') + (out.table && !out.hideTable ? tableHtml(out.table) : '') + '</div>';
    $('#view').innerHTML = html;
    if (out.chart) barChart($('#rep-chart'), out.chart.labels, out.chart.series, { money: out.chart.money, label: 'Report chart' });
    $('#rep-preset').onclick = function (e) { var b = e.target.closest('[data-p]'); if (b) { R.preset = b.dataset.p; renderReports(); } };
    $('#rep-type').onclick = function (e) { var b = e.target.closest('[data-t]'); if (b) { R.type = b.dataset.t; renderReports(); } };
    $('#rep-from').onchange = $('#rep-to').onchange = function () {
      var a = $('#rep-from').value, b = $('#rep-to').value;
      if (a && b) { if (a > b) { var t = a; a = b; b = t; } R.preset = 'custom'; R.from = a; R.to = b; renderReports(); }
    };
    $('#rep-csv').onclick = function () { downloadCsv(out.table, 'coco-mogu-' + R.type + '-report-' + ymd(range.from) + '.csv'); };
    $('#rep-print').onclick = function () { window.print(); };
  }
  function tableHtml(t) {
    if (!t.rows.length) return '<p class="empty">No data for this period.</p>';
    return '<div class="table-wrap"><table><thead><tr>' + t.columns.map(function (c, i) { return '<th' + (t.num && t.num[i] ? ' class="num"' : '') + '>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      t.rows.map(function (r) { return '<tr>' + r.map(function (v, i) { return '<td' + (t.num && t.num[i] ? ' class="num"' : '') + '>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody>' + (t.foot ? '<tfoot><tr>' + t.foot.map(function (v, i) { return '<td' + (t.num && t.num[i] ? ' class="num"' : '') + '><b>' + esc(v) + '</b></td>'; }).join('') + '</tr></tfoot>' : '') + '</table></div>';
  }
  function dayList(range) {
    var days = [];
    var start = range.from.getFullYear() < 2001 ? dayStart(S.orders.length ? S.orders[S.orders.length - 1].createdAt : new Date()) : range.from;
    var end = range.to > addDays(dayStart(new Date()), 1) ? addDays(dayStart(new Date()), 1) : range.to;
    for (var d = new Date(start); d < end; d = addDays(d, 1)) days.push(new Date(d));
    return days;
  }
  function buildReport(type, f, range) {
    if (type === 'sales') {
      var days = dayList(range);
      var rows = days.map(function (d) {
        var o = f.orders.filter(function (x) { return inRange(x.createdAt, d, addDays(d, 1)); });
        var act = o.filter(function (x) { return x.status !== 'cancelled'; });
        var comp = o.filter(function (x) { return x.status === 'completed'; });
        return { d: d, orders: act.length, items: sum(act, function (x) { return x.itemCount; }), gross: sum(act, function (x) { return x.total; }), sales: sum(comp, function (x) { return x.total; }) };
      });
      var best = rows.slice().sort(function (a, b) { return b.sales - a.sales; })[0];
      return {
        kpis: kpi('Gross sales', peso(f.gross), f.active.length + ' orders', 'money') + kpi('Completed sales', peso(f.revenue), f.completed.length + ' orders', 'feature') +
          kpi('Average per day', peso(rows.length ? Math.round(f.revenue / rows.length) : 0), rows.length + ' days', 'money') + kpi('Best day', best && best.sales ? peso(best.sales) : '—', best && best.sales ? shortDay(best.d) : '', ''),
        chart: { labels: rows.map(function (r) { return shortDay(r.d); }), series: [{ name: 'Completed sales', color: '#2F6B3A', values: rows.map(function (r) { return r.sales; }) }], money: true },
        table: { columns: ['Date', 'Orders', 'Items sold', 'Gross sales', 'Completed sales'], num: [0, 1, 1, 1, 1],
          rows: rows.slice().reverse().map(function (r) { return [fmt.date(r.d), r.orders, r.items, peso(r.gross), peso(r.sales)]; }),
          foot: ['Total', f.active.length, sum(f.active, function (x) { return x.itemCount; }), peso(f.gross), peso(f.revenue)] }
      };
    }
    if (type === 'orders') {
      var byStatus = CM.statuses.map(function (s) { return { label: s.id === 'ready' ? 'Ready / Out for delivery' : s.label, value: f.orders.filter(function (o) { return o.status === s.id; }).length }; });
      var pickup = f.orders.filter(function (o) { return o.fulfillment.type === 'pickup'; }).length;
      var gcash = f.orders.filter(function (o) { return o.payment.method === 'gcash'; }).length;
      return {
        kpis: kpi('Orders', f.orders.length, 'In this period', 'feature') + kpi('Completed', f.completed.length, pct(f.completed.length, f.orders.length), 'money') +
          kpi('Pickup / Delivery', pickup + ' / ' + (f.orders.length - pickup), pct(pickup, f.orders.length) + ' pickup', '') + kpi('GCash / Cash', gcash + ' / ' + (f.orders.length - gcash), pct(gcash, f.orders.length) + ' GCash', ''),
        extra: '<div style="margin-bottom:18px">' + hbars(byStatus) + '</div>',
        table: { columns: ['Order ID', 'Date', 'Customer', 'Contact', 'Items', 'Qty', 'Total', 'Payment', 'Status'], num: [0, 0, 0, 0, 0, 1, 1, 0, 0],
          rows: f.orders.map(function (o) { return [o.id, fmt.dateTime(o.createdAt), o.customer.name, o.customer.phone, itemsSummary(o), o.itemCount, peso(o.total), CM.paymentLabel(o.payment.method), CM.statusLabel(o.status, o.fulfillment.type)]; }) }
      };
    }
    if (type === 'products') {
      var stats = productStats(f.active);
      var compStats = productStats(f.completed);
      var totalQty = sum(stats, function (s) { return s.qty; });
      var opt = {};
      f.active.forEach(function (o) { o.items.forEach(function (i) {
        Object.keys(i.options || {}).forEach(function (k) {
          var v = i.options[k];
          (Array.isArray(v) ? (v.length ? v.map(function (s) { return s + ' sauce'; }) : ['No sauce']) : [v]).forEach(function (val) { opt[val] = (opt[val] || 0) + i.qty; });
        });
      }); });
      var optRows = Object.keys(opt).map(function (k) { return { label: k, value: opt[k] }; }).sort(function (a, b) { return b.value - a.value; }).slice(0, 10);
      return {
        kpis: kpi('Items sold', totalQty, 'Not counting cancelled', 'feature') + kpi('Best seller', stats[0] ? esc(stats[0].name.replace('Coco Mogu ', '')) : '—', stats[0] ? stats[0].qty + ' sold' : '', ''),
        extra: '<div class="cols-even" style="margin-bottom:18px"><div><h3 style="font-size:15px;margin-bottom:10px">Items sold by product</h3>' + hbars(stats.map(function (s) { return { label: s.name.replace('Coco Mogu ', 'Coco Mogu · ').replace('HK-Style Fried Noodles with Siomai', 'HK Noodles'), value: s.qty }; })) +
          '</div><div><h3 style="font-size:15px;margin-bottom:10px">Most picked options</h3>' + hbars(optRows) + '</div></div>',
        table: { columns: ['Product', 'Items sold', 'Share of items', 'Sales (completed)'], num: [0, 1, 1, 1],
          rows: stats.map(function (s) { var c = compStats.filter(function (x) { return x.name === s.name; })[0]; return [s.name, s.qty, pct(s.qty, totalQty), peso(c ? c.sales : 0)]; }) }
      };
    }
    if (type === 'revenue') {
      var by = function (fn) { var m = {}; f.completed.forEach(function (o) { var k = fn(o); m[k] = (m[k] || 0) + o.total; }); return m; };
      var pay = by(function (o) { return CM.paymentLabel(o.payment.method); });
      var ful = by(function (o) { return o.fulfillment.type === 'delivery' ? 'Delivery' : 'Pickup'; });
      var weeksMap = {};
      f.completed.forEach(function (o) { var k = ymd(weekStart(o.createdAt)); var w = weeksMap[k] || (weeksMap[k] = { n: 0, total: 0 }); w.n++; w.total += o.total; });
      var wk = Object.keys(weeksMap).sort();
      return {
        kpis: kpi('Revenue', peso(f.revenue), f.completed.length + ' completed orders', 'feature') + kpi('Average order', peso(f.completed.length ? Math.round(f.revenue / f.completed.length) : 0), 'Completed orders', 'money') +
          kpi('Still in progress', peso(f.inProgress), 'Pending to ready', '') + kpi('Lost to cancellations', peso(f.cancelled), '', 'loss'),
        chart: { labels: wk.map(function (k) { return 'Wk ' + shortDay(k + 'T00:00:00'); }), series: [{ name: 'Revenue', color: '#2F6B3A', values: wk.map(function (k) { return weeksMap[k].total; }) }], money: true },
        extra: '<div class="cols-even" style="margin-bottom:18px"><div><h3 style="font-size:15px;margin-bottom:10px">By payment method</h3>' + hbars(Object.keys(pay).map(function (k) { return { label: k, value: pay[k] }; }), true) +
          '</div><div><h3 style="font-size:15px;margin-bottom:10px">Pickup vs delivery</h3>' + hbars(Object.keys(ful).map(function (k) { return { label: k, value: ful[k] }; }), true) + '</div></div>',
        table: { columns: ['Week starting', 'Completed orders', 'Revenue'], num: [0, 1, 1], rows: wk.slice().reverse().map(function (k) { return [fmt.date(k + 'T00:00:00'), weeksMap[k].n, peso(weeksMap[k].total)]; }), foot: ['Total', f.completed.length, peso(f.revenue)] }
      };
    }
    if (type === 'expenses') {
      return {
        kpis: kpi('Total expenses', peso(f.expTotal), f.expenses.length + ' recorded', 'feature') + kpi('Largest category', (function () { var k = Object.keys(f.byCat).sort(function (a, b) { return f.byCat[b] - f.byCat[a]; })[0]; return k ? esc(k) : '—'; })(), '', ''),
        extra: '<div style="margin-bottom:18px">' + hbars(Object.keys(f.byCat).sort(function (a, b) { return f.byCat[b] - f.byCat[a]; }).map(function (c) { return { label: c, value: f.byCat[c], color: '#B5602B', extra: pct(f.byCat[c], f.expTotal) }; }), true) + '</div>',
        table: { columns: ['Date', 'Expense', 'Category', 'Notes', 'Amount'], num: [0, 0, 0, 0, 1],
          rows: f.expenses.map(function (e) { return [fmt.date(e.date + 'T12:00:00'), e.name, e.category, e.notes || '', peso(e.amount)]; }), foot: ['Total', '', '', '', peso(f.expTotal)] }
      };
    }
    // profit and loss
    var catRows = Object.keys(f.byCat).sort(function (a, b) { return f.byCat[b] - f.byCat[a]; });
    return {
      kpis: kpi('Revenue', peso(f.revenue), 'Completed orders', 'money') + kpi('Expenses', peso(f.expTotal), '', '') +
        kpi('Net income', (f.net < 0 ? '− ' : '') + peso(Math.abs(f.net)), pct(f.net, f.revenue) + ' margin', f.net < 0 ? 'loss' : 'feature'),
      extra: plTable(f),
      hideTable: true,
      table: { columns: ['Line', 'Amount'], num: [0, 1], rows: [['Gross sales', peso(f.gross)], ['Less: not yet completed', '-' + peso(f.inProgress)], ['Revenue', peso(f.revenue)]]
        .concat(catRows.map(function (c) { return ['Expense: ' + c, '-' + peso(f.byCat[c])]; }))
        .concat([['Total expenses', '-' + peso(f.expTotal)], ['Net income', peso(f.net)]]) }
    };
  }
  function downloadCsv(t, name) {
    if (!t) return;
    var lines = [t.columns].concat(t.rows).concat(t.foot ? [t.foot] : []).map(function (r) {
      return r.map(function (v) { var s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    });
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast('CSV downloaded');
  }

  // ---------------- Router ----------------
  function renderView() {
    var v = VIEWS[S.view] ? S.view : 'dashboard';
    $('#view-title').textContent = VIEWS[v].title;
    $('#view-sub').textContent = VIEWS[v].sub;
    $$('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.dataset.nav === v); if (a.dataset.nav === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#view').onclick = null; $('#view').onchange = null;
    ({ dashboard: renderDashboard, orders: renderOrders, payments: renderPayments, feedback: renderFeedback, products: renderProducts, accounting: renderAccounting, reports: renderReports })[v]();
    document.title = VIEWS[v].title + ' · Admin · Coco Mogu';
  }
  function route() {
    $$('.overlay').forEach(function (ov) { if (!ov.hidden) { ov.classList.remove('open'); ov.hidden = true; } });
    document.body.classList.remove('locked');
    var h = (location.hash || '').replace('#', '');
    S.view = VIEWS[h] ? h : 'dashboard';
    renderView();
    window.scrollTo(0, 0);
  }

  // Clicking an order row anywhere opens it; "Review pending" sets the filter
  document.addEventListener('click', function (e) {
    var row = e.target.closest('tr[data-order]');
    if (row) openOrder(row.dataset.order);
    var g = e.target.closest('[data-goto-status]');
    if (g) { S.of.status = g.dataset.gotoStatus; S.of.limit = 25; }
  });
  document.addEventListener('keydown', function (e) {
    var row = e.target.closest && e.target.closest('tr[data-order]');
    if (row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openOrder(row.dataset.order); }
  });

  // ---------------- Start ----------------
  function startApp() {
    $('#login-screen').hidden = true;
    $('#app').hidden = false;
    $('#admin-chip').textContent = (session() || {}).user || 'admin';
    load().then(route);
  }
  // With Supabase connected, the owner signs in with their real email and password.
  // Without it, the old demo sign-in still works (not shown on screen).
  var CLOUD_LOGIN = CM.cloud.enabled();
  if (CLOUD_LOGIN) {
    $('label[for="l-user"]').textContent = 'Email';
    $('#l-user').type = 'email'; $('#l-user').autocomplete = 'email'; $('#l-user').setAttribute('inputmode', 'email');
  }
  function showLogin(msg) {
    $('#app').hidden = true;
    $('#login-screen').hidden = false;
    var err = $('#login-error');
    if (msg) { err.textContent = msg; err.hidden = false; }
    setTimeout(function () { $('#l-user').focus(); }, 50);
  }
  $('#login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var u = $('#l-user').value.trim(), p = $('#l-pass').value;
    var err = $('#login-error'), btn = $('#login-form button[type=submit]');
    function ok(name) { err.hidden = true; setSession({ user: name, at: new Date().toISOString() }); $('#l-pass').value = ''; startApp(); }
    if (!CLOUD_LOGIN) {
      if (u === DEMO_USER && p === DEMO_PASS) ok(u);
      else { err.textContent = 'Wrong username or password.'; err.hidden = false; }
      return;
    }
    if (!u || !p) { err.textContent = 'Enter your email and password.'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Signing in…';
    CM.cloud.signIn(u, p).then(function (s) { ok(s.email || u); })
      .catch(function (e2) {
        err.textContent = (e2.status === 400 || /invalid/i.test(e2.message || '')) ? 'Wrong email or password.' : 'Could not sign in. Check your internet and try again.';
        err.hidden = false;
      })
      .then(function () { btn.disabled = false; btn.textContent = 'Sign in'; });
  });
  $('#logout').addEventListener('click', function () { CM.cloud.signOut(); setSession(null); location.hash = ''; showLogin(); });
  window.addEventListener('hashchange', function () { if (!$('#app').hidden) route(); });
  // New website orders placed in another tab of this browser appear live
  window.addEventListener('storage', function (e) {
    if ($('#app').hidden || !e.key) return;
    if (e.key === 'cm.v1.orders') {
      var before = S.orders.length;
      load().then(function () { if (S.orders.length > before) toast('New order received'); renderView(); });
    }
  });

  var signedIn = CLOUD_LOGIN ? !!CM.cloud.session() : !!session();
  if (signedIn) { if (CLOUD_LOGIN && !session()) setSession({ user: CM.cloud.session().email || 'admin', at: new Date().toISOString() }); startApp(); }
  else showLogin();
})();
