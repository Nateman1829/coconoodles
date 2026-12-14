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
