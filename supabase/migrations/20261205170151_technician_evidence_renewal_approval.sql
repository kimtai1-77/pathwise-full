alter table public.evidence_expiration_events
	add column requires_approval boolean not null default false;

drop policy "MSP members can record evidence expiration events"
on public.evidence_expiration_events;

create policy "MSP members can record evidence expiration events"
on public.evidence_expiration_events
for insert
to authenticated
with check (
	created_by = (select auth.uid())
	and exists (
		select 1
		from public.evidence e
		where e.id = evidence_expiration_events.evidence_id
			and e.msp_id = (select private.my_msp_id())
	)
	and (
		event_type <> 'renewal'
		or requires_approval = coalesce(
			(
				select profile.role = 'technician'
				from public.profiles profile
				where profile.id = (select auth.uid())
					and profile.msp_id = (select private.my_msp_id())
			),
			false
		)
	)
);

create or replace view public.evidence_with_approver
with (security_invoker = true)
as
select
	e.id,
	e.control_id,
	e.tenant_id,
	e.msp_id,
	e.file_name,
	e.file_path,
	e.file_type,
	e.file_size_bytes,
	e.description,
	e.uploaded_by,
	e.created_at,
	e.file_hash,
	case
		when latest_expiration.event_type = 'renewal'
			and latest_expiration.requires_approval
			and latest_expiration.created_at > coalesce(latest_review.reviewed_at, '-infinity'::timestamptz)
			then 'pending_approval'::text
		else coalesce(latest_review.decision, 'pending_approval'::text)
	end as approval_status,
	case
		when latest_review.decision = 'approved'::text
			and not (
				latest_expiration.event_type = 'renewal'
				and latest_expiration.requires_approval
				and latest_expiration.created_at > coalesce(latest_review.reviewed_at, '-infinity'::timestamptz)
			)
			then reviewer.full_name
		else null::text
	end as approved_by,
	case
		when latest_review.decision = 'approved'::text
			and not (
				latest_expiration.event_type = 'renewal'
				and latest_expiration.requires_approval
				and latest_expiration.created_at > coalesce(latest_review.reviewed_at, '-infinity'::timestamptz)
			)
			then latest_review.reviewed_at
		else null::timestamptz
	end as approved_at
from public.evidence e
left join lateral (
	select r.decision, r.reviewed_by, r.reviewed_at
	from public.evidence_reviews r
	where r.evidence_id = e.id
	order by r.reviewed_at desc, r.id desc
	limit 1
) latest_review on true
left join public.profiles reviewer on reviewer.id = latest_review.reviewed_by
left join lateral (
	select event.event_type, event.requires_approval, event.created_at
	from public.evidence_expiration_events event
	where event.evidence_id = e.id
	order by event.created_at desc, event.id desc
	limit 1
) latest_expiration on true;
