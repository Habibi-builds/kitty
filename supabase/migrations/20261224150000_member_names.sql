-- Member names for circles created on /new.
--
-- Names live here, not on the chain. Only the circle's organizer can set them,
-- once, right after creating the circle, without signing anything extra:
--
-- 1. Before the wallet opens, the page saves a draft: organizer, the member
--    list (as a fingerprint), the names, and the fingerprint of a one-time
--    code that only that browser knows.
-- 2. After the circle is created, the server checks the transaction on the
--    chain and calls save_member_names with the code. The draft must have been
--    saved BEFORE that transaction was confirmed, so someone who only sees the
--    circle once it's on the chain is too late. If two drafts could match the
--    same circle, no names are saved at all: the worst anyone can do is
--    prevent names, never set wrong ones.
--
-- Server only: RLS on, no policies, nothing granted to anon/authenticated.

create table if not exists public.member_name_drafts (
  id           uuid        primary key default gen_random_uuid(),
  code_hash    text        not null unique,
  organizer    text        not null check (organizer ~ '^G[A-Z2-7]{55}$'),
  members_hash text        not null,
  -- The names in turn order, as a JSON array of strings or nulls.
  names        jsonb       not null check (jsonb_typeof(names) = 'array'),
  created_at   timestamptz not null default now(),
  used         boolean     not null default false
);
create index if not exists member_name_drafts_match on public.member_name_drafts (organizer, members_hash, created_at);

-- One row per named member.
create table if not exists public.member_names (
  circle_id  integer     not null check (circle_id >= 0),
  address    text        not null check (address ~ '^G[A-Z2-7]{55}$'),
  name       text        not null check (char_length(name) between 1 and 20),
  created_at timestamptz not null default now(),
  primary key (circle_id, address)
);

-- Circles whose names are decided (saved, or refused as ambiguous): never again.
create table if not exists public.member_names_decided (
  circle_id  integer     primary key,
  outcome    text        not null check (outcome in ('saved', 'ambiguous')),
  created_at timestamptz not null default now()
);

alter table public.member_name_drafts   enable row level security;
alter table public.member_names         enable row level security;
alter table public.member_names_decided enable row level security;
revoke all on public.member_name_drafts, public.member_names, public.member_names_decided from anon, authenticated;

-- Save a circle's names from its draft, once. Returns:
--   'saved'      names saved
--   'already'    this circle's names were decided before
--   'no-draft'   no draft with this code matches (wrong code, too late, or too early)
--   'ambiguous'  more than one draft matches: no names, ever
create or replace function public.save_member_names(
  p_code_hash    text,
  p_circle_id    integer,
  p_organizer    text,
  p_members_hash text,
  p_members      jsonb,        -- addresses in turn order (from the chain)
  p_tx_time      timestamptz   -- when the create transaction was confirmed
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  matches integer;
  draft   public.member_name_drafts%rowtype;
  i       integer;
begin
  if exists (select 1 from public.member_names_decided where circle_id = p_circle_id) then
    return 'already';
  end if;

  -- Drafts for this organizer and member list, saved in the 30 minutes before the transaction.
  select count(*) into matches
  from public.member_name_drafts
  where organizer = p_organizer and members_hash = p_members_hash and not used
    and created_at < p_tx_time and created_at > p_tx_time - interval '30 minutes';

  if matches > 1 then
    insert into public.member_names_decided (circle_id, outcome) values (p_circle_id, 'ambiguous')
      on conflict do nothing;
    return 'ambiguous';
  end if;

  select * into draft
  from public.member_name_drafts
  where code_hash = p_code_hash and organizer = p_organizer and members_hash = p_members_hash and not used
    and created_at < p_tx_time and created_at > p_tx_time - interval '30 minutes'
  for update;
  if not found or matches <> 1 then
    return 'no-draft';
  end if;
  if jsonb_array_length(draft.names) <> jsonb_array_length(p_members) then
    return 'no-draft';
  end if;

  insert into public.member_names_decided (circle_id, outcome) values (p_circle_id, 'saved')
    on conflict do nothing;
  if not found then
    return 'already';
  end if;

  for i in 0 .. jsonb_array_length(p_members) - 1 loop
    if jsonb_typeof(draft.names -> i) = 'string' then
      insert into public.member_names (circle_id, address, name)
      values (p_circle_id, p_members ->> i, draft.names ->> i);
    end if;
  end loop;
  update public.member_name_drafts set used = true where id = draft.id;
  return 'saved';
end;
$$;

revoke all on function public.save_member_names(text, integer, text, text, jsonb, timestamptz) from public, anon, authenticated;

-- The server's key (service_role) gets exactly what it uses. This Supabase
-- project doesn't grant new tables to service_role by itself.
grant usage on schema public to service_role;
grant select, insert, update, delete on public.member_name_drafts, public.member_names, public.member_names_decided to service_role;
grant execute on function public.save_member_names(text, integer, text, text, jsonb, timestamptz) to service_role;

-- Forget unused drafts after a day.
select cron.schedule(
  'kitty-name-drafts-cleanup',
  '23 3 * * *',
  $$ delete from public.member_name_drafts where created_at < now() - interval '1 day'; $$
);

-- Tell the REST API about the new tables right away.
notify pgrst, 'reload schema';

-- Check: this should list the 3 tables above.
select table_name
from information_schema.tables
where table_schema = 'public' and table_name like 'member_name%'
order by table_name;
