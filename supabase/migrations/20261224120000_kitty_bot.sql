-- Kitty bot: what it needs to remember between ticks.
--
-- Only the server (Supabase service key, used from Vercel) reads or writes
-- these tables. Row Level Security is on with no policies, and the anon and
-- authenticated roles get no grants, so the public API keys can't see them.
--
-- No message text is stored: only ids, keys and a hash of the bot's own
-- status message (to know whether it needs editing).

-- Chats the bot talks in (Telegram groups and private chats).
create table if not exists public.bot_chats (
  channel    text        not null default 'telegram',
  chat_id    text        not null,
  kind       text        not null check (kind in ('private', 'group')),
  active     boolean     not null default true,
  created_at timestamptz not null default now(),
  primary key (channel, chat_id)
);

-- Which chat follows which circle.
create table if not exists public.bot_follows (
  channel    text        not null,
  chat_id    text        not null,
  circle_id  integer     not null check (circle_id >= 0),
  created_at timestamptz not null default now(),
  primary key (channel, chat_id, circle_id),
  foreign key (channel, chat_id) references public.bot_chats (channel, chat_id)
    on delete cascade on update cascade
);
create index if not exists bot_follows_circle on public.bot_follows (circle_id);

-- The last state the bot saw of each followed circle (public chain data).
create table if not exists public.bot_circles (
  circle_id  integer     primary key,
  state      jsonb       not null,
  ledger     bigint      not null default 0,
  updated_at timestamptz not null default now()
);

-- Every message the bot sent, under a fixed key per chat, e.g.
-- "payout:24:1" or "status:24:2". The primary key is what stops duplicates:
-- a message is claimed (inserted) before it is sent, so a second tick that
-- tries the same key finds it taken.
create table if not exists public.bot_messages (
  channel    text        not null,
  chat_id    text        not null,
  key        text        not null,
  state      text        not null default 'sending' check (state in ('sending', 'sent')),
  message_id text,
  text_hash  text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (channel, chat_id, key),
  foreign key (channel, chat_id) references public.bot_chats (channel, chat_id)
    on delete cascade on update cascade
);

-- A person's own claim of a wallet address (not verified), for /mypayout and
-- private reminders. Keyed by the chat app's user id.
create table if not exists public.bot_wallets (
  channel    text        not null default 'telegram',
  user_id    text        not null,
  address    text        not null check (address ~ '^G[A-Z2-7]{55}$'),
  updated_at timestamptz not null default now(),
  primary key (channel, user_id)
);
create index if not exists bot_wallets_address on public.bot_wallets (address);

-- Telegram update ids already handled, so Telegram's retries are ignored.
-- Only the number is kept; a daily job deletes rows older than 3 days.
create table if not exists public.bot_updates (
  update_id   bigint      primary key,
  received_at timestamptz not null default now()
);

-- Settings: the tick secret (made here, never typed by a person) and the
-- keep-alive timestamp.
create table if not exists public.bot_settings (
  name       text        primary key,
  value      text        not null,
  updated_at timestamptz not null default now()
);
insert into public.bot_settings (name, value)
values ('tick_secret', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

-- A lease so two ticks never run at the same time.
create table if not exists public.bot_locks (
  name  text        primary key,
  until timestamptz not null
);

-- Lock everything down: server (service_role) only.
alter table public.bot_chats    enable row level security;
alter table public.bot_follows  enable row level security;
alter table public.bot_circles  enable row level security;
alter table public.bot_messages enable row level security;
alter table public.bot_wallets  enable row level security;
alter table public.bot_updates  enable row level security;
alter table public.bot_settings enable row level security;
alter table public.bot_locks    enable row level security;
revoke all on public.bot_chats, public.bot_follows, public.bot_circles, public.bot_messages,
  public.bot_wallets, public.bot_updates, public.bot_settings, public.bot_locks
  from anon, authenticated;

-- Take the named lease for p_secs seconds. True if this caller got it.
create or replace function public.bot_try_lock(p_name text, p_secs integer)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  got boolean;
begin
  insert into public.bot_locks (name, until)
  values (p_name, now() + make_interval(secs => p_secs))
  on conflict (name) do update set until = excluded.until
    where public.bot_locks.until < now()
  returning true into got;
  return coalesce(got, false);
end;
$$;

create or replace function public.bot_unlock(p_name text)
returns void
language sql
set search_path = ''
as $$
  delete from public.bot_locks where name = p_name;
$$;

-- A Telegram group that became a supergroup gets a new chat id: move its rows.
create or replace function public.bot_move_chat(p_channel text, p_old text, p_new text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.bot_chats where channel = p_channel and chat_id = p_new) then
    insert into public.bot_follows (channel, chat_id, circle_id)
      select channel, p_new, circle_id from public.bot_follows where channel = p_channel and chat_id = p_old
      on conflict do nothing;
    delete from public.bot_chats where channel = p_channel and chat_id = p_old;
  else
    update public.bot_chats set chat_id = p_new where channel = p_channel and chat_id = p_old;
  end if;
end;
$$;

-- A small real write, called daily by Vercel Cron, so the project counts as active.
create or replace function public.bot_keepalive()
returns timestamptz
language sql
set search_path = ''
as $$
  insert into public.bot_settings (name, value, updated_at) values ('keepalive', now()::text, now())
  on conflict (name) do update set value = excluded.value, updated_at = excluded.updated_at
  returning updated_at;
$$;

revoke all on function public.bot_try_lock(text, integer), public.bot_unlock(text),
  public.bot_move_chat(text, text, text), public.bot_keepalive()
  from public, anon, authenticated;
grant execute on function public.bot_try_lock(text, integer), public.bot_unlock(text),
  public.bot_move_chat(text, text, text), public.bot_keepalive()
  to service_role;
