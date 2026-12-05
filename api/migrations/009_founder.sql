-- Founder changes, Dec 2026.
--  - Mobile number: collected once with consent, E.164 (+ and country code, digits only). Never logged or sent to analytics.
--  - Alerts: one email summary a day replaces the 2-hourly bundled emails, so the instant-email switch and its
--    bundling timestamp go. Telegram alerts have no daily limit by default (NULL = no limit).
--  - Feedback: a category ("Tell us what was hard") and an optional rating.

-- ---------- Mobile number ----------
alter table profiles add column if not exists mobile_number text;
alter table profiles add column if not exists mobile_consent_at timestamptz;
alter table profiles drop constraint if exists profiles_mobile_number_e164;
alter table profiles add constraint profiles_mobile_number_e164
  check (mobile_number is null or mobile_number ~ '^\+[1-9][0-9]{7,14}$');

-- ---------- Alerts ----------
alter table profiles drop column if exists email_instant;
alter table profiles drop column if exists last_email_alert_at;

-- NULL = no daily limit (the new default). 1 to 10 when the person sets one.
alter table profiles drop constraint if exists profiles_max_alerts_per_day_check;
alter table profiles add constraint profiles_max_alerts_per_day_check
  check (max_alerts_per_day is null or max_alerts_per_day between 1 and 10);
alter table profiles alter column max_alerts_per_day drop not null;
alter table profiles alter column max_alerts_per_day set default null;
-- Accounts still on the old default of 10 move to the new default, no limit.
update profiles set max_alerts_per_day = null where max_alerts_per_day = 10;

-- ---------- Feedback: category and optional rating ----------
alter table feedback add column if not exists category text not null default 'other';
alter table feedback drop constraint if exists feedback_category_check;
alter table feedback add constraint feedback_category_check
  check (category in ('confusing', 'broken', 'slow', 'idea', 'other'));
alter table feedback alter column rating drop not null;
alter table feedback drop constraint if exists feedback_rating_check;
alter table feedback add constraint feedback_rating_check check (rating is null or rating between 1 and 5);
