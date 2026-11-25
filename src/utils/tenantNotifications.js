import { supabase } from '@/lib/supabaseClient.js';

const PAGE_SIZE = 1000;
const ID_BATCH_SIZE = 100;
const statusOrder = ['pending', 'rejected', 'note'];

async function fetchAllRows(buildQuery) {
  const rows = [];
  let offset = 0;

  while (true) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
    offset += PAGE_SIZE;
  }
}

async function fetchRowsByIds(table, columns, column, ids, orderBy = null, filters = []) {
  const batches = [];

  for (let index = 0; index < ids.length; index += ID_BATCH_SIZE) {
    const idBatch = ids.slice(index, index + ID_BATCH_SIZE);
    batches.push(fetchAllRows(() => {
      let query = supabase.from(table).select(columns).in(column, idBatch);
      for (const filter of filters) {
        query = query.eq(filter.column, filter.value);
      }
      for (const order of orderBy || []) {
        query = query.order(order.column, { ascending: order.ascending });
      }
      return query;
    }));
  }

  return (await Promise.all(batches)).flat();
}

export async function fetchTenantNotifications(tenantIds, userId) {
  const notificationsByTenant = Object.fromEntries(tenantIds.map((tenantId) => [tenantId, []]));
  if (!tenantIds.length || !userId) return notificationsByTenant;

  const evidence = await fetchAllRows(() => supabase
    .from('evidence_with_approver')
    .select('id, tenant_id, control_id, approval_status, uploaded_by, created_at')
    .in('tenant_id', tenantIds));
  const evidenceIds = evidence.map((item) => item.id);
  if (evidenceIds.length === 0) return notificationsByTenant;

  const [notes, evidenceChain, tenantControls, reviews, evidenceReads] = await Promise.all([
    fetchRowsByIds('evidence_notes', 'id, evidence_id, created_by', 'evidence_id', evidenceIds),
    fetchAllRows(() => supabase
      .from('evidence')
      .select('id, tenant_id, supersedes_evidence_id')
      .in('tenant_id', tenantIds)),
    fetchAllRows(() => supabase
      .from('tenant_controls')
      .select('tenant_id, control_id, status')
      .in('tenant_id', tenantIds)),
    fetchRowsByIds(
      'evidence_reviews',
      'id, evidence_id, reviewed_by, reviewed_at',
      'evidence_id',
      evidenceIds,
      [
        { column: 'reviewed_at', ascending: false },
        { column: 'id', ascending: false },
      ],
    ),
    fetchRowsByIds(
      'evidence_reads',
      'evidence_id, read_at',
      'evidence_id',
      evidenceIds,
      null,
      [{ column: 'user_id', value: userId }],
    ),
  ]);

  const noteIds = notes.map((note) => note.id);
  const noteReads = await fetchRowsByIds('evidence_note_reads', 'note_id', 'note_id', noteIds);
  const readNoteIds = new Set(noteReads.map((read) => read.note_id));
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const satisfiedControlsByTenant = new Map(tenantIds.map((tenantId) => [tenantId, new Set()]));
  for (const control of tenantControls) {
    if (control.status === 'satisfied') {
      satisfiedControlsByTenant.get(control.tenant_id)?.add(control.control_id);
    }
  }
  const successorByEvidenceId = new Map(
    evidenceChain
      .filter((item) => item.supersedes_evidence_id)
      .map((item) => [item.supersedes_evidence_id, item.id])
  );
  const latestReviewByEvidenceId = new Map();
  for (const review of reviews) {
    if (!latestReviewByEvidenceId.has(review.evidence_id)) {
      latestReviewByEvidenceId.set(review.evidence_id, review);
    }
  }
  const evidenceReadAtById = new Map(evidenceReads.map((read) => [read.evidence_id, read.read_at]));
  const happenedAfterRead = (eventAt, readAt) => (
    !readAt || new Date(eventAt).getTime() > new Date(readAt).getTime()
  );
  const statusSetsByTenant = new Map(tenantIds.map((tenantId) => [tenantId, new Set()]));

  for (const item of evidence) {
    if (satisfiedControlsByTenant.get(item.tenant_id)?.has(item.control_id)) continue;
    const status = item.approval_status || 'pending_approval';
    const tenantStatuses = statusSetsByTenant.get(item.tenant_id);
    const readAt = evidenceReadAtById.get(item.id);
    const latestReview = latestReviewByEvidenceId.get(item.id);
    const hasUnreadUpdate = (
      (item.uploaded_by !== userId && happenedAfterRead(item.created_at, readAt))
      || (latestReview && latestReview.reviewed_by !== userId && happenedAfterRead(latestReview.reviewed_at, readAt))
    );

    if (status === 'pending_approval' && hasUnreadUpdate) tenantStatuses?.add('pending');
    if (status === 'rejected' && !successorByEvidenceId.has(item.id)) tenantStatuses?.add('rejected');
  }

  for (const note of notes) {
    if (note.created_by !== userId && !readNoteIds.has(note.id)) {
      const item = evidenceById.get(note.evidence_id);
      if (item && !satisfiedControlsByTenant.get(item.tenant_id)?.has(item.control_id)) {
        statusSetsByTenant.get(item.tenant_id)?.add('note');
      }
    }
  }

  for (const [tenantId, statuses] of statusSetsByTenant) {
    notificationsByTenant[tenantId] = statusOrder.filter((status) => statuses.has(status));
  }

  return notificationsByTenant;
}