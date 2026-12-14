/* =====================================================================
   Coco Mogu and Fried Noodles — shared data layer  (js/store.js)
   ---------------------------------------------------------------------
   Used by BOTH the customer site (index.html) and the admin dashboard
   (admin.html). Everything is stored in the browser (localStorage) for
   now. Every function in CM.api returns a Promise, so when the backend
   exists you only replace the bodies of these functions with fetch()
   calls — the pages that use them do not need to change.

   Data structures (keep these the same in the future database):

   Product  { id, name, category, price, description, image,
              available, optionPreset: 'drink' | 'noodles' | 'none', sort }
   Order    { id, source: 'website', createdAt (ISO),
              customer: { name, phone },
              fulfillment: { type: 'pickup' | 'delivery', address },
              notes, items: [OrderItem], itemCount, subtotal, total,
              payment: { method: 'gcash' | 'cod', status: 'unpaid' | 'paid' },
              status: 'pending' | 'confirmed' | 'preparing' | 'ready'
                      | 'completed' | 'cancelled',
              history: [{ status, at }] }
   OrderItem { productId, name, image, price, qty, options: {group: value},
               optionsText, lineTotal }
   Expense  { id, source: 'admin', name, category, amount,
              date (YYYY-MM-DD), notes }
   ===================================================================== */

(function () {
  'use strict';

  // ---------- Settings ----------
  var CONFIG = {
    shopName: 'Coco Mogu and Fried Noodles',
    orderEmail: 'natejoaquinaguisanda@gmail.com',
    ownerEmail: 'natejoaquinaguisanda@gmail.com',
    web3formsKey: '9dc47679-23e3-4d6e-a96d-d63c253fdbb9',
    web3formsUrl: 'https://api.web3forms.com/submit',
    phone: '0994 040 1443',
    gcashNumber: '0994 040 1443',
    // Store hours in Philippine time (24-hour clock)
    hours: { open: 10, close: 18 },
    delivery: { fee: 0, area: 'Barangay 172 and nearby streets' },
    // Supabase: private storage for GCash payments and screenshots.
    // url looks like https://xxxx.supabase.co, key starts with sb_publishable_ (safe to publish).
    supabase: { url: 'https://oskyqzneeokorcwxxgvv.supabase.co', key: 'sb_publishable_Vcm5yYhkiG0NqdFCqsT0jA_PZqPe0rf', bucket: 'gcash-proofs', table: 'gcash_payments' },
    // Where the live menu is published (GitHub Pages repository)
    github: { owner: 'Nateman1829', repo: 'coconoodles', branch: 'main', menuPath: 'data/menu.json', imageDir: 'images/menu' }
  };

  var KEYS = {
    products: 'cm.v1.products',
    categories: 'cm.v1.categories',
    orders: 'cm.v1.orders',
    expenses: 'cm.v1.expenses',
    cart: 'cm.v1.cart',
    demoCleared: 'cm.v1.demoCleared',
    cloudSession: 'cm.v1.cloudSession',
    menuDirty: 'cm.v1.menuDirty',
    githubToken: 'cm.v1.githubToken'
  };

  // ---------- Safe browser storage ----------
  var memory = {};
  function read(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return key in memory ? memory[key] : fallback;
    }
  }
  function write(key, value) {
    memory[key] = value;
    try { window.localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function later(value) { return Promise.resolve(clone(value)); }
  function uid(prefix) {
    return prefix + Date.now().toString(36).slice(-5).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
  }

  // ---------- Product options ----------
  var OPTION_PRESETS = {
    drink: {
      label: 'Drink options (ice, nata de coco)',
      groups: [
        { id: 'ice', name: 'Ice', type: 'single', choices: ['Regular ice', 'Less ice', 'More ice', 'No ice'], default: 'Regular ice', note: '₱0' },
        { id: 'nata', name: 'Nata de coco', type: 'single', choices: ['With nata de coco', 'Without nata de coco'], default: 'With nata de coco', note: '₱0' }
      ]
    },
    noodles: {
      label: 'Noodle options (sauces, chili garlic, utensils)',
      groups: [
        { id: 'sauce', name: 'Sauce', type: 'multi', choices: ['BBQ', 'Oyster', 'Teriyaki', 'Peanut'], note: 'Optional · ₱0 · mix as many as you like' },
        { id: 'chili', name: 'Chili garlic', type: 'single', choices: ['No chili garlic', 'Add chili garlic'], default: 'No chili garlic', note: '₱0' },
        { id: 'utensils', name: 'Utensils', type: 'single', choices: ['Spoon and fork', 'Chopsticks'], default: 'Spoon and fork', note: '₱0' }
      ]
    },
    takoyaki: {
      label: 'Takoyaki options (bonito flakes)',
      groups: [
        { id: 'bonito', name: 'Bonito flakes', type: 'single', choices: ['With bonito flakes', 'Without bonito flakes'], default: 'With bonito flakes', note: '₱0' }
      ]
    },
    none: { label: 'No options', groups: [] }
  };

  // ---------- Sizes (optional, per product): [{ name: '28 pcs', price: 300 }, …] ----------
  function hasSizes(p) { return !!(p && p.sizes && p.sizes.length); }
  function unitPrice(p, options) {
    if (!hasSizes(p)) return Number(p.price) || 0;
    var pick = options && options.size;
    var s = p.sizes.filter(function (x) { return x.name === pick; })[0] || p.sizes[0];
    return Number(s.price) || 0;
  }
  function priceLabel(p) {
    if (!hasSizes(p)) return format.peso(p.price);
    var prices = p.sizes.map(function (x) { return Number(x.price) || 0; });
    var low = Math.min.apply(null, prices), high = Math.max.apply(null, prices);
    return low === high ? format.peso(low) : format.peso(low) + ' – ' + format.peso(high);
  }

  function optionsText(options, presetId) {
    var preset = OPTION_PRESETS[presetId] || OPTION_PRESETS.none;
    return (options && options.size ? [options.size] : []).concat(preset.groups.map(function (g) {
      var v = options[g.id];
      if (g.type === 'multi') return v && v.length ? v.join(' + ') + ' sauce' : 'No sauce';
      return v || g.default || '';
    })).filter(Boolean).join(', ');
  }

  // ---------- Default menu ----------
  var DEFAULT_CATEGORIES = ['Coco Mogu', 'Fried Noodles', 'Takoyaki'];
  var DEFAULT_PRODUCTS = [
    { id: 'p-cucumber-lemon', name: 'Coco Mogu Cucumber Lemon', category: 'Coco Mogu', price: 50,
      description: 'Cool cucumber with a squeeze of lemon.',
      image: 'images/menu/coco-cucumber-lemon.jpg', available: true, optionPreset: 'drink', sort: 1 },
    { id: 'p-lychee', name: 'Coco Mogu Lychee', category: 'Coco Mogu', price: 50,
      description: 'With real fresh lychee fruit.',
      image: 'images/menu/coco-lychee.jpg', available: true, optionPreset: 'drink', sort: 2 },
    { id: 'p-strawberry', name: 'Coco Mogu Strawberry', category: 'Coco Mogu', price: 50,
      description: 'With real strawberry fruit.',
      image: 'images/menu/coco-strawberry.jpg', available: true, optionPreset: 'drink', sort: 3 },
    { id: 'p-hk-noodles', name: 'HK-Style Fried Noodles with Siomai', category: 'Fried Noodles', price: 60,
      description: 'Hong Kong-style fried noodles topped with steamed siomai. With or without sauce.',
      image: 'images/menu/hk-noodles-steamed-siomai.jpg', available: true, optionPreset: 'noodles', sort: 4 },
    { id: 'p-takoyaki', name: 'Takoyaki', category: 'Takoyaki', price: 300,
      sizes: [{ name: '28 pcs', price: 300 }, { name: '52 pcs', price: 580 }],
      description: 'Golden takoyaki balls drizzled with takoyaki sauce and creamy Japanese mayo, sprinkled with seaweed flakes and topped with pork floss. Choose with or without bonito flakes.',
      image: 'images/menu/takoyaki-tray.jpg', available: true, optionPreset: 'takoyaki', sort: 5 }
  ];

  // ---------- Order status workflow ----------
  var STATUSES = [
    { id: 'pending', label: 'Pending' },
    { id: 'confirmed', label: 'Confirmed' },
    { id: 'preparing', label: 'Preparing' },
    { id: 'ready', label: 'Ready for Pickup / Out for Delivery' },
    { id: 'completed', label: 'Completed' },
    { id: 'cancelled', label: 'Cancelled' }
  ];
  function statusLabel(status, fulfillmentType) {
    if (status === 'ready') return fulfillmentType === 'delivery' ? 'Out for Delivery' : 'Ready for Pickup';
    var s = STATUSES.filter(function (x) { return x.id === status; })[0];
    return s ? s.label : status;
  }
  var NEXT_STATUS = { pending: 'confirmed', confirmed: 'preparing', preparing: 'ready', ready: 'completed' };

  // ---------- Payment methods ----------
  // GCash is listed but not processed yet. When the backend is ready,
  // put the real GCash flow (QR / payment link + verification) inside
  // CM.payments.start() and set gcash.enabledOnline to true.
  var PAYMENT_METHODS = [
    { id: 'gcash', label: 'GCash', description: 'After you order, send the total to GCash 0994 040 1443, then text us the reference number.', enabledOnline: false },
    { id: 'cod', label: 'Cash on delivery / pickup', description: 'Pay in cash when you receive or pick up your order.', enabledOnline: false }
  ];
  function paymentLabel(id) {
    var m = PAYMENT_METHODS.filter(function (x) { return x.id === id; })[0];
    return m ? m.label : id;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function ensureSeeded() {
    if (!read(KEYS.products, null)) write(KEYS.products, clone(DEFAULT_PRODUCTS));
    // Menu update: the noodles come with steamed siomai (new photo).
    var saved = read(KEYS.products, []);
    var changed = false;
    saved.forEach(function (p) {
      if (p.description && p.description.indexOf('fried siomai') >= 0) { p.description = p.description.replace('fried siomai', 'steamed siomai'); changed = true; }
      if (p.image === 'images/menu/hk-noodles-siomai.jpg') { p.image = 'images/menu/hk-noodles-steamed-siomai.jpg'; changed = true; }
      if (p.image === 'images/menu/takoyaki.jpg') { p.image = 'images/menu/takoyaki-tray.jpg'; changed = true; }
      if (p.description === 'Sweet strawberry jam.') { p.description = 'With real strawberry fruit.'; changed = true; }
    });
    if (changed) write(KEYS.products, saved);
    if (!read(KEYS.categories, null)) write(KEYS.categories, DEFAULT_CATEGORIES.slice());
    // Sample (demo) orders and expenses were removed. Clear any left in this browser.
    if (!read(KEYS.demoCleared, false)) {
      write(KEYS.orders, read(KEYS.orders, []).filter(function (o) { return o.source !== 'demo'; }));
      write(KEYS.expenses, read(KEYS.expenses, []).filter(function (e) { return e.source !== 'demo'; }));
      try { localStorage.removeItem('cm.v1.demoSeeded'); localStorage.removeItem('cm.admin.includeDemo'); } catch (e) {}
      write(KEYS.demoCleared, true);
    }
  }

  // ---------- Published menu (data/menu.json on the website) ----------
  // The shop shows the PUBLISHED menu to every customer.
  // The admin edits a DRAFT in this browser, then publishes it.
  var published = null;
  function fetchPublished() {
    if (!window.fetch) return Promise.resolve(null);
    // The admin (with a GitHub token) reads the menu straight from GitHub, so a publish
    // shows up right away. Customers read the website copy, which updates in 1–2 minutes.
    var fromGitHub = read(KEYS.githubToken, '')
      ? gh('/contents/' + CONFIG.github.menuPath + '?ref=' + CONFIG.github.branch + '&t=' + Date.now()).then(function (r) {
          if (!r.ok || !r.data || !r.data.content) throw new Error('no menu');
          return JSON.parse(decodeURIComponent(escape(atob(r.data.content.replace(/\s/g, '')))));
        })
      : Promise.reject(new Error('no token'));
    return fromGitHub.catch(function () {
      return fetch(CONFIG.github.menuPath + '?v=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('no menu'); return r.json(); });
    })
      .then(function (m) {
        if (!m || !Array.isArray(m.products)) throw new Error('bad menu');
        published = { categories: m.categories || DEFAULT_CATEGORIES.slice(), products: m.products, updatedAt: m.updatedAt || null };
        return published;
      })
      .catch(function () { return null; });
  }
  function menuKey(p) {
    return JSON.stringify([p.name, p.category, Number(p.price), p.description, p.image, !!p.available, p.optionPreset, p.sort || 0, p.sizes || []]);
  }
  function diffMenu(draftProducts, draftCats, pub) {
    var changes = [];
    var pubMap = {};
    (pub ? pub.products : []).forEach(function (p) { pubMap[p.id] = p; });
    draftProducts.forEach(function (p) {
      var old = pubMap[p.id];
      if (!old) changes.push({ type: 'added', name: p.name });
      else if (menuKey(old) !== menuKey(p)) changes.push({ type: 'edited', name: p.name });
      delete pubMap[p.id];
    });
    Object.keys(pubMap).forEach(function (id) { changes.push({ type: 'removed', name: pubMap[id].name }); });
    if (pub && JSON.stringify(pub.categories) !== JSON.stringify(draftCats)) changes.push({ type: 'categories', name: 'Categories' });
    return changes;
  }
  function markDirty() { write(KEYS.menuDirty, true); }

  // ---------- API (swap these for fetch() calls later) ----------
  var api = {
    // Live menu that customers see (falls back to the draft/default menu
    // when the menu file cannot be loaded, e.g. when opened as a local file).
    getPublishedMenu: function () {
      return fetchPublished().then(function (m) {
        if (m) return clone(m);
        ensureSeeded();
        return { categories: read(KEYS.categories, DEFAULT_CATEGORIES), products: read(KEYS.products, DEFAULT_PRODUCTS), fallback: true };
      });
    },
    // Admin: make sure the draft starts from the live menu, unless it has unpublished edits.
    syncDraft: function () {
      ensureSeeded();
      return fetchPublished().then(function (m) {
        if (m && !read(KEYS.menuDirty, false)) {
          write(KEYS.products, clone(m.products));
          write(KEYS.categories, clone(m.categories));
        }
        return later({ live: !!m, dirty: !!read(KEYS.menuDirty, false) });
      });
    },
    menuChanges: function () {
      if (!published) return later([]);
      return later(diffMenu(read(KEYS.products, []), read(KEYS.categories, []), published));
    },
    discardMenuChanges: function () {
      return fetchPublished().then(function (m) {
        write(KEYS.products, clone(m ? m.products : DEFAULT_PRODUCTS));
        write(KEYS.categories, clone(m ? m.categories : DEFAULT_CATEGORIES));
        write(KEYS.menuDirty, false);
        return true;
      });
    },

    // Products (the admin's draft menu)
    listProducts: function () {
      ensureSeeded();
      var list = read(KEYS.products, DEFAULT_PRODUCTS);
      list.sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); });
      return later(list);
    },
    saveProduct: function (product) {
      ensureSeeded();
      var list = read(KEYS.products, []);
      var p = clone(product);
      if (!p.id) { p.id = uid('p-'); p.sort = list.length + 1; }
      p.price = Math.max(0, Number(p.price) || 0);
      var i = list.findIndex(function (x) { return x.id === p.id; });
      if (i >= 0) list[i] = p; else list.push(p);
      if (!write(KEYS.products, list)) return Promise.reject(new Error('Storage is full. Try a smaller image.'));
      markDirty();
      return later(p);
    },
    deleteProduct: function (id) {
      var list = read(KEYS.products, []).filter(function (x) { return x.id !== id; });
      write(KEYS.products, list);
      markDirty();
      return later(true);
    },
    resetMenu: function () {
      write(KEYS.products, clone(DEFAULT_PRODUCTS));
      write(KEYS.categories, DEFAULT_CATEGORIES.slice());
      markDirty();
      return later(true);
    },

    // Categories
    listCategories: function () { ensureSeeded(); return later(read(KEYS.categories, DEFAULT_CATEGORIES)); },
    saveCategories: function (cats) { write(KEYS.categories, cats); markDirty(); return later(cats); },

    // Orders
    listOrders: function () {
      ensureSeeded();
      var local = read(KEYS.orders, []);
      var sortNewest = function (l) { l.sort(function (a, b) { return b.createdAt < a.createdAt ? -1 : 1; }); return l; };
      if (!cloudReady()) return later(sortNewest(local));
      // Signed-in owner: every order from every phone comes from the database,
      // plus any older orders saved only in this browser.
      return cloud.listOrders().then(function (rows) {
        var list = rows.map(orderFromRow), seen = {};
        list.forEach(function (o) { seen[o.id] = true; });
        cloudOrderIds = seen;
        local.forEach(function (o) { if (!seen[o.id]) list.push(o); });
        return sortNewest(list);
      }).catch(function () { return sortNewest(local); });
    },
    createOrder: function (order) {
      ensureSeeded();
      var list = read(KEYS.orders, []);
      var o = clone(order);
      var d = new Date();
      o.id = o.id || 'CM-' + ymd(d).replace(/-/g, '').slice(2) + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
      o.source = 'website';
      o.createdAt = d.toISOString();
      o.status = 'pending';
      o.history = [{ status: 'pending', at: o.createdAt }];
      o.trackToken = o.trackToken || newToken();
      var keep = function () { list.push(o); write(KEYS.orders, list); if (o.saved === 'cloud') rememberMyOrder(o); return o; };
      if (!cloud.enabled()) return later(keep());
      // Save to the database first: it checks stock and refuses items that just sold out
      var row = orderToRow(o);
      var insert = function (r) {
        return cloud.insertOrder(r).catch(function (err) {
          // Database not updated yet (newer columns missing)? Save the order without them.
          if (/column/i.test((err && err.message) || '') && (r.track_token !== undefined || r.delivery_fee !== undefined)) {
            var lean = Object.assign({}, r); delete lean.track_token; delete lean.delivery_fee;
            return cloud.insertOrder(lean).then(function () { o.trackToken = null; });
          }
          throw err;
        });
      };
      return insert(row).then(function () { o.saved = 'cloud'; return keep(); }, function (err) {
        var m = /OUT_OF_STOCK:([\w-]+)/.exec((err && err.message) || '');
        if (m) { var e = new Error('Out of stock'); e.code = 'OUT_OF_STOCK'; e.productId = m[1]; throw e; }
        return keep();   // database unreachable: the order email still reaches the shop
      });
    },
    updateOrderStatus: function (id, status) {
      if (cloudReady() && cloudOrderIds[id]) {
        return cloud.getOrder(id).then(function (row) {
          var history = (row.history || []).concat([{ status: status, at: new Date().toISOString() }]);
          var patch = { status: status, history: history };
          if (status === 'completed') patch.payment_status = 'paid';
          return cloud.patchOrder(id, patch).then(function () { return orderFromRow(Object.assign(row, patch)); });
        });
      }
      var list = read(KEYS.orders, []);
      var o = list.filter(function (x) { return x.id === id; })[0];
      if (!o) return Promise.reject(new Error('Order not found'));
      o.status = status;
      o.history = (o.history || []).concat([{ status: status, at: new Date().toISOString() }]);
      if (status === 'completed') o.payment.status = 'paid';
      write(KEYS.orders, list);
      return later(o);
    },
    setPaymentReference: function (id, ref, gname) {
      var list = read(KEYS.orders, []);
      var o = list.filter(function (x) { return x.id === id; })[0];
      if (!o) return later(null);
      o.payment.reference = ref;
      if (gname) o.payment.senderName = gname;
      o.payment.referenceAt = new Date().toISOString();
      write(KEYS.orders, list);
      return later(o);
    },
    setPaymentStatus: function (id, payStatus) {
      if (cloudReady() && cloudOrderIds[id]) return cloud.patchOrder(id, { payment_status: payStatus }).then(function () { return true; });
      var list = read(KEYS.orders, []);
      var o = list.filter(function (x) { return x.id === id; })[0];
      if (!o) return Promise.reject(new Error('Order not found'));
      o.payment.status = payStatus;
      write(KEYS.orders, list);
      return later(o);
    },

    // Expenses
    listExpenses: function () {
      ensureSeeded();
      var sortByDate = function (l) { l.sort(function (a, b) { return b.date < a.date ? -1 : b.date > a.date ? 1 : 0; }); return l; };
      var local = read(KEYS.expenses, []);
      if (!cloudReady()) return later(sortByDate(local));
      // Only the owner's browser moves old local expenses into the database
      if (!cloud.isOwner()) local = [];
      // Move expenses saved only in this browser into the database (once), then read them all from there
      var moveLocal = local.reduce(function (p, e) {
        return p.then(function () {
          return cloud.insertExpense(expenseToRow(e)).then(function () {
            write(KEYS.expenses, read(KEYS.expenses, []).filter(function (x) { return x.id !== e.id; }));
          });
        });
      }, Promise.resolve());
      return moveLocal.catch(function () {}).then(function () { return cloud.listExpenses(); })
        .then(function (rows) { return sortByDate(rows.map(expenseFromRow).concat(cloud.isOwner() ? read(KEYS.expenses, []) : [])); })
        .catch(function () { return sortByDate(read(KEYS.expenses, [])); });
    },
    addExpense: function (exp) {
      if (cloudReady()) {
        var row = expenseToRow(Object.assign({}, exp, { amount: Math.round(Math.max(0, Number(exp.amount) || 0) * 100) / 100 }));
        return cloud.insertExpense(row).then(function (rows) { return expenseFromRow((rows && rows[0]) || row); });
      }
      var list = read(KEYS.expenses, []);
      var e = clone(exp);
      e.id = uid('EXP-');
      e.source = 'admin';
      e.amount = Math.round(Math.max(0, Number(e.amount) || 0) * 100) / 100;
      list.push(e);
      write(KEYS.expenses, list);
      return later(e);
    },
    deleteExpense: function (id) {
      if (cloudReady() && /^db-/.test(id)) return cloud.deleteExpense(id.slice(3)).then(function () { return true; });
      write(KEYS.expenses, read(KEYS.expenses, []).filter(function (e) { return e.id !== id; }));
      return later(true);
    }
  };


  // ---------- Database row <-> app shapes (orders, expenses) ----------
  var cloudOrderIds = {};
  function cloudReady() { return cloud.enabled() && !!cloud.session(); }
  function orderToRow(o) {
    return {
      id: o.id, created_at: o.createdAt,
      customer_name: String(o.customer.name || '').slice(0, 80), customer_phone: String(o.customer.phone || '').slice(0, 30),
      fulfillment: o.fulfillment.type === 'delivery' ? 'delivery' : 'pickup',
      address: o.fulfillment.type === 'delivery' ? String(o.fulfillment.address || '').slice(0, 300) : null,
      notes: o.notes ? String(o.notes).slice(0, 500) : null,
      payment_method: o.payment.method === 'gcash' ? 'gcash' : 'cod', payment_status: 'unpaid', status: 'pending',
      total: o.total, delivery_fee: o.deliveryFee || 0, scheduled_for: o.scheduledFor || null, history: o.history || [],
      track_token: o.trackToken || null,
      items: (o.items || []).map(function (i) {
        return { productId: i.productId, name: i.name, price: i.price, qty: i.qty, options: i.options || {}, optionsText: i.optionsText || '', lineTotal: i.lineTotal };
      })
    };
  }
  function orderFromRow(r) {
    var items = Array.isArray(r.items) ? r.items : [];
    return {
      id: r.id, source: 'website', createdAt: r.created_at, status: r.status,
      history: Array.isArray(r.history) && r.history.length ? r.history : [{ status: 'pending', at: r.created_at }],
      customer: { name: r.customer_name || '', phone: r.customer_phone || '' },
      fulfillment: { type: r.fulfillment, address: r.address || '' },
      notes: r.notes || '', items: items,
      itemCount: items.reduce(function (s, i) { return s + (Number(i.qty) || 0); }, 0),
      subtotal: (Number(r.total) || 0) - (Number(r.delivery_fee) || 0), deliveryFee: Number(r.delivery_fee) || 0, total: Number(r.total) || 0,
      trackToken: r.track_token || null,
      payment: { method: r.payment_method, status: r.payment_status },
      schedule: r.scheduled_for && r.scheduled_for !== 'As soon as possible' ? 'next-open' : 'now',
      scheduledFor: r.scheduled_for || 'As soon as possible'
    };
  }
  function expenseToRow(e) {
    return { name: String(e.name || '').slice(0, 120), category: e.category ? String(e.category).slice(0, 60) : null,
      amount: Math.round(Math.max(0, Number(e.amount) || 0) * 100) / 100, spent_on: e.date, notes: e.notes ? String(e.notes).slice(0, 500) : null };
  }
  function expenseFromRow(r) {
    return { id: 'db-' + r.id, source: 'admin', name: r.name, category: r.category || '', amount: Number(r.amount) || 0, date: r.spent_on, notes: r.notes || '' };
  }



  // ---------- Order tracking (customer side) ----------
  var MY_ORDERS_KEY = 'cm.v1.myOrders';
  function newToken() {
    var a = new Uint8Array(16);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256); }
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function trackUrl(o) {
    var u = new URL('track.html', location.href);
    u.search = '?o=' + encodeURIComponent(o.id) + (o.trackToken ? '&t=' + encodeURIComponent(o.trackToken) : '');
    u.hash = '';
    return u.toString();
  }
  function myOrders() { return read(MY_ORDERS_KEY, []); }
  function rememberMyOrder(o) {
    var l = myOrders().filter(function (x) { return x.id !== o.id; });
    l.unshift({ id: o.id, t: o.trackToken, at: o.createdAt, total: o.total, n: o.itemCount || 0 });
    write(MY_ORDERS_KEY, l.slice(0, 10));
  }
  // ---------- Store settings (from the database; defaults are in CONFIG) ----------
  var settings = { paused: false, pausedMessage: '', gcashName: '', loaded: false };
  function applySettings(r) {
    if (!r) return settings;
    CONFIG.hours.open = Number(r.open_hour); CONFIG.hours.close = Number(r.close_hour);
    CONFIG.phone = r.phone || CONFIG.phone; CONFIG.gcashNumber = r.gcash_number || CONFIG.gcashNumber;
    CONFIG.delivery.area = r.delivery_area || CONFIG.delivery.area; CONFIG.delivery.fee = Number(r.delivery_fee) || 0;
    settings.paused = !!r.orders_paused; settings.pausedMessage = r.paused_message || ''; settings.gcashName = r.gcash_name || '';
    settings.loaded = true; settings.row = r;
    return settings;
  }
  function loadSettings() {
    if (!cloud.enabled()) return Promise.resolve(settings);
    return cloud.getSettings().then(applySettings).catch(function () { return settings; });
  }
  // Stock: { productId: { qty, low_at, tracked } }
  var stock = {};
  function loadStock() {
    if (!cloud.enabled()) return Promise.resolve(stock);
    return cloud.listStock().then(function (rows) {
      stock = {}; (rows || []).forEach(function (r) { stock[r.product_id] = { qty: r.qty, low_at: r.low_at, tracked: r.tracked }; });
      return stock;
    }).catch(function () { return stock; });
  }
  function stockLeft(productId) {   // null = not tracked (unlimited)
    var s = stock[productId];
    return s && s.tracked ? s.qty : null;
  }

  // ---------- Cart (this browser only) ----------
  var listeners = [];
  function cartItems() { return read(KEYS.cart, []); }
  function saveCart(items) { write(KEYS.cart, items); listeners.forEach(function (fn) { fn(items); }); }
  function lineKey(productId, options) { return productId + '|' + JSON.stringify(options); }

  var cart = {
    items: cartItems,
    add: function (product, options, qty) {
      var items = cartItems();
      var key = lineKey(product.id, options);
      var line = items.filter(function (x) { return x.key === key; })[0];
      if (line) line.qty = Math.min(50, line.qty + qty);
      else items.push({ key: key, productId: product.id, name: product.name, image: product.image, price: unitPrice(product, options),
        options: options, optionsText: optionsText(options, product.optionPreset), qty: Math.min(50, qty) });
      saveCart(items);
    },
    setQty: function (key, qty) {
      var items = cartItems();
      items.forEach(function (x) { if (x.key === key) x.qty = Math.max(1, Math.min(50, qty)); });
      saveCart(items);
    },
    remove: function (key) { saveCart(cartItems().filter(function (x) { return x.key !== key; })); },
    clear: function () { saveCart([]); },
    count: function () { return cartItems().reduce(function (s, x) { return s + x.qty; }, 0); },
    subtotal: function () { return cartItems().reduce(function (s, x) { return s + x.qty * x.price; }, 0); },
    onChange: function (fn) { listeners.push(fn); }
  };

  // ---------- Payments (ready for backend) ----------
  var payments = {
    methods: PAYMENT_METHODS,
    // Called after an order is placed. Today it only records the choice.
    // Later: create a GCash payment request on the server and return a QR / link.
    start: function (order) {
      return Promise.resolve({ method: order.payment.method, status: 'awaiting-confirmation', qr: null, link: null });
    }
  };

  // ---------- Publishing the menu to the website (GitHub) ----------
  // Only someone with a GitHub token that can write to the repository can
  // publish. The token is kept in this browser only. This is the real lock
  // until the backend exists — the admin login screen is only a demo.
  function b64utf8(str) { return btoa(unescape(encodeURIComponent(str))); }
  function gh(path, opts, token) {
    var g = CONFIG.github;
    opts = opts || {};
    return fetch('https://api.github.com/repos/' + g.owner + '/' + g.repo + path, {
      method: opts.method || 'GET',
      cache: 'no-store',
      headers: { 'Authorization': 'Bearer ' + (token || read(KEYS.githubToken, '')), 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; });
    });
  }
  function putFile(path, base64, message) {
    var g = CONFIG.github;
    function attempt() {
      return gh('/contents/' + path + '?ref=' + g.branch + '&t=' + Date.now()).then(function (cur) {
        var body = { message: message, content: base64, branch: g.branch };
        if (cur.ok && cur.data && cur.data.sha) body.sha = cur.data.sha;
        return gh('/contents/' + path, { method: 'PUT', body: body });
      });
    }
    // 409 means the file changed since we read it (for example, a publish a moment ago).
    // Read the latest version and try once more.
    return attempt().then(function (r) {
      return r.status === 409 ? attempt() : r;
    }).then(function (r) {
      var why = r.data && r.data.message ? ' (GitHub says: ' + r.data.message + ')' : '';
      if (r.status === 401) throw new Error('GitHub did not accept the token. It may have expired. Make a new token, then Disconnect and Connect GitHub again.' + why);
      if (r.status === 403 || r.status === 404) throw new Error('The token can read the website but not change it. On GitHub, edit the token and set Contents to "Read and write", then try again.' + why);
      if (!r.ok) throw new Error('GitHub error ' + r.status + why);
      return r.data;
    });
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item'; }

  var publisher = {
    isConnected: function () { return !!read(KEYS.githubToken, ''); },
    repoName: function () { return CONFIG.github.owner + '/' + CONFIG.github.repo; },
    connect: function (token) {
      token = String(token || '').trim();
      if (!token) return Promise.reject(new Error('Paste your GitHub token first.'));
      return gh('', {}, token).then(function (r) {
        if (r.status === 401) throw new Error('GitHub did not accept this token. Check that you copied all of it.');
        if (!r.ok) throw new Error('This token cannot open ' + publisher.repoName() + '. Give it access to that repository.');
        if (r.data.permissions && r.data.permissions.push === false) throw new Error('This token can read but not change ' + publisher.repoName() + '. Set "Contents" to "Read and write".');
        write(KEYS.githubToken, token);
        return true;
      });
    },
    disconnect: function () { write(KEYS.githubToken, ''); try { localStorage.removeItem(KEYS.githubToken); } catch (e) {} },
    // Uploads new photos, then the menu file. onStep(text) reports progress.
    publish: function (onStep) {
      onStep = onStep || function () {};
      if (!publisher.isConnected()) return Promise.reject(new Error('Connect GitHub first.'));
      var g = CONFIG.github;
      var products = read(KEYS.products, []);
      var cats = read(KEYS.categories, DEFAULT_CATEGORIES);
      var chain = Promise.resolve();
      products.forEach(function (p) {
        if (String(p.image || '').indexOf('data:image') !== 0) return;
        chain = chain.then(function () {
          onStep('Uploading photo for ' + p.name + '…');
          var path = g.imageDir + '/' + slug(p.name) + '-' + Date.now().toString(36) + '.jpg';
          return putFile(path, p.image.split(',')[1], 'Add menu photo: ' + p.name).then(function () { p.image = path; });
        });
      });
      return chain.then(function () {
        onStep('Updating the menu…');
        var menu = { version: 1, updatedAt: new Date().toISOString(), categories: cats, products: products };
        return putFile(g.menuPath, b64utf8(JSON.stringify(menu, null, 2) + '\n'), 'Update menu from admin dashboard').then(function () {
          write(KEYS.products, products);
          write(KEYS.menuDirty, false);
          published = { categories: clone(cats), products: clone(products), updatedAt: menu.updatedAt };
          return true;
        });
      });
    }
  };

  // ---------- Notifications (email via Web3Forms) ----------
  // ---------- Store hours (Philippine time, UTC+8) ----------
  function manilaNow(d) {
    d = d || new Date();
    return new Date(d.getTime() + (8 * 60 + d.getTimezoneOffset()) * 60000);
  }
  function hourText(h) { return (h % 12 || 12) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  var hours = {
    text: function () { return hourText(CONFIG.hours.open) + ' to ' + hourText(CONFIG.hours.close % 24); },
    hourText: hourText,
    status: function (d) {
      var m = manilaNow(d), mins = m.getHours() * 60 + m.getMinutes();
      var open = CONFIG.hours.open * 60, close = CONFIG.hours.close * 60;
      if (mins >= open && mins < close) return { open: true, label: 'Open now', detail: 'until ' + hourText(CONFIG.hours.close % 24) };
      var when = hourText(CONFIG.hours.open) + (mins < open ? ' today' : ' tomorrow');
      return { open: false, label: 'Closed now', detail: 'opens ' + when, opensAt: when };
    }
  };

  function orderMessage(o) {
    var lines = o.items.map(function (i) {
      return '- ' + i.qty + ' x ' + i.name + (i.optionsText ? ' (' + i.optionsText + ')' : '') + ' = ₱' + i.lineTotal;
    });
    return ['Order ' + o.id, ''].concat(lines).concat([
      '', 'Items: ' + o.itemCount, 'Total: ₱' + o.total, '',
      'Name: ' + o.customer.name,
      'Contact: ' + o.customer.phone,
      o.fulfillment.type === 'delivery' ? 'Delivery to: ' + o.fulfillment.address + (o.deliveryFee ? ' (delivery fee ₱' + o.deliveryFee + ', included in total)' : ' (free delivery)') : 'For pickup',
      o.scheduledFor ? 'When: ' + o.scheduledFor : '',
      'Payment: ' + paymentLabel(o.payment.method) + (o.payment.method === 'gcash' ? ' (customer will send ₱' + o.total + ' to ' + CONFIG.gcashNumber + ' and text the reference number)' : ''),
      o.notes ? 'Instructions: ' + o.notes : ''
    ]).filter(function (x, i, a) { return x !== '' || (a[i - 1] !== '' && i > 0); }).join('\n');
  }

  function emailOrder(o) {
    return fetch(CONFIG.web3formsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        access_key: CONFIG.web3formsKey,
        subject: (o.schedule === 'next-open' ? '[FOR ' + o.scheduledFor.replace(/^.*\(|\)$/g, '').toUpperCase() + '] ' : '') + 'New order ' + o.id + ' from ' + o.customer.name + ' (₱' + o.total + ')',
        from_name: 'Coco Mogu website',
        'Order ID': o.id,
        Name: o.customer.name,
        Contact: o.customer.phone,
        Fulfillment: o.fulfillment.type === 'delivery' ? 'Delivery: ' + o.fulfillment.address : 'Pickup',
        When: o.scheduledFor || 'As soon as possible',
        Payment: paymentLabel(o.payment.method),
        Order: orderMessage(o),
        Total: '₱' + o.total,
        'Customer tracking link': o.saved === 'cloud' ? trackUrl(o) : '(not available)'
      })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || !data || data.success === false || data.success === 'false') throw new Error((data && data.message) || 'Not sent');
        return true;
      });
    });
  }

  // Customer feedback: 1–5 stars, a comment and ideas/advice
  var STAR_WORDS = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  function emailFeedback(fb) {
    var stars = '★★★★★'.slice(0, fb.rating) + '☆☆☆☆☆'.slice(0, 5 - fb.rating);
    return fetch(CONFIG.web3formsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        access_key: CONFIG.web3formsKey,
        subject: stars + ' ' + fb.rating + '/5 feedback' + (fb.name ? ' from ' + fb.name : '') + (fb.idea ? ' (with an idea)' : ''),
        from_name: 'Coco Mogu website',
        Rating: fb.rating + ' out of 5 (' + STAR_WORDS[fb.rating - 1] + ')',
        Comment: fb.comment || '(none)',
        'Ideas or advice': fb.idea || '(none)',
        Name: fb.name || '(not given)',
        'Order ID': fb.orderId || '(not linked to an order)',
        botcheck: fb.botcheck ? 'on' : ''
      })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || !data || data.success === false || data.success === 'false') throw new Error((data && data.message) || 'Not sent');
        return true;
      });
    });
  }

  // Customer sends their GCash reference number after paying
  function emailPaymentRef(o, ref, gname, screenshotNote) {
    return fetch(CONFIG.web3formsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        access_key: CONFIG.web3formsKey,
        subject: 'GCash payment for ' + o.id + (ref ? ' – Ref ' + ref : ' – screenshot') + ' (₱' + o.total + ')',
        from_name: 'Coco Mogu website',
        'Order ID': o.id,
        Name: o.customer.name,
        Contact: o.customer.phone,
        'Amount due': '₱' + o.total,
        'GCash reference no.': ref || '(not given)',
        'Name on GCash': gname || '(not given)',
        Screenshot: screenshotNote || 'None',
        Reminder: 'Check that ₱' + o.total + (ref ? ' with reference ' + ref : '') + ' is in your GCash app before preparing the order. Then mark it paid in the dashboard.'
      })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || !data || data.success === false || data.success === 'false') throw new Error((data && data.message) || 'Not sent');
        return true;
      });
    });
  }


  // ---------- Cloud (Supabase) — GCash payments and screenshots ----------
  // Customers can only ADD a payment or screenshot. Only the owner, signed in
  // with the Supabase admin account, can see them (enforced by Supabase rules).
  var CLOUD_SESSION_KEY = 'cm.v1.cloudSession';
  var cloud = {
    enabled: function () { return !!(CONFIG.supabase.url && CONFIG.supabase.key); },
    base: function () { return CONFIG.supabase.url.replace(/\/+$/, ''); },
    headers: function (token, extra) {
      var h = { apikey: CONFIG.supabase.key };
      if (token) h.Authorization = 'Bearer ' + token;
      else if (/^eyJ/.test(CONFIG.supabase.key)) h.Authorization = 'Bearer ' + CONFIG.supabase.key; // legacy anon key
      for (var k in (extra || {})) h[k] = extra[k];
      return h;
    },
    fail: function (res) {
      return res.text().then(function (t) {
        var m = ''; try { var j = JSON.parse(t); m = j.msg || j.message || j.error_description || j.error || ''; } catch (e) { m = t; }
        var err = new Error(m || ('Error ' + res.status)); err.status = res.status; throw err;
      });
    },
    // customer side
    uploadProof: function (orderId, blob) {
      var path = String(orderId).replace(/[^A-Za-z0-9-]/g, '') + '/' + Date.now().toString(36) + '.jpg';
      return fetch(cloud.base() + '/storage/v1/object/' + CONFIG.supabase.bucket + '/' + path, {
        method: 'POST', headers: cloud.headers(null, { 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'false' }), body: blob
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return path; });
    },
    addPayment: function (row) {
      return fetch(cloud.base() + '/rest/v1/' + CONFIG.supabase.table, {
        method: 'POST', headers: cloud.headers(null, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(row)
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return true; });
    },
    // owner side
    session: function () { return read(CLOUD_SESSION_KEY, null); },
    saveSession: function (d) {
      var meta = (d.user && d.user.user_metadata) || {};
      var s = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, email: (d.user && d.user.email) || (cloud.session() || {}).email || '',
        name: meta.display_name || meta.full_name || meta.name || (cloud.session() || {}).name || '' };
      write(KEYS.cloudSession, s); return s;
    },
    signIn: function (email, password) {
      return fetch(cloud.base() + '/auth/v1/token?grant_type=password', {
        method: 'POST', headers: cloud.headers(null, { 'Content-Type': 'application/json' }), body: JSON.stringify({ email: email, password: password })
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); }).then(cloud.saveSession);
    },
    token: function () {
      var s = cloud.session();
      if (!s) return Promise.reject(new Error('Not signed in'));
      if (s.expires_at - Date.now() > 60000) return Promise.resolve(s.access_token);
      return fetch(cloud.base() + '/auth/v1/token?grant_type=refresh_token', {
        method: 'POST', headers: cloud.headers(null, { 'Content-Type': 'application/json' }), body: JSON.stringify({ refresh_token: s.refresh_token })
      }).then(function (res) {
        if (!res.ok) { cloud.signOut(); return cloud.fail(res); }
        return res.json();
      }).then(function (d) { return cloud.saveSession(d).access_token; });
    },
    signOut: function () {
      var s = cloud.session();
      try { localStorage.removeItem(KEYS.cloudSession); } catch (e) {}
      if (s && cloud.enabled()) fetch(cloud.base() + '/auth/v1/logout', { method: 'POST', headers: cloud.headers(s.access_token) }).catch(function () {});
    },
    addFeedback: function (row) {
      return fetch(cloud.base() + '/rest/v1/feedback', {
        method: 'POST', headers: cloud.headers(null, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(row)
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return true; });
    },
    listFeedback: function () {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/rest/v1/feedback?select=*&order=created_at.desc&limit=500', { headers: cloud.headers(t) });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); });
    },
    setFeedbackStatus: function (id, status) {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/rest/v1/feedback?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: cloud.headers(t, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify({ status: status })
        });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return true; });
    },
    insertOrder: function (row) {
      return fetch(cloud.base() + '/rest/v1/orders', {
        method: 'POST', headers: cloud.headers(null, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify(row)
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return true; });
    },
    ownerFetch: function (path, opts) {
      opts = opts || {};
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/rest/v1/' + path, {
          method: opts.method || 'GET',
          headers: cloud.headers(t, Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {})),
          body: opts.body ? JSON.stringify(opts.body) : undefined
        });
      }).then(function (res) {
        if (!res.ok) return cloud.fail(res);
        return res.status === 204 ? null : res.text().then(function (t) { return t ? JSON.parse(t) : null; });
      });
    },
    listOrders: function () { return cloud.ownerFetch('orders?select=*&order=created_at.desc&limit=2000'); },
    newOrdersSince: function (iso) {
      return cloud.ownerFetch('orders?select=id,created_at,customer_name,total,fulfillment&order=created_at.asc&created_at=gt.' + encodeURIComponent(iso));
    },
    publicGet: function (path) {
      return fetch(cloud.base() + '/rest/v1/' + path, { headers: cloud.headers(null), cache: 'no-store' })
        .then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); });
    },
    getSettings: function () { return cloud.publicGet('settings?select=*&id=eq.1').then(function (r) { return r && r[0] ? r[0] : null; }); },
    saveSettings: function (patch) { return cloud.ownerFetch('settings?id=eq.1', { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } }); },
    listStock: function () { return cloud.publicGet('stock?select=*'); },
    saveStock: function (row) {
      return cloud.ownerFetch('stock?on_conflict=product_id', { method: 'POST', body: row, headers: { Prefer: 'resolution=merge-duplicates,return=representation' } });
    },
    log: function (action, target, details) {
      if (!cloudReady()) return Promise.resolve();
      return cloud.ownerFetch('activity_log', { method: 'POST', body: { action: String(action).slice(0, 60), target: target ? String(target).slice(0, 80) : null, details: details ? String(details).slice(0, 500) : null }, headers: { Prefer: 'return=minimal' } }).catch(function () {});
    },
    trackOrder: function (id, token, phone) {
      return fetch(cloud.base() + '/rest/v1/rpc/track_order', {
        method: 'POST', cache: 'no-store',
        headers: cloud.headers(null, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ p_id: id, p_token: token || null, p_phone: phone || null })
      }).then(function (res) {
        if (!res.ok) return cloud.fail(res);
        return res.text().then(function (t) { return t && t !== 'null' ? JSON.parse(t) : null; });
      });
    },
    // Change the signed-in person's display name (shown in Supabase → Authentication → Users)
    updateMyName: function (name) {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/auth/v1/user', {
          method: 'PUT', headers: cloud.headers(t, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ data: { display_name: name, full_name: name, name: name } })
        });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); }).then(function () {
        var s = cloud.session(); if (s) { s.name = name; write(KEYS.cloudSession, s); }
        return name;
      });
    },
    isOwner: function () { return ((cloud.session() || {}).email || '').toLowerCase() === CONFIG.ownerEmail; },
    // What the signed-in person may open: owner = everything; staff = the sections the owner gave them
    // Fetch the latest display name from Supabase (it may have changed since sign-in)
    refreshMe: function () {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/auth/v1/user', { headers: cloud.headers(t), cache: 'no-store' });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); }).then(function (u) {
        var meta = (u && u.user_metadata) || {};
        var s = cloud.session();
        if (s) { s.name = meta.display_name || meta.full_name || meta.name || ''; write(KEYS.cloudSession, s); }
        return s;
      }).catch(function (e) { if (e && e.status === 401) throw e; return cloud.session(); });
    },
    myAccess: function () {
      var email = ((cloud.session() || {}).email || '').toLowerCase();
      if (!email) return Promise.resolve(null);
      return cloud.refreshMe().then(function () { return cloud.accessFor(email); });
    },
    accessFor: function (email) {
      if (email === CONFIG.ownerEmail) return Promise.resolve({ role: 'owner', name: (cloud.session() || {}).name || 'Owner', email: email, sections: null });
      return cloud.ownerFetch('staff?select=*&email=eq.' + encodeURIComponent(email)).then(function (rows) {
        var r = rows && rows[0];
        return r && r.active ? { role: 'staff', name: r.name, email: email, sections: r.sections || [] } : null;
      });
    },
    listStaff: function () { return cloud.ownerFetch('staff?select=*&order=created_at.asc'); },
    saveStaff: function (row) {
      return cloud.ownerFetch('staff?on_conflict=email', { method: 'POST', body: row, headers: { Prefer: 'resolution=merge-duplicates,return=representation' } });
    },
    deleteStaff: function (email) { return cloud.ownerFetch('staff?email=eq.' + encodeURIComponent(email), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); },
    listActivity: function (limit) { return cloud.ownerFetch('activity_log?select=*&order=created_at.desc&limit=' + (limit || 300)); },
    getOrder: function (id) {
      return cloud.ownerFetch('orders?select=*&id=eq.' + encodeURIComponent(id)).then(function (rows) {
        if (!rows || !rows[0]) throw new Error('Order not found'); return rows[0];
      });
    },
    patchOrder: function (id, patch) { return cloud.ownerFetch('orders?id=eq.' + encodeURIComponent(id), { method: 'PATCH', body: patch, headers: { Prefer: 'return=minimal' } }); },
    listExpenses: function () { return cloud.ownerFetch('expenses?select=*&order=spent_on.desc&limit=2000'); },
    insertExpense: function (row) { return cloud.ownerFetch('expenses', { method: 'POST', body: row, headers: { Prefer: 'return=representation' } }); },
    deleteExpense: function (id) { return cloud.ownerFetch('expenses?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); },
    listPayments: function () {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/rest/v1/' + CONFIG.supabase.table + '?select=*&order=created_at.desc&limit=300', { headers: cloud.headers(t) });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); });
    },
    setPaymentStatus: function (id, status) {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/rest/v1/' + CONFIG.supabase.table + '?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', headers: cloud.headers(t, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }), body: JSON.stringify({ status: status })
        });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return true; });
    },
    imageUrl: function (path) {
      return cloud.token().then(function (t) {
        return fetch(cloud.base() + '/storage/v1/object/sign/' + CONFIG.supabase.bucket + '/' + path, {
          method: 'POST', headers: cloud.headers(t, { 'Content-Type': 'application/json' }), body: JSON.stringify({ expiresIn: 3600 })
        });
      }).then(function (res) { if (!res.ok) return cloud.fail(res); return res.json(); })
        .then(function (d) { var u = d.signedURL || d.signedUrl || ''; return /^https?:/.test(u) ? u : cloud.base() + '/storage/v1' + u; });
    }
  };

  // Shrink a photo before upload (phone screenshots can be several MB)
  function compressImage(file, maxSide, quality) {
    maxSide = maxSide || 1400; quality = quality || 0.82;
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
        var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { b ? resolve(b) : reject(new Error('Could not read the image')); }, 'image/jpeg', quality);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read the image')); };
      img.src = url;
    });
  }

  // ---------- Formatting ----------
  var format = {
    peso: function (n) {
      var v = Math.round((Number(n) || 0) * 100) / 100;
      return '₱' + v.toLocaleString('en-PH', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
    },
    date: function (iso) {
      var d = new Date(iso);
      return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
    },
    dateTime: function (iso) {
      var d = new Date(iso);
      return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
    },
    ymd: ymd
  };

  window.CM = {
    trackUrl: trackUrl,
    myOrders: myOrders,
    rememberMyOrder: rememberMyOrder,
    settings: settings,
    loadSettings: loadSettings,
    applySettings: applySettings,
    loadStock: loadStock,
    stockLeft: stockLeft,
    stock: function () { return stock; },
    logActivity: function (a, t, d) { return cloud.log(a, t, d); },
    unitPrice: unitPrice,
    priceLabel: priceLabel,
    hasSizes: hasSizes,
    hours: hours,
    config: CONFIG,
    api: api,
    cart: cart,
    payments: payments,
    publisher: publisher,
    emailOrder: emailOrder,
    emailPaymentRef: emailPaymentRef,
    emailFeedback: emailFeedback,
    starWords: STAR_WORDS,
    cloud: cloud,
    compressImage: compressImage,
    orderMessage: orderMessage,
    optionPresets: OPTION_PRESETS,
    optionsText: optionsText,
    statuses: STATUSES,
    statusLabel: statusLabel,
    nextStatus: NEXT_STATUS,
    paymentLabel: paymentLabel,
    format: format
  };
})();
