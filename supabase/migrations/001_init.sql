-- Typto Supabase Schema (001_init.sql)
-- Tables: sheet_cells, margin_messages (continuous 200-message rolling FIFO), issues_index, typist_profiles, keycap_mint_nonces

create extension if not exists pgcrypto;

-- 1. Live 25x25 Sheet cells (permanent, no-overwrite per day_id + cell_index)
create table if not exists public.sheet_cells (
  id bigint generated always as identity primary key,
  day_id integer not null check (day_id >= 1),
  cell_index integer not null check (cell_index >= 0 and cell_index < 625),
  glyph char(1) not null check (ascii(glyph) between 33 and 126),
  author_address text not null,
  keycap_id integer not null,
  tx_hash text,
  created_at timestamptz not null default now(),
  constraint sheet_cells_day_cell_unique unique (day_id, cell_index)
);

create index if not exists idx_sheet_cells_day on public.sheet_cells (day_id);
create index if not exists idx_sheet_cells_author on public.sheet_cells (lower(author_address));

-- 2. Margin: single continuous global chat room across all days (never wiped on daily reset)
create table if not exists public.margin_messages (
  id bigint generated always as identity primary key,
  author_address text not null,
  display_name text,
  body text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now()
);

create index if not exists idx_margin_messages_id_desc on public.margin_messages (id desc);

-- Rolling 200-message FIFO trigger: automatically prunes oldest rows beyond newest 200
create or replace function public.prune_margin_messages()
returns trigger
language plpgsql
security definer
as $$
begin
  delete from public.margin_messages
  where id not in (
    select id
    from public.margin_messages
    order by id desc
    limit 200
  );
  return null;
end;
$$;

drop trigger if exists trg_prune_margin_messages on public.margin_messages;
create trigger trg_prune_margin_messages
  after insert on public.margin_messages
  for each statement
  execute function public.prune_margin_messages();

-- 3. Issues archive index (synced from on-chain events)
create table if not exists public.issues_index (
  day_id integer primary key check (day_id >= 1),
  total_glyphs integer not null default 0,
  total_minted integer not null default 0,
  typist_pool_wei numeric(78, 0) not null default 0,
  locked_at timestamptz,
  mint_opens_at timestamptz,
  mint_closes_at timestamptz,
  svg_cid text,
  updated_at timestamptz not null default now()
);

-- 4. Typist profiles (optional custom display username + cached Basename/ENS)
create table if not exists public.typist_profiles (
  wallet_address text primary key,
  username text unique check (username is null or username ~ '^[a-z0-9._-]{2,24}$'),
  basename text,
  updated_at timestamptz not null default now()
);

create index if not exists idx_typist_profiles_lower_addr on public.typist_profiles (lower(wallet_address));

-- 5. Anti-sniper Keycap mint cooldown and nonce log (service-role only)
create table if not exists public.keycap_mint_nonces (
  nonce bigint generated always as identity primary key,
  wallet_address text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_keycap_mint_nonces_wallet on public.keycap_mint_nonces (lower(wallet_address), issued_at desc);

-- Row Level Security
alter table public.sheet_cells enable row level security;
alter table public.margin_messages enable row level security;
alter table public.issues_index enable row level security;
alter table public.typist_profiles enable row level security;
alter table public.keycap_mint_nonces enable row level security;

-- Public read access for game state
drop policy if exists "Public read sheet_cells" on public.sheet_cells;
create policy "Public read sheet_cells" on public.sheet_cells for select using (true);

drop policy if exists "Public insert sheet_cells" on public.sheet_cells;
create policy "Public insert sheet_cells" on public.sheet_cells for insert with check (true);

drop policy if exists "Public read margin_messages" on public.margin_messages;
create policy "Public read margin_messages" on public.margin_messages for select using (true);

drop policy if exists "Public insert margin_messages" on public.margin_messages;
create policy "Public insert margin_messages" on public.margin_messages for insert with check (true);

drop policy if exists "Public read issues_index" on public.issues_index;
create policy "Public read issues_index" on public.issues_index for select using (true);

drop policy if exists "Public read typist_profiles" on public.typist_profiles;
create policy "Public read typist_profiles" on public.typist_profiles for select using (true);

drop policy if exists "Public upsert typist_profiles" on public.typist_profiles;
create policy "Public upsert typist_profiles" on public.typist_profiles for insert with check (true);

drop policy if exists "Public update typist_profiles" on public.typist_profiles;
create policy "Public update typist_profiles" on public.typist_profiles for update using (true) with check (true);

-- Enable Supabase Realtime on live tables
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sheet_cells'
  ) then
    alter publication supabase_realtime add table public.sheet_cells;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'margin_messages'
  ) then
    alter publication supabase_realtime add table public.margin_messages;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'issues_index'
  ) then
    alter publication supabase_realtime add table public.issues_index;
  end if;
end $$;

-- ============================================================
-- Privacy-friendly web traffic analytics (added 2026-12-23)
-- Anonymous session ids only, no cookies, no IP storage.
-- ============================================================
create table if not exists public.page_views (
  id bigserial primary key,
  session_id text not null,
  path text not null,
  referrer text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  viewport_w integer,
  viewport_h integer,
  event_type text not null default 'pageview',
  meta jsonb,
  created_at timestamptz not null default now()
);

create index if not exists page_views_created_at_idx on public.page_views (created_at desc);
create index if not exists page_views_path_created_at_idx on public.page_views (path, created_at desc);

alter table public.page_views enable row level security;

-- Insert-only for visitors. No SELECT policy: analytics stay private to the owner (dashboard / service role).
revoke select, update, delete on public.page_views from anon, authenticated;
grant insert on public.page_views to anon, authenticated;

drop policy if exists "Insert page_views anon" on public.page_views;
create policy "Insert page_views anon" on public.page_views
  for insert to anon with check (true);

drop policy if exists "Insert page_views authenticated" on public.page_views;
create policy "Insert page_views authenticated" on public.page_views
  for insert to authenticated with check (true);

-- Daily summary (UTC days). security_invoker keeps RLS of the caller.
create or replace view public.analytics_daily_summary
with (security_invoker = true) as
with daily as (
  select
    (created_at at time zone 'UTC')::date as day,
    count(distinct session_id) filter (where event_type = 'pageview') as unique_visitors,
    count(*) filter (where event_type = 'pageview') as pageviews,
    count(distinct session_id) as unique_sessions
  from public.page_views
  group by 1
)
select
  d.day,
  d.unique_visitors,
  d.pageviews,
  d.unique_sessions,
  (
    select jsonb_object_agg(p.path, p.views)
    from (
      select pv2.path, count(*) as views
      from public.page_views pv2
      where pv2.event_type = 'pageview'
        and (pv2.created_at at time zone 'UTC')::date = d.day
      group by pv2.path
      order by views desc
      limit 10
    ) p
  ) as top_paths
from daily d
order by d.day desc;

create or replace view public.analytics_top_referrers
with (security_invoker = true) as
select
  coalesce(referrer, '(direct)') as referrer,
  utm_source,
  utm_medium,
  utm_campaign,
  count(*) as pageviews,
  count(distinct session_id) as unique_visitors,
  max(created_at) as last_seen
from public.page_views
where event_type = 'pageview'
group by coalesce(referrer, '(direct)'), utm_source, utm_medium, utm_campaign
order by pageviews desc;

revoke all on public.analytics_daily_summary from anon, authenticated;
revoke all on public.analytics_top_referrers from anon, authenticated;
