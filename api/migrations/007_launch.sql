-- Launch (manual payments while Razorpay KYC is pending, free launch licences, analytics, feedback,
-- observability). Written 5 Dec 2026.

-- Source "launch" = AI credits that came with a free launch licence (capped at 50 per code).
alter table credit_grants drop constraint if exists credit_grants_source_check;
alter table credit_grants add constraint credit_grants_source_check check (source in ('trial', 'plus_month', 'pack', 'launch'));

-- Users may switch usage analytics off in Settings (default: on, with notice at sign-up).
alter table users add column if not exists analytics_off boolean not null default false;

-- ---------- Payment ledger: append-only, kept 8 years (books of account). ----------
-- Rows are never edited or deleted. The one exception is account deletion, which blanks the person's
-- user_id and account_email (anonymised) and keeps the money, method, reference and dates.
-- No foreign key on user_id, so the row survives the account.
create table if not exists payment_ledger (
  id              uuid primary key default gen_random_uuid(),
  seq             bigserial unique,                       -- sequential number, used as the receipt number
  kind            text not null check (kind in ('grant', 'revoke', 'refund')),
  user_id         uuid,                                   -- blanked on account deletion
  account_email   text,                                   -- blanked on account deletion
  product         text check (product in ('basic', 'plus', 'pack', 'licence')),
  effective_plan  text check (effective_plan in ('basic', 'plus')),
  days            int,
  method          text not null check (method in ('upi', 'bank', 'free')),
  amount_paise    int not null default 0 check (amount_paise >= 0),
  reference       text,                                   -- as typed by the admin, trimmed
  reference_norm  text,                                   -- trimmed, uppercase, no spaces: the unique key
  order_code      text,
  note            text not null default '',
  admin_email     text not null,
  grant_id        uuid references payment_ledger(id),     -- for revoke and refund: the grant they act on
  period_end      timestamptz,
  before_state    jsonb not null default '{}'::jsonb,
  after_state     jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
-- A payment reference (UPI UTR, bank reference, refund reference) can be used once.
create unique index if not exists payment_ledger_ref_once on payment_ledger (method, reference_norm)
  where kind in ('grant', 'refund') and reference_norm is not null;
create index if not exists payment_ledger_created_idx on payment_ledger (created_at);
create index if not exists payment_ledger_user_idx on payment_ledger (user_id, created_at);

create or replace function payment_ledger_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'payment ledger is append-only';
  end if;
  -- Only account deletion may change a row, and only to blank the person's own fields.
  if current_setting('gmd.anonymise', true) = 'on'
     and new.kind = old.kind and new.method = old.method and new.amount_paise = old.amount_paise
     and new.reference is not distinct from old.reference and new.reference_norm is not distinct from old.reference_norm
     and new.created_at = old.created_at and new.admin_email = old.admin_email and new.note = old.note
     and new.seq = old.seq and new.days is not distinct from old.days and new.product is not distinct from old.product
     and new.before_state = old.before_state and new.after_state = old.after_state then
    return new;
  end if;
  raise exception 'payment ledger is append-only';
end $$;
drop trigger if exists payment_ledger_guard_trg on payment_ledger;
create trigger payment_ledger_guard_trg before update or delete on payment_ledger
  for each row execute procedure payment_ledger_guard();

-- Order codes (GMD-XXXXXX) shown in the WhatsApp message and the UPI note. One payment per code.
create table if not exists pay_orders (
  code            text primary key,
  user_id         uuid not null references users(id) on delete cascade,
  product         text not null check (product in ('basic', 'plus', 'pack')),
  amount_paise    int not null,
  created_at      timestamptz not null default now(),
  used_at         timestamptz,
  used_ledger_id  uuid
);
create index if not exists pay_orders_user_idx on pay_orders (user_id, created_at desc);

-- ---------- Free launch licences ----------
create table if not exists launch_batches (
  id          uuid primary key default gen_random_uuid(),
  created_by  text not null,
  plan        text not null check (plan in ('basic', 'plus')),
  days        int not null check (days between 1 and 365),
  credits     int not null default 0 check (credits between 0 and 50),
  redeem_by   timestamptz not null,
  count       int not null,
  created_at  timestamptz not null default now()
);
-- Codes are stored as SHA-256 hashes only. A code is shown once, at creation.
create table if not exists launch_codes (
  id           uuid primary key default gen_random_uuid(),
  batch_id     uuid not null references launch_batches(id) on delete cascade,
  code_hash    text not null unique,
  label        text not null default '',
  plan         text not null check (plan in ('basic', 'plus')),
  days         int not null check (days between 1 and 365),
  credits      int not null default 0 check (credits between 0 and 50),
  redeem_by    timestamptz not null,
  disabled     boolean not null default false,
  redeemed_by  uuid,                                      -- blanked when that account is deleted
  redeemed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists launch_codes_batch_idx on launch_codes (batch_id);
-- One licence per account, even under concurrent redeems.
create table if not exists launch_redemptions (
  user_id     uuid primary key references users(id) on delete cascade,
  code_id     uuid not null unique references launch_codes(id),
  redeemed_at timestamptz not null default now()
);
-- Redeem attempts per account (rate limit: 5 an hour). No IP stored.
create table if not exists launch_attempts (
  id          bigserial primary key,
  user_id     uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists launch_attempts_user_idx on launch_attempts (user_id, created_at);

-- ---------- Admin audit: who did what, when, before and after ----------
create table if not exists admin_audit (
  id           bigserial primary key,
  admin_email  text not null,
  action       text not null,
  target       text not null default '',                 -- an email, a batch id or a ledger id
  before_state jsonb not null default '{}'::jsonb,
  after_state  jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on admin_audit (created_at desc);

-- ---------- First-party analytics (no third-party tracker, no cookie) ----------
-- Only whitelisted event names and small whitelisted properties. Kept 180 days.
create table if not exists analytics_events (
  id          bigint generated always as identity primary key,
  user_id     uuid references users(id) on delete cascade,
  name        text not null,
  props       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists analytics_events_created_idx on analytics_events (created_at);
create index if not exists analytics_events_user_idx on analytics_events (user_id, created_at);

-- Signed-out visitors: counts per day (IST) and route name only. No identifier.
create table if not exists route_views (
  day    date not null,
  route  text not null,
  views  int not null default 0,
  primary key (day, route)
);

-- ---------- Reviews (feedback). Never published automatically. ----------
create table if not exists feedback (
  id            bigint generated always as identity primary key,
  user_id       uuid references users(id) on delete cascade,
  rating        int not null check (rating between 1 and 5),
  comment       text not null default '',
  page          text not null default '',
  consent_quote boolean not null default false,            -- off unless the person ticks it
  created_at    timestamptz not null default now()
);
create index if not exists feedback_created_idx on feedback (created_at desc);

-- ---------- Observability ----------
-- Server and browser errors. Messages are scrubbed and truncated to 500 characters. Kept 30 days.
create table if not exists error_events (
  id          bigint generated always as identity primary key,
  source      text not null check (source in ('server', 'browser')),
  request_id  text,
  route       text not null default '',
  status      int,
  message     text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists error_events_created_idx on error_events (created_at desc);
