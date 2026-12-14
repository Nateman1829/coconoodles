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
    customers: { title: 'Customers', sub: 'Who orders from you, how often and what they like' },
    feedback: { title: 'Feedback', sub: 'Star ratings, comments and ideas from customers' },
    products: { title: 'Products', sub: 'Manage the menu customers see' },
    inventory: { title: 'Inventory', sub: 'Stock left for each product' },
    accounting: { title: 'Accounting', sub: 'Sales, expenses and profit' },
    analytics: { title: 'Analytics', sub: 'Trends, busy hours and best sellers' },
    reports: { title: 'Reports', sub: 'Filter by date and export' },
    activity: { title: 'Activity log', sub: 'Everything that happened, and who did it' },
    settings: { title: 'Settings', sub: 'Hours, contact, GCash, delivery and pausing orders' },
    team: { title: 'Team', sub: 'Staff logins and what each person can open' }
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
      canAny(ORDER_READERS) ? CM.api.listOrders() : Promise.resolve([]),
      canAny(['accounting', 'reports', 'analytics']) ? CM.api.listExpenses() : Promise.resolve([]),
      CM.api.listProducts(),
      CM.api.listCategories()
    ]).then(function (r) {
      S.orders = r[0]; S.expenses = r[1]; S.products = r[2]; S.categories = r[3];
      var pending = S.orders.filter(function (o) { return o.status === 'pending'; }).length;
      var badge = $('#pending-badge');
      badge.hidden = !pending; badge.textContent = pending;
      var waits = [can('payments') ? refreshPayments() : null, can('feedback') ? refreshFeedback() : null];
      if (CM.cloud.enabled() && CM.cloud.session()) waits.push(refreshStock(), CM.loadSettings().then(renderPauseChip));
      return Promise.all(waits);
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
          CM.logActivity('Feedback marked read', null, 'Feedback #' + id);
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
          CM.logActivity('GCash payment ' + st, p ? p.order_id : null, p ? 'Ref. ' + (p.reference_no || '–') + ' · ' + peso(p.amount || 0) : null);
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
      if (!opts.money && max < 4) max = 4;   // whole-number ticks for small counts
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
    if (CM.settings.paused) html += '<div class="callout callout-warn"><span><b>Online orders are paused</b><br>Customers can’t check out right now.</span><a class="btn" href="#settings">Open settings</a></div>';
    var lowList = S.inv.stock ? S.products.filter(function (p) { var st = stockState(p).id; return st === 'low' || st === 'out'; }) : [];
    if (lowList.length) html += '<div class="callout callout-warn"><span><b>' + lowList.length + (lowList.length === 1 ? ' product is' : ' products are') + ' low or out of stock</b><br>' +
      lowList.map(function (p) { var s = S.inv.stock[p.id]; return esc(p.name) + ': ' + (s.qty <= 0 ? 'out' : s.qty + ' left'); }).join(' · ') + '</span><a class="btn" href="#inventory">Restock</a></div>';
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
      '<button type="button" class="btn btn-outline btn-small" data-pay>' + (o.payment.status === 'paid' ? 'Mark as unpaid' : 'Mark as paid') + '</button>' +
      '<button type="button" class="btn btn-outline btn-small" data-print>Print slip</button>' +
      (o.trackToken ? '<button type="button" class="btn btn-outline btn-small" data-track>Copy tracking link</button>' : '') + '</div></div>' +
      '<div class="d-sec"><h3>Customer</h3><p><b>' + esc(o.customer.name) + '</b></p><p><a href="tel:' + esc(o.customer.phone.replace(/\s/g, '')) + '">' + esc(o.customer.phone) + '</a> · <a href="sms:' + esc(o.customer.phone.replace(/\s/g, '')) + '">Text</a></p></div>' +
      '<div class="d-sec"><h3>' + (o.fulfillment.type === 'delivery' ? 'Delivery' : 'Pickup') + '</h3><p>' + (o.fulfillment.type === 'delivery' ? esc(o.fulfillment.address) : 'Customer picks up at the stall') + '</p>' +
      (o.schedule === 'next-open' ? '<p style="margin-top:6px"><b>When:</b> ' + esc(o.scheduledFor) + ' (ordered while closed)</p>' : '') +
      (o.notes ? '<p style="margin-top:6px"><b>Instructions:</b> ' + esc(o.notes) + '</p>' : '') + '</div>' +
      '<div class="d-sec"><h3>Items (' + o.itemCount + ')</h3><div class="d-items">' + o.items.map(function (i) {
        return '<div class="d-item"><img src="' + esc(i.image) + '" alt=""><div><b>' + i.qty + ' × ' + esc(i.name) + '</b><small>' + esc(i.optionsText || '') + '</small><small>' + peso(i.price) + ' each</small></div><b>' + peso(i.lineTotal) + '</b></div>';
      }).join('') + '</div>' + (o.deliveryFee ? '<div class="d-fee"><span>Delivery fee</span><span>' + peso(o.deliveryFee) + '</span></div>' : '') +
      '<div class="d-total"><span>Total</span><span>' + peso(o.total) + '</span></div></div>' +
      '<div class="d-sec"><h3>Payment</h3><p>' + esc(CM.paymentLabel(o.payment.method)) + ' · <span class="pay-' + o.payment.status + '">' + (o.payment.status === 'paid' ? 'Paid' : 'Unpaid') + '</span></p>' +
      (o.payment.reference ? '<p style="margin-top:4px"><b>GCash ref.:</b> ' + esc(o.payment.reference) + (o.payment.senderName ? ' · from ' + esc(o.payment.senderName) : '') + '</p>' : '') +
      (o.payment.method === 'gcash' && !o.payment.reference ? '<p class="sub" style="color:var(--muted);font-size:13px;margin-top:4px">No GCash reference yet. It shows here, and under GCash payments, once the customer sends it.</p>' : '') + '</div>' +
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
    $('[data-print]', body).onclick = function () { printSlip(o); };
    if ($('[data-track]', body)) $('[data-track]', body).onclick = function () {
      var url = CM.trackUrl(o);
      var msg = 'Hi ' + o.customer.name.split(' ')[0] + '! Track your Coco Mogu order ' + o.id + ' here: ' + url;
      if (navigator.clipboard) navigator.clipboard.writeText(msg).then(function () { toast('Copied. Paste it in a text or chat to the customer.'); }, function () { prompt('Copy this message:', msg); });
      else prompt('Copy this message:', msg);
    };
    $('[data-pay]', body).onclick = function () {
      CM.api.setPaymentStatus(o.id, o.payment.status === 'paid' ? 'unpaid' : 'paid').then(refreshAfterChange(o.id, 'Payment updated'));
    };
    if (!canEditOrders()) {
      ['[data-set]', '[data-cancel]', '[data-pay]'].forEach(function (sel) { var el = $(sel, body); if (el) el.remove(); });
      var stf = $('#d-status', body); if (stf) stf.closest('.row').remove();
      $('.d-actions', body).insertAdjacentHTML('afterbegin', '<p class="sub-note">You can view this order. Ask the owner for Orders access to change it.</p>');
    }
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
          CM.publisher.publish(function (t) { $('#pub-step', body).textContent = t; }).then(function () { CM.logActivity('Menu published', null, S.products.length + ' products'); }).then(load).then(function () {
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
        if (ok) CM.api.deleteExpense(x.id).then(function () { CM.logActivity('Expense deleted', x.name, peso(x.amount) + ' · ' + x.category); }).then(load).then(function () { renderView(); toast('Expense deleted'); });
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
        .then(function () { CM.logActivity('Expense added', name, peso(amount) + ' · ' + $('#e-cat').value); }).then(load).then(function () { renderView(); toast('Expense added: ' + name + ' · ' + peso(amount)); });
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

  // ================= Admin upgrades: live alerts, inventory, analytics, settings, customers, slips, activity =================
  function needsDb(title) {
    return '<div class="panel"><div class="panel-head"><div><h2>' + esc(title) + ' needs the database</h2>' +
      '<p>This page works once you are signed in with your Supabase owner account.</p></div></div></div>';
  }
  function hasInputFocus() { var a = document.activeElement; return !!(a && $('#view').contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName)); }
  function delta(now, before) {
    if (!before) return now ? '<span class="delta up">New</span>' : '<span class="delta">–</span>';
    var d = Math.round((now - before) / before * 100);
    return '<span class="delta ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '') + Math.abs(d) + '% vs previous</span>';
  }
  function phoneKey(p) { var d = String(p || '').replace(/\D/g, ''); if (d.indexOf('63') === 0 && d.length === 12) d = '0' + d.slice(2); return d; }
  function hourLabel(h) { return CM.hours.hourText(h % 24); }

  // ---------------- Live order alerts ----------------
  var LIVE = { on: readPref('cm.admin.alerts', true), timer: null, seenIds: {}, unseen: 0, audio: null, busy: false };
  function beep() {
    try {
      var ctx = LIVE.audio || (LIVE.audio = new (window.AudioContext || window.webkitAudioContext)());
      if (ctx.state === 'suspended') ctx.resume();
      [0, 0.22].forEach(function (t, i) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = i ? 1046 : 784;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
        o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22);
      });
    } catch (e) {}
  }
  // Browsers only allow sound after a click, so the first click on the page unlocks it.
  document.addEventListener('click', function unlock() {
    try { LIVE.audio = LIVE.audio || new (window.AudioContext || window.webkitAudioContext)(); LIVE.audio.resume(); } catch (e) {}
    document.removeEventListener('click', unlock);
  });
  function setTitleCount() {
    var base = (VIEWS[S.view] || VIEWS.dashboard).title + ' · Admin · Coco Mogu';
    document.title = (LIVE.unseen ? '(' + LIVE.unseen + ') ' : '') + base;
  }
  function seen() { if (!document.hidden && LIVE.unseen) { LIVE.unseen = 0; setTitleCount(); } }
  document.addEventListener('visibilitychange', seen);
  window.addEventListener('focus', seen);
  function renderAlertToggle() {
    var b = $('#alert-toggle');
    if (!b) return;
    b.classList.toggle('on', LIVE.on);
    b.setAttribute('aria-pressed', String(LIVE.on));
    b.title = LIVE.on ? 'New-order alerts are on (sound + pop-up). Click to turn off.' : 'New-order alerts are off. Click to turn on.';
    $('span', b).textContent = LIVE.on ? 'Alerts on' : 'Alerts off';
  }
  function newOrdersArrived(rows) {
    var n = rows.length;
    LIVE.unseen += n;
    if (LIVE.on) {
      beep();
      var r = rows[rows.length - 1];
      toast(n === 1 ? 'New order from ' + (r.customer_name || 'a customer') + ' · ' + peso(Number(r.total) || 0) : n + ' new orders received');
      if (document.hidden && window.Notification && Notification.permission === 'granted') {
        try { new Notification('Coco Mogu: ' + (n === 1 ? 'new order' : n + ' new orders'), { body: n === 1 ? (r.customer_name || '') + ' · ' + peso(Number(r.total) || 0) + ' · ' + (r.fulfillment === 'delivery' ? 'Delivery' : 'Pickup') : 'Open the dashboard to review them.', icon: 'images/logo.png' }); } catch (e) {}
      }
    }
    setTitleCount();
    return load().then(function () {
      if (!$('#drawer').hidden || !$('#modal').hidden || hasInputFocus()) return;
      if (['dashboard', 'orders', 'customers', 'analytics', 'inventory'].indexOf(S.view) >= 0) renderView();
    });
  }
  function pollOrders() {
    if (LIVE.busy || $('#app').hidden || !CM.cloud.session()) return;
    LIVE.busy = true;
    // Look back 36 hours and compare with the orders already on screen, so an order
    // from a phone whose clock is a little off is still caught.
    CM.cloud.newOrdersSince(new Date(Date.now() - 36 * 3600e3).toISOString()).then(function (rows) {
      var known = {}; S.orders.forEach(function (o) { known[o.id] = true; });
      rows = (rows || []).filter(function (r) { return !known[r.id] && !LIVE.seenIds[r.id]; });
      rows.forEach(function (r) { LIVE.seenIds[r.id] = true; });
      if (rows.length) return newOrdersArrived(rows);
    }).catch(function () {}).then(function () { LIVE.busy = false; });
  }
  function startLive() {
    if (!CM.cloud.enabled() || LIVE.timer) return;
    LIVE.timer = setInterval(pollOrders, 20000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) pollOrders(); });
  }
  function stopLive() { clearInterval(LIVE.timer); LIVE.timer = null; }
  document.addEventListener('click', function (e) {
    if (!e.target.closest('#alert-toggle')) return;
    LIVE.on = !LIVE.on; writePref('cm.admin.alerts', LIVE.on);
    renderAlertToggle();
    if (LIVE.on) {
      beep();
      if (window.Notification && Notification.permission === 'default') Notification.requestPermission();
      toast('New-order alerts on. Keep this tab open to hear them.');
    } else toast('New-order alerts off');
  });

  // ---------------- Inventory ----------------
  S.inv = { stock: null, error: '' };
  function refreshStock() {
    if (!CM.cloud.enabled()) return Promise.resolve();
    return CM.loadStock().then(function (m) { S.inv.stock = m; S.inv.error = ''; setStockBadge(); }).catch(function (e) { S.inv.error = e.message || 'Could not load stock'; });
  }
  function stockState(p) {
    var s = (S.inv.stock || {})[p.id];
    if (!s || !s.tracked) return { id: 'untracked', label: 'Not tracked' };
    if (s.qty <= 0) return { id: 'out', label: 'Out of stock' };
    if (s.qty <= s.low_at) return { id: 'low', label: 'Low' };
    return { id: 'ok', label: 'In stock' };
  }
  function setStockBadge() {
    var n = S.products.filter(function (p) { var st = stockState(p).id; return st === 'low' || st === 'out'; }).length;
    var b = $('#stock-badge'); if (!b) return;
    b.hidden = !n; b.textContent = n;
  }
  function renderInventory() {
    var v = $('#view');
    if (!CM.cloud.enabled()) { v.innerHTML = needsDb('Inventory'); return; }
    if (!S.inv.stock) { v.innerHTML = '<div class="panel"><p class="empty">Loading stock…</p></div>'; refreshStock().then(function () { if (S.view === 'inventory') renderInventory(); }); return; }
    var st = S.inv.stock;
    var rows = S.products.map(function (p) { return { p: p, s: st[p.id] || { qty: 0, low_at: 5, tracked: false }, state: stockState(p) }; });
    var c = { tracked: 0, low: 0, out: 0 };
    rows.forEach(function (r) { if (r.s.tracked) c.tracked++; if (r.state.id === 'low') c.low++; if (r.state.id === 'out') c.out++; });
    v.innerHTML =
      '<div class="kpis">' + kpi('Tracked products', c.tracked + ' of ' + rows.length, 'Untracked items never sell out') +
      kpi('Running low', c.low, 'At or below their low mark', '', null, '#E0A93B') +
      kpi('Out of stock', c.out, 'Shown as Sold out on the website', '', null, '#A3341A') + '</div>' +
      (S.inv.error ? '<p class="form-error">' + esc(S.inv.error) + '</p>' : '') +
      '<div class="panel"><div class="panel-head"><div><h2>Stock count</h2><p>Each order takes stock away automatically, and a cancelled order puts it back. Count servings: cups, packs or trays (any size).</p></div>' +
      '<button type="button" class="btn btn-outline btn-small" data-inv-refresh>Refresh</button></div>' +
      '<div class="table-wrap"><table class="inv-table"><thead><tr><th>Product</th><th>Track stock</th><th>In stock</th><th>Low at</th><th>Status</th><th></th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr data-inv="' + esc(r.p.id) + '"><td><div class="inv-prod"><img src="' + esc(r.p.image) + '" alt=""><span><b>' + esc(r.p.name) + '</b><span class="sub">' + esc(r.p.category) + '</span></span></div></td>' +
          '<td data-label="Track stock"><label class="tgl"><input type="checkbox" data-f="tracked"' + (r.s.tracked ? ' checked' : '') + '><span aria-hidden="true"></span><span class="sr-only">Track stock for ' + esc(r.p.name) + '</span></label></td>' +
          '<td data-label="In stock"><div class="stepper"><button type="button" data-step="-1" aria-label="One less">−</button><input type="number" min="0" max="100000" inputmode="numeric" data-f="qty" value="' + r.s.qty + '" aria-label="Stock for ' + esc(r.p.name) + '"><button type="button" data-step="1" aria-label="One more">+</button></div></td>' +
          '<td data-label="Low at"><input class="input inv-low" type="number" min="0" max="100000" inputmode="numeric" data-f="low_at" value="' + r.s.low_at + '" aria-label="Low stock mark for ' + esc(r.p.name) + '"></td>' +
          '<td data-label="Status"><span class="stock-pill s-' + r.state.id + '">' + r.state.label + '</span></td>' +
          '<td class="inv-save"><button type="button" class="btn btn-small" data-inv-save disabled>Save</button></td></tr>';
      }).join('') + '</tbody></table></div></div>';
    function rowOf(el) { return el.closest('tr[data-inv]'); }
    function dirty(tr) { $('[data-inv-save]', tr).disabled = false; tr.classList.add('dirty'); }
    v.oninput = function (e) { var tr = rowOf(e.target); if (tr) dirty(tr); };
    v.onchange = function (e) { var tr = rowOf(e.target); if (tr) dirty(tr); };
    v.onclick = function (e) {
      if (e.target.closest('[data-inv-refresh]')) { S.inv.stock = null; renderInventory(); return; }
      var step = e.target.closest('[data-step]');
      if (step) {
        var tr = rowOf(step), inp = $('[data-f=qty]', tr);
        inp.value = Math.max(0, (Number(inp.value) || 0) + Number(step.dataset.step));
        if (!$('[data-f=tracked]', tr).checked) $('[data-f=tracked]', tr).checked = true;
        dirty(tr); return;
      }
      var save = e.target.closest('[data-inv-save]');
      if (!save) return;
      var row = rowOf(save), id = row.dataset.inv;
      var p = S.products.filter(function (x) { return x.id === id; })[0];
      var qty = Math.round(Number($('[data-f=qty]', row).value)), low = Math.round(Number($('[data-f=low_at]', row).value));
      if (!(qty >= 0) || !(low >= 0) || qty > 100000 || low > 100000) { toast('Enter whole numbers from 0 up'); return; }
      var before = st[id] || { qty: 0, low_at: 5, tracked: false };
      var next = { product_id: id, qty: qty, low_at: low, tracked: $('[data-f=tracked]', row).checked, updated_at: new Date().toISOString() };
      save.disabled = true; save.textContent = 'Saving…';
      CM.cloud.saveStock(next).then(function () {
        st[id] = { qty: qty, low_at: low, tracked: next.tracked };
        var parts = [];
        if (before.tracked !== next.tracked) parts.push(next.tracked ? 'tracking on' : 'tracking off');
        if (before.qty !== qty) parts.push('stock ' + before.qty + ' → ' + qty);
        if (before.low_at !== low) parts.push('low at ' + before.low_at + ' → ' + low);
        CM.logActivity('Stock updated', p ? p.name : id, parts.join(', ') || 'no change');
        setStockBadge();
        renderInventory();
        toast('Saved: ' + (p ? p.name : id));
      }).catch(function (err) { save.disabled = false; save.textContent = 'Save'; toast('Could not save: ' + (err.message || 'try again')); });
    };
  }

  // ---------------- Analytics ----------------
  S.an = { range: '30' };
  function periodOf(key) {
    var to = addDays(dayStart(new Date()), 1), from;
    if (key === 'all') {
      var first = S.orders.reduce(function (m, o) { return !m || o.createdAt < m ? o.createdAt : m; }, null);
      from = first ? dayStart(first) : addDays(to, -30);
    } else from = addDays(to, -Number(key));
    var len = Math.max(1, Math.round((to - from) / 864e5));
    return { from: from, to: to, days: len, prevFrom: addDays(from, -len), prevTo: from };
  }
  function renderAnalytics() {
    var R = periodOf(S.an.range);
    var live = S.orders.filter(function (o) { return o.status !== 'cancelled'; });
    var cur = live.filter(function (o) { return inRange(o.createdAt, R.from, R.to); });
    var prev = live.filter(function (o) { return inRange(o.createdAt, R.prevFrom, R.prevTo); });
    var cancelled = S.orders.filter(function (o) { return o.status === 'cancelled' && inRange(o.createdAt, R.from, R.to); }).length;
    var rev = function (l) { return sum(l, function (o) { return o.total; }); };
    var items = function (l) { return sum(l, function (o) { return o.itemCount; }); };
    var custs = function (l) { var m = {}; l.forEach(function (o) { m[phoneKey(o.customer.phone)] = (m[phoneKey(o.customer.phone)] || 0) + 1; }); return m; };
    var cm = custs(cur), cKeys = Object.keys(cm), repeat = cKeys.filter(function (k) { return cm[k] > 1; }).length;
    var expIn = function (from, to) { return sum(S.expenses.filter(function (x) { var d = new Date(x.date + 'T12:00:00'); return d >= from && d < to; }), function (x) { return x.amount; }); };
    var expCur = expIn(R.from, R.to);
    var avg = function (l) { return l.length ? Math.round(rev(l) / l.length) : 0; };

    // time buckets: daily up to 31 days, weekly beyond
    var weekly = R.days > 31, buckets = [];
    for (var d = new Date(R.from); d < R.to; d = addDays(d, weekly ? 7 : 1)) buckets.push(new Date(d));
    var bEnd = function (i) { return i + 1 < buckets.length ? buckets[i + 1] : R.to; };
    var salesSeries = buckets.map(function (b, i) { return rev(cur.filter(function (o) { return inRange(o.createdAt, b, bEnd(i)); })); });
    var expSeries = buckets.map(function (b, i) { return expIn(b, bEnd(i)); });

    // peak hours (Philippine time) and weekdays
    var phHour = function (iso) { return Number(new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hour12: false })) % 24; };
    var phDay = function (iso) { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Manila', weekday: 'short' })); };
    var hours = {}; cur.forEach(function (o) { var h = phHour(o.createdAt); hours[h] = (hours[h] || 0) + 1; });
    var hList = Object.keys(hours).map(Number);
    var hFrom = Math.min.apply(null, hList.concat([CM.config.hours.open])), hTo = Math.max.apply(null, hList.concat([CM.config.hours.close - 1]));
    var hourLabels = [], hourVals = [];
    for (var h = hFrom; h <= hTo; h++) { hourLabels.push(hourLabel(h)); hourVals.push(hours[h] || 0); }
    var wk = [0, 0, 0, 0, 0, 0, 0]; cur.forEach(function (o) { wk[phDay(o.createdAt)]++; });
    var wkOrder = [1, 2, 3, 4, 5, 6, 0], wkNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var peakH = hourVals.indexOf(Math.max.apply(null, hourVals)), peakD = wk.indexOf(Math.max.apply(null, wk));

    var prod = productStats(cur), totalRev = rev(cur) || 1;
    var pay = { gcash: 0, cod: 0 }, ful = { pickup: 0, delivery: 0 };
    cur.forEach(function (o) { pay[o.payment.method] = (pay[o.payment.method] || 0) + 1; ful[o.fulfillment.type] = (ful[o.fulfillment.type] || 0) + 1; });

    var ranges = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All time']];
    var html = '<div class="panel toolbar-panel"><div class="seg" role="group" aria-label="Time range">' + ranges.map(function (r) {
      return '<button type="button" class="' + (S.an.range === r[0] ? 'on' : '') + '" data-an="' + r[0] + '">' + r[1] + '</button>';
    }).join('') + '</div><span class="sub-note">' + shortDay(R.from) + ' – ' + shortDay(addDays(R.to, -1)) + (S.an.range === 'all' ? '' : ' · compared with the ' + R.days + ' days before') + '</span></div>';
    html += '<div class="kpis kpis-6">' +
      kpi('Revenue', peso(rev(cur)), delta(rev(cur), rev(prev)), 'feature') +
      kpi('Orders', cur.length, delta(cur.length, prev.length)) +
      kpi('Average order', peso(avg(cur)), delta(avg(cur), avg(prev)), 'money') +
      kpi('Items sold', items(cur), delta(items(cur), items(prev))) +
      kpi('Customers', cKeys.length, repeat + ' ordered more than once') +
      kpi('Profit estimate', peso(rev(cur) - expCur), 'Revenue minus ' + peso(expCur) + ' expenses', 'money') +
      '</div>';
    if (!cur.length) html += '<div class="panel"><p class="empty">No orders in this period yet. Try a longer range.</p></div>';
    html += '<div class="panel"><div class="panel-head"><div><h2>Sales vs expenses</h2><p>' + (weekly ? 'Per week' : 'Per day') + ', cancelled orders left out</p></div>' +
      legend([{ name: 'Sales', color: '#2F6B3A' }, { name: 'Expenses', color: '#E0A93B' }]) + '</div><div class="chart" id="an-sales"></div></div>';
    html += '<div class="cols cols-even"><div class="panel"><div class="panel-head"><div><h2>Busiest hours</h2><p>' + (cur.length ? 'Most orders come in around <b>' + hourLabels[peakH] + '</b>' : 'Orders per hour') + '</p></div></div><div class="chart chart-sm" id="an-hours"></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Busiest days</h2><p>' + (cur.length ? '<b>' + ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][peakD] + '</b> are your busiest' : 'Orders per weekday') + '</p></div></div><div class="chart chart-sm" id="an-days"></div></div></div>';
    html += '<div class="cols"><div class="panel"><div class="panel-head"><div><h2>Best sellers</h2><p>By items sold in this period</p></div></div>' +
      (prod.length ? '<div class="table-wrap"><table><thead><tr><th>#</th><th>Product</th><th class="num">Sold</th><th class="num">Sales</th><th class="num">Share</th></tr></thead><tbody>' +
        prod.map(function (p, i) { return '<tr><td>' + (i + 1) + '</td><td><b>' + esc(p.name) + '</b></td><td class="num">' + p.qty + '</td><td class="num">' + peso(p.sales) + '</td><td class="num">' + pct(p.sales, totalRev) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '<p class="empty">Nothing sold yet.</p>') + '</div>' +
      '<div class="panel"><div class="panel-head"><div><h2>How customers order</h2><p>Share of orders</p></div></div>' +
      hbars([{ label: 'Pickup', value: ful.pickup, extra: pct(ful.pickup, cur.length) }, { label: 'Delivery', value: ful.delivery, extra: pct(ful.delivery, cur.length), color: '#3F7FBF' }]) +
      '<div style="height:14px"></div>' +
      hbars([{ label: 'GCash', value: pay.gcash, extra: pct(pay.gcash, cur.length), color: '#3F7FBF' }, { label: 'Cash', value: pay.cod, extra: pct(pay.cod, cur.length), color: '#E0A93B' }]) +
      '<p class="sub-note" style="margin-top:14px">' + cancelled + ' cancelled ' + (cancelled === 1 ? 'order' : 'orders') + ' in this period (' + pct(cancelled, cur.length + cancelled) + ').</p></div></div>';
    var v = $('#view');
    v.innerHTML = html;
    var lbls = buckets.map(function (b) { return shortDay(b); });
    barChart($('#an-sales'), lbls, [{ name: 'Sales', color: '#2F6B3A', values: salesSeries }, { name: 'Expenses', color: '#E0A93B', values: expSeries }], { money: true, label: 'Sales and expenses' });
    barChart($('#an-hours'), hourLabels, [{ name: 'Orders', color: '#2F6B3A', values: hourVals }], { label: 'Orders by hour' });
    barChart($('#an-days'), wkOrder.map(function (i) { return wkNames[i]; }), [{ name: 'Orders', color: '#3F7FBF', values: wkOrder.map(function (i) { return wk[i]; }) }], { label: 'Orders by weekday' });
    v.onclick = function (e) { var b = e.target.closest('[data-an]'); if (b) { S.an.range = b.dataset.an; renderAnalytics(); } };
  }

  // ---------------- Customers ----------------
  S.cu = { q: '', sort: 'spent' };
  function customerList() {
    var map = {};
    S.orders.slice().sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; }).forEach(function (o) {
      var k = phoneKey(o.customer.phone) || o.customer.name.toLowerCase();
      var c = map[k] || (map[k] = { key: k, name: '', phone: '', orders: [], spent: 0, count: 0, cancelled: 0, first: o.createdAt, last: o.createdAt, items: {}, address: '' });
      c.name = o.customer.name; c.phone = o.customer.phone; c.last = o.createdAt; c.orders.push(o);
      if (o.fulfillment.type === 'delivery' && o.fulfillment.address) c.address = o.fulfillment.address;
      if (o.status === 'cancelled') { c.cancelled++; return; }
      c.count++; c.spent += o.total;
      o.items.forEach(function (i) { c.items[i.name] = (c.items[i.name] || 0) + i.qty; });
    });
    return Object.keys(map).map(function (k) {
      var c = map[k], fav = Object.keys(c.items).sort(function (a, b) { return c.items[b] - c.items[a]; })[0];
      c.fav = fav ? fav + ' (' + c.items[fav] + ')' : '–';
      return c;
    });
  }
  function renderCustomers() {
    var all = customerList();
    var q = S.cu.q.trim().toLowerCase();
    var list = all.filter(function (c) { return !q || (c.name + ' ' + c.phone + ' ' + c.address).toLowerCase().indexOf(q) >= 0; });
    var sorters = { spent: function (a, b) { return b.spent - a.spent; }, orders: function (a, b) { return b.count - a.count; }, recent: function (a, b) { return a.last < b.last ? 1 : -1; }, name: function (a, b) { return a.name.localeCompare(b.name); } };
    list.sort(sorters[S.cu.sort] || sorters.spent);
    var repeat = all.filter(function (c) { return c.count > 1; }).length;
    var r30 = presetRange('30'), newC = all.filter(function (c) { return inRange(c.first, r30.from, r30.to); }).length;
    var v = $('#view');
    v.innerHTML = '<div class="kpis">' + kpi('Customers', all.length, 'Grouped by phone number') +
      kpi('Repeat customers', repeat, pct(repeat, all.length) + ' ordered more than once', '', null, '#2F6B3A') +
      kpi('New this month', newC, 'First order in the last 30 days', '', null, '#3F7FBF') +
      kpi('Average spend', peso(all.length ? Math.round(sum(all, function (c) { return c.spent; }) / all.length) : 0), 'Per customer, all time', 'money') + '</div>' +
      '<div class="panel"><div class="toolbar"><input class="grow" type="search" id="cu-q" placeholder="Search name, number or address" value="' + esc(S.cu.q) + '" aria-label="Search customers">' +
      '<select id="cu-sort" aria-label="Sort customers"><option value="spent">Most spent</option><option value="orders">Most orders</option><option value="recent">Most recent</option><option value="name">Name A–Z</option></select>' +
      '<button type="button" class="btn btn-outline btn-small" data-cu-csv>Download CSV</button></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>' + list.length + (list.length === 1 ? ' customer' : ' customers') + '</h2><p>Click a customer to see all their orders.</p></div></div>' +
      (list.length ? '<div class="table-wrap"><table><thead><tr><th>Customer</th><th class="num">Orders</th><th class="num">Total spent</th><th>Favourite</th><th>Last order</th></tr></thead><tbody>' +
        list.slice(0, 200).map(function (c) {
          return '<tr class="clickable" tabindex="0" data-cust="' + esc(c.key) + '"><td><b>' + esc(c.name) + '</b>' + (c.count > 1 ? ' <span class="tag-repeat">Regular</span>' : '') + '<span class="sub">' + esc(c.phone) + '</span></td>' +
            '<td class="num">' + c.count + (c.cancelled ? '<span class="sub">' + c.cancelled + ' cancelled</span>' : '') + '</td><td class="num"><b>' + peso(c.spent) + '</b></td>' +
            '<td>' + esc(c.fav) + '</td><td class="nowrap">' + fmt.dateTime(c.last) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="empty">' + (all.length ? 'No customer matches your search.' : 'No customers yet. They appear here after their first order.') + '</p>') + '</div>';
    $('#cu-sort').value = S.cu.sort;
    $('#cu-q').oninput = debounce(function () { S.cu.q = $('#cu-q').value; renderCustomers(); var i = $('#cu-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
    $('#cu-sort').onchange = function () { S.cu.sort = this.value; renderCustomers(); };
    function openCust(key) {
      var c = all.filter(function (x) { return x.key === key; })[0];
      if (!c) return;
      var tel = c.phone.replace(/\s/g, '');
      modal(c.name, '<p><a href="tel:' + esc(tel) + '">' + esc(c.phone) + '</a> · <a href="sms:' + esc(tel) + '">Text</a></p>' +
        (c.address ? '<p class="sub-note">Last delivery address: ' + esc(c.address) + '</p>' : '') +
        '<div class="kpis kpis-tight">' + kpi('Orders', c.count) + kpi('Total spent', peso(c.spent), null, 'money') + kpi('Customer since', shortDay(c.first)) + '</div>' +
        '<p class="sub-note"><b>Favourite:</b> ' + esc(c.fav) + '</p>' +
        '<div class="cust-orders">' + c.orders.slice().reverse().map(function (o) {
          return '<button type="button" class="cust-order" data-cust-order="' + esc(o.id) + '"><span><b>' + esc(o.id) + '</b><span class="sub">' + fmt.dateTime(o.createdAt) + ' · ' + esc(itemsSummary(o)) + '</span></span><span class="cust-order-r">' + peso(o.total) + pill(o) + '</span></button>';
        }).join('') + '</div>', function (body) {
        body.onclick = function (e) {
          var b = e.target.closest('[data-cust-order]');
          if (!b) return;
          closeOverlay($('#modal'));
          setTimeout(function () { openOrder(b.dataset.custOrder); }, 200);
        };
      });
    }
    v.onclick = function (e) {
      if (e.target.closest('[data-cu-csv]')) {
        downloadCsv({ columns: ['Name', 'Phone', 'Orders', 'Cancelled', 'Total spent', 'Favourite', 'First order', 'Last order', 'Last address'],
          rows: list.map(function (c) { return [c.name, c.phone, c.count, c.cancelled, c.spent, c.fav, ymd(c.first), ymd(c.last), c.address]; }) }, 'customers-' + ymd(new Date()) + '.csv');
        return;
      }
      var r = e.target.closest('[data-cust]'); if (r) openCust(r.dataset.cust);
    };
    v.onkeydown = function (e) { var r = e.target.closest && e.target.closest('[data-cust]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openCust(r.dataset.cust); } };
  }

  // ---------------- Settings ----------------
  S.set = { row: null, error: '' };
  function renderSettings() {
    var v = $('#view');
    if (!CM.cloud.enabled()) { v.innerHTML = needsDb('Settings'); return; }
    if (!S.set.row) {
      v.innerHTML = '<div class="panel"><p class="empty">Loading settings…</p></div>';
      CM.cloud.getSettings().then(function (r) { S.set.row = r || {}; if (r) CM.applySettings(r); if (S.view === 'settings') renderSettings(); })
        .catch(function (e) { S.set.row = {}; S.set.error = 'Could not load settings (' + (e.message || 'error') + '). Did you run the latest database setup SQL?'; if (S.view === 'settings') renderSettings(); });
      return;
    }
    var r = S.set.row, c = CM.config;
    var val = function (k, d) { return r[k] != null ? r[k] : d; };
    var hourOpts = function (sel, from, to) { var h = ''; for (var i = from; i <= to; i++) h += '<option value="' + i + '"' + (i === Number(sel) ? ' selected' : '') + '>' + (i === 24 ? '12 AM (midnight)' : hourLabel(i)) + '</option>'; return h; };
    var paused = !!r.orders_paused;
    v.innerHTML = (S.set.error ? '<p class="form-error">' + esc(S.set.error) + '</p>' : '') +
      '<form id="set-form" novalidate>' +
      '<div class="panel pause-panel' + (paused ? ' is-paused' : '') + '"><div class="panel-head"><div><h2>' + (paused ? 'Online orders are paused' : 'Taking online orders') + '</h2>' +
      '<p>' + (paused ? 'Customers can see the menu but can’t check out. Turn this off when you’re ready again.' : 'Pause when you run out, take a day off, or are too busy. The menu stays visible.') + '</p></div>' +
      '<label class="tgl switch-lg"><input type="checkbox" id="s-paused"' + (paused ? ' checked' : '') + '><span aria-hidden="true"></span><span class="sr-only">Pause online orders</span></label></div>' +
      '<div class="field"><label for="s-pmsg">Message for customers while paused <span class="opt">(optional)</span></label><input id="s-pmsg" maxlength="200" value="' + esc(val('paused_message', '')) + '" placeholder="e.g. Back tomorrow at 10 AM!"></div></div>' +
      '<div class="cols cols-even"><div class="panel"><div class="panel-head"><div><h2>Store hours</h2><p>Philippine time. Orders placed outside these hours are marked for when you open.</p></div></div>' +
      '<div class="field-grid"><div class="field"><label for="s-open">Opens</label><select id="s-open">' + hourOpts(val('open_hour', c.hours.open), 0, 23) + '</select></div>' +
      '<div class="field"><label for="s-close">Closes</label><select id="s-close">' + hourOpts(val('close_hour', c.hours.close), 1, 24) + '</select></div></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Contact</h2><p>Shown on the website and in order emails.</p></div></div>' +
      '<div class="field"><label for="s-phone">Call or text number</label><input id="s-phone" inputmode="tel" maxlength="30" value="' + esc(val('phone', c.phone)) + '"></div></div></div>' +
      '<div class="cols cols-even"><div class="panel"><div class="panel-head"><div><h2>GCash</h2><p>Where customers send payment.</p></div></div>' +
      '<div class="field"><label for="s-gcash">GCash number</label><input id="s-gcash" inputmode="tel" maxlength="30" value="' + esc(val('gcash_number', c.gcashNumber)) + '"></div>' +
      '<div class="field"><label for="s-gname">Account name <span class="opt">(optional, helps customers check they’re sending to you)</span></label><input id="s-gname" maxlength="80" value="' + esc(val('gcash_name', '')) + '" placeholder="e.g. N. Aguisanda"></div></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Delivery</h2><p>Area and fee shown at checkout.</p></div></div>' +
      '<div class="field"><label for="s-area">Delivery area</label><input id="s-area" maxlength="120" value="' + esc(val('delivery_area', c.delivery.area)) + '"></div>' +
      '<div class="field"><label for="s-fee">Delivery fee (₱) <span class="opt">0 = free</span></label><input id="s-fee" type="number" min="0" max="9999" step="1" inputmode="numeric" value="' + Number(val('delivery_fee', c.delivery.fee)) + '"></div></div></div>' +
      '<div class="save-bar"><p class="form-error" id="s-err" hidden></p><span class="sub-note">' + (r.updated_at ? 'Last saved ' + fmt.dateTime(r.updated_at) : '') + '</span><button type="submit" class="btn">Save settings</button></div></form>';
    $('#s-paused').onchange = function () {
      $('.pause-panel').classList.toggle('is-paused', this.checked);
      $('.pause-panel h2').textContent = this.checked ? 'Pause online orders (save to apply)' : 'Taking online orders';
    };
    $('#set-form').onsubmit = function (e) {
      e.preventDefault();
      var err = $('#s-err'), btn = $('#set-form button[type=submit]');
      var next = {
        open_hour: Number($('#s-open').value), close_hour: Number($('#s-close').value),
        phone: $('#s-phone').value.trim(), gcash_number: $('#s-gcash').value.trim(), gcash_name: $('#s-gname').value.trim() || null,
        delivery_area: $('#s-area').value.trim(), delivery_fee: Number($('#s-fee').value) || 0,
        orders_paused: $('#s-paused').checked, paused_message: $('#s-pmsg').value.trim() || null
      };
      var problem = next.close_hour <= next.open_hour ? 'Closing time must be after opening time.'
        : next.phone.replace(/\D/g, '').length < 7 ? 'Enter a valid contact number.'
        : next.gcash_number.replace(/\D/g, '').length < 7 ? 'Enter a valid GCash number.'
        : !next.delivery_area ? 'Enter your delivery area.'
        : !(next.delivery_fee >= 0 && next.delivery_fee < 10000) ? 'Delivery fee must be between ₱0 and ₱9,999.' : '';
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      err.hidden = true;
      var labels = { open_hour: 'opens', close_hour: 'closes', phone: 'phone', gcash_number: 'GCash number', gcash_name: 'GCash name', delivery_area: 'delivery area', delivery_fee: 'delivery fee', orders_paused: 'orders paused', paused_message: 'pause message' };
      var changes = Object.keys(next).filter(function (k) { return String(next[k] == null ? '' : next[k]) !== String(r[k] == null ? '' : (k === 'delivery_fee' ? Number(r[k]) : r[k])); });
      if (!changes.length) { toast('Nothing changed'); return; }
      next.updated_at = new Date().toISOString();
      btn.disabled = true; btn.textContent = 'Saving…';
      CM.cloud.saveSettings(next).then(function (rows) {
        S.set.row = (rows && rows[0]) || Object.assign({}, r, next);
        CM.applySettings(S.set.row);
        var pauseChange = changes.indexOf('orders_paused') >= 0;
        CM.logActivity(pauseChange ? (next.orders_paused ? 'Online orders paused' : 'Online orders resumed') : 'Settings changed', null,
          changes.map(function (k) { var x = next[k]; return labels[k] + ': ' + (k.indexOf('hour') > 0 ? hourLabel(x) : k === 'delivery_fee' ? peso(x) : k === 'orders_paused' ? (x ? 'yes' : 'no') : (x || '–')); }).join(', '));
        S.set.error = '';
        renderSettings(); renderPauseChip();
        toast('Settings saved. The website updates right away.');
      }).catch(function (e2) { btn.disabled = false; btn.textContent = 'Save settings'; err.textContent = 'Could not save: ' + (e2.message || 'try again'); err.hidden = false; });
    };
  }
  function renderPauseChip() {
    var chip = $('#pause-chip');
    if (chip) chip.hidden = !CM.settings.paused;
  }

  // ---------------- Activity log ----------------
  S.act = { list: null, filter: 'all', error: '' };
  var ACT_GROUPS = {
    orders: /^Order/, payments: /payment|GCash/i, menu: /Stock|Menu|Product/i, money: /Expense/i, settings: /Settings|paused|resumed/i, team: /^Team member/
  };
  function renderActivity() {
    var v = $('#view');
    if (!CM.cloud.enabled()) { v.innerHTML = needsDb('Activity log'); return; }
    if (!S.act.list) {
      v.innerHTML = '<div class="panel"><p class="empty">Loading activity…</p></div>';
      CM.cloud.listActivity(400).then(function (l) { S.act.list = l || []; S.act.error = ''; })
        .catch(function (e) { S.act.list = []; S.act.error = 'Could not load the activity log (' + (e.message || 'error') + '). Did you run the latest database setup SQL?'; })
        .then(function () { if (S.view === 'activity') renderActivity(); });
      return;
    }
    var tabs = [['all', 'All'], ['orders', 'Orders'], ['payments', 'Payments'], ['menu', 'Menu & stock'], ['money', 'Expenses'], ['settings', 'Settings']].concat(S.access && S.access.role === 'owner' ? [['team', 'Team']] : []);
    var list = S.act.list.filter(function (a) { return S.act.filter === 'all' || ACT_GROUPS[S.act.filter].test(a.action); });
    var byDay = {}, days = [];
    list.forEach(function (a) { var k = ymd(a.created_at); if (!byDay[k]) { byDay[k] = []; days.push(k); } byDay[k].push(a); });
    var me = ((CM.cloud.session() || {}).email || '').toLowerCase();
    if (!S.team.list && S.access && S.access.role === 'owner') { loadTeam().then(function () { if (S.view === 'activity') renderActivity(); }); }
    var who = function (a) {
      if (a.actor === 'customer') return 'Customer';
      if (a.actor.toLowerCase() === me) return 'You';
      if (a.actor.toLowerCase() === CM.config.ownerEmail) return 'Owner';
      return teamName(a.actor) || a.actor.split('@')[0];
    };
    v.innerHTML = (S.act.error ? '<p class="form-error">' + esc(S.act.error) + '</p>' : '') +
      '<div class="panel toolbar-panel"><div class="seg" role="group" aria-label="Filter activity">' + tabs.map(function (t) {
        return '<button type="button" class="' + (S.act.filter === t[0] ? 'on' : '') + '" data-act="' + t[0] + '">' + t[1] + '</button>';
      }).join('') + '</div><button type="button" class="btn btn-outline btn-small" data-act-refresh>Refresh</button></div>' +
      (days.length ? days.map(function (d) {
        return '<div class="panel act-day"><h3>' + esc(new Date(d + 'T12:00:00').toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })) + '</h3><ol class="act-list">' +
          byDay[d].map(function (a) {
            var isOrder = a.target && /^CM-/.test(a.target);
            return '<li><time>' + esc(new Date(a.created_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })) + '</time>' +
              '<span class="act-who ' + (a.actor === 'customer' ? 'cust' : '') + '">' + esc(who(a)) + '</span>' +
              '<span class="act-what"><b>' + esc(a.action) + '</b>' + (a.target ? ' · ' + (isOrder ? '<button type="button" class="link-btn" data-open-order="' + esc(a.target) + '">' + esc(a.target) + '</button>' : esc(a.target)) : '') +
              (a.details ? '<span class="sub">' + esc(a.details) + '</span>' : '') + '</span></li>';
          }).join('') + '</ol></div>';
      }).join('') : '<div class="panel"><p class="empty">' + (S.act.list.length ? 'Nothing in this group yet.' : 'No activity yet. New orders and your changes will be recorded here.') + '</p></div>');
    v.onclick = function (e) {
      var t = e.target.closest('[data-act]'); if (t) { S.act.filter = t.dataset.act; renderActivity(); return; }
      if (e.target.closest('[data-act-refresh]')) { S.act.list = null; renderActivity(); return; }
      var oo = e.target.closest('[data-open-order]'); if (oo) openOrder(oo.dataset.openOrder);
    };
  }

  // ---------------- Printable order slip ----------------
  function printSlip(o) {
    var c = CM.config;
    var slip = $('#print-slip') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'print-slip' }));
    slip.innerHTML =
      '<div class="slip"><div class="slip-head"><b>Coco Mogu &amp; Fried Noodles</b><span>38 Sapphire - Franville V St., Brgy. 172, Caloocan</span><span>' + esc(c.phone) + '</span></div>' +
      '<div class="slip-id"><b>' + esc(o.id) + '</b><span>' + fmt.dateTime(o.createdAt) + '</span></div>' +
      '<div class="slip-big">' + (o.fulfillment.type === 'delivery' ? 'DELIVERY' : 'PICKUP') + '</div>' +
      '<div class="slip-sec"><b>' + esc(o.customer.name) + '</b><span>' + esc(o.customer.phone) + '</span>' +
      (o.fulfillment.type === 'delivery' ? '<span>' + esc(o.fulfillment.address) + '</span>' : '') +
      (o.schedule === 'next-open' ? '<span>When: ' + esc(o.scheduledFor) + '</span>' : '') + '</div>' +
      '<table class="slip-items">' + o.items.map(function (i) {
        return '<tr><td>' + i.qty + '×</td><td>' + esc(i.name) + (i.optionsText ? '<small>' + esc(i.optionsText) + '</small>' : '') + '</td><td>' + peso(i.lineTotal) + '</td></tr>';
      }).join('') + '</table>' +
      '<div class="slip-sum"><span>Subtotal</span><span>' + peso(o.subtotal != null ? o.subtotal : o.total) + '</span>' +
      (o.fulfillment.type === 'delivery' ? '<span>Delivery</span><span>' + (o.deliveryFee ? peso(o.deliveryFee) : 'Free') + '</span>' : '') +
      '<b>TOTAL</b><b>' + peso(o.total) + '</b></div>' +
      '<div class="slip-sec"><span>Payment: ' + esc(CM.paymentLabel(o.payment.method)) + ' · ' + (o.payment.status === 'paid' ? 'PAID' : 'NOT YET PAID') + '</span>' +
      (o.payment.reference ? '<span>GCash ref.: ' + esc(o.payment.reference) + '</span>' : '') + '</div>' +
      (o.notes ? '<div class="slip-sec"><b>Instructions</b><span>' + esc(o.notes) + '</span></div>' : '') +
      '<div class="slip-foot">Salamat! Enjoy your order.</div></div>';
    document.body.classList.add('printing-slip');
    var done = function () { document.body.classList.remove('printing-slip'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(function () { window.print(); }, 50);
  }

  // ---------------- Team & access ----------------
  var SECTIONS = [
    ['dashboard', 'Dashboard', 'Sales summary and recent orders'],
    ['orders', 'Orders', 'See orders and change their status'],
    ['payments', 'GCash payments', 'Check references and mark payments verified'],
    ['customers', 'Customers', 'Customer list with phone numbers'],
    ['feedback', 'Feedback', 'Read ratings and ideas'],
    ['products', 'Products', 'Edit the menu (publishing still needs your GitHub token)'],
    ['inventory', 'Inventory', 'Update stock counts'],
    ['accounting', 'Accounting', 'Sales, expenses and profit; add expenses'],
    ['analytics', 'Analytics', 'Trends, busy hours and best sellers'],
    ['reports', 'Reports', 'Reports and CSV exports'],
    ['activity', 'Activity log', 'See who did what'],
    ['settings', 'Settings', 'Store hours, GCash, delivery, pause orders']
  ];
  var PRESETS = {
    cashier: { label: 'Cashier', sections: ['dashboard', 'orders', 'payments', 'customers'] },
    kitchen: { label: 'Kitchen / preparer', sections: ['orders', 'inventory'] },
    manager: { label: 'Manager', sections: ['dashboard', 'orders', 'payments', 'customers', 'feedback', 'products', 'inventory', 'accounting', 'analytics', 'reports'] }
  };
  var ORDER_READERS = ['dashboard', 'orders', 'payments', 'customers', 'accounting', 'analytics', 'reports'];
  function can(v) {
    var a = S.access;
    if (!a) return false;
    if (a.role === 'owner') return true;
    if (v === 'team') return false;
    return (a.sections || []).indexOf(v) >= 0;
  }
  function canAny(list) { return list.some(can); }
  function canEditOrders() { return canAny(['orders', 'payments']); }
  function presetOf(sections) {
    var key = sections.slice().sort().join(',');
    return Object.keys(PRESETS).filter(function (k) { return PRESETS[k].sections.slice().sort().join(',') === key; })[0] || 'custom';
  }
  function applyAccess() {
    $$('[data-nav]').forEach(function (a) { a.hidden = !can(a.dataset.nav); });
    var a = S.access || {};
    $('#admin-chip').textContent = a.role === 'owner' ? (a.name && a.name !== 'Owner' ? a.name : 'Owner') : a.name;
    $('#admin-chip').title = a.role === 'owner' ? (a.email || '') + ' · Owner, full access' : (a.email || '') + ' · Staff: ' + (a.sections || []).map(function (s) { return (VIEWS[s] || {}).title || s; }).join(', ');
    $('#alert-toggle').hidden = !canAny(ORDER_READERS);
  }
  function noAccessView() {
    $('#view-title').textContent = 'No sections yet';
    $('#view-sub').textContent = '';
    $('#view').innerHTML = '<div class="panel"><div class="panel-head"><div><h2>You don’t have access to any section yet</h2><p>Ask the owner to give you access under Team.</p></div></div></div>';
  }

  S.team = { list: null, error: '', mode: 'grid', dirty: false };
  function teamName(email) {
    var m = (S.team.list || []).filter(function (x) { return x.email === String(email).toLowerCase(); })[0];
    return m ? m.name : null;
  }
  function loadTeam() {
    if (!(S.access && S.access.role === 'owner') || !CM.cloud.enabled()) return Promise.resolve();
    return CM.cloud.listStaff().then(function (l) { S.team.list = l || []; S.team.error = ''; })
      .catch(function (e) { S.team.list = []; S.team.error = 'Could not load your team (' + (e.message || 'error') + '). Did you run the latest database setup SQL?'; });
  }
  function renderTeam() {
    var v = $('#view');
    if (!CM.cloud.enabled()) { v.innerHTML = needsDb('Team'); return; }
    if (!S.team.list) { v.innerHTML = '<div class="panel"><p class="empty">Loading your team…</p></div>'; loadTeam().then(function () { if (S.view === 'team') renderTeam(); }); return; }
    var list = S.team.list;
    var adminUrl = new URL('admin.html', location.href).toString();
    var myName = (S.access && S.access.name !== 'Owner' && S.access.name) || '';
    v.innerHTML = (S.team.error ? '<p class="form-error">' + esc(S.team.error) + '</p>' : '') +
      '<div class="panel"><form id="me-form" class="me-form" novalidate><div class="field"><label for="me-name">Your display name <span class="opt">(owner · ' + esc((S.access && S.access.email) || '') + ')</span></label>' +
      '<input id="me-name" maxlength="60" value="' + esc(myName) + '" placeholder="e.g. Nathan Aguisanda"></div>' +
      '<button type="submit" class="btn btn-outline">Save name</button></form>' +
      '<p class="sub-note">Shown at the top of the admin and in the Display name column under Supabase → Authentication → Users. Team members get the name you give them below.</p></div>' +
      '<div class="panel"><div class="panel-head"><div><h2>Your team</h2><p>Each person signs in with their own email and only sees the sections you tick. You (the owner) always have full access.</p></div>' +
      '<button type="button" class="btn" data-team-add>Add team member</button></div>' +
      (list.length ? '<div class="seg team-mode" role="group" aria-label="Team view">' +
        '<button type="button" class="' + (S.team.mode !== 'cards' ? 'on' : '') + '" data-team-mode="grid">Permission grid</button>' +
        '<button type="button" class="' + (S.team.mode === 'cards' ? 'on' : '') + '" data-team-mode="cards">People</button></div>' +
        (S.team.mode === 'cards' ? teamCards(list) : permGrid(list))
        : '<p class="empty">No team members yet. Add a cashier, a kitchen helper or a manager and choose what they can open.</p>') + '</div>' +
      '<div class="panel"><div class="panel-head"><div><h2>How to give someone a login</h2><p>Supabase handles passwords, so this takes two steps.</p></div></div>' +
      '<ol class="team-steps"><li><b>Add them here</b> with their email and the sections they need.</li>' +
      '<li>In <b>Supabase → Authentication → Users</b>, click <b>Add user → Create new user</b>. Enter the same email and a password, and tick <b>Auto Confirm User</b>.</li>' +
      '<li>Give them the password and this link: <a href="' + esc(adminUrl) + '">' + esc(adminUrl.replace(/^https?:\/\//, '')) + '</a></li></ol>' +
      '<p class="sub-note">To stop someone’s access right away, click <b>Turn off</b>. They lose access the next time the page loads or changes anything.</p></div>';
    bindGrid(list);
    $$('[data-team-mode]').forEach(function (b) { b.onclick = function () {
      var go = function () { S.team.dirty = false; S.team.mode = b.dataset.teamMode; renderTeam(); };
      if (S.team.dirty) confirmBox('You have unsaved access changes. Discard them?', 'Discard changes', true).then(function (ok) { if (ok) go(); });
      else go();
    }; });
    $('#me-form').onsubmit = function (e) {
      e.preventDefault();
      var n = $('#me-name').value.trim(), btn = $('#me-form button');
      if (!n) { toast('Enter a name'); return; }
      btn.disabled = true; btn.textContent = 'Saving…';
      CM.cloud.updateMyName(n).then(function () {
        S.access.name = n; applyAccess(); toast('Display name saved');
      }).catch(function (err) { toast('Could not save: ' + (err.message || 'try again')); })
        .then(function () { btn.disabled = false; btn.textContent = 'Save name'; });
    };
    v.onclick = function (e) {
      if (e.target.closest('[data-team-add]')) { memberForm(null); return; }
      var card = e.target.closest('[data-member]'); if (!card) return;
      var m = list.filter(function (x) { return x.email === card.dataset.member; })[0];
      if (e.target.closest('[data-team-edit]')) memberForm(m);
      else if (e.target.closest('[data-team-toggle]')) {
        var turnOff = m.active;
        (turnOff ? confirmBox('Turn off <b>' + esc(m.name) + '</b>’s access? They won’t be able to see anything until you turn it back on.', 'Turn off', true) : Promise.resolve(true)).then(function (ok) {
          if (!ok) return;
          CM.cloud.saveStaff({ email: m.email, name: m.name, sections: m.sections, active: !m.active, updated_at: new Date().toISOString() })
            .then(function () { m.active = !m.active; renderTeam(); toast(m.name + (m.active ? ' can sign in again' : ' is turned off')); })
            .catch(function (err) { toast('Could not save: ' + (err.message || 'try again')); });
        });
      } else if (e.target.closest('[data-team-del]')) {
        confirmBox('Remove <b>' + esc(m.name) + '</b> (' + esc(m.email) + ') from your team? Also delete their login in Supabase → Authentication → Users.', 'Remove', true).then(function (ok) {
          if (!ok) return;
          CM.cloud.deleteStaff(m.email).then(function () { S.team.list = list.filter(function (x) { return x !== m; }); renderTeam(); toast(m.name + ' removed'); })
            .catch(function (err) { toast('Could not remove: ' + (err.message || 'try again')); });
        });
      }
    };
  }
  function teamCards(list) {
    return '<div class="team-list">' + list.map(function (m) {
        var p = presetOf(m.sections || []);
        return '<article class="team-card' + (m.active ? '' : ' off') + '" data-member="' + esc(m.email) + '">' +
          '<div class="team-top"><span class="team-avatar" aria-hidden="true">' + esc(m.name.charAt(0).toUpperCase()) + '</span><div><b>' + esc(m.name) + '</b><span class="sub">' + esc(m.email) + '</span></div>' +
          '<span class="stock-pill ' + (m.active ? 's-ok' : 's-untracked') + '">' + (m.active ? 'Active' : 'Turned off') + '</span></div>' +
          '<p class="team-role">' + esc(p === 'custom' ? 'Custom access' : PRESETS[p].label) + '</p>' +
          '<div class="team-chips">' + SECTIONS.filter(function (s) { return (m.sections || []).indexOf(s[0]) >= 0; }).map(function (s) { return '<span>' + esc(s[1]) + '</span>'; }).join('') + '</div>' +
          '<div class="team-actions"><button type="button" class="btn btn-outline btn-small" data-team-edit>Edit access</button>' +
          '<button type="button" class="btn btn-outline btn-small" data-team-toggle>' + (m.active ? 'Turn off' : 'Turn on') + '</button>' +
          '<button type="button" class="btn btn-danger btn-small" data-team-del>Remove</button></div></article>';
      }).join('') + '</div>';
  }

  var SHORT = { dashboard: 'Dashboard', orders: 'Orders', payments: 'GCash', customers: 'Customers', feedback: 'Feedback', products: 'Products', inventory: 'Inventory',
    accounting: 'Accounting', analytics: 'Analytics', reports: 'Reports', activity: 'Activity', settings: 'Settings' };
  function permGrid(list) {
    var me = S.access || {};
    var head = '<tr><th class="pg-who" scope="col">Person</th><th scope="col" class="pg-act">Active</th>' + SECTIONS.map(function (s) {
      return '<th scope="col"><button type="button" class="pg-col" data-col="' + s[0] + '" title="' + esc(s[1] + ': ' + s[2] + '. Click to tick or untick for everyone.') + '">' + esc(SHORT[s[0]]) + '</button></th>';
    }).join('') + '<th scope="col"><span class="pg-col pg-col-lock" title="Only the owner can open Team and change who can see what.">Team</span></th></tr>';
    var ownerRow = '<tr class="pg-owner"><th class="pg-who" scope="row"><b>' + esc(me.name && me.name !== 'Owner' ? me.name : 'You') + '</b><span class="sub">Owner · always full access</span></th>' +
      '<td class="pg-act"><span class="pg-lock" aria-label="Active">✓</span></td>' +
      SECTIONS.map(function () { return '<td><span class="pg-lock" aria-label="Allowed">✓</span></td>'; }).join('') +
      '<td><span class="pg-lock" aria-label="Allowed">✓</span></td></tr>';
    var rows = list.map(function (m) {
      return '<tr data-pg="' + esc(m.email) + '"' + (m.active ? '' : ' class="pg-off"') + '><th class="pg-who" scope="row"><b>' + esc(m.name) + '</b><span class="sub">' + esc(m.email) + '</span>' +
        '<span class="pg-acts"><button type="button" class="link-btn" data-pg-edit>Edit</button><button type="button" class="link-btn danger" data-pg-del>Remove</button></span></th>' +
        '<td class="pg-act"><label class="tgl"><input type="checkbox" data-active' + (m.active ? ' checked' : '') + '><span aria-hidden="true"></span><span class="sr-only">' + esc(m.name) + ' can sign in</span></label></td>' +
        SECTIONS.map(function (s) {
          return '<td><input type="checkbox" class="pg-box" data-sec="' + s[0] + '"' + ((m.sections || []).indexOf(s[0]) >= 0 ? ' checked' : '') + ' aria-label="' + esc(m.name + ': ' + s[1]) + '"></td>';
        }).join('') +
        '<td><span class="pg-no" title="Only the owner can open Team" aria-label="Owner only"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></span></td></tr>';
    }).join('');
    return '<p class="sub-note pg-hint">Tick what each person can open, then click <b>Save changes</b>. Click a column name to tick or untick it for everyone. <b>Team</b> 🔒 is owner only: no staff role, not even Manager, can open it.</p>' +
      '<div class="pg-wrap"><table class="perm-grid"><thead>' + head + '</thead><tbody>' + ownerRow + rows + '</tbody></table></div>' +
      '<div class="pg-bar"><p class="form-error" id="pg-err" hidden></p><span class="sub-note" id="pg-count">No changes</span>' +
      '<button type="button" class="btn btn-outline btn-small" data-pg-undo disabled>Undo</button><button type="button" class="btn" data-pg-save disabled>Save changes</button></div>';
  }
  function gridState(list) {
    return $$('tr[data-pg]').map(function (tr) {
      var m = list.filter(function (x) { return x.email === tr.dataset.pg; })[0];
      var secs = $$('.pg-box', tr).filter(function (b) { return b.checked; }).map(function (b) { return b.dataset.sec; });
      var active = $('[data-active]', tr).checked;
      var changed = active !== m.active || secs.slice().sort().join() !== (m.sections || []).slice().sort().join();
      tr.classList.toggle('pg-dirty', changed);
      tr.classList.toggle('pg-off', !active);
      return { m: m, secs: secs, active: active, changed: changed };
    });
  }
  function bindGrid(list) {
    var wrap = $('.perm-grid'); if (!wrap) return;
    function refresh() {
      var st = gridState(list), n = st.filter(function (x) { return x.changed; }).length;
      $('#pg-count').textContent = n ? n + (n === 1 ? ' person changed' : ' people changed') : 'No changes';
      $('[data-pg-save]').disabled = !n; $('[data-pg-undo]').disabled = !n;
      $('#pg-err').hidden = true;
      S.team.dirty = n > 0;
    }
    wrap.onchange = refresh;
    wrap.onclick = function (e) {
      var col = e.target.closest('[data-col]');
      if (col) {
        var boxes = $$('tr[data-pg] .pg-box[data-sec="' + col.dataset.col + '"]');
        var allOn = boxes.length && boxes.every(function (b) { return b.checked; });
        boxes.forEach(function (b) { b.checked = !allOn; });
        refresh(); return;
      }
      var tr = e.target.closest('tr[data-pg]'); if (!tr) return;
      var m = list.filter(function (x) { return x.email === tr.dataset.pg; })[0];
      if (e.target.closest('[data-pg-edit]')) memberForm(m);
      if (e.target.closest('[data-pg-del]')) {
        confirmBox('Remove <b>' + esc(m.name) + '</b> (' + esc(m.email) + ') from your team? Also delete their login in Supabase → Authentication → Users.', 'Remove', true).then(function (ok) {
          if (!ok) return;
          CM.cloud.deleteStaff(m.email).then(function () { S.team.list = list.filter(function (x) { return x !== m; }); renderTeam(); toast(m.name + ' removed'); })
            .catch(function (err) { toast('Could not remove: ' + (err.message || 'try again')); });
        });
      }
    };
    $('[data-pg-undo]').onclick = function () { S.team.dirty = false; renderTeam(); };
    $('[data-pg-save]').onclick = function () {
      var btn = this, changed = gridState(list).filter(function (x) { return x.changed; });
      var empty = changed.filter(function (x) { return x.active && !x.secs.length; });
      if (empty.length) {
        var err = $('#pg-err'); err.textContent = empty.map(function (x) { return x.m.name; }).join(', ') + ' would have nothing to open. Tick at least one section, or turn them off.'; err.hidden = false; return;
      }
      btn.disabled = true; btn.textContent = 'Saving…';
      changed.reduce(function (p, x) {
        return p.then(function () {
          return CM.cloud.saveStaff({ email: x.m.email, name: x.m.name, sections: x.secs, active: x.active, updated_at: new Date().toISOString() })
            .then(function () { x.m.sections = x.secs; x.m.active = x.active; });
        });
      }, Promise.resolve()).then(function () {
        S.team.dirty = false; renderTeam();
        toast('Access saved for ' + changed.length + (changed.length === 1 ? ' person' : ' people') + '. It applies the next time they open or refresh the admin.');
      }).catch(function (e2) {
        btn.disabled = false; btn.textContent = 'Save changes';
        var err = $('#pg-err'); err.textContent = 'Could not save: ' + (e2.message || 'try again'); err.hidden = false;
      });
    };
  }
  function memberForm(m) {
    var editing = !!m;
    m = m || { email: '', name: '', sections: PRESETS.cashier.sections.slice(), active: true };
    var preset = presetOf(m.sections);
    modal(editing ? 'Edit ' + m.name + '’s access' : 'Add team member',
      '<form id="mem-form" novalidate><div class="field-grid">' +
      '<div class="field"><label for="m-name">Name</label><input id="m-name" maxlength="60" value="' + esc(m.name) + '" placeholder="e.g. Bea"></div>' +
      '<div class="field"><label for="m-email">Email they sign in with</label><input id="m-email" type="email" maxlength="120" value="' + esc(m.email) + '"' + (editing ? ' disabled' : '') + ' placeholder="name@gmail.com"></div></div>' +
      '<div class="field"><label for="m-preset">Role</label><select id="m-preset">' + Object.keys(PRESETS).map(function (k) {
        return '<option value="' + k + '"' + (k === preset ? ' selected' : '') + '>' + esc(PRESETS[k].label) + '</option>';
      }).join('') + '<option value="custom"' + (preset === 'custom' ? ' selected' : '') + '>Custom</option></select></div>' +
      '<fieldset class="sec-grid"><legend>What they can open</legend>' + SECTIONS.map(function (s) {
        return '<label class="sec-opt"><input type="checkbox" value="' + s[0] + '"' + (m.sections.indexOf(s[0]) >= 0 ? ' checked' : '') + '><span><b>' + esc(s[1]) + '</b><small>' + esc(s[2]) + '</small></span></label>';
      }).join('') + '</fieldset>' +
      '<p class="sub-note">Only you, the owner, can open <b>Team</b>. No role can be given access to it, not even Manager.</p>' +
      '<p class="form-error" id="m-err" hidden></p><div class="modal-actions"><button type="button" class="btn btn-outline" data-close>Cancel</button><button type="submit" class="btn">' + (editing ? 'Save access' : 'Add to team') + '</button></div></form>',
      function (body) {
        var boxes = function () { return $$('.sec-opt input', body); };
        $('#m-preset', body).onchange = function () {
          var p = PRESETS[this.value]; if (!p) return;
          boxes().forEach(function (b) { b.checked = p.sections.indexOf(b.value) >= 0; });
        };
        $('.sec-grid', body).onchange = function () {
          $('#m-preset', body).value = presetOf(boxes().filter(function (b) { return b.checked; }).map(function (b) { return b.value; }));
        };
        $('#mem-form', body).onsubmit = function (e) {
          e.preventDefault();
          var name = $('#m-name', body).value.trim(), email = $('#m-email', body).value.trim().toLowerCase(), err = $('#m-err', body);
          var secs = boxes().filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
          var problem = !name ? 'Enter their name.'
            : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'Enter a valid email address.'
            : email === CM.config.ownerEmail ? 'That’s your owner email. You already have full access.'
            : !editing && (S.team.list || []).some(function (x) { return x.email === email; }) ? 'This email is already on your team.'
            : !secs.length ? 'Tick at least one section.' : '';
          if (problem) { err.textContent = problem; err.hidden = false; return; }
          var btn = $('#mem-form button[type=submit]', body); btn.disabled = true; btn.textContent = 'Saving…';
          var row = { email: email, name: name, sections: secs, active: editing ? m.active : true, updated_at: new Date().toISOString() };
          CM.cloud.saveStaff(row).then(function () {
            S.team.list = (S.team.list || []).filter(function (x) { return x.email !== email; }).concat([Object.assign({ created_at: new Date().toISOString() }, m.email === email ? m : {}, row)]);
            closeOverlay($('#modal')); renderTeam();
            toast(editing ? 'Access updated for ' + name : name + ' added. Now create their login in Supabase.');
          }).catch(function (e2) { btn.disabled = false; btn.textContent = editing ? 'Save access' : 'Add to team'; err.textContent = 'Could not save: ' + (e2.message || 'try again'); err.hidden = false; });
        };
      });
  }

  // ---------------- Router ----------------
  function renderView() {
    var v = VIEWS[S.view] ? S.view : 'dashboard';
    $('#view-title').textContent = VIEWS[v].title;
    $('#view-sub').textContent = VIEWS[v].sub;
    $$('[data-nav]').forEach(function (a) { a.classList.toggle('on', a.dataset.nav === v); if (a.dataset.nav === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    $('#view').onclick = null; $('#view').onchange = null;
    ({ dashboard: renderDashboard, orders: renderOrders, payments: renderPayments, customers: renderCustomers, feedback: renderFeedback, products: renderProducts, inventory: renderInventory,
      accounting: renderAccounting, analytics: renderAnalytics, reports: renderReports, activity: renderActivity, settings: renderSettings, team: renderTeam })[v]();

    setTitleCount();
  }
  function route() {
    $$('.overlay').forEach(function (ov) { if (!ov.hidden) { ov.classList.remove('open'); ov.hidden = true; } });
    document.body.classList.remove('locked');
    var h = (location.hash || '').replace('#', '');
    var want = VIEWS[h] ? h : 'dashboard';
    if (!can(want)) {
      var first = Object.keys(VIEWS).filter(can)[0];
      if (h && VIEWS[h]) toast('You don’t have access to ' + VIEWS[h].title + '.');
      if (!first) { noAccessView(); return; }
      want = first;
      history.replaceState(null, '', '#' + first);
    }
    S.view = want;
    if (S.view === 'team') S.team.list = null;
    if (S.view === 'activity') S.act.list = null;     // always show the latest activity
    if (S.view === 'settings') { S.set.row = null; S.set.error = ''; }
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
    var check = CLOUD_LOGIN ? CM.cloud.myAccess() : Promise.resolve({ role: 'owner', name: 'Owner', sections: null });
    check.then(function (a) {
      if (!a) {
        CM.cloud.signOut(); setSession(null);
        showLogin('This account doesn’t have access. Ask the owner to add you under Team, or to turn your access back on.');
        return;
      }
      S.access = a;
      $('#app').hidden = false;
      applyAccess();
      renderAlertToggle();
      return load().then(route).then(function () { if (canAny(ORDER_READERS)) startLive(); });
    }).catch(function (e) {
      if (e && e.status === 401) { CM.cloud.signOut(); setSession(null); showLogin('Please sign in again.'); return; }
      showLogin('Could not check your access (' + ((e && e.message) || 'network error') + '). Check your internet, or run the latest database setup SQL.');
    });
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
  $('#logout').addEventListener('click', function () { stopLive(); CM.cloud.signOut(); setSession(null); location.hash = ''; showLogin(); });
  window.addEventListener('hashchange', function () { if (!$('#app').hidden) route(); });
  // New website orders placed in another tab of this browser appear live
  window.addEventListener('storage', function (e) {
    if ($('#app').hidden || !e.key) return;
    if (e.key === 'cm.v1.orders') {
      var before = S.orders.length;
      load().then(function () {
        if (S.orders.length > before) { LIVE.unseen += S.orders.length - before; setTitleCount(); if (LIVE.on) { beep(); toast('New order received'); } }
        renderView();
      });
    }
  });

  var signedIn = CLOUD_LOGIN ? !!CM.cloud.session() : !!session();
  if (signedIn) { if (CLOUD_LOGIN && !session()) setSession({ user: CM.cloud.session().email || 'admin', at: new Date().toISOString() }); startApp(); }
  else showLogin();
})();
