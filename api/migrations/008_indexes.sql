-- Indexes for queries that run often or grow over time. Additive only: no data changes, safe to re-run.
-- ai_ledger(created_at): the global daily AI cap runs on every AI call and filters by created_at only.
create index if not exists ai_ledger_created_idx on ai_ledger (created_at);
-- analytics_events(name, created_at): the admin funnel counts one event name over a time window.
create index if not exists analytics_events_name_idx on analytics_events (name, created_at);
-- payment_ledger(grant_id): refund and revoke checks and receipt lookups go through the grant.
create index if not exists payment_ledger_grant_idx on payment_ledger (grant_id);
