# Coco Mogu and Fried Noodles — ordering website + admin dashboard

**Live website:** https://nateman1829.github.io/coconoodles/
**Admin dashboard:** https://nateman1829.github.io/coconoodles/admin.html
(not linked from the shop — bookmark it)

Plain HTML, CSS and JavaScript. No build step. Works on GitHub Pages.

## Files

| Path | What it is |
|---|---|
| `index.html` | Customer site: menu with photos, cart, checkout |
| `admin.html` | Admin dashboard: login, orders, products, accounting, reports |
| `css/shop.css` | Customer site look |
| `css/admin.css` | Admin dashboard look |
| `js/store.js` | **Shared data layer** — products, cart, orders, expenses, payments |
| `js/shop.js` | Customer site logic (menu, options, cart, checkout) |
| `js/admin.js` | Admin logic (dashboard, order workflow, product editor, accounting, reports) |
| `data/menu.json` | **The published menu** everyone sees (written by the admin's Publish button) |
| `images/menu/` | One photo per menu item (640 × 800) |
| `images/` | Logo, hero photos, website QR code |

## How it works today (no backend yet)

**Customers**
1. Browse the menu, tap **Add to cart**, choose options (ice, nata, sauces, chili garlic, utensils).
2. Review the cart (change quantities, remove items, see the total).
3. **Checkout** → name, contact number, pickup or delivery, instructions, payment method.
4. **Review order** → **Place order**.
5. The order is **emailed to natejoaquinaguisanda@gmail.com** (Web3Forms) and saved in that browser.

**Admin**
- Sign in at `admin.html` with your Supabase admin account (natejoaquinaguisanda@gmail.com and the password you set in Supabase). The old demo login no longer works.
- Orders placed in the same browser appear in the dashboard. Orders from other customers' phones arrive by **email** until the backend exists.
- Product changes (price, photo, availability, new items) are a **draft** until you press **Publish to website** — see below.

**Records**
- The dashboard has no sample data. It shows only real website orders and the expenses you record.

**GCash**
- GCash is a payment choice at checkout, but **no QR code and no online payment yet**. Customers are told you will send payment details when you confirm.
- The spot to connect it later is `CM.payments.start()` in `js/store.js`.

## Store hours, delivery and GCash

These settings are at the top of `js/store.js` in `CONFIG`:

- `hours: { open: 10, close: 18 }`: opening hours in Philippine time (24-hour clock). The site shows "Open now" or "Closed now". Orders placed while closed are still accepted, but they're labeled for the next opening, and the email subject starts with "[FOR 10 AM …]".
- `gcashNumber`: shown to GCash customers after they order. They can type their GCash reference number on the confirmation screen, and it's emailed to you (subject "GCash payment for CM-… – Ref …"). They can also text you a screenshot. Always check your GCash app before preparing the order.
- `delivery`: delivery is free in Barangay 172 and nearby streets. If you change the fee or area, also update the text in `index.html`.

## Database (Supabase)

The site is connected to the Supabase project `oskyqzneeokorcwxxgvv` (Southeast Asia, Singapore). It was set up with `tools/supabase-setup.sql`.

- **Orders:** each order is saved to the `orders` table and emailed to you. The admin reads every order, from any phone, from the database. Status and payment changes are saved there too.
- **Expenses:** saved in the `expenses` table, so accounting is the same on every device. Expenses saved earlier in one browser move into the database the first time you open the admin there.
- **GCash payments, screenshots and feedback** are covered below.

## GCash payments and screenshots (Supabase)

After paying, GCash customers can send their reference number, a screenshot, or both from the "Order placed" screen. These are saved in a private Supabase project and appear in the admin under **GCash payments**. You also get a short email alert.

- Settings are at the top of `js/store.js`, in `CONFIG.supabase` (`url` and the `sb_publishable_…` key). The publishable key is meant to be public; never put the secret key in this code.
- Supabase's own rules (row-level security) let customers only *add* payments and screenshots. Only the owner account (natejoaquinaguisanda@gmail.com) can see them.
- Turn off "Allow new users to sign up" in Supabase Authentication, so no one else can create an account.
- On the free plan, Supabase pauses a project after a week with no activity and emails a warning first. Opening the GCash payments page counts as activity.
- A reference number or screenshot is only the customer's claim. Always find the same reference number in your GCash app before you prepare the order.

## Customer feedback (Rate us)

The home page has a **Rate us** section: 1 to 5 stars, an optional comment, an optional "ideas or advice" box and an optional name. After ordering, the **Rate your order** button links the feedback to that order.

- Every rating is emailed to you through Web3Forms. The subject shows the stars, for example "★★★★☆ 4/5 feedback from Ana (with an idea)".
- Once Supabase is connected, ratings are also saved in the `feedback` table and shown in the admin under **Feedback**, with the average score, a 5-to-1 star breakdown, filters (With ideas, Unread, 1–2 stars) and Mark as read. The table is created by `tools/supabase-setup.sql`.

## Adding menu items (admin only)

Only someone with **both** the admin login **and** a GitHub token for this repo can change the menu customers see. The token is the real lock — the demo login alone cannot publish anything.

**One-time setup (about 2 minutes)**
1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token** (direct link: https://github.com/settings/personal-access-tokens/new).
2. Name: `Coco Mogu menu`. Expiration: up to 1 year.
3. **Repository access → Only select repositories → `coconoodles`.**
4. **Permissions → Repository permissions → Contents → Read and write.** Leave everything else alone.
5. **Generate token**, copy it (starts with `github_pat_`).
6. In the admin dashboard → **Products** → **Connect GitHub** → paste it → **Connect**.

The token is saved only in that browser. Never send it to anyone or put it in the code. If it leaks, delete it on GitHub and make a new one.

**Adding or changing items**
1. **Products → Add product** (name, price, category, description, photo, options). Edit or hide existing ones the same way.
2. The panel at the top lists your unpublished changes.
3. Press **Publish to website**. Photos go to `images/menu/`, the menu goes to `data/menu.json`.
4. Customers see the new menu in about 1–2 minutes (GitHub Pages rebuild).

**Discard changes** throws away the draft and goes back to what is live.

## Connecting a backend later

Everything goes through `window.CM.api` in `js/store.js`. Each function already returns a Promise, so replace the inside of each one with a `fetch()` call to your server — the pages do not need to change.

| Function | Future endpoint (example) |
|---|---|
| `listProducts()` | `GET /api/products` |
| `saveProduct(p)` | `POST /api/products` or `PUT /api/products/:id` |
| `deleteProduct(id)` | `DELETE /api/products/:id` |
| `listCategories()` / `saveCategories()` | `GET/PUT /api/categories` |
| `listOrders()` | `GET /api/orders` |
| `createOrder(order)` | `POST /api/orders` |
| `updateOrderStatus(id, status)` | `PATCH /api/orders/:id/status` |
| `setPaymentStatus(id, s)` | `PATCH /api/orders/:id/payment` |
| `listExpenses()` / `addExpense()` / `deleteExpense()` | `GET/POST/DELETE /api/expenses` |
| `CM.payments.start(order)` | `POST /api/payments/gcash` → QR / payment link |

The data shapes (Product, Order, OrderItem, Expense) are written at the top of `js/store.js`. Use the same fields in the database.

Order statuses: `pending → confirmed → preparing → ready (Ready for Pickup / Out for Delivery) → completed`, or `cancelled`.

## Upload to GitHub

1. Unzip the folder.
2. On github.com/Nateman1829/coconoodles: **Add file → Upload files**.
3. Select everything inside the folder (**Ctrl+A**) — including the `css`, `js` and `images` folders — and drag it in. Click **Commit changes**.
4. Delete the old files the new site no longer uses: **`style.css`**, **`script.js`** (in the main folder) and **`images/gcash-qr.png`**. (Open each → ⋯ → Delete file → Commit.)
5. Wait 2–5 minutes, then open the site and press Ctrl+Shift+R.

## Making changes

- Menu items, prices and photos: use **Products** in the admin dashboard (saves in that browser), or change the default menu in `js/store.js` (`DEFAULT_PRODUCTS`) so it applies to everyone.
- Phone number, email and Web3Forms key: `CONFIG` at the top of `js/store.js`.
- Address and hours: the **Find us** section of `index.html`.

## Updating files

After changing any CSS or JS file, run `python3 tools/stamp.py`. It adds a new `?v=` stamp to the links in `index.html` and `admin.html`, so browsers load the new files instead of old saved copies.

## Admin tools (need the database)

Run the latest `tools/supabase-setup.sql` in the Supabase SQL Editor first (it is safe to run again).

- **Live order alerts**: keep the admin open and it checks for new orders every 20 seconds, then plays a sound, shows a pop-up and puts the count in the tab title. The bell button at the top turns alerts on or off.
- **Inventory**: turn on tracking for a product and enter how many you have. Orders take stock away automatically, a cancelled order puts it back, and the website shows "Only N left" or "Sold out" and refuses to sell more than you have.
- **Analytics**: revenue, orders and average order compared with the previous period, busiest hours and days, best sellers, and pickup/delivery and GCash/cash splits.
- **Customers**: customers grouped by phone number, with their orders, total spent and favourite item. Can be downloaded as a CSV.
- **Settings**: store hours, contact number, GCash number and name, delivery area and fee, and a switch that pauses online orders. The website picks up changes right away.
- **Print slip**: in any order, click Print slip to get an 80 mm receipt for the kitchen or the rider.
- **Activity log**: every order, status change, payment, stock, menu, expense and settings change, with who did it and when.

## Team members and limited access

Owner (natejoaquinaguisanda@gmail.com) has full access. In the admin, open **Team** to add staff:
1. Add their name, email and the sections they can open (presets: Cashier, Kitchen / preparer, Manager, or Custom).
2. In Supabase → Authentication → Users → Add user → Create new user, enter the same email and a password, and tick Auto Confirm User.
3. Give them the password and the admin link.

The database enforces the limits (row-level security), so staff can't reach other sections even with technical tricks. Only the owner can open Team. "Turn off" blocks someone right away. Team changes are recorded in the Activity log.
