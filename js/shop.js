/* Coco Mogu and Fried Noodles — customer site (js/shop.js)
   Menu → options → cart → checkout → order submitted.
   All data goes through window.CM (js/store.js). */

(function () {
  'use strict';
  var CM = window.CM;
  var fmt = CM.format;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var CATEGORY_NOTES = {
    'Coco Mogu': 'Three flavors, ₱50 each. Comes with chewy nata de coco, or without if you prefer.',
    'Fried Noodles': 'Hong Kong-style fried noodles topped with steamed siomai. No other toppings, just noodles and siomai.'
  };

  var state = { products: [], categories: [], activeCat: 'all', checkoutStep: 1, lastFocus: null };

  // ---------------- Menu ----------------
  function renderTabs() {
    var tabs = $('#category-tabs');
    var counts = {};
    state.products.forEach(function (p) { counts[p.category] = (counts[p.category] || 0) + 1; });
    var cats = state.categories.filter(function (c) { return counts[c]; });
    var all = [{ id: 'all', label: 'All', n: state.products.length }].concat(cats.map(function (c) { return { id: c, label: c, n: counts[c] }; }));
    tabs.innerHTML = all.map(function (t) {
      return '<button type="button" class="tab" role="tab" aria-selected="' + (t.id === state.activeCat) + '" data-cat="' + esc(t.id) + '">' + esc(t.label) + '<span class="n">' + t.n + '</span></button>';
    }).join('');
  }

  function cardHtml(p) {
    var left = CM.stockLeft(p.id);
    var sold = !p.available || left === 0;
    var paused = CM.settings.paused;
    var low = left !== null && left > 0 && left <= ((CM.stock()[p.id] || {}).low_at || 0);
    return '<article class="card' + (sold ? ' soldout' : '') + '">' +
      '<div class="card-media"><img src="' + esc(p.image) + '" alt="' + esc(p.name) + '" loading="lazy" width="640" height="800">' +
      '<span class="card-chip">' + esc(p.category) + '</span>' + (sold ? '<span class="soldout-tag">Sold out</span>' : low ? '<span class="low-tag">Only ' + left + ' left</span>' : '') + '</div>' +
      '<div class="card-body"><h4>' + esc(p.name) + '</h4><p>' + esc(p.description) + '</p>' +
      '<div class="card-foot"><span class="price' + (CM.hasSizes(p) ? ' range' : '') + '">' + esc(CM.priceLabel(p)) + '</span>' +
      '<button type="button" class="btn add-btn" data-add="' + esc(p.id) + '"' + (sold || paused ? ' disabled' : '') + ' aria-label="Add ' + esc(p.name) + ' to cart">' +
      (sold ? 'Sold out' : paused ? 'Paused' : '<span aria-hidden="true">+</span> Add to cart') + '</button></div></div></article>';
  }

  function renderMenu() {
    var list = $('#menu-list');
    var order = state.categories.slice();
    state.products.forEach(function (p) { if (order.indexOf(p.category) < 0) order.push(p.category); });
    var items = state.products.slice().sort(function (a, b) {
      return order.indexOf(a.category) - order.indexOf(b.category) || (a.sort || 0) - (b.sort || 0);
    });
    var head = '';
    if (state.activeCat !== 'all') {
      items = items.filter(function (p) { return p.category === state.activeCat; });
      head = '<div class="cat-head"><h3>' + esc(state.activeCat) + '</h3>' +
        (CATEGORY_NOTES[state.activeCat] ? '<p>' + esc(CATEGORY_NOTES[state.activeCat]) + '</p>' : '') + '</div>';
    }
    list.innerHTML = items.length
      ? head + '<div class="grid">' + items.map(cardHtml).join('') + '</div>'
      : '<p class="empty-menu">No products to show right now.</p>';
  }

  function loadMenu() {
    // Everyone sees the published menu (data/menu.json); admins publish changes to it.
    return CM.api.getPublishedMenu().then(function (m) {
      state.products = m.products.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
      state.categories = m.categories;
      renderTabs();
      renderMenu();
    });
  }

  // ---------------- Overlays ----------------
  function openOverlay(el) {
    var t = document.getElementById('toast');
    if (t) t.hidden = true;
    state.lastFocus = document.activeElement;
    el.hidden = false;
    document.body.classList.add('locked');
    requestAnimationFrame(function () { el.classList.add('open'); });
    var f = el.querySelector('input:not([type=hidden]), button:not([data-close]), [data-close]');
    setTimeout(function () { if (f) f.focus(); }, 60);
  }
  function closeOverlay(el) {
    el.classList.remove('open');
    setTimeout(function () {
      el.hidden = true;
      if (!$$('.overlay').some(function (o) { return !o.hidden; })) document.body.classList.remove('locked');
      if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
    }, 180);
  }
  $$('.overlay').forEach(function (ov) {
    ov.addEventListener('click', function (e) {
      if (e.target === ov || e.target.closest('[data-close]')) closeOverlay(ov);
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var open = $$('.overlay').filter(function (o) { return !o.hidden; }).pop();
    if (open) closeOverlay(open);
  });

  // ---------------- Options sheet ----------------
  var sheetProduct = null;
  function openOptions(product) {
    sheetProduct = product;
    var preset = CM.optionPresets[product.optionPreset] || CM.optionPresets.none;
    var sizeGroup = CM.hasSizes(product)
      ? '<fieldset class="opt-group"><legend>Size</legend><div class="choices">' + product.sizes.map(function (s, i) {
          return '<label class="choice"><input type="radio" name="opt-size" value="' + esc(s.name) + '"' + (i === 0 ? ' checked' : '') + '><span>' + esc(s.name) + ' · ' + fmt.peso(s.price) + '</span></label>';
        }).join('') + '</div></fieldset>'
      : '';
    var groups = sizeGroup + preset.groups.map(function (g) {
      var inputs = g.choices.map(function (c) {
        var type = g.type === 'multi' ? 'checkbox' : 'radio';
        var checked = g.type !== 'multi' && c === g.default ? ' checked' : '';
        return '<label class="choice"><input type="' + type + '" name="opt-' + g.id + '" value="' + esc(c) + '"' + checked + '><span>' + esc(c) + '</span></label>';
      }).join('');
      return '<fieldset class="opt-group"><legend>' + esc(g.name) + (g.note ? '<small>' + esc(g.note) + '</small>' : '') + '</legend><div class="choices">' + inputs + '</div></fieldset>';
    }).join('');
    $('#options-body').innerHTML =
      '<div class="sheet-media"><img src="' + esc(product.image) + '" alt="' + esc(product.name) + '"></div>' +
      '<div class="sheet-info"><h3 id="opt-title">' + esc(product.name) + '</h3>' +
      '<p class="price" id="opt-price">' + fmt.peso(CM.unitPrice(product, {})) + '</p><p class="desc">' + esc(product.description) + '</p>' + groups +
      '<div class="sheet-foot"><div class="qty" role="group" aria-label="Quantity"><button type="button" data-q="-1" aria-label="One less">−</button><output id="opt-qty">1</output><button type="button" data-q="1" aria-label="One more">+</button></div>' +
      '<button type="button" class="btn" id="opt-add">Add to cart · <span id="opt-total">' + fmt.peso(CM.unitPrice(product, {})) + '</span></button></div></div>';
    openOverlay($('#options-overlay'));
  }

  function sheetSize() { var r = $('input[name="opt-size"]:checked'); return r ? r.value : undefined; }
  function sheetPrices() {
    var unit = CM.unitPrice(sheetProduct, { size: sheetSize() });
    $('#opt-price').textContent = fmt.peso(unit);
    $('#opt-total').textContent = fmt.peso(Number($('#opt-qty').textContent) * unit);
  }
  $('#options-body').addEventListener('change', function (e) {
    if (e.target.name === 'opt-size') sheetPrices();
  });
  $('#options-body').addEventListener('click', function (e) {
    var q = e.target.closest('[data-q]');
    var out = $('#opt-qty');
    if (q) {
      var n = Math.max(1, Math.min(50, Number(out.textContent) + Number(q.dataset.q)));
      out.textContent = n;
      sheetPrices();
      $('[data-q="-1"]', this).disabled = n <= 1;
    }
    if (e.target.closest('#opt-add')) {
      var preset = CM.optionPresets[sheetProduct.optionPreset] || CM.optionPresets.none;
      var options = {};
      if (CM.hasSizes(sheetProduct)) options.size = sheetSize() || sheetProduct.sizes[0].name;
      preset.groups.forEach(function (g) {
        var checked = $$('input[name="opt-' + g.id + '"]:checked').map(function (i) { return i.value; });
        options[g.id] = g.type === 'multi' ? checked : (checked[0] || g.default);
      });
      if (!roomFor(sheetProduct, Number(out.textContent))) return;
      CM.cart.add(sheetProduct, options, Number(out.textContent));
      closeOverlay($('#options-overlay'));
      toast(Number(out.textContent) + ' × ' + sheetProduct.name + ' added');
    }
  });

  // ---------------- Cart ----------------
  function renderCart() {
    var items = CM.cart.items();
    var count = CM.cart.count();
    var total = fmt.peso(CM.cart.subtotal());
    $$('[data-cart-count]').forEach(function (el) { el.textContent = count; });
    $$('[data-cart-total]').forEach(function (el) { el.textContent = total; });
    $$('[data-cart-items-label]').forEach(function (el) { el.textContent = count ? '(' + count + (count === 1 ? ' item)' : ' items)') : ''; });
    $$('[data-cart-word]').forEach(function (el) { el.textContent = count === 1 ? 'item' : 'items'; });
    $('#open-cart').setAttribute('aria-label', 'Open cart, ' + count + (count === 1 ? ' item' : ' items'));
    $('#cart-bar').hidden = !count;

    var lines = $('#cart-lines');
    if (!items.length) {
      lines.innerHTML = '<div class="cart-empty"><b>Your cart is empty</b>Add a Coco Mogu or some noodles to get started.<div class="actions" style="justify-content:center"><button type="button" class="btn" data-close>Browse the menu</button></div></div>';
      $('#cart-foot').hidden = true;
    } else {
      $('#cart-foot').hidden = false;
      lines.innerHTML = items.map(function (x) {
        return '<div class="line"><img src="' + esc(x.image) + '" alt=""><div><h4>' + esc(x.name) + '</h4>' +
          (x.optionsText ? '<p class="opts">' + esc(x.optionsText) + '</p>' : '') +
          '<p class="unit">' + fmt.peso(x.price) + ' each</p>' +
          '<div class="line-actions"><div class="qty" role="group" aria-label="Quantity for ' + esc(x.name) + '">' +
          '<button type="button" data-line="' + esc(x.key) + '" data-d="-1" aria-label="One less"' + (x.qty <= 1 ? ' disabled' : '') + '>−</button>' +
          '<output>' + x.qty + '</output>' +
          '<button type="button" data-line="' + esc(x.key) + '" data-d="1" aria-label="One more">+</button></div>' +
          '<span class="line-total">' + fmt.peso(x.qty * x.price) + '</span>' +
          '<button type="button" class="remove" data-remove="' + esc(x.key) + '">Remove</button></div></div></div>';
      }).join('');
    }
    renderSummaries();
  }

  function renderSummaries() {
    var items = CM.cart.items();
    $$('[data-summary-lines]').forEach(function (box) {
      box.innerHTML = items.map(function (x) {
        return '<div class="mini"><img src="' + esc(x.image) + '" alt=""><div><b>' + x.qty + ' × ' + esc(x.name) + '</b>' +
          (x.optionsText ? '<small>' + esc(x.optionsText) + '</small>' : '') + '</div><b>' + fmt.peso(x.qty * x.price) + '</b></div>';
      }).join('');
    });
  }

  $('#cart-lines').addEventListener('click', function (e) {
    var d = e.target.closest('[data-d]');
    if (d) {
      var line = CM.cart.items().filter(function (x) { return x.key === d.dataset.line; })[0];
      if (line) CM.cart.setQty(line.key, line.qty + Number(d.dataset.d));
    }
    var r = e.target.closest('[data-remove]');
    if (r) CM.cart.remove(r.dataset.remove);
  });

  function bumpCart() {
    var b = $('#open-cart');
    b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
  }

  // ---------------- Checkout ----------------
  function setStep(n) {
    state.checkoutStep = n;
    $$('#checkout-overlay [data-step]').forEach(function (el) { el.hidden = Number(el.dataset.step) !== n; });
    $$('[data-step-dot]').forEach(function (el) { el.classList.toggle('on', Number(el.dataset.stepDot) <= n); });
    $('#checkout-overlay .checkout').scrollTop = 0;
  }

  function renderPayments() {
    $('#payment-methods').innerHTML = CM.payments.methods.map(function (m, i) {
      return '<label class="radio-card"><input type="radio" name="payment" value="' + m.id + '"' + (i === 0 ? ' checked' : '') + '>' +
        '<span><b>' + esc(m.label) + '</b>' +
        '<small>' + esc(m.description) + '</small></span></label>';
    }).join('');
  }

  function formValues() {
    var f = $('#checkout-form');
    var el = f.elements;
    return {
      name: el.namedItem('name').value.trim(),
      phone: el.namedItem('phone').value.trim(),
      fulfillment: (f.querySelector('input[name=fulfillment]:checked') || {}).value || 'pickup',
      address: el.namedItem('address').value.trim(),
      notes: el.namedItem('notes').value.trim(),
      payment: (f.querySelector('input[name=payment]:checked') || {}).value || 'gcash'
    };
  }

  function validate(v) {
    var problems = [];
    var name = $('#c-name'), phone = $('#c-phone'), address = $('#c-address');
    [name, phone, address].forEach(function (el) { el.removeAttribute('aria-invalid'); });
    if (!v.name) { problems.push('your full name'); name.setAttribute('aria-invalid', 'true'); }
    if ((v.phone.replace(/\D/g, '')).length < 10) { problems.push('a contact number (at least 10 digits)'); phone.setAttribute('aria-invalid', 'true'); }
    if (v.fulfillment === 'delivery' && !v.address) { problems.push('your delivery address'); address.setAttribute('aria-invalid', 'true'); }
    return problems;
  }

  function buildOrder(v) {
    var items = CM.cart.items().map(function (x) {
      return { productId: x.productId, name: x.name, image: x.image, price: x.price, qty: x.qty, options: x.options, optionsText: x.optionsText, lineTotal: x.qty * x.price };
    });
    var subtotal = items.reduce(function (s, i) { return s + i.lineTotal; }, 0);
    var fee = v.fulfillment === 'delivery' ? (Number(CM.config.delivery.fee) || 0) : 0;
    var d = new Date();
    var st = CM.hours.status(d);
    return {
      id: 'CM-' + fmt.ymd(d).replace(/-/g, '').slice(2) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase(),
      customer: { name: v.name, phone: v.phone },
      fulfillment: { type: v.fulfillment, address: v.fulfillment === 'delivery' ? v.address : '' },
      notes: v.notes,
      items: items,
      itemCount: items.reduce(function (s, i) { return s + i.qty; }, 0),
      subtotal: subtotal,
      deliveryFee: fee,
      total: subtotal + fee,
      payment: { method: v.payment, status: 'unpaid' },
      schedule: st.open ? 'now' : 'next-open',
      scheduledFor: st.open ? 'As soon as possible' : 'When we open (' + st.opensAt + ')'
    };
  }

  $('#go-checkout').addEventListener('click', function () {
    if (!CM.cart.count()) return;
    renderOpenStatus();
    closeOverlay($('#cart-overlay'));
    setStep(1);
    setTimeout(function () { openOverlay($('#checkout-overlay')); }, 190);
  });

  $('#checkout-form').addEventListener('input', function (e) {
    if (e.target.getAttribute('aria-invalid')) e.target.removeAttribute('aria-invalid');
  });

  $('#checkout-form').addEventListener('change', function (e) {
    if (e.target.name === 'fulfillment') $('#address-field').hidden = e.target.value !== 'delivery';
  });

  $('#checkout-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = formValues();
    var problems = validate(v);
    var err = $('#details-error');
    if (problems.length) {
      err.textContent = 'Please enter ' + problems.join(', ') + '.';
      err.hidden = false;
      return;
    }
    err.hidden = true;
    $('#r-customer').innerHTML = '<b>' + esc(v.name) + '</b> · ' + esc(v.phone) + '<br>' +
      (v.fulfillment === 'delivery' ? 'Delivery to ' + esc(v.address) : 'Pickup at our stall, 38 Sapphire - Franville V Street, Barangay 172') +
      (v.notes ? '<br><span class="optional">Instructions: ' + esc(v.notes) + '</span>' : '');
    var m = CM.payments.methods.filter(function (x) { return x.id === v.payment; })[0];
    $('#r-payment').innerHTML = '<b>' + esc(m.label) + '</b><br><span class="optional">' + esc(m.description) + '</span>';
    var st = CM.hours.status();
    $('#r-when').innerHTML = st.open ? '<b>As soon as possible</b><br><span class="optional">We’re open until 6 PM.</span>'
      : '<b>When we open, ' + esc(st.opensAt) + '</b><br><span class="optional">We’re closed now, so we’ll prepare your order when we open.</span>';
    $('#r-delivery-row').hidden = v.fulfillment !== 'delivery';
    var fee = v.fulfillment === 'delivery' ? (Number(CM.config.delivery.fee) || 0) : 0;
    $('#r-fee').textContent = fee ? fmt.peso(fee) : 'Free';
    $('#r-total').textContent = fmt.peso(CM.cart.subtotal() + fee);
    $('#place-error').hidden = true;
    setStep(2);
  });

  $$('#checkout-overlay [data-back]').forEach(function (b) { b.addEventListener('click', function () { setStep(1); }); });

  $('#place-order').addEventListener('click', function () {
    var btn = this;
    var v = formValues();
    if (!CM.cart.count()) return;
    if (CM.settings.paused) {
      var pe = $('#place-error'); pe.textContent = pausedText(); pe.hidden = false; return;
    }
    var order = buildOrder(v);
    btn.disabled = true;
    btn.textContent = 'Placing order…';
    $('#place-error').hidden = true;

    // 1) save to the database (checks stock), 2) email the shop, 3) payment placeholder
    CM.api.createOrder(order)
      .then(function (saved) {
        return CM.emailOrder(saved).then(function () { return saved; }, function (err) {
          if (saved.saved === 'cloud') return saved;   // it's in the dashboard even if the email fails
          throw err;
        });
      })
      .then(function (saved) { return CM.payments.start(saved).then(function () { return saved; }); })
      .then(function (saved) {
        $('#d-id').textContent = saved.id;
        $('#d-text').textContent = 'Salamat, ' + saved.customer.name.split(' ')[0] + '! We got your order (' + fmt.peso(saved.total) + ') and will contact you at ' +
          saved.customer.phone + ' to confirm.' + (saved.schedule === 'next-open' ? ' We’re closed now, so we’ll prepare it when we open (' + saved.scheduledFor.replace(/^.*\(|\)$/g, '') + ').' : '') +
          (saved.payment.method === 'gcash' ? '' : ' Please prepare cash for ' + (saved.fulfillment.type === 'delivery' ? 'delivery.' : 'pickup.'));
        var gc = $('#d-gcash');
        gc.hidden = saved.payment.method !== 'gcash';
        state.lastOrder = saved;
        $('#gcash-ref-form').reset(); clearShot(); $('#gcash-ref-form').hidden = false; $('#gcash-sent').hidden = true; $('#g-error').hidden = true;
        if (!gc.hidden) {
          $('#d-gcash-amount').textContent = fmt.peso(saved.total);
        }
        var canTrack = saved.saved === 'cloud';
        $('#d-track').hidden = !canTrack; $('#d-track-btn').hidden = !canTrack;
        if (canTrack) {
          var url = CM.trackUrl(saved);
          $('#d-track-link').href = url; $('#d-track-link').textContent = url.replace(/^https?:\/\//, '');
          $('#d-track-btn').href = url;
          $('#my-orders').hidden = false;
        }
        CM.cart.clear();
        $('#checkout-form').reset();
        $('#address-field').hidden = true;
        setStep(3);
      })
      .catch(function (err) {
        var e = $('#place-error');
        if (err && err.code === 'OUT_OF_STOCK') {
          var p = state.products.filter(function (x) { return x.id === err.productId; })[0];
          e.textContent = 'Sorry, ' + (p ? p.name : 'one item') + ' just sold out or has fewer left than your order. Please go back and change your cart.';
          CM.loadStock().then(renderMenu);
        } else {
          e.textContent = 'Sorry, we couldn’t send your order. Please check your internet and try again, or call/text us at ' + CM.config.phone + '.';
        }
        e.hidden = false;
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Place order';
      });
  });

  $('#order-again').addEventListener('click', function () {
    closeOverlay($('#checkout-overlay'));
    setTimeout(function () { location.hash = 'menu'; }, 200);
  });


  // ---------------- Feedback: stars, comment, ideas ----------------
  var fbRating = 0;
  function paintStars(n) {
    $$('#stars label').forEach(function (l, i) { l.classList.toggle('on', i < n); });
  }
  function setWord(n, picked) {
    var w = $('#star-word');
    w.textContent = n ? n + ' of 5 · ' + CM.starWords[n - 1] : 'Tap a star';
    w.classList.toggle('picked', !!picked);
  }
  $$('#stars input').forEach(function (inp) {
    inp.addEventListener('change', function () {
      fbRating = Number(this.value); paintStars(fbRating); setWord(fbRating, true);
      $('#fb-error').hidden = true;
    });
  });
  $$('#stars label').forEach(function (l, i) {
    l.addEventListener('mouseenter', function () { paintStars(i + 1); setWord(i + 1, false); });
  });
  $('#stars').addEventListener('mouseleave', function () { paintStars(fbRating); setWord(fbRating, !!fbRating); });

  $('#feedback-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var err = $('#fb-error'), btn = $('#fb-send');
    if (!fbRating) { err.textContent = 'Please tap a star to rate us.'; err.hidden = false; $('#fb-r5').focus(); return; }
    var fb = {
      rating: fbRating,
      comment: $('#fb-comment').value.trim().slice(0, 1000),
      idea: $('#fb-idea').value.trim().slice(0, 1000),
      name: $('#fb-name').value.trim().slice(0, 80),
      orderId: $('#fb-order').value || '',
      botcheck: $('#fb-bot').checked
    };
    if (fb.botcheck) return; // a bot filled the hidden box
    err.hidden = true; btn.disabled = true; btn.textContent = 'Sending…';
    var saved = false;
    var toCloud = CM.cloud.enabled()
      ? CM.cloud.addFeedback({ rating: fb.rating, comment: fb.comment || null, idea: fb.idea || null, name: fb.name || null, order_id: fb.orderId || null })
          .then(function () { saved = true; }).catch(function () {})
      : Promise.resolve();
    toCloud
      .then(function () { return CM.emailFeedback(fb).catch(function (e2) { if (!saved) throw e2; }); })
      .then(function () {
        $('#feedback-form').hidden = true; $('#fb-thanks').hidden = false;
        $('#fb-thanks').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      })
      .catch(function () { err.textContent = 'Sorry, we couldn’t send your feedback. Check your internet and try again.'; err.hidden = false; })
      .then(function () { btn.disabled = false; btn.textContent = 'Send feedback'; });
  });
  $('#fb-again').addEventListener('click', function () {
    $('#feedback-form').reset(); fbRating = 0; paintStars(0); setWord(0, false); $('#fb-order').value = '';
    $('#fb-thanks').hidden = true; $('#feedback-form').hidden = false;
  });
  $('#rate-order').addEventListener('click', function () {
    var o = state.lastOrder;
    $('#fb-order').value = o ? o.id : '';
    closeOverlay($('#checkout-overlay'));
    setTimeout(function () {
      var f = $('#feedback'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(function () { var s = $('#fb-r5'); if (s) s.focus({ preventScroll: true }); }, 500);
    }, 220);
  });


  // ---------------- Store settings, stock and pause ----------------
  function pausedText() {
    return 'We’re not taking online orders right now.' + (CM.settings.pausedMessage ? ' ' + CM.settings.pausedMessage : '') + ' You can call or text us at ' + CM.config.phone + '.';
  }
  function roomFor(p, adding) {
    if (CM.settings.paused) { toast(pausedText()); return false; }
    var left = CM.stockLeft(p.id);
    if (left === null) return true;
    var inCart = CM.cart.items().filter(function (x) { return x.productId === p.id; }).reduce(function (s, x) { return s + x.qty; }, 0);
    if (inCart + adding > left) {
      toast(left - inCart > 0 ? 'Sorry, only ' + (left - inCart) + ' more ' + p.name + ' left.' : 'Sorry, ' + p.name + ' is sold out' + (inCart ? ' (the rest are in your cart).' : '.'));
      return false;
    }
    return true;
  }
  function applySettingsToPage() {
    var c = CM.config, fee = Number(c.delivery.fee) || 0;
    var feeWord = fee ? fmt.peso(fee) + ' fee' : 'free';
    $$('[data-set="fee-word"]').forEach(function (el) { el.textContent = feeWord; });
    $$('[data-set="area"]').forEach(function (el) { el.textContent = c.delivery.area; });
    $$('[data-set="delivery-line"]').forEach(function (el) { el.textContent = (fee ? fmt.peso(fee) + ' delivery fee in ' : 'Free in ') + c.delivery.area; });
    $$('[data-set="gcash"]').forEach(function (el) { el.textContent = c.gcashNumber; });
    $$('[data-set="hours"]').forEach(function (el) { el.textContent = CM.hours.text(); });
    $$('[data-set="phone-link"]').forEach(function (el) { el.textContent = c.phone; el.href = 'tel:' + c.phone.replace(/\s/g, ''); });
    var gm = CM.payments.methods.filter(function (m) { return m.id === 'gcash'; })[0];
    if (gm) gm.description = 'After you order, send the total to GCash ' + c.gcashNumber + (CM.settings.gcashName ? ' (' + CM.settings.gcashName + ')' : '') + ', then send us the reference number.';
    var pb = $('#pause-banner');
    pb.hidden = !CM.settings.paused;
    if (CM.settings.paused) pb.textContent = pausedText();
    $('#go-checkout').disabled = !!CM.settings.paused;
    renderOpenStatus();
  }
  Promise.all([CM.loadSettings(), CM.loadStock()]).then(function () {
    applySettingsToPage();
    if (typeof renderPayments === 'function') renderPayments();
    if (state.products.length) renderMenu();
  });

  // ---------------- Open / closed status ----------------
  function renderOpenStatus() {
    var st = CM.hours.status();
    $$('[data-open-status]').forEach(function (el) {
      el.classList.toggle('is-open', st.open);
      el.classList.toggle('is-closed', !st.open);
      el.innerHTML = '<span class="dot" aria-hidden="true"></span><b>' + st.label + '</b> · ' + st.detail;
    });
    var note = $('#closed-note');
    if (note) {
      note.hidden = st.open;
      note.innerHTML = '<b>We’re closed right now.</b> You can still order. We’ll prepare it when we open, ' + st.opensAt + '.';
    }
  }
  renderOpenStatus();
  setInterval(renderOpenStatus, 60000);

  // ---- GCash payment details: reference number and/or screenshot ----
  var shotFile = null;
  var cloudOn = CM.cloud.enabled();
  $('#g-shot-field').hidden = !cloudOn;
  function clearShot() {
    shotFile = null; $('#g-shot').value = '';
    $('#g-shot-preview').hidden = true; $('#g-shot-pick').hidden = false;
    var img = $('#g-shot-img'); if (img.src) { URL.revokeObjectURL(img.src); img.removeAttribute('src'); }
  }
  $('#g-shot').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    if (!/^image\//.test(f.type)) { $('#g-error').textContent = 'Please choose a photo or screenshot.'; $('#g-error').hidden = false; this.value = ''; return; }
    shotFile = f; $('#g-error').hidden = true; $('#g-ref').removeAttribute('aria-invalid');
    $('#g-shot-img').src = URL.createObjectURL(f);
    $('#g-shot-preview').hidden = false; $('#g-shot-pick').hidden = true;
  });
  $('#g-shot-remove').addEventListener('click', clearShot);

  $('#gcash-ref-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var o = state.lastOrder; if (!o) return;
    var input = $('#g-ref'), err = $('#g-error'), btn = $('#g-send');
    var ref = input.value.replace(/[\s-]/g, '');
    var gname = $('#g-name').value.trim();
    input.removeAttribute('aria-invalid');
    function fail(msg) { err.textContent = msg; err.hidden = false; }
    if (!ref && !shotFile) {
      input.setAttribute('aria-invalid', 'true');
      return fail(cloudOn ? 'Please enter your GCash reference number or add a screenshot.' : 'Please enter the reference number from your GCash receipt.');
    }
    if (ref && !/^\d{8,20}$/.test(ref)) { input.setAttribute('aria-invalid', 'true'); input.focus(); return fail('The reference number should be numbers only. Please check your GCash receipt.'); }
    err.hidden = true; btn.disabled = true; btn.textContent = 'Sending…';

    var savedToCloud = false;
    var cloudStep = !cloudOn ? Promise.resolve(null) :
      (shotFile ? CM.compressImage(shotFile).then(function (blob) { return CM.cloud.uploadProof(o.id, blob); }) : Promise.resolve(null))
        .then(function (path) {
          return CM.cloud.addPayment({
            order_id: o.id, customer_name: o.customer.name, customer_phone: o.customer.phone,
            amount: o.total, reference_no: ref || null, gcash_name: gname || null, screenshot_path: path
          }).then(function () { savedToCloud = true; return path; });
        });

    cloudStep
      .then(function (path) {
        // Email alert (best effort once it's saved in the dashboard)
        var note = path ? 'Saved in your admin dashboard → Payments' : 'None';
        return CM.emailPaymentRef(o, ref, gname, note).catch(function (e2) { if (!savedToCloud) throw e2; });
      })
      .then(function () { return CM.api.setPaymentReference(o.id, ref || '(screenshot)', gname); })
      .then(function () {
        $('#g-sent-text').textContent = (ref ? 'Ref. ' + ref + (shotFile ? ' and your screenshot' : '') : 'Your screenshot') + ' reached us. We’ll check your GCash payment and confirm your order.' +
          (o.saved === 'cloud' ? ' Your tracking page will show “Payment verified” once we’ve checked it.' : '');
        $('#gcash-ref-form').hidden = true; $('#gcash-sent').hidden = false;
      })
      .catch(function (e3) {
        var tooBig = e3 && (e3.status === 413 || /size|large/i.test(e3.message || ''));
        fail(tooBig ? 'That screenshot is too large. Please try a smaller one.'
          : 'Sorry, we couldn’t send it. Check your internet and try again, or text it to us at ' + CM.config.phone + '.');
      })
      .then(function () { btn.disabled = false; btn.textContent = 'Send payment details'; });
  });
  $('#g-ref').addEventListener('input', function () { this.removeAttribute('aria-invalid'); });

  $('#d-track-copy').addEventListener('click', function () {
    var url = $('#d-track-link').href, btn = this;
    var done = function () { btn.textContent = 'Copied!'; setTimeout(function () { btn.textContent = 'Copy link'; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { prompt('Copy your tracking link:', url); });
    else prompt('Copy your tracking link:', url);
  });
  if (CM.myOrders().length) $('#my-orders').hidden = false;
  $('#d-gcash-copy').addEventListener('click', function () {
    var num = CM.config.gcashNumber.replace(/\s/g, ''), btn = this;
    var done = function () { btn.textContent = 'Copied!'; setTimeout(function () { btn.textContent = 'Copy number'; }, 1800); };
    if (navigator.clipboard) navigator.clipboard.writeText(num).then(done, done); else done();
  });

  // ---------------- Toast ----------------
  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    t.innerHTML = '<span>' + esc(msg) + '</span><button type="button">View cart</button>';
    t.hidden = false;
    $('button', t).onclick = function () { t.hidden = true; openOverlay($('#cart-overlay')); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  // ---------------- Events ----------------
  $('#category-tabs').addEventListener('click', function (e) {
    var t = e.target.closest('[data-cat]');
    if (!t) return;
    state.activeCat = t.dataset.cat;
    renderTabs();
    renderMenu();
  });
  $('#menu-list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-add]');
    if (!b) return;
    var p = state.products.filter(function (x) { return x.id === b.dataset.add; })[0];
    if (!p || !p.available) return;
    var preset = CM.optionPresets[p.optionPreset] || CM.optionPresets.none;
    if (preset.groups.length || CM.hasSizes(p)) openOptions(p);
    else if (roomFor(p, 1)) { CM.cart.add(p, {}, 1); toast('1 × ' + p.name + ' added'); }
  });
  $('#open-cart').addEventListener('click', function () { openOverlay($('#cart-overlay')); });
  $('#cart-bar').addEventListener('click', function () { openOverlay($('#cart-overlay')); });
  window.addEventListener('scroll', function () { $('.site-header').classList.toggle('scrolled', window.scrollY > 8); }, { passive: true });

  CM.cart.onChange(function () { renderCart(); bumpCart(); });
  // Keep tabs in sync (cart or menu edited in another tab, e.g. the admin page)
  window.addEventListener('storage', function (e) {
    if (!e.key) return;
    if (e.key.indexOf('cm.v1.cart') === 0) renderCart();
    if (e.key.indexOf('cm.v1.products') === 0 || e.key.indexOf('cm.v1.categories') === 0) loadMenu();
  });

  renderPayments();
  renderCart();
  loadMenu();
})();
