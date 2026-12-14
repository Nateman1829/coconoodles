/* Order tracking page: customers see their order status and whether their GCash payment is verified. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var peso = function (n) { return '₱' + Number(n || 0).toLocaleString('en-PH', { maximumFractionDigits: 2 }); };
  var when = function (iso) { return new Date(iso).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };
  var clock = function (d) { return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }); };
  var view = $('#track');
  var params = new URLSearchParams(location.search);
  var state = { id: (params.get('o') || '').trim().toUpperCase(), token: params.get('t') || '', phone: '', order: null, timer: null, lastStatus: null, lastPay: null };

  var toastTimer;
  function toast(msg) { var t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200); }

  // Saved lookups on this phone (orders placed here are saved by the shop page)
  function saved(id) { return CM.myOrders().filter(function (x) { return x.id === id; })[0]; }
  function remember(o) {
    var prev = saved(o.id) || {};
    var list = CM.myOrders().filter(function (x) { return x.id !== o.id; });
    list.unshift({ id: o.id, t: state.token || prev.t || null, p: state.phone || prev.p || null, at: o.created_at, total: o.total, n: (o.items || []).reduce(function (s, i) { return s + i.qty; }, 0) });
    try { localStorage.setItem('cm.v1.myOrders', JSON.stringify(list.slice(0, 10))); } catch (e) {}
  }

  // ---------- Look up ----------
  function lookup(quiet) {
    if (!CM.cloud.enabled()) { renderError('Order tracking isn’t available right now. Please call or text us at ' + CM.config.phone + '.'); return Promise.resolve(); }
    return CM.cloud.trackOrder(state.id, state.token || null, state.phone || null).then(function (o) {
      if (!o) {
        if (quiet) return;
        state.order = null;
        renderLookup(state.token || state.phone ? 'We couldn’t find that order. Check the order ID and the phone number you ordered with.' : '');
        return;
      }
      var changed = state.order && (o.status !== state.lastStatus || payState(o).id !== state.lastPay);
      state.order = o; state.lastStatus = o.status; state.lastPay = payState(o).id;
      remember(o);
      renderOrder();
      if (changed) { toast('Your order was updated: ' + statusInfo(o).title); var hero = $('.t-hero'); if (hero) hero.classList.add('flash'); }
    }).catch(function () {
      if (quiet) return;
      renderError('We couldn’t load your order. Check your internet and try again.');
    });
  }
  function startAuto() {
    clearInterval(state.timer);
    state.timer = setInterval(function () {
      if (document.hidden || !state.order || state.order.status === 'completed' || state.order.status === 'cancelled') return;
      lookup(true);
    }, 30000);
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden && state.order) lookup(true); });

  // ---------- Status wording ----------
  var STEPS = ['pending', 'confirmed', 'preparing', 'ready', 'completed'];
  function stepLabel(s, o) {
    return { pending: 'Order received', confirmed: 'Confirmed', preparing: 'Preparing', ready: o.fulfillment === 'delivery' ? 'Out for delivery' : 'Ready for pickup', completed: 'Completed' }[s];
  }
  function statusInfo(o) {
    var pickup = o.fulfillment !== 'delivery';
    switch (o.status) {
      case 'pending': return { title: 'Order received', text: 'We got your order and will confirm it soon.' + (o.scheduled_for && /open/i.test(o.scheduled_for) ? ' We were closed when you ordered, so we’ll prepare it when we open.' : '') };
      case 'confirmed': return { title: 'Order confirmed', text: 'Your order is confirmed. We’ll start preparing it shortly.' };
      case 'preparing': return { title: 'Preparing your order', text: 'We’re making your order now.' };
      case 'ready': return pickup ? { title: 'Ready for pickup', text: 'Your order is ready! Pick it up at our stall: 38 Sapphire - Franville V Street, Barangay 172.' } : { title: 'Out for delivery', text: 'Our rider is on the way to you.' };
      case 'completed': return { title: 'Completed', text: 'Salamat! Enjoy your order. We hope to see you again.' };
      case 'cancelled': return { title: 'Order cancelled', text: 'This order was cancelled. If you have questions, call or text us at ' + CM.config.phone + '.' };
    }
    return { title: o.status, text: '' };
  }
  function payState(o) {
    var g = o.gcash;
    if (o.payment_status === 'paid') return { id: 'paid', tone: 'ok', title: o.payment_method === 'gcash' ? 'GCash payment verified' : 'Paid', text: o.payment_method === 'gcash' ? 'We checked your GCash payment of ' + peso(o.total) + '. Thank you!' : 'We received your payment of ' + peso(o.total) + '. Thank you!' };
    if (o.payment_method !== 'gcash') return { id: 'cash', tone: 'info', title: 'Pay in cash', text: 'Please prepare ' + peso(o.total) + ' in cash ' + (o.fulfillment === 'delivery' ? 'for when your order arrives.' : 'when you pick up your order.') };
    if (o.status === 'cancelled') return { id: 'cancelled', tone: 'info', title: 'No payment needed', text: 'This order was cancelled. If you already paid by GCash, call or text us at ' + CM.config.phone + ' about a refund.' };
    if (!g) return { id: 'waiting', tone: 'warn', title: 'Waiting for your GCash payment', text: 'Send ' + peso(o.total) + ' to GCash ' + CM.config.gcashNumber + (CM.settings.gcashName ? ' (' + CM.settings.gcashName + ')' : '') + ', then send us the reference number below so we can match it.', form: true };
    if (g.status === 'rejected') return { id: 'rejected', tone: 'bad', title: 'We couldn’t verify your payment', text: 'We couldn’t find a GCash payment matching reference ending ' + (g.reference_end || '–') + '. Please check your GCash receipt and send the correct reference, or call or text us at ' + CM.config.phone + '.', form: true };
    return { id: 'checking', tone: 'wait', title: 'Checking your GCash payment', text: 'We received your payment details' + (g.reference_end ? ' (reference ending ' + g.reference_end + ')' : '') + ' on ' + when(g.sent_at) + '. We’ll mark it verified once we’ve checked it.' };
  }

  // ---------- Views ----------
  function renderError(msg) {
    view.innerHTML = '<div class="t-card"><h1 class="t-h1">Track your order</h1><p class="form-error">' + esc(msg) + '</p>' +
      '<button type="button" class="btn" data-retry>Try again</button></div>';
    $('[data-retry]').onclick = function () { view.innerHTML = '<p class="track-loading">Loading your order…</p>'; lookup(); };
  }
  function renderLookup(errMsg) {
    var mine = CM.myOrders();
    view.innerHTML =
      '<div class="t-card"><h1 class="t-h1">Track your order</h1>' +
      '<p class="t-lead">Enter your order ID and the phone number you ordered with.</p>' +
      '<form id="t-find" novalidate><div class="field-row">' +
      '<div class="field"><label for="t-id">Order ID</label><input id="t-id" autocomplete="off" autocapitalize="characters" placeholder="CM-261214-AB12" value="' + esc(state.id) + '"></div>' +
      '<div class="field"><label for="t-phone">Phone number</label><input id="t-phone" type="tel" inputmode="tel" autocomplete="tel" value="' + esc(state.phone) + '"></div></div>' +
      '<p class="form-error" id="t-err"' + (errMsg ? '' : ' hidden') + '>' + esc(errMsg || '') + '</p>' +
      '<button type="submit" class="btn">Find my order</button></form>' +
      '<p class="field-hint">Your order ID is on the confirmation screen, like CM-261214-AB12.</p></div>' +
      (mine.length ? '<div class="t-card"><h2 class="t-h2">Orders on this phone</h2><div class="t-mine">' + mine.map(function (m) {
        return '<button type="button" class="t-mine-row" data-mine="' + esc(m.id) + '"><span><b>' + esc(m.id) + '</b><span class="t-sub">' + (m.at ? esc(when(m.at)) : '') + (m.n ? ' · ' + m.n + (m.n === 1 ? ' item' : ' items') : '') + '</span></span><span class="t-mine-r">' + peso(m.total) + ' <span aria-hidden="true">›</span></span></button>';
      }).join('') + '</div></div>' : '');
    $('#t-find').onsubmit = function (e) {
      e.preventDefault();
      var id = $('#t-id').value.trim().toUpperCase(), phone = $('#t-phone').value.trim(), err = $('#t-err');
      if (!id || phone.replace(/\D/g, '').length < 10) { err.textContent = 'Please enter your order ID and your full phone number.'; err.hidden = false; return; }
      state.id = id; state.phone = phone; state.token = '';
      var b = $('#t-find button[type=submit]'); b.disabled = true; b.textContent = 'Finding…';
      lookup().then(function () { if (state.order) history.replaceState(null, '', '?o=' + encodeURIComponent(state.id)); });
    };
    view.onclick = function (e) {
      var r = e.target.closest('[data-mine]'); if (!r) return;
      var m = saved(r.dataset.mine);
      state.id = m.id; state.token = m.t || ''; state.phone = m.p || '';
      if (!state.token && !state.phone) { renderLookup(); $('#t-phone').focus(); return; }
      view.innerHTML = '<p class="track-loading">Loading your order…</p>';
      lookup().then(function () { if (state.order) history.replaceState(null, '', '?o=' + encodeURIComponent(m.id) + (m.t ? '&t=' + encodeURIComponent(m.t) : '')); });
    };
  }

  function renderOrder() {
    var o = state.order, s = statusInfo(o), p = payState(o);
    var reached = {};
    (o.history || []).forEach(function (h) { reached[h.status] = h.at; });
    if (!reached.pending) reached.pending = o.created_at;
    var idx = STEPS.indexOf(o.status);
    var cancelled = o.status === 'cancelled';
    var steps = cancelled ? '' : '<ol class="t-steps">' + STEPS.map(function (st, i) {
      var cls = i < idx ? 'done' : i === idx ? 'now' : '';
      if (o.status === 'completed') cls = 'done';
      return '<li class="' + cls + '"><span class="t-dot" aria-hidden="true">' + (cls === 'done' ? '✓' : '') + '</span><span class="t-step-l">' + esc(stepLabel(st, o)) + '</span>' +
        (reached[st] && i <= idx ? '<span class="t-step-t">' + esc(clock(new Date(reached[st]))) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
    var items = (o.items || []).map(function (i) { return '<li><span>' + i.qty + ' × ' + esc(i.name) + (i.options ? '<small>' + esc(i.options) + '</small>' : '') + '</span></li>'; }).join('');
    view.innerHTML =
      '<p class="t-kicker">Hi ' + esc(o.first_name || 'there') + '! · Order <b>' + esc(o.id) + '</b> · ' + esc(when(o.created_at)) + '</p>' +
      '<div class="t-card t-hero st-' + esc(o.status) + '"><h1 class="t-h1">' + esc(s.title) + '</h1><p class="t-lead">' + esc(s.text) + '</p>' + steps + '</div>' +
      '<div class="t-card t-pay tone-' + p.tone + '"><div class="t-pay-head"><span class="t-pay-ic" aria-hidden="true">' + ({ ok: '✓', bad: '!', warn: '₱', wait: '…', info: '₱' }[p.tone]) + '</span>' +
      '<div><h2 class="t-h2">' + esc(p.title) + '</h2><p>' + esc(p.text) + '</p></div></div>' +
      (p.form ? '<form id="t-ref" novalidate><div class="field-row">' +
        '<div class="field"><label for="t-refno">GCash reference no.</label><input id="t-refno" inputmode="numeric" autocomplete="off" placeholder="e.g. 1234 567 890123"></div>' +
        '<div class="field"><label for="t-gname">Name on your GCash <span class="optional">(optional)</span></label><input id="t-gname" autocomplete="name"></div></div>' +
        '<p class="form-error" id="t-ref-err" hidden></p><button type="submit" class="btn">Send reference number</button></form>' : '') + '</div>' +
      '<div class="t-card"><h2 class="t-h2">Your order</h2><ul class="t-items">' + items + '</ul>' +
      '<div class="t-total">' + (Number(o.delivery_fee) ? '<span>Delivery fee</span><span>' + peso(o.delivery_fee) + '</span>' : '') +
      '<b>Total</b><b>' + peso(o.total) + '</b></div>' +
      '<p class="t-sub">' + (o.fulfillment === 'delivery' ? 'Delivery' : 'Pickup at our stall') + ' · ' + (o.payment_method === 'gcash' ? 'GCash' : 'Cash') + '</p></div>' +
      '<div class="t-foot"><span>Updated ' + esc(clock(new Date())) + (o.status === 'completed' || cancelled ? '' : ' · refreshes on its own') + '</span>' +
      '<button type="button" class="link-btn" data-refresh>Refresh now</button><a class="link-btn" href="track.html">Track another order</a></div>';
    $('[data-refresh]').onclick = function () { lookup().then(function () { toast('Up to date'); }); };
    if ($('#t-ref')) $('#t-ref').onsubmit = sendRef;
  }

  function sendRef(e) {
    e.preventDefault();
    var o = state.order, input = $('#t-refno'), err = $('#t-ref-err'), btn = $('#t-ref button[type=submit]');
    var ref = input.value.replace(/[\s-]/g, ''), gname = $('#t-gname').value.trim();
    if (!/^\d{8,20}$/.test(ref)) { err.textContent = 'Please enter the reference number from your GCash receipt (numbers only).'; err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
    err.hidden = true; input.removeAttribute('aria-invalid');
    btn.disabled = true; btn.textContent = 'Sending…';
    CM.cloud.addPayment({ order_id: o.id, customer_name: o.first_name || null, amount: o.total, reference_no: ref, gcash_name: gname || null })
      .then(function () {
        CM.emailPaymentRef({ id: o.id, total: o.total, customer: { name: o.first_name || '', phone: '(sent from the tracking page)' } }, ref, gname, 'None').catch(function () {});
        return lookup();
      })
      .then(function () { toast('Payment details sent. We’ll check it soon.'); })
      .catch(function () { err.textContent = 'Sorry, we couldn’t send it. Check your internet and try again, or text it to us at ' + CM.config.phone + '.'; err.hidden = false; btn.disabled = false; btn.textContent = 'Send reference number'; });
  }

  // ---------- Start ----------
  CM.loadSettings().then(function () {
    document.querySelectorAll('[data-set="phone-link"]').forEach(function (a) { a.textContent = CM.config.phone; a.href = 'tel:' + CM.config.phone.replace(/\s/g, ''); });
    if (state.id && !state.token) { var m = saved(state.id); if (m) { state.token = m.t || ''; state.phone = m.p || ''; } }
    if (state.id && (state.token || state.phone)) return lookup().then(startAuto);
    renderLookup();
    startAuto();
  });
})();
