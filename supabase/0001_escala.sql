-- Escala Certa: tabelas do produto (prefixo ec_), isoladas das demais tabelas do projeto.
-- Quem lê e escreve: os membros de cada organização (ec_membros), por RLS.
-- O Worker usa a chave secreta para a página do funcionário e para o admin da NEXA.

create table if not exists public.ec_orgs (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  tipo text not null default 'empresa' check (tipo in ('empresa', 'escritorio')),
  marca jsonb not null default '{}'::jsonb,   -- { nome, cor }
  plano text not null default 'piloto',
  criado_em timestamptz not null default now()
);

create table if not exists public.ec_membros (
  org_id uuid not null references public.ec_orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  papel text not null default 'admin' check (papel in ('admin', 'gestor')),
  nome text,
  criado_em timestamptz not null default now(),
  primary key (org_id, user_id)
);

create table if not exists public.ec_empresas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.ec_orgs(id) on delete cascade,
  nome text not null,
  cnpj text,
  cidade text,
  uf text,
  segmento text,
  config jsonb not null default '{}'::jsonb,  -- { diasAbertos, fase, encargos, abreFeriados, domingoACada }
  criado_em timestamptz not null default now()
);

create table if not exists public.ec_turnos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.ec_empresas(id) on delete cascade,
  nome text not null,
  inicio text not null check (inicio ~ '^[0-2][0-9]:[0-5][0-9]$'),
  fim text not null check (fim ~ '^[0-2][0-9]:[0-5][0-9]$'),
  intervalo_min int not null default 60 check (intervalo_min between 0 and 240),
  ordem int not null default 0
);

create table if not exists public.ec_demanda (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.ec_empresas(id) on delete cascade,
  dia int not null check (dia between 0 and 6),
  turno_id uuid not null references public.ec_turnos(id) on delete cascade,
  cargo text,
  minimo int not null check (minimo between 0 and 500)
);

create table if not exists public.ec_funcionarios (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.ec_empresas(id) on delete cascade,
  nome text not null,
  cargo text,
  whatsapp text,
  salario numeric(12,2),
  jornada_semanal numeric(5,2),
  domingo_quinzenal boolean not null default false,
  indisponivel int[] not null default '{}',
  folga_preferida int[] not null default '{}',
  turnos uuid[] not null default '{}',
  ausencias date[] not null default '{}',
  ativo boolean not null default true,
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  criado_em timestamptz not null default now()
);

create table if not exists public.ec_feriados (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.ec_empresas(id) on delete cascade,
  data date not null,
  nome text not null,
  unique (empresa_id, data)
);

create table if not exists public.ec_escalas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.ec_empresas(id) on delete cascade,
  inicio date not null,
  semanas int not null check (semanas between 1 and 8),
  fase text not null default 'dez2027',
  status text not null default 'rascunho' check (status in ('rascunho', 'publicada', 'arquivada')),
  alocacoes jsonb not null default '{}'::jsonb,
  resumo jsonb not null default '{}'::jsonb,
  publicada_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists public.ec_confirmacoes (
  escala_id uuid not null references public.ec_escalas(id) on delete cascade,
  funcionario_id uuid not null references public.ec_funcionarios(id) on delete cascade,
  canal text not null default 'link',
  confirmado_em timestamptz not null default now(),
  primary key (escala_id, funcionario_id)
);

create table if not exists public.ec_trocas (
  id uuid primary key default gen_random_uuid(),
  escala_id uuid not null references public.ec_escalas(id) on delete cascade,
  funcionario_id uuid not null references public.ec_funcionarios(id) on delete cascade,
  dia_vira_folga date not null,
  dia_vira_trabalho date not null,
  motivo text,
  status text not null default 'pendente' check (status in ('pendente', 'aprovada', 'recusada')),
  resposta text,
  criado_em timestamptz not null default now(),
  decidido_em timestamptz
);

create table if not exists public.ec_envios (
  id uuid primary key default gen_random_uuid(),
  escala_id uuid not null references public.ec_escalas(id) on delete cascade,
  funcionario_id uuid not null references public.ec_funcionarios(id) on delete cascade,
  canal text not null,
  status text not null,
  erro text,
  criado_em timestamptz not null default now()
);

create index if not exists ec_empresas_org on public.ec_empresas(org_id);
create index if not exists ec_turnos_empresa on public.ec_turnos(empresa_id);
create index if not exists ec_demanda_empresa on public.ec_demanda(empresa_id);
create index if not exists ec_funcionarios_empresa on public.ec_funcionarios(empresa_id);
create index if not exists ec_escalas_empresa on public.ec_escalas(empresa_id, inicio desc);
create index if not exists ec_trocas_escala on public.ec_trocas(escala_id, status);
create index if not exists ec_envios_escala on public.ec_envios(escala_id);
create index if not exists ec_membros_user on public.ec_membros(user_id);

