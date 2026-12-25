create table if not exists watches (
  id uuid primary key, trip text not null, stop text not null,
  told bigint not null,             -- the bus time the rider last heard from us
  push text not null, made_at timestamptz not null default now());
create index if not exists watches_bus on watches (trip, stop);
create index if not exists watches_push on watches (push);
create index if not exists watches_told on watches (told);
create table if not exists outbox (
  id bigint generated always as identity primary key,
  watch uuid not null, push text not null, kind text not null,
  told_before bigint not null, t bigint not null,
  good_until timestamptz not null,  -- a late warning is worse than none
  free_at timestamptz not null default now(), attempts int not null default 0,
  state text not null default 'due', done_at timestamptz,
  unique (watch, kind, told_before)); -- the same change can never be queued twice
create index if not exists outbox_due on outbox (good_until) where state = 'due';
