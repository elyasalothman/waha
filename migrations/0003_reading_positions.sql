-- Shared reading positions (Waha tranche 1): one row per user + kind + ref.
-- Never deleted by the positions API; latest write wins by updated_at.
-- user_id is TEXT to match Better Auth user ids (see migrations/auth/0001_auth.sql).
create table if not exists reading_positions (
  user_id text not null,
  kind text not null check (kind in ('quran', 'book')),
  ref text not null default '',
  position jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, ref)
);
create index if not exists reading_positions_user_idx on reading_positions (user_id, updated_at desc);
