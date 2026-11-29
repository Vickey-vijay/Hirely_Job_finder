-- Relaunch (29 Nov 2026): Basic and Plus plans, AI credits, jobs in every country, internships,
-- deterministic resume intake, niche requests. WhatsApp and Adzuna are removed.

-- ---- Plans: starter -> basic, plus stays, pro -> plus ----
update subscriptions set plan = 'basic' where plan = 'starter';
update subscriptions set plan = 'plus' where plan = 'pro';

-- ---- Adzuna terms forbid paid use: remove its sources (their jobs and matches go with them) ----
delete from sources where kind = 'adzuna';

-- ---- Jobs: where they are, not only India; job or internship ----
alter table jobs add column if not exists countries text[] not null default '{}';        -- ISO 3166 alpha-2 codes
alter table jobs add column if not exists location_scope text not null default 'unknown'
  check (location_scope in ('country', 'region', 'worldwide', 'unknown'));
alter table jobs add column if not exists job_type text not null default 'job'
  check (job_type in ('job', 'internship', 'unknown'));
update jobs set countries = array['IN'], location_scope = 'country' where in_india and location_scope = 'unknown';
-- Internships: whole-word match only, so "internal" and "international" are not internships.
update jobs set job_type = 'internship'
  where title ~* '\m(intern|interns|internship|internships|trainee|trainees|apprentice|apprenticeship|working student)\M';
drop index if exists jobs_active_idx;
alter table jobs drop column if exists in_india;
create index if not exists jobs_active_idx on jobs (active, location_scope, first_seen_at desc);
create index if not exists jobs_countries_idx on jobs using gin (countries);
create index if not exists jobs_job_type_idx on jobs (job_type);

-- ---- Profile: countries, time zone, remote preference, internships, promotions ----
alter table profiles drop column if exists phone;
alter table profiles drop column if exists whatsapp_opt_in;
alter table profiles drop column if exists opt_in_at;
alter table profiles drop column if exists wa_last_inbound_at;
alter table profiles add column if not exists home_country text not null default '';
alter table profiles add column if not exists work_countries text[] not null default '{}';
alter table profiles add column if not exists needs_sponsorship boolean not null default false;
alter table profiles add column if not exists timezone text not null default 'Asia/Kolkata';
alter table profiles add column if not exists remote_pref text not null default 'any'
  check (remote_pref in ('remote', 'hybrid', 'onsite', 'any'));
alter table profiles add column if not exists looking_for text not null default 'jobs'
  check (looking_for in ('jobs', 'internships', 'both'));
alter table profiles add column if not exists field_years numeric(4,1);
alter table profiles add column if not exists resume_parse jsonb;              -- deterministic parse, for the intake
alter table profiles add column if not exists promos_opt_in boolean not null default false;
alter table profiles add column if not exists last_email_alert_at timestamptz;  -- email alerts are bundled, at most every 2 hours
-- Everyone so far is in India.
update profiles set home_country = 'IN', work_countries = array['IN'] where home_country = '' and work_countries = '{}';

-- ---- Alerts: the user's local day instead of the India day ----
alter table alert_log rename column ist_day to local_day;

-- ---- Intake answers: one row per question, saved as each is answered ----
create table if not exists intake_answers (
  user_id      uuid not null references users(id) on delete cascade,
  question_key text not null,
  value        jsonb not null,
  answered_at  timestamptz not null default now(),
  primary key (user_id, question_key)
);

-- ---- Niche requests: a role or country we do not cover yet ----
create table if not exists niche_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  niche       text not null,
  countries   text[] not null default '{}',
  covered     boolean not null default false,       -- had open matches when requested
  status      text not null default 'open' check (status in ('open', 'added')),
  email_sent  boolean not null default false,
  created_at  timestamptz not null default now(),
  added_at    timestamptz,
  unique (user_id, niche)
);
create index if not exists niche_requests_status_idx on niche_requests (status, created_at desc);

-- ---- AI credits ----
-- A grant is one batch of credits with its own expiry. source: trial (Basic, once), plus_month (Plus, each billing month), pack (one-time).
create table if not exists credit_grants (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  source      text not null check (source in ('trial', 'plus_month', 'pack')),
  amount      int not null check (amount > 0),
  used        int not null default 0 check (used >= 0 and used <= amount),
  granted_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  order_id    text not null,                        -- trial | <subscription id>:<period start> | Razorpay order id
  unique (user_id, source, order_id)
);
create index if not exists credit_grants_user_idx on credit_grants (user_id, expires_at);

-- Razorpay one-time orders for credit packs. Status moves to paid once, whichever of browser or webhook arrives first.
create table if not exists credit_orders (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  provider_ref text not null unique,
  amount_paise int not null,
  status       text not null default 'created' check (status in ('created', 'paid')),
  created_at   timestamptz not null default now(),
  paid_at      timestamptz
);

-- Every AI call: credits reserved before, committed after a good answer, released on failure.
create table if not exists ai_ledger (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references users(id) on delete cascade,
  feature              text not null,
  status               text not null check (status in ('reserved', 'committed', 'released')),
  credits              int not null,
  allocations          jsonb not null default '[]',   -- [{grantId, credits}] so a release can give them back
  tokens_in            int not null default 0,
  tokens_out           int not null default 0,
  reserved_cost_paise  int not null default 0,        -- worst case, counted against the monthly ceiling
  est_cost_paise       int not null default 0,        -- actual, after the answer
  month                text not null,                 -- YYYY-MM (UTC)
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index if not exists ai_ledger_user_idx on ai_ledger (user_id, created_at desc);

-- Monthly AI spend, global. The ceiling check and the reservation are one conditional update.
create table if not exists ai_budget (
  month       text primary key,
  spent_paise bigint not null default 0
);

-- Security events from the assistant (canary leaks, injection attempts). Short detail only.
create table if not exists ai_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references users(id) on delete cascade,
  kind       text not null,
  detail     text not null default '',
  created_at timestamptz not null default now()
);

-- Assistant conversation, stored on the server. The client never sends history.
create table if not exists chat_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  mode       text not null check (mode in ('resume', 'interview')),
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_user_idx on chat_messages (user_id, created_at desc);

-- Latest resume check per person.
create table if not exists resume_checks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  result     jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists resume_checks_user_idx on resume_checks (user_id, created_at desc);

-- Tailored resume: the checker's list of facts it could not find in the resume.
alter table tailored_resumes add column if not exists unverified jsonb not null default '[]';
