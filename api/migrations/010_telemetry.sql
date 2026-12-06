-- Telemetry (Dec 2026). First party only. No third-party scripts, no cookies, no fingerprinting.
--  - Raw events: kept 90 days, then rolled into telemetry_daily (totals only) and deleted.
--  - Sign-in log: full IP here ONLY (admin view), kept 180 days. Analytics use the truncated IP (IPv4 /24, IPv6 /48),
--    which is computed in code and never stored as the full address anywhere else.
--  - AI usage: ai_ledger holds each call (90 days), then rolls into telemetry_ai_daily.
--  - Active days: one row per person per active day (IST), kept 400 days, for actives, return visits and retention.
--  - Account deletion removes every row that has a user_id (cascade). Sign-in failures with no account are matched
--    by a keyed hash of the email, so deletion removes them too.

-- ---------- Browser and server events (no text content, no input values) ----------
create table if not exists telemetry_events (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  day         date not null default ((now() at time zone 'Asia/Kolkata')::date),
  user_id     uuid references users(id) on delete cascade,      -- null = signed out
  name        text not null check (name in ('page_view', 'click', 'ai_open', 'plan_view', 'signup_start')),
  el          text check (el is null or el ~ '^[a-z0-9_.-]{1,60}$'),
  route       text not null default 'other' check (route ~ '^[a-z_]{1,40}$'),
  source      text not null default 'browser' check (source in ('browser', 'server'))
);
create index if not exists telemetry_events_day_idx on telemetry_events (day);
create index if not exists telemetry_events_created_idx on telemetry_events (created_at);
create index if not exists telemetry_events_user_idx on telemetry_events (user_id, day);

-- Rolled-up totals for events older than 90 days. No user ids: totals only, so nothing identifies anyone.
create table if not exists telemetry_daily (
  day        date not null,
  name       text not null,
  el         text not null default '',
  route      text not null default '',
  signed_in  boolean not null,
  events     bigint not null default 0,
  primary key (day, name, el, route, signed_in)
);

-- ---------- Days a person was active (return visits, actives, retention) ----------
create table if not exists user_activity_days (
  user_id  uuid not null references users(id) on delete cascade,
  day      date not null,
  primary key (user_id, day)
);
create index if not exists user_activity_day_idx on user_activity_days (day);

-- ---------- Sign-in log: success and failure. Full IP is kept here only, for 180 days. ----------
create table if not exists signin_log (
  id          bigserial primary key,
  created_at  timestamptz not null default now(),
  outcome     text not null check (outcome in ('success', 'failure')),
  method      text not null check (method in ('google', 'email')),
  reason      text not null default '' check (reason ~ '^[a-z_]{0,40}$'),  -- for failures: a fixed code, never free text
  user_id     uuid references users(id) on delete cascade,
  email_key   text,                                                       -- keyed hash of the email (failures before an account exists)
  ip          text,                                                       -- FULL address. Admin view only.
  ip_prefix   text,                                                       -- truncated (IPv4 /24, IPv6 /48). Used for everything else.
  browser     text not null default 'Other',
  os          text not null default 'Other'
);
create index if not exists signin_log_created_idx on signin_log (created_at);
create index if not exists signin_log_email_idx on signin_log (email_key, created_at) where email_key is not null;
create index if not exists signin_log_ip_idx on signin_log (ip, created_at) where ip is not null;
create index if not exists signin_log_user_idx on signin_log (user_id, created_at);

-- ---------- AI usage rolled up after 90 days (per person, feature and day) ----------
create table if not exists telemetry_ai_daily (
  day          date not null,
  user_id      uuid not null references users(id) on delete cascade,
  feature      text not null,
  calls        int not null default 0,
  tokens_in    bigint not null default 0,
  tokens_out   bigint not null default 0,
  cost_paise   bigint not null default 0,
  primary key (day, user_id, feature)
);

-- ---------- 18 or older: the confirmation given at sign-in, with its time ----------
alter table users add column if not exists age_confirmed_at timestamptz;
