-- Coco Mogu and Fried Noodles: database setup for Supabase
-- Paste all of this into Supabase > SQL Editor > New query, then tap Run.
-- Safe to run again: it only adds what is missing.
--
-- Rules in short:
--   Customers (anyone on the website) can only ADD an order, a GCash payment or a screenshot.
--   Only the owner account (natejoaquinaguisanda@gmail.com) can see or change anything.

-- ========== Orders ==========
create table if not exists public.orders (
  id text primary key check (char_length(id) between 3 and 40),
  created_at timestamptz not null default now(),
  customer_name text not null check (char_length(customer_name) between 1 and 80),
  customer_phone text not null check (char_length(customer_phone) between 7 and 30),
  fulfillment text not null check (fulfillment in ('pickup', 'delivery')),
  address text check (char_length(address) <= 300),
  notes text check (char_length(notes) <= 500),
  payment_method text not null check (payment_method in ('gcash', 'cod')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid')),
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled')),
  total numeric(10,2) not null check (total >= 0 and total < 100000),
  items jsonb not null check (jsonb_typeof(items) = 'array' and pg_column_size(items) < 20000),
  scheduled_for text check (char_length(scheduled_for) <= 80),
  history jsonb not null default '[]'::jsonb check (pg_column_size(history) < 20000)
);
alter table public.orders enable row level security;
grant insert on public.orders to anon, authenticated;
grant select, update on public.orders to authenticated;

drop policy if exists "Customers can place an order" on public.orders;
create policy "Customers can place an order" on public.orders
  for insert to anon, authenticated
  with check (status = 'pending' and payment_status = 'unpaid');
drop policy if exists "Owner can see orders" on public.orders;
create policy "Owner can see orders" on public.orders
  for select to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');
drop policy if exists "Owner can update orders" on public.orders;
create policy "Owner can update orders" on public.orders
  for update to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');

-- ========== GCash payments ==========
create table if not exists public.gcash_payments (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  order_id text not null check (char_length(order_id) between 3 and 40),
  customer_name text check (char_length(customer_name) <= 80),
  customer_phone text check (char_length(customer_phone) <= 30),
  amount numeric(10,2) check (amount >= 0 and amount < 100000),
  reference_no text check (char_length(reference_no) <= 30),
  gcash_name text check (char_length(gcash_name) <= 80),
  screenshot_path text check (char_length(screenshot_path) <= 200),
  status text not null default 'new' check (status in ('new', 'verified', 'rejected'))
);
alter table public.gcash_payments enable row level security;
grant insert on public.gcash_payments to anon, authenticated;
grant select, update on public.gcash_payments to authenticated;
grant usage on sequence public.gcash_payments_id_seq to anon, authenticated;

drop policy if exists "Customers can send a payment" on public.gcash_payments;
create policy "Customers can send a payment" on public.gcash_payments
  for insert to anon, authenticated with check (status = 'new');
drop policy if exists "Owner can see payments" on public.gcash_payments;
create policy "Owner can see payments" on public.gcash_payments
  for select to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');
drop policy if exists "Owner can update payments" on public.gcash_payments;
create policy "Owner can update payments" on public.gcash_payments
  for update to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');

-- ========== Expenses (owner only) ==========
create table if not exists public.expenses (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  category text check (char_length(category) <= 60),
  amount numeric(12,2) not null check (amount >= 0 and amount < 10000000),
  spent_on date not null,
  notes text check (char_length(notes) <= 500)
);
alter table public.expenses enable row level security;
grant select, insert, update, delete on public.expenses to authenticated;
grant usage on sequence public.expenses_id_seq to authenticated;

drop policy if exists "Owner manages expenses" on public.expenses;
create policy "Owner manages expenses" on public.expenses
  for all to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');

-- ========== Customer feedback (stars, comment, ideas) ==========
create table if not exists public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  rating smallint not null check (rating between 1 and 5),
  comment text check (char_length(comment) <= 1000),
  idea text check (char_length(idea) <= 1000),
  name text check (char_length(name) <= 80),
  order_id text check (char_length(order_id) <= 40),
  status text not null default 'new' check (status in ('new', 'read'))
);
alter table public.feedback enable row level security;
grant insert on public.feedback to anon, authenticated;
grant select, update on public.feedback to authenticated;
grant usage on sequence public.feedback_id_seq to anon, authenticated;

drop policy if exists "Customers can send feedback" on public.feedback;
create policy "Customers can send feedback" on public.feedback
  for insert to anon, authenticated with check (status = 'new');
