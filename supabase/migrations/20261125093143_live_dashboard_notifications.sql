create policy "Active MSP members can receive dashboard notifications"
on realtime.messages
for select to authenticated
using (
	extension = 'broadcast'
	and (select realtime.topic()) = 'dashboard-notifications:' || (select private.my_msp_id())::text
);

create or replace function private.broadcast_dashboard_notification_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	row_data jsonb;
	changed_tenant_id uuid;
	changed_control_id uuid;
	changed_msp_id uuid;
	read_user_id uuid;
begin
	row_data := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;

	if tg_table_name = 'tenant_controls' then
		changed_tenant_id := (row_data ->> 'tenant_id')::uuid;
		changed_control_id := (row_data ->> 'control_id')::uuid;
		select tenant.msp_id into changed_msp_id
		from public.tenants as tenant where tenant.id = changed_tenant_id;
	elsif tg_table_name in ('evidence', 'evidence_notes') then
		changed_tenant_id := (row_data ->> 'tenant_id')::uuid;
		changed_control_id := (row_data ->> 'control_id')::uuid;
		changed_msp_id := (row_data ->> 'msp_id')::uuid;
	elsif tg_table_name = 'evidence_note_reads' then
		select note.tenant_id, note.control_id, note.msp_id
		into changed_tenant_id, changed_control_id, changed_msp_id
		from public.evidence_notes as note where note.id = (row_data ->> 'note_id')::uuid;
		read_user_id := (row_data ->> 'user_id')::uuid;
	else
		select evidence.tenant_id, evidence.control_id, evidence.msp_id
		into changed_tenant_id, changed_control_id, changed_msp_id
		from public.evidence as evidence where evidence.id = (row_data ->> 'evidence_id')::uuid;
		if tg_table_name = 'evidence_reads' then
			read_user_id := (row_data ->> 'user_id')::uuid;
		end if;
	end if;

	if changed_msp_id is not null and changed_tenant_id is not null and changed_control_id is not null then
		perform realtime.send(
			jsonb_strip_nulls(jsonb_build_object(
				'tenant_id', changed_tenant_id,
				'control_id', changed_control_id,
				'read_user_id', read_user_id
			)),
			'notification_changed',
			'dashboard-notifications:' || changed_msp_id::text,
			true
		);
	end if;

	return null;
end;
$$;

revoke all on function private.broadcast_dashboard_notification_change() from public, anon, authenticated;

create trigger dashboard_notification_controls
after update of status on public.tenant_controls
for each row when (old.status is distinct from new.status)
execute function private.broadcast_dashboard_notification_change();

create trigger dashboard_notification_evidence
after insert or update or delete on public.evidence
for each row execute function private.broadcast_dashboard_notification_change();

create trigger dashboard_notification_notes
after insert or update or delete on public.evidence_notes
for each row execute function private.broadcast_dashboard_notification_change();

create trigger dashboard_notification_reviews
after insert on public.evidence_reviews
for each row execute function private.broadcast_dashboard_notification_change();

create trigger dashboard_notification_expiration
after insert on public.evidence_expiration_events
for each row execute function private.broadcast_dashboard_notification_change();

create trigger dashboard_notification_evidence_reads
after insert or update on public.evidence_reads
for each row execute function private.broadcast_dashboard_notification_change();

create trigger dashboard_notification_note_reads
after insert on public.evidence_note_reads
for each row execute function private.broadcast_dashboard_notification_change();
