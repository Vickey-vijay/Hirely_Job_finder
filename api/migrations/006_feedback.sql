-- Tester feedback, 29 Nov 2026.
-- Alerts per day: no longer asked during set-up; the default is 10 and people change it in Settings.
alter table profiles alter column max_alerts_per_day set default 10;
update profiles set max_alerts_per_day = 10 where max_alerts_per_day = 5;
delete from intake_answers where question_key = 'max_alerts_per_day';

-- Salary preference (yearly). 0 or null means no preference.
alter table profiles add column if not exists expected_salary numeric;
alter table profiles add column if not exists salary_currency text not null default '';

-- Saved (starred) matches, independent of new / applied / not for me.
alter table matches add column if not exists saved boolean not null default false;
