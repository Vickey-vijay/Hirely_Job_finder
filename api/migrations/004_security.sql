-- Security hardening: session revocation, terms acceptance, resume upload limit,
-- and payment records that outlive the account.

-- Bumped on logout. A session token carries the version it was issued with; any other version is refused.
alter table users add column if not exists session_version int not null default 0;

-- Terms and Privacy Policy acceptance, recorded at first sign-in (version string and time).
alter table users add column if not exists terms_version text;
alter table users add column if not exists terms_accepted_at timestamptz;

-- Resume upload attempts per user. Counted over 24 hours in routes.ts.
create table if not exists resume_uploads (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists resume_uploads_user_idx on resume_uploads (user_id, created_at desc);

-- Payment records outlive the account: amount, date and payment id stay, the link to the person is removed.
alter table payments alter column user_id drop not null;
alter table payments drop constraint if exists payments_user_id_fkey;
alter table payments add constraint payments_user_id_fkey foreign key (user_id) references users(id) on delete set null;