-- acesso ----------------------------------------------------------------

create or replace function public.ec_membro(org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ec_membros m where m.org_id = org and m.user_id = auth.uid())
$$;

create or replace function public.ec_empresa_minha(emp uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.ec_empresas e join public.ec_membros m on m.org_id = e.org_id
    where e.id = emp and m.user_id = auth.uid())
$$;

create or replace function public.ec_escala_minha(esc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.ec_escalas s join public.ec_empresas e on e.id = s.empresa_id
    join public.ec_membros m on m.org_id = e.org_id
    where s.id = esc and m.user_id = auth.uid())
$$;

revoke all on function public.ec_membro(uuid), public.ec_empresa_minha(uuid), public.ec_escala_minha(uuid) from public, anon;
grant execute on function public.ec_membro(uuid), public.ec_empresa_minha(uuid), public.ec_escala_minha(uuid) to authenticated;

alter table public.ec_orgs enable row level security;
alter table public.ec_membros enable row level security;
alter table public.ec_empresas enable row level security;
alter table public.ec_turnos enable row level security;
alter table public.ec_demanda enable row level security;
alter table public.ec_funcionarios enable row level security;
alter table public.ec_feriados enable row level security;
alter table public.ec_escalas enable row level security;
alter table public.ec_confirmacoes enable row level security;
alter table public.ec_trocas enable row level security;
alter table public.ec_envios enable row level security;

-- organização e membros: leitura; a marca pode ser editada por admin
create policy ec_orgs_ler on public.ec_orgs for select to authenticated using (public.ec_membro(id));
create policy ec_orgs_marca on public.ec_orgs for update to authenticated
  using (exists (select 1 from public.ec_membros m where m.org_id = ec_orgs.id and m.user_id = auth.uid() and m.papel = 'admin'))
  with check (exists (select 1 from public.ec_membros m where m.org_id = ec_orgs.id and m.user_id = auth.uid() and m.papel = 'admin'));
create policy ec_membros_ler on public.ec_membros for select to authenticated using (public.ec_membro(org_id));

-- empresas: escritório cria as empresas dos clientes
create policy ec_empresas_ler on public.ec_empresas for select to authenticated using (public.ec_membro(org_id));
create policy ec_empresas_criar on public.ec_empresas for insert to authenticated with check (public.ec_membro(org_id));
create policy ec_empresas_alterar on public.ec_empresas for update to authenticated using (public.ec_membro(org_id)) with check (public.ec_membro(org_id));
create policy ec_empresas_excluir on public.ec_empresas for delete to authenticated using (public.ec_membro(org_id));

-- tabelas da empresa
create policy ec_turnos_tudo on public.ec_turnos for all to authenticated using (public.ec_empresa_minha(empresa_id)) with check (public.ec_empresa_minha(empresa_id));
create policy ec_demanda_tudo on public.ec_demanda for all to authenticated using (public.ec_empresa_minha(empresa_id)) with check (public.ec_empresa_minha(empresa_id));
create policy ec_funcionarios_tudo on public.ec_funcionarios for all to authenticated using (public.ec_empresa_minha(empresa_id)) with check (public.ec_empresa_minha(empresa_id));
create policy ec_feriados_tudo on public.ec_feriados for all to authenticated using (public.ec_empresa_minha(empresa_id)) with check (public.ec_empresa_minha(empresa_id));
create policy ec_escalas_tudo on public.ec_escalas for all to authenticated using (public.ec_empresa_minha(empresa_id)) with check (public.ec_empresa_minha(empresa_id));

-- tabelas da escala
create policy ec_confirmacoes_ler on public.ec_confirmacoes for select to authenticated using (public.ec_escala_minha(escala_id));
create policy ec_trocas_ler on public.ec_trocas for select to authenticated using (public.ec_escala_minha(escala_id));
create policy ec_trocas_decidir on public.ec_trocas for update to authenticated using (public.ec_escala_minha(escala_id)) with check (public.ec_escala_minha(escala_id));
create policy ec_envios_ler on public.ec_envios for select to authenticated using (public.ec_escala_minha(escala_id));
create policy ec_envios_criar on public.ec_envios for insert to authenticated with check (public.ec_escala_minha(escala_id));

-- o token do funcionário não sai para o navegador do gestor por engano: só a coluna é lida quando pedida
comment on column public.ec_funcionarios.token is 'Link pessoal do funcionário (/e/<token>). Trocar o valor invalida o link antigo.';