drop policy if exists "Owner can see feedback" on public.feedback;
create policy "Owner can see feedback" on public.feedback
  for select to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');
drop policy if exists "Owner can update feedback" on public.feedback;
create policy "Owner can update feedback" on public.feedback
  for update to authenticated
  using ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com')
  with check ((auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');

-- ========== Screenshot storage (private) ==========
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gcash-proofs', 'gcash-proofs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "Customers can upload a screenshot" on storage.objects;
create policy "Customers can upload a screenshot" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'gcash-proofs');
drop policy if exists "Owner can view screenshots" on storage.objects;
create policy "Owner can view screenshots" on storage.objects
  for select to authenticated
  using (bucket_id = 'gcash-proofs' and (auth.jwt() ->> 'email') = 'natejoaquinaguisanda@gmail.com');

-- =====================================================================
-- Admin upgrade (Dec 2026): stock, store settings, activity log
-- =====================================================================

-- Helper: is the signed-in user the shop owner?
create or replace function public.is_owner() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'natejoaquinaguisanda@gmail.com'
$$;

-- ========== Stock (inventory) ==========
create table if not exists public.stock (
  product_id text primary key check (char_length(product_id) between 1 and 60),
  qty integer not null default 0 check (qty >= 0 and qty <= 100000),
  low_at integer not null default 5 check (low_at >= 0 and low_at <= 100000),
  tracked boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.stock enable row level security;
grant select on public.stock to anon, authenticated;
grant insert, update, delete on public.stock to authenticated;
drop policy if exists "Anyone can see stock" on public.stock;
create policy "Anyone can see stock" on public.stock for select to anon, authenticated using (true);
drop policy if exists "Owner adds stock" on public.stock;
create policy "Owner adds stock" on public.stock for insert to authenticated with check (public.is_owner());
drop policy if exists "Owner changes stock" on public.stock;
create policy "Owner changes stock" on public.stock for update to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy if exists "Owner removes stock" on public.stock;
create policy "Owner removes stock" on public.stock for delete to authenticated using (public.is_owner());

-- Take stock when an order is placed; refuse the order if an item ran out.
create or replace function public.take_stock_for_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare it record; cur record;
begin
  for it in
    select x->>'productId' as pid, sum(greatest(coalesce((x->>'qty')::int, 0), 0)) as q
    from jsonb_array_elements(new.items) x group by 1
  loop
    select * into cur from public.stock where product_id = it.pid for update;
    if found and cur.tracked then
      if cur.qty < it.q then
        raise exception 'OUT_OF_STOCK:%', it.pid using errcode = 'P0001';
      end if;
      update public.stock set qty = qty - it.q, updated_at = now() where product_id = it.pid;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists orders_take_stock on public.orders;
create trigger orders_take_stock before insert on public.orders
  for each row execute function public.take_stock_for_order();

-- Give stock back when an order is cancelled (and take it again if un-cancelled).
create or replace function public.return_stock_on_cancel() returns trigger
language plpgsql security definer set search_path = public as $$
declare sign int;
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then sign := 1;
  elsif old.status = 'cancelled' and new.status <> 'cancelled' then sign := -1;
  else return new; end if;
  update public.stock s set qty = greatest(0, s.qty + sign * x.q), updated_at = now()
  from (select y->>'productId' as pid, sum(greatest(coalesce((y->>'qty')::int, 0), 0)) as q
        from jsonb_array_elements(new.items) y group by 1) x
  where s.product_id = x.pid and s.tracked;
  return new;
end $$;
drop trigger if exists orders_return_stock on public.orders;
create trigger orders_return_stock after update of status on public.orders
  for each row execute function public.return_stock_on_cancel();

-- ========== Store settings (one row) ==========
create table if not exists public.settings (
  id smallint primary key default 1 check (id = 1),
  open_hour smallint not null default 10 check (open_hour between 0 and 23),
  close_hour smallint not null default 18 check (close_hour between 1 and 24),
  phone text not null default '0994 040 1443' check (char_length(phone) between 7 and 30),
  gcash_number text not null default '0994 040 1443' check (char_length(gcash_number) between 7 and 30),
  gcash_name text check (char_length(gcash_name) <= 80),
  delivery_area text not null default 'Barangay 172 and nearby streets' check (char_length(delivery_area) between 1 and 120),
  delivery_fee numeric(8,2) not null default 0 check (delivery_fee >= 0 and delivery_fee < 10000),
  orders_paused boolean not null default false,
  paused_message text check (char_length(paused_message) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;
alter table public.settings enable row level security;
grant select on public.settings to anon, authenticated;
grant update on public.settings to authenticated;
drop policy if exists "Anyone can read settings" on public.settings;
create policy "Anyone can read settings" on public.settings for select to anon, authenticated using (true);
drop policy if exists "Owner changes settings" on public.settings;
create policy "Owner changes settings" on public.settings for update to authenticated using (public.is_owner()) with check (public.is_owner());

-- Orders: the delivery fee charged (if any)
alter table public.orders add column if not exists delivery_fee numeric(8,2) not null default 0 check (delivery_fee >= 0 and delivery_fee < 10000);

-- ========== Activity log ==========
create table if not exists public.activity_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor text not null default coalesce(auth.jwt() ->> 'email', 'customer') check (char_length(actor) <= 120),
  action text not null check (char_length(action) between 1 and 60),
  target text check (char_length(target) <= 80),
  details text check (char_length(details) <= 500)
);
alter table public.activity_log enable row level security;
grant select, insert on public.activity_log to authenticated;
grant usage on sequence public.activity_log_id_seq to authenticated;
drop policy if exists "Owner reads the log" on public.activity_log;
create policy "Owner reads the log" on public.activity_log for select to authenticated using (public.is_owner());
drop policy if exists "Owner writes the log" on public.activity_log;
create policy "Owner writes the log" on public.activity_log for insert to authenticated with check (public.is_owner());

-- Orders write their own log entries (placed, status and payment changes).
create or replace function public.log_order_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce(auth.jwt() ->> 'email', 'customer');
begin
  if tg_op = 'INSERT' then
    insert into public.activity_log (actor, action, target, details)
    values ('customer', 'Order placed', new.id, new.customer_name || ' · ₱' || new.total || ' · ' || new.payment_method);
  else
    if new.status is distinct from old.status then
      insert into public.activity_log (actor, action, target, details) values (who, 'Order status changed', new.id, old.status || ' → ' || new.status);
    end if;
    if new.payment_status is distinct from old.payment_status then
      insert into public.activity_log (actor, action, target, details) values (who, 'Payment marked ' || new.payment_status, new.id, null);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists orders_log_insert on public.orders;
create trigger orders_log_insert after insert on public.orders for each row execute function public.log_order_activity();
drop trigger if exists orders_log_update on public.orders;
create trigger orders_log_update after update on public.orders for each row execute function public.log_order_activity();

-- =====================================================================
-- Order tracking for customers (track.html)
-- Customers still can't read the orders table. They can only call
-- track_order() with their order ID plus the secret tracking code from
-- their link, or plus the phone number they ordered with. It returns
-- only what the tracking page needs (no address, no full phone number).
-- =====================================================================
alter table public.orders add column if not exists track_token text check (track_token is null or char_length(track_token) between 16 and 64);

create or replace function public.track_order(p_id text, p_token text default null, p_phone text default null)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  o public.orders;
  pay public.gcash_payments;
  digits text;
begin
  if p_id is null or char_length(p_id) > 40 then return null; end if;
  select * into o from public.orders where id = upper(trim(p_id));
  if not found then return null; end if;
  if p_token is not null and o.track_token is not null and p_token = o.track_token then
    null;  -- secret link matches
  elsif p_phone is not null and char_length(regexp_replace(p_phone, '\D', '', 'g')) >= 10
        and right(regexp_replace(p_phone, '\D', '', 'g'), 10) = right(regexp_replace(o.customer_phone, '\D', '', 'g'), 10) then
    null;  -- same phone number (last 10 digits, so 0917… and +63 917… both work)
  else
    return null;
  end if;
  select * into pay from public.gcash_payments where order_id = o.id order by created_at desc limit 1;
  return json_build_object(
    'id', o.id,
    'created_at', o.created_at,
    'first_name', split_part(o.customer_name, ' ', 1),
    'status', o.status,
    'fulfillment', o.fulfillment,
    'scheduled_for', o.scheduled_for,
    'total', o.total,
    'delivery_fee', o.delivery_fee,
    'payment_method', o.payment_method,
    'payment_status', o.payment_status,
    'history', o.history,
    'items', (select coalesce(json_agg(json_build_object('name', i->>'name', 'qty', (i->>'qty')::int, 'options', i->>'optionsText')), '[]'::json)
              from jsonb_array_elements(o.items) i),
    'gcash', case when pay.id is null then null else json_build_object(
      'status', pay.status, 'sent_at', pay.created_at,
      'reference_end', right(coalesce(pay.reference_no, ''), 4)) end
  );
end $$;
revoke all on function public.track_order(text, text, text) from public;
grant execute on function public.track_order(text, text, text) to anon, authenticated;

-- =====================================================================
-- Team members with limited access (admin → Team)
-- The owner (natejoaquinaguisanda@gmail.com) can do everything.
-- Each staff member can only see and change the sections the owner
-- ticks for them. The database enforces this, not just the website.
-- Sections: dashboard, orders, payments, customers, feedback, products,
--           inventory, accounting, analytics, reports, activity, settings
-- =====================================================================
create table if not exists public.staff (
  email text primary key check (email = lower(email) and char_length(email) between 5 and 120),
  name text not null check (char_length(name) between 1 and 60),
  sections text[] not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.staff enable row level security;
grant select, insert, update, delete on public.staff to authenticated;

-- Can the signed-in person use this section?
create or replace function public.staff_can(p_section text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or exists (
    select 1 from public.staff s
    where s.email = lower(coalesce(auth.jwt() ->> 'email', '')) and s.active and p_section = any(s.sections))
$$;
create or replace function public.staff_can_any(p_sections text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or exists (
    select 1 from public.staff s
    where s.email = lower(coalesce(auth.jwt() ->> 'email', '')) and s.active and s.sections && p_sections)
$$;
create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner() or exists (
    select 1 from public.staff s where s.email = lower(coalesce(auth.jwt() ->> 'email', '')) and s.active)
$$;
grant execute on function public.staff_can(text), public.staff_can_any(text[]), public.is_team() to authenticated;

drop policy if exists "Owner manages the team" on public.staff;
create policy "Owner manages the team" on public.staff for all to authenticated
  using (public.is_owner()) with check (public.is_owner() and email <> 'natejoaquinaguisanda@gmail.com');
drop policy if exists "Staff can see their own access" on public.staff;
create policy "Staff can see their own access" on public.staff for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Orders: read for anyone with an orders-based section; change for Orders or GCash payments
drop policy if exists "Owner can see orders" on public.orders;
drop policy if exists "Team can see orders" on public.orders;
create policy "Team can see orders" on public.orders for select to authenticated
  using (public.staff_can_any(array['dashboard','orders','payments','customers','accounting','analytics','reports']));
drop policy if exists "Owner can update orders" on public.orders;
drop policy if exists "Team can update orders" on public.orders;
create policy "Team can update orders" on public.orders for update to authenticated
  using (public.staff_can_any(array['orders','payments'])) with check (public.staff_can_any(array['orders','payments']));

-- GCash payments and screenshots
drop policy if exists "Owner can see payments" on public.gcash_payments;
drop policy if exists "Team can see payments" on public.gcash_payments;
create policy "Team can see payments" on public.gcash_payments for select to authenticated using (public.staff_can('payments'));
drop policy if exists "Owner can update payments" on public.gcash_payments;
drop policy if exists "Team can update payments" on public.gcash_payments;
create policy "Team can update payments" on public.gcash_payments for update to authenticated
  using (public.staff_can('payments')) with check (public.staff_can('payments'));
drop policy if exists "Owner can view screenshots" on storage.objects;
drop policy if exists "Team can view screenshots" on storage.objects;
create policy "Team can view screenshots" on storage.objects for select to authenticated
  using (bucket_id = 'gcash-proofs' and public.staff_can('payments'));

-- Expenses: read for Accounting, Reports, Analytics; change only for Accounting
drop policy if exists "Owner manages expenses" on public.expenses;
drop policy if exists "Team can see expenses" on public.expenses;
create policy "Team can see expenses" on public.expenses for select to authenticated
  using (public.staff_can_any(array['accounting','reports','analytics']));
drop policy if exists "Team adds expenses" on public.expenses;
create policy "Team adds expenses" on public.expenses for insert to authenticated with check (public.staff_can('accounting'));
drop policy if exists "Team changes expenses" on public.expenses;
create policy "Team changes expenses" on public.expenses for update to authenticated
  using (public.staff_can('accounting')) with check (public.staff_can('accounting'));
drop policy if exists "Team removes expenses" on public.expenses;
create policy "Team removes expenses" on public.expenses for delete to authenticated using (public.staff_can('accounting'));

-- Feedback
drop policy if exists "Owner can see feedback" on public.feedback;
drop policy if exists "Team can see feedback" on public.feedback;
create policy "Team can see feedback" on public.feedback for select to authenticated using (public.staff_can('feedback'));
drop policy if exists "Owner can update feedback" on public.feedback;
drop policy if exists "Team can update feedback" on public.feedback;
create policy "Team can update feedback" on public.feedback for update to authenticated
  using (public.staff_can('feedback')) with check (public.staff_can('feedback'));

-- Stock
drop policy if exists "Owner adds stock" on public.stock;
drop policy if exists "Team adds stock" on public.stock;
create policy "Team adds stock" on public.stock for insert to authenticated with check (public.staff_can('inventory'));
drop policy if exists "Owner changes stock" on public.stock;
drop policy if exists "Team changes stock" on public.stock;
create policy "Team changes stock" on public.stock for update to authenticated
  using (public.staff_can('inventory')) with check (public.staff_can('inventory'));
drop policy if exists "Owner removes stock" on public.stock;
drop policy if exists "Team removes stock" on public.stock;
create policy "Team removes stock" on public.stock for delete to authenticated using (public.staff_can('inventory'));

-- Store settings
drop policy if exists "Owner changes settings" on public.settings;
drop policy if exists "Team changes settings" on public.settings;
create policy "Team changes settings" on public.settings for update to authenticated
  using (public.staff_can('settings')) with check (public.staff_can('settings'));

-- Activity log: anyone on the team writes their own entries; only Activity log access can read
drop policy if exists "Owner reads the log" on public.activity_log;
drop policy if exists "Team reads the log" on public.activity_log;
create policy "Team reads the log" on public.activity_log for select to authenticated using (public.staff_can('activity'));
drop policy if exists "Owner writes the log" on public.activity_log;
drop policy if exists "Team writes the log" on public.activity_log;
create policy "Team writes the log" on public.activity_log for insert to authenticated
  with check (public.is_team() and actor = coalesce(auth.jwt() ->> 'email', ''));

-- Log changes to the team
create or replace function public.log_staff_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := coalesce(auth.jwt() ->> 'email', 'system');
begin
  if tg_op = 'DELETE' then
    insert into public.activity_log (actor, action, target, details) values (who, 'Team member removed', old.name, old.email);
    return old;
  end if;
  insert into public.activity_log (actor, action, target, details)
  values (who, case when tg_op = 'INSERT' then 'Team member added' else 'Team member updated' end, new.name,
          new.email || ' · ' || case when new.active then 'active' else 'turned off' end || ' · ' || coalesce(array_to_string(new.sections, ', '), ''));
  return new;
end $$;
drop trigger if exists staff_log on public.staff;
create trigger staff_log after insert or update or delete on public.staff for each row execute function public.log_staff_change();

-- =====================================================================
-- Display names for logins (Supabase → Authentication → Users)
-- Team members get the name you typed in admin → Team, now and whenever
-- you change it, even if you create their login later.
-- The owner's name can be changed in admin → Team → "Your display name".
-- =====================================================================
create or replace function public.name_meta(p_name text) returns jsonb
language sql immutable as $$
  select jsonb_build_object('display_name', p_name, 'full_name', p_name, 'name', p_name)
$$;

-- When a team member is added or renamed, update their login's display name
create or replace function public.sync_staff_display_name() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update auth.users
     set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || public.name_meta(new.name)
   where lower(email) = new.email;
  return new;
end $$;
drop trigger if exists staff_display_name on public.staff;
create trigger staff_display_name after insert or update of name on public.staff
  for each row execute function public.sync_staff_display_name();

-- When you create a login in Supabase for someone already on the team, give it their name
create or replace function public.name_new_login() returns trigger
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  select s.name into n from public.staff s where s.email = lower(new.email);
  if n is not null and coalesce(new.raw_user_meta_data ->> 'display_name', '') = '' then
    new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) || public.name_meta(n);
  end if;
  return new;
end $$;
drop trigger if exists name_new_login on auth.users;
create trigger name_new_login before insert on auth.users
  for each row execute function public.name_new_login();

-- Fill in names for logins that already exist (doesn't overwrite a name you already set)
update auth.users u
   set raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || public.name_meta(s.name)
  from public.staff s
 where lower(u.email) = s.email and coalesce(u.raw_user_meta_data ->> 'display_name', '') = '';
update auth.users
   set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || public.name_meta('Nathan Aguisanda')
 where lower(email) = 'natejoaquinaguisanda@gmail.com' and coalesce(raw_user_meta_data ->> 'display_name', '') = '';
