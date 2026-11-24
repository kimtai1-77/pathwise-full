alter table public.evidence_reviews
  drop constraint evidence_reviews_evidence_id_fkey,
  add constraint evidence_reviews_evidence_id_fkey
    foreign key (evidence_id) references public.evidence(id) on delete cascade;

alter table public.evidence_expiration_events
  drop constraint evidence_expiration_events_evidence_id_fkey,
  add constraint evidence_expiration_events_evidence_id_fkey
    foreign key (evidence_id) references public.evidence(id) on delete cascade;

alter table public.evidence
  drop constraint evidence_supersedes_scope_fkey,
  add constraint evidence_supersedes_scope_fkey
    foreign key (supersedes_evidence_id, tenant_id, control_id, msp_id)
    references public.evidence(id, tenant_id, control_id, msp_id) on delete cascade;

create or replace function public.prevent_evidence_history_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 then
    if tg_table_name = 'evidence' then
      if not exists (select 1 from public.tenants where id = old.tenant_id) then
        return old;
      end if;
    elsif tg_table_name = 'evidence_reviews' then
      if not exists (select 1 from public.evidence where id = old.evidence_id) then
        return old;
      end if;
    end if;
  end if;

  raise exception 'Evidence and review history is append-only; create a new record instead.'
    using errcode = '55000';
end;
$$;

create or replace function public.prevent_evidence_expiration_event_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_catalog.pg_trigger_depth() > 1 and not exists (
    select 1 from public.evidence where id = old.evidence_id
  ) then
    return old;
  end if;

  raise exception 'Evidence expiration history is append-only';
end;
$$;

revoke execute on function public.prevent_evidence_history_mutation() from public, anon, authenticated;
revoke execute on function public.prevent_evidence_expiration_event_mutation() from public, anon, authenticated;