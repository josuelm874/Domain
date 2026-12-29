-- ============================================================================
-- Regularidade fiscal: resultado da consulta de CND por empresa, mês e ÓRGÃO.
--
-- POR QUE UMA TABELA E NÃO `system_data`:
--   `system_data` guarda um JSON inteiro por chave, com last-write-wins. Com 300+
--   empresas x 3 esferas por mês, uma pessoa registrando um resultado e (nas fases
--   seguintes) o robô gravando outro se sobrescreveriam. Aqui cada resultado é uma linha.
--
-- DECISÕES QUE O BANCO FAZ CUMPRIR (espelham assets/js/regularidade-core.js):
--   * PULADA (Estado sem IE) NÃO se grava: é derivada do cadastro. Gravar duplicaria o
--     dado e ele divergiria quando a empresa ganhasse uma IE.
--   * IMPEDIDA, INDETERMINADO e EMITIDA_COM_RESSALVA exigem `motivo`. "Não deu" sem dizer
--     por quê não ajuda quem revisa e não pode ir para o cliente.
--   * Um resultado por ÓRGÃO (iss, pgm, siga, pge, receita, pgfn), não por esfera: CND do ISS
--     emitida com dívida ativa na PGM não vale, então a esfera só está regular se os dois
--     órgãos dela estiverem. A esfera é calculada no cliente (regularidade-core.js); a coluna
--     `esfera` existe para consulta e é obrigada a bater com o órgão por constraint.
--   * Um resultado por (cnpj, competencia, orgao). Regravar atualiza a linha e soma
--     `tentativas` (conta gravações, inclusive correções de texto). Histórico de cada
--     tentativa fica para uma fase futura.
--
-- ⚠️ ANTES DE APLICAR EM PRODUÇÃO (este repositório ainda não versiona o schema):
--   1. `supabase link --project-ref <ref>` e `supabase db pull`, conforme migrations/README.md.
--   2. Esta migration depende de `public.current_user_is_admin()`, criada em
--      20260803120000_admin_flag_app_metadata.sql. Se ela não existir no banco, aborta.
--   3. `supabase db push`.
--   Nada aqui altera tabela existente; só cria objetos novos com prefixo `regularidade_`.
-- ============================================================================

begin;

-- Falha cedo e com mensagem clara se a dependência não estiver no banco.
do $$
begin
  if to_regprocedure('public.current_user_is_admin()') is null then
    raise exception
      'public.current_user_is_admin() não existe. Aplique antes 20260803120000_admin_flag_app_metadata.sql.';
  end if;
end $$;

create table if not exists public.regularidade_resultados (
  id                 uuid primary key default gen_random_uuid(),
  cnpj               text        not null check (cnpj ~ '^[0-9]{14}$'),
  competencia        text        not null check (competencia ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  esfera             text        not null check (esfera in ('municipal', 'estadual', 'federal')),
  orgao              text        not null check (orgao in ('iss', 'pgm', 'siga', 'pge', 'receita', 'pgfn')),
  status             text        not null check (status in
                       ('PENDENTE', 'EMITIDA', 'EMITIDA_COM_RESSALVA', 'IMPEDIDA', 'INDETERMINADO')),
  motivo             text,
  -- Débitos encontrados NESTE órgão: [{ "descricao": "...", "valor": 123.45, "vencimento": "2026-10-10" }]
  detalhes           jsonb       not null default '[]'::jsonb check (jsonb_typeof(detalhes) = 'array'),
  certidao_validade  date,
  -- Referência livre (número/código de autenticidade). O PDF em si fica para a fase de Storage.
  certidao_ref       text,
  origem             text        not null default 'manual' check (origem in ('manual', 'robo')),
  tentativas         integer     not null default 1 check (tentativas >= 0),
  atualizado_por     text,
  atualizado_em      timestamptz not null default now(),
  criado_em          timestamptz not null default now(),

  constraint regularidade_resultados_unico unique (cnpj, competencia, orgao),
  -- Mantém esfera e órgão coerentes (lista igual à de ORGAOS em regularidade-core.js).
  constraint regularidade_resultados_esfera_orgao check (
    (esfera = 'municipal' and orgao in ('iss', 'pgm'))
    or (esfera = 'estadual' and orgao in ('siga', 'pge'))
    or (esfera = 'federal' and orgao in ('receita', 'pgfn'))
  ),
  constraint regularidade_resultados_motivo_obrigatorio check (
    status not in ('IMPEDIDA', 'INDETERMINADO', 'EMITIDA_COM_RESSALVA')
    or length(btrim(coalesce(motivo, ''))) > 0
  )
);

create index if not exists regularidade_resultados_competencia_idx
  on public.regularidade_resultados (competencia);

-- Carimba autoria e hora no servidor. `atualizado_por` vem do JWT quando há um (usuário
-- logado), para o cliente não poder se passar por outra pessoa; sem JWT de usuário
-- (robô com service_role) mantém o que foi enviado. Cada regravação soma `tentativas`.
-- Nome com prefixo próprio: não colide com funções do baseline que não está versionado.
create or replace function public.regularidade_resultados_carimbo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := coalesce(nullif(auth.jwt() ->> 'email', ''), new.atualizado_por);
  if tg_op = 'UPDATE' then
    new.criado_em := old.criado_em;
    new.tentativas := old.tentativas + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists regularidade_resultados_carimbo on public.regularidade_resultados;
create trigger regularidade_resultados_carimbo
  before insert or update on public.regularidade_resultados
  for each row execute function public.regularidade_resultados_carimbo();

-- ----------------------------------------------------------------------- RLS
alter table public.regularidade_resultados enable row level security;

revoke all on table public.regularidade_resultados from anon;
grant select, insert, update, delete on table public.regularidade_resultados to authenticated;
-- O robô das fases seguintes grava como service_role (ignora RLS). Explícito em vez de
-- depender dos privilégios padrão do projeto.
grant all on table public.regularidade_resultados to service_role;

drop policy if exists regularidade_resultados_select on public.regularidade_resultados;
create policy regularidade_resultados_select on public.regularidade_resultados
  for select to authenticated using (true);

drop policy if exists regularidade_resultados_insert on public.regularidade_resultados;
create policy regularidade_resultados_insert on public.regularidade_resultados
  for insert to authenticated with check (true);

drop policy if exists regularidade_resultados_update on public.regularidade_resultados;
create policy regularidade_resultados_update on public.regularidade_resultados
  for update to authenticated using (true) with check (true);

-- Apagar resultado é destrutivo e some do histórico do mês: só administrador.
drop policy if exists regularidade_resultados_delete on public.regularidade_resultados;
create policy regularidade_resultados_delete on public.regularidade_resultados
  for delete to authenticated using (public.current_user_is_admin());

commit;
