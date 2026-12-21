-- Book reader counting (Waha): one aggregate row per book for total opens,
-- plus one row per registered reader (distinct signed-in readers, their own
-- open counts and first/last open times). Written by POST /api/book-open;
-- anonymous opens only raise the aggregate counter.
create table if not exists book_open_counts (
  book_ref text primary key,
  opens bigint not null default 0
);
create table if not exists book_readers (
  book_ref text not null,
  user_id text not null,
  opens int not null default 1,
  first_open_at timestamptz not null default now(),
  last_open_at timestamptz not null default now(),
  primary key (book_ref, user_id)
);
create index if not exists book_readers_book_idx on book_readers (book_ref);
