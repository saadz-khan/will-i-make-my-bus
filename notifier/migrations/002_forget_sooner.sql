-- The push address is the one personal thing we hold. Drop it from finished warnings at once, and the rows after a week.
alter table outbox alter column push drop not null;
create index if not exists outbox_done on outbox (done_at) where done_at is not null;
