create table public.classification_state (
  ticker text primary key,
  type text not null,
  period_end text,
  updated_at timestamptz not null default now()
);
alter table public.classification_state enable row level security;
revoke all on public.classification_state from anon, authenticated;
grant all on public.classification_state to service_role;