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
   Order    { id, source: 'website' | 'demo', createdAt (ISO),
              customer: { name, phone },
              fulfillment: { type: 'pickup' | 'delivery', address },
              notes, items: [OrderItem], itemCount, subtotal, total,
              payment: { method: 'gcash' | 'cod', status: 'unpaid' | 'paid' },
              status: 'pending' | 'confirmed' | 'preparing' | 'ready'
                      | 'completed' | 'cancelled',
              history: [{ status, at }] }
   OrderItem { productId, name, image, price, qty, options: {group: value},
               optionsText, lineTotal }
   Expense  { id, source: 'admin' | 'demo', name, category, amount,
              date (YYYY-MM-DD), notes }
   ===================================================================== */

(function () {
  'use strict';

  // ---------- Settings ----------
  var CONFIG = {
    shopName: 'Coco Mogu and Fried Noodles',
    orderEmail: 'natejoaquinaguisanda@gmail.com',
    web3formsKey: '9b501d5d-c678-4bc7-8c78-19ad9e802dd6',
    web3formsUrl: 'https://api.web3forms.com/submit',
    phone: '0994 040 1443',
    // Where the live menu is published (GitHub Pages repository)
    github: { owner: 'Nateman1829', repo: 'coconoodles', branch: 'main', menuPath: 'data/menu.json', imageDir: 'images/menu' }
  };

  var KEYS = {
    products: 'cm.v1.products',
    categories: 'cm.v1.categories',
    orders: 'cm.v1.orders',
    expenses: 'cm.v1.expenses',
    cart: 'cm.v1.cart',
    demoSeeded: 'cm.v1.demoSeeded',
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
    none: { label: 'No options', groups: [] }
  };

  function optionsText(options, presetId) {
    var preset = OPTION_PRESETS[presetId] || OPTION_PRESETS.none;
    return preset.groups.map(function (g) {
      var v = options[g.id];
      if (g.type === 'multi') return v && v.length ? v.join(' + ') + ' sauce' : 'No sauce';
      return v || g.default || '';
    }).filter(Boolean).join(', ');
  }

  // ---------- Default menu ----------
  var DEFAULT_CATEGORIES = ['Coco Mogu', 'Fried Noodles'];
  var DEFAULT_PRODUCTS = [
    { id: 'p-cucumber-lemon', name: 'Coco Mogu Cucumber Lemon', category: 'Coco Mogu', price: 50,
      description: 'Cool cucumber with a squeeze of lemon.',
      image: 'images/menu/coco-cucumber-lemon.jpg', available: true, optionPreset: 'drink', sort: 1 },
    { id: 'p-lychee', name: 'Coco Mogu Lychee', category: 'Coco Mogu', price: 50,
      description: 'With real fresh lychee fruit.',
      image: 'images/menu/coco-lychee.jpg', available: true, optionPreset: 'drink', sort: 2 },
    { id: 'p-strawberry', name: 'Coco Mogu Strawberry', category: 'Coco Mogu', price: 50,
      description: 'Sweet strawberry jam.',
      image: 'images/menu/coco-strawberry.jpg', available: true, optionPreset: 'drink', sort: 3 },
    { id: 'p-hk-noodles', name: 'HK-Style Fried Noodles with Siomai', category: 'Fried Noodles', price: 60,
      description: 'Hong Kong-style fried noodles topped with fried siomai. With or without sauce.',
      image: 'images/menu/hk-noodles-siomai.jpg', available: true, optionPreset: 'noodles', sort: 4 }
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
    { id: 'gcash', label: 'GCash', description: 'We send GCash payment details when we confirm your order.', enabledOnline: false },
    { id: 'cod', label: 'Cash on delivery / pickup', description: 'Pay in cash when you receive your order.', enabledOnline: false }
  ];
  function paymentLabel(id) {
    var m = PAYMENT_METHODS.filter(function (x) { return x.id === id; })[0];
    return m ? m.label : id;
  }

  // ---------- Demo data (clearly marked source: 'demo') ----------
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function buildDemoOrders(products) {
    var r = rng(172);
    var pick = function (arr) { return arr[Math.floor(r() * arr.length)]; };
    var first = ['Angel', 'Bea', 'Carlo', 'Dana', 'Enzo', 'Faye', 'Gio', 'Hannah', 'Ivan', 'Jasmine', 'Kyle', 'Lea', 'Miko', 'Nina', 'Paolo', 'Rica', 'Sam', 'Tin', 'Vince', 'Yna'];
    var last = ['Santos', 'Reyes', 'Cruz', 'Bautista', 'Garcia', 'Mendoza', 'Villanueva', 'Ramos', 'Torres', 'Flores'];
    var places = ['Bagong Silang', 'Camarin', 'Deparo', 'Bagumbong', 'Franville', 'Tala', 'Llano'];
    var orders = [];
    var now = new Date();
    var seq = 1;
    for (var dayAgo = 44; dayAgo >= 0; dayAgo--) {
      var perDay = 6 + Math.floor(r() * 5);
      for (var k = 0; k < perDay; k++) {
        var d = new Date(now);
        d.setDate(d.getDate() - dayAgo);
        d.setHours(10 + Math.floor(r() * 8), Math.floor(r() * 60), 0, 0);
        if (dayAgo === 0 && d > now) d = new Date(now.getTime() - (k + 1) * 23 * 60000);
        var items = [];
        var lines = 1 + Math.floor(r() * 3);
        for (var l = 0; l < lines; l++) {
          var p = pick(products);
          var opts = {};
          var preset = OPTION_PRESETS[p.optionPreset] || OPTION_PRESETS.none;
          preset.groups.forEach(function (g) {
            if (g.type === 'multi') opts[g.id] = r() < 0.3 ? [] : [pick(g.choices)].concat(r() < 0.3 ? [pick(g.choices)] : []).filter(function (v, i, a) { return a.indexOf(v) === i; });
            else opts[g.id] = r() < 0.7 ? g.default : pick(g.choices);
          });
          var qty = 1 + Math.floor(r() * (r() < 0.8 ? 2 : 4));
          items.push({ productId: p.id, name: p.name, image: p.image, price: p.price, qty: qty, options: opts,
            optionsText: optionsText(opts, p.optionPreset), lineTotal: p.price * qty });
        }
        var subtotal = items.reduce(function (s, i) { return s + i.lineTotal; }, 0);
        var delivery = r() < 0.45;
        var status;
        if (dayAgo >= 2) status = r() < 0.08 ? 'cancelled' : 'completed';
        else if (dayAgo === 1) status = pick(['completed', 'completed', 'completed', 'cancelled', 'ready']);
        else status = k < 3 ? 'pending' : pick(['confirmed', 'preparing', 'ready', 'completed', 'completed']);
        var flow = ['pending', 'confirmed', 'preparing', 'ready', 'completed'];
        var history = [];
        var t = new Date(d);
        if (status === 'cancelled') {
          history = [{ status: 'pending', at: t.toISOString() }, { status: 'cancelled', at: new Date(t.getTime() + 9 * 60000).toISOString() }];
        } else {
          for (var s = 0; s <= flow.indexOf(status); s++) {
            history.push({ status: flow[s], at: new Date(t.getTime() + s * 11 * 60000).toISOString() });
          }
        }
        var payment = r() < 0.55 ? 'gcash' : 'cod';
        orders.push({
          id: 'DEMO-' + ymd(d).replace(/-/g, '').slice(2) + '-' + pad(seq++),
          source: 'demo',
          createdAt: d.toISOString(),
          customer: { name: pick(first) + ' ' + pick(last), phone: '09' + (100000000 + Math.floor(r() * 899999999)) },
          fulfillment: delivery ? { type: 'delivery', address: 'Blk ' + (1 + Math.floor(r() * 40)) + ' Lot ' + (1 + Math.floor(r() * 30)) + ', ' + pick(places) + ', Caloocan City' } : { type: 'pickup', address: '' },
          notes: r() < 0.2 ? pick(['Pakidagdagan po ng yelo sa isa', 'Please call when outside', 'Separate bag for the drinks', 'Extra napkins please']) : '',
          items: items,
          itemCount: items.reduce(function (s, i) { return s + i.qty; }, 0),
          subtotal: subtotal,
          total: subtotal,
          payment: { method: payment, status: status === 'completed' ? 'paid' : 'unpaid' },
          status: status,
          history: history
        });
      }
    }
    return orders;
  }

  function buildDemoExpenses() {
    var list = [];
    var now = new Date();
    function add(daysAgo, name, category, amount, notes) {
      var d = new Date(now); d.setDate(d.getDate() - daysAgo);
      list.push({ id: 'DEMO-EXP-' + pad(list.length + 1), source: 'demo', name: name, category: category, amount: amount, date: ymd(d), notes: notes || '' });
    }
    for (var w = 0; w < 7; w++) {
      var base = w * 7;
      if (base > 44) break;
      add(base + 1, 'Noodles and siomai restock', 'Ingredients', 1750 + (w % 3) * 120, 'Weekly supplier order');
      add(base + 2, 'Coconut juice and nata de coco', 'Ingredients', 1480 + (w % 2) * 160, 'Weekly market run');
      add(base + 3, 'Fruit, jam and lemons', 'Ingredients', 620 + (w % 3) * 60, '');
      add(base + 4, 'Cups, lids, straws, bowls', 'Packaging', 680 + (w % 2) * 90, '');
      if (w % 2 === 0) add(base + 5, 'LPG refill', 'Utilities', 1050, '11 kg tank');
    }
    add(3, 'Stall rent', 'Rent', 3000, 'Monthly');
    add(33, 'Stall rent', 'Rent', 3000, 'Monthly');
    add(8, 'Electricity share', 'Utilities', 900, 'Monthly');
    add(38, 'Electricity share', 'Utilities', 860, 'Monthly');
    add(20, 'New ice shaver blade', 'Equipment', 450, '');
    add(12, 'Delivery gas allowance', 'Transportation', 300, '');
    return list;
  }

  function ensureSeeded() {
    if (!read(KEYS.products, null)) write(KEYS.products, clone(DEFAULT_PRODUCTS));
    // Menu wording update: the noodles now come with fried siomai.
    var saved = read(KEYS.products, []);
    var changed = false;
    saved.forEach(function (p) {
      if (p.description && p.description.indexOf('steamed siomai') >= 0) { p.description = p.description.replace('steamed siomai', 'fried siomai'); changed = true; }
    });
    if (changed) write(KEYS.products, saved);
    if (!read(KEYS.categories, null)) write(KEYS.categories, DEFAULT_CATEGORIES.slice());
    if (!read(KEYS.demoSeeded, false)) {
      var real = read(KEYS.orders, []).filter(function (o) { return o.source !== 'demo'; });
      write(KEYS.orders, buildDemoOrders(DEFAULT_PRODUCTS).concat(real));
      var realExp = read(KEYS.expenses, []).filter(function (e) { return e.source !== 'demo'; });
      write(KEYS.expenses, buildDemoExpenses().concat(realExp));
      write(KEYS.demoSeeded, true);
    }
  }

  // ---------- Published menu (data/menu.json on the website) ----------
  // The shop shows the PUBLISHED menu to every customer.
  // The admin edits a DRAFT in this browser, then publishes it.
  var published = null;
  function fetchPublished() {
    if (!window.fetch) return Promise.resolve(null);
    return fetch(CONFIG.github.menuPath + '?v=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('no menu'); return r.json(); })
      .then(function (m) {
        if (!m || !Array.isArray(m.products)) throw new Error('bad menu');
        published = { categories: m.categories || DEFAULT_CATEGORIES.slice(), products: m.products, updatedAt: m.updatedAt || null };
        return published;
      })
      .catch(function () { return null; });
  }
  function menuKey(p) {
    return JSON.stringify([p.name, p.category, Number(p.price), p.description, p.image, !!p.available, p.optionPreset, p.sort || 0]);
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
    listOrders: function (opts) {
      ensureSeeded();
      var includeDemo = !opts || opts.includeDemo !== false;
      var list = read(KEYS.orders, []).filter(function (o) { return includeDemo || o.source !== 'demo'; });
      list.sort(function (a, b) { return b.createdAt < a.createdAt ? -1 : 1; });
      return later(list);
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
      list.push(o);
      write(KEYS.orders, list);
      return later(o);
    },
    updateOrderStatus: function (id, status) {
      var list = read(KEYS.orders, []);
      var o = list.filter(function (x) { return x.id === id; })[0];
      if (!o) return Promise.reject(new Error('Order not found'));
      o.status = status;
      o.history = (o.history || []).concat([{ status: status, at: new Date().toISOString() }]);
      if (status === 'completed') o.payment.status = 'paid';
      write(KEYS.orders, list);
      return later(o);
    },
    setPaymentStatus: function (id, payStatus) {
      var list = read(KEYS.orders, []);
      var o = list.filter(function (x) { return x.id === id; })[0];
      if (!o) return Promise.reject(new Error('Order not found'));
      o.payment.status = payStatus;
      write(KEYS.orders, list);
      return later(o);
    },

    // Expenses
    listExpenses: function (opts) {
      ensureSeeded();
      var includeDemo = !opts || opts.includeDemo !== false;
      var list = read(KEYS.expenses, []).filter(function (e) { return includeDemo || e.source !== 'demo'; });
      list.sort(function (a, b) { return b.date < a.date ? -1 : b.date > a.date ? 1 : 0; });
      return later(list);
    },
    addExpense: function (exp) {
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
      write(KEYS.expenses, read(KEYS.expenses, []).filter(function (e) { return e.id !== id; }));
      return later(true);
    },

    // Demo data controls
    removeDemoData: function () {
      write(KEYS.orders, read(KEYS.orders, []).filter(function (o) { return o.source !== 'demo'; }));
      write(KEYS.expenses, read(KEYS.expenses, []).filter(function (e) { return e.source !== 'demo'; }));
      write(KEYS.demoSeeded, true);
      return later(true);
    },
    restoreDemoData: function () {
      write(KEYS.demoSeeded, false);
      ensureSeeded();
      return later(true);
    }
  };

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
      else items.push({ key: key, productId: product.id, name: product.name, image: product.image, price: product.price,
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
      headers: { 'Authorization': 'Bearer ' + (token || read(KEYS.githubToken, '')), 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) { return { status: res.status, ok: res.ok, data: data }; });
    });
  }
  function putFile(path, base64, message) {
    var g = CONFIG.github;
    return gh('/contents/' + path + '?ref=' + g.branch).then(function (cur) {
      var body = { message: message, content: base64, branch: g.branch };
      if (cur.ok && cur.data && cur.data.sha) body.sha = cur.data.sha;
      return gh('/contents/' + path, { method: 'PUT', body: body });
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'GitHub refused the change. The token may be expired or missing "Contents: Read and write".' : 'GitHub error ' + r.status + (r.data && r.data.message ? ': ' + r.data.message : ''));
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
  function orderMessage(o) {
    var lines = o.items.map(function (i) {
      return '- ' + i.qty + ' x ' + i.name + (i.optionsText ? ' (' + i.optionsText + ')' : '') + ' = ₱' + i.lineTotal;
    });
    return ['Order ' + o.id, ''].concat(lines).concat([
      '', 'Items: ' + o.itemCount, 'Total: ₱' + o.total, '',
      'Name: ' + o.customer.name,
      'Contact: ' + o.customer.phone,
      o.fulfillment.type === 'delivery' ? 'Delivery to: ' + o.fulfillment.address : 'For pickup',
      'Payment: ' + paymentLabel(o.payment.method),
      o.notes ? 'Instructions: ' + o.notes : ''
    ]).filter(function (x, i, a) { return x !== '' || (a[i - 1] !== '' && i > 0); }).join('\n');
  }

  function emailOrder(o) {
    return fetch(CONFIG.web3formsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        access_key: CONFIG.web3formsKey,
        subject: 'New order ' + o.id + ' from ' + o.customer.name + ' (₱' + o.total + ')',
        from_name: 'Coco Mogu website',
        'Order ID': o.id,
        Name: o.customer.name,
        Contact: o.customer.phone,
        Fulfillment: o.fulfillment.type === 'delivery' ? 'Delivery: ' + o.fulfillment.address : 'Pickup',
        Payment: paymentLabel(o.payment.method),
        Order: orderMessage(o),
        Total: '₱' + o.total
      })
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || !data || data.success === false || data.success === 'false') throw new Error((data && data.message) || 'Not sent');
        return true;
      });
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
    config: CONFIG,
    api: api,
    cart: cart,
    payments: payments,
    publisher: publisher,
    emailOrder: emailOrder,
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
