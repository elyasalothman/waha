-- Hissati progress sync (Waha tranche 2): one row per user holding the whole
-- Hissati progress payload as JSON. Never deleted by the hissati-progress API;
-- latest write wins by updated_at.
-- user_id is TEXT to match Better Auth user ids (see migrations/auth/0001_auth.sql).
create table if not exists hissati_progress (
  user_id text primary key,
  progress jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists hissati_progress_user_idx on hissati_progress (user_id, updated_at desc);
