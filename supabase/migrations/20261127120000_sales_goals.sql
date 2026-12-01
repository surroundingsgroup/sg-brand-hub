-- Editable sales goals for the Sales pipeline card's "Goals & Pace" block.
-- A single shared row (the whole team sees the same targets). Reads are open
-- to anyone signed in; writes are gated to leadership in the API route.

create table if not exists public.sales_goals (
  id int primary key default 1,
  revenue_target numeric not null default 2000000,
  new_retainer_goal int not null default 12,
  retention_goal int not null default 30,
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint sales_goals_singleton check (id = 1)
);

insert into public.sales_goals (id) values (1) on conflict (id) do nothing;

alter table public.sales_goals enable row level security;

drop policy if exists "sales_goals_rw" on public.sales_goals;
create policy "sales_goals_rw"
  on public.sales_goals for all
  to authenticated
  using (true)
  with check (true);
