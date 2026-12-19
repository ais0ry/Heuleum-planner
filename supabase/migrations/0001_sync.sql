-- Heuleum sync schema. The server stores encrypted blobs and sync metadata only.
-- Every row belongs to one user; Row Level Security restricts access to auth.uid().

create table if not exists public.sync_records (
  user_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id          text        not null,
  entity_type text        not null,
  version     integer     not null,
  updated_at  timestamptz not null,
  ciphertext  text        not null,
  nonce       text        not null,
  -- Monotonic cursor for pulls; bumped by trigger on every insert/update.
  seq         bigint      not null default 0,
  primary key (user_id, id)
);

create sequence if not exists public.sync_records_seq;

create or replace function public.sync_records_bump_seq()
returns trigger language plpgsql as $$
begin
  new.seq := nextval('public.sync_records_seq');
  new.user_id := auth.uid();
  return new;
end $$;

drop trigger if exists sync_records_bump_seq on public.sync_records;
create trigger sync_records_bump_seq
  before insert or update on public.sync_records
  for each row execute function public.sync_records_bump_seq();

create index if not exists sync_records_user_seq on public.sync_records (user_id, seq);

-- Wrapped data key (passphrase- and recovery-key-wrapped). No secret in the clear.
create table if not exists public.sync_keys (
  user_id    uuid        primary key default auth.uid() references auth.users (id) on delete cascade,
  envelope   jsonb       not null,
  updated_at timestamptz not null default now()
);

alter table public.sync_records enable row level security;
alter table public.sync_keys    enable row level security;

drop policy if exists "own records" on public.sync_records;
create policy "own records" on public.sync_records
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own key" on public.sync_keys;
create policy "own key" on public.sync_keys
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Realtime: let clients get "something changed" hints for their own rows.
alter publication supabase_realtime add table public.sync_records;
