begin;

create table public.person (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 120),
  relation text not null check (relation in ('부모님', '연인', '친구', '직장동료', '아이', '기타')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table public.memory_fact (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  person_id uuid not null,
  kind text not null check (kind in ('preference', 'excluded_category', 'allergy', 'profile')),
  value text not null check (value = btrim(value) and length(value) between 1 and 120),
  polarity smallint not null check (polarity in (-1, 1)),
  source_type text not null check (source_type in ('self_stated', 'observed_outcome', 'stated_by_giver', 'inferred')),
  alpha integer not null check (alpha > 0),
  beta integer not null check (beta > 0),
  valid_from timestamptz not null default now(),
  valid_to timestamptz check (valid_to >= valid_from),
  superseded_by uuid check (superseded_by is null or (superseded_by <> id and valid_to is not null)),
  unique (id, person_id, user_id),
  foreign key (person_id, user_id) references public.person(id, user_id) on delete cascade,
  foreign key (superseded_by, person_id, user_id) references public.memory_fact(id, person_id, user_id)
    on delete set null (superseded_by) deferrable initially deferred
);

create table public.gift_event (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  person_id uuid not null,
  occasion text,
  product_id text not null check (length(product_id) between 1 and 200),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  given_on date not null,
  outcome text not null default 'unknown' check (outcome in ('unknown', 'liked', 'disliked')),
  outcome_at timestamptz,
  check ((outcome = 'unknown') = (outcome_at is null)),
  foreign key (person_id, user_id) references public.person(id, user_id) on delete cascade
);

create unique index memory_fact_one_active_value on public.memory_fact(person_id, kind, value) where valid_to is null;
create index memory_fact_person_history on public.memory_fact(person_id, user_id, valid_from desc);
create index gift_event_person_given_on on public.gift_event(person_id, user_id, given_on desc);
create trigger person_touch before update on public.person for each row execute function public.pass_touch_updated_at();

alter table public.person enable row level security;
alter table public.memory_fact enable row level security;
alter table public.gift_event enable row level security;

revoke all on public.person, public.memory_fact, public.gift_event from public, anon, authenticated;
grant select, insert, update, delete on public.person, public.memory_fact, public.gift_event to authenticated;
create policy person_owner on public.person for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy memory_fact_owner on public.memory_fact for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy gift_event_owner on public.gift_event for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

commit;
