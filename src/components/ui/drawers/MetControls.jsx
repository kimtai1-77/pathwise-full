import { useState } from 'react';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock.js';
import { LoadingDots } from '@/components/ui/LoadingDots.jsx';
import { formatEvidenceExpiry } from '@/utils/evidenceExpiry.js';
import { NotesViewer } from './NotesViewer.jsx';
import './styles/MetControls.css';

const evidenceStatusLabels = {
  pending_approval: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected',
};

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

export function MetControls({
  strategyName,
  controls = [],
  evidenceByControl = {},
  evidenceLoading = false,
  evidenceError = '',
  canReset = false,
  onResetControl,
  onOpenEvidenceFile,
  onOpenEvidenceHistory,
  onMarkEvidenceRead,
  onMarkNoteRead,
  onClose,
}) {
  const [expandedControlId, setExpandedControlId] = useState(controls[0]?.tenantControlId || '');
  const [resetConfirmationId, setResetConfirmationId] = useState('');
  const [resettingControlId, setResettingControlId] = useState('');
  const [resetError, setResetError] = useState('');
  const [notesEvidenceId, setNotesEvidenceId] = useState('');
  const [fileOpeningId, setFileOpeningId] = useState('');
  const [fileOpenError, setFileOpenError] = useState('');
  useBodyScrollLock(true);

  async function resetControl(control) {
    if (!control.tenantControlId || resettingControlId) return;
    setResettingControlId(control.tenantControlId);
    setResetError('');
    try {
      const result = await onResetControl?.(control.tenantControlId);
      if (!result?.success) {
        setResetError(result?.error || 'Unable to reset this control.');
        return;
      }
      setResetConfirmationId('');
    } catch {
      setResetError('Unable to reset this control. Please try again.');
    } finally {
      setResettingControlId('');
    }
  }

  async function openEvidenceFile(evidence) {
    if (!evidence.filePath || fileOpeningId) return;

    const newWindow = window.open('about:blank', '_blank');
    if (!newWindow) {
      setFileOpenError('Allow pop-ups to open this evidence file.');
      return;
    }

    newWindow.opener = null;
    setFileOpeningId(evidence.id);
    setFileOpenError('');
    try {
      const result = await onOpenEvidenceFile?.(evidence.filePath);
      if (!result?.success || !result.url) {
        newWindow.close();
        setFileOpenError(result?.error || 'Unable to open this evidence file.');
        return;
      }

      const readResult = await onMarkEvidenceRead?.(evidence.id);
      if (readResult && !readResult.success) {
        setFileOpenError(readResult.error || 'Unable to save the evidence read status.');
      }
      newWindow.location.replace(result.url);
    } catch {
      newWindow.close();
      setFileOpenError('Unable to open this evidence file. Please try again.');
    } finally {
      setFileOpeningId('');
    }
  }

  return (
    <div className="met-controls-overlay" onClick={onClose}>
      <aside
        className="met-controls-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="met-controls-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="met-controls-header">
          <div>
            <h2 id="met-controls-title">Met controls ({controls.length})</h2>
            <p>{strategyName}</p>
          </div>
          <button className="met-controls-close" type="button" onClick={onClose} aria-label="Close met controls">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        {evidenceError && <p className="met-controls-error" role="alert">{evidenceError}</p>}
        {fileOpenError && <p className="met-controls-error" role="alert">{fileOpenError}</p>}
        {resetError && <p className="met-controls-error" role="alert">{resetError}</p>}

        <ol className="met-controls-list">
          {controls.map((control) => {
            const isExpanded = expandedControlId === control.tenantControlId;
            const evidenceFiles = evidenceByControl[control.id] || [];
            const satisfiedAt = formatDate(control.satisfiedOn);

            return (
              <li className="met-controls-item" key={control.tenantControlId}>
                <div className="met-controls-control-row">
                  <div className="met-controls-control-info">
                    <span className="met-controls-code">{control.control_code}</span>
                    <span className="met-controls-name">{control.name}</span>
                    <span className="met-controls-status">Met</span>
                  </div>
                  {canReset && (
                    <button
                      className="met-controls-reset"
                      type="button"
                      disabled={Boolean(resettingControlId)}
                      onClick={() => {
                        setResetError('');
                        setResetConfirmationId(control.tenantControlId);
                      }}
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="met-controls-meta-row">
                  {satisfiedAt && (
                    <p className="met-controls-meta">
                      Marked met by {control.satisfiedByName || 'Unknown user'} · {satisfiedAt}
                    </p>
                  )}
                  <button
                    className="met-controls-disclosure"
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={`met-control-${control.tenantControlId}`}
                    onClick={() => setExpandedControlId(isExpanded ? '' : control.tenantControlId)}
                  >
                    <span>{isExpanded ? 'Close evidence' : 'View evidence'}</span>
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      {isExpanded ? (
                        <path d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z" />
                      ) : (
                        <path d="m7.41 8.59 4.59 4.58 4.59-4.58L18 10l-6 6-6-6z" />
                      )}
                    </svg>
                  </button>
                </div>

                {resetConfirmationId === control.tenantControlId && (
                  <div className="met-controls-confirm" role="group" aria-label={`Confirm reset for ${control.control_code}`}>
                    <p>Reset this control to the missing list? Its evidence and notes will remain.</p>
                    <div className="met-controls-confirm-actions">
                      <button type="button" onClick={() => setResetConfirmationId('')} disabled={Boolean(resettingControlId)}>
                        Cancel
                      </button>
                      <button
                        className="is-danger"
                        type="button"
                        disabled={Boolean(resettingControlId)}
                        onClick={() => void resetControl(control)}
                      >
                        {resettingControlId === control.tenantControlId ? 'Resetting...' : 'Reset control'}
                      </button>
                    </div>
                  </div>
                )}

                {isExpanded && (
                  <div className="met-controls-details" id={`met-control-${control.tenantControlId}`}>
                    {evidenceLoading ? (
                      <p className="met-controls-empty" role="status">Loading evidence<LoadingDots /></p>
                    ) : evidenceFiles.length === 0 ? (
                      <p className="met-controls-empty">No evidence has been submitted for this control.</p>
                    ) : (
                      <ul className="met-controls-evidence-list">
                        {evidenceFiles.map((evidence) => {
                          const unreadNotesCount = evidence.notes?.filter((note) => note.isUnread).length ?? 0;
                          const expiryLabel = evidence.expiryStatus === 'expiring'
                              ? `(expires in ${evidence.expiryDays} ${evidence.expiryDays === 1 ? 'day' : 'days'})`
                            : evidence.expiryStatus === 'expired'
                              ? `(${formatEvidenceExpiry({ status: evidence.expiryStatus, days: evidence.expiryDays }).toLowerCase()})`
                              : '';
                          return (
                          <li className="met-controls-evidence" id={`met-evidence-${control.tenantControlId}-${evidence.id}`} key={evidence.id}>
                            <div className="met-controls-evidence-heading">
                              <strong className="met-controls-evidence-filename">
                                {evidence.fileName}
                                {evidence.supersededById ? (
                                  <button
                                    className="met-controls-updated-link"
                                    type="button"
                                    onClick={() => document.getElementById(`met-evidence-${control.tenantControlId}-${evidence.supersededById}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                                  >
                                    (updated)
                                  </button>
                                ) : expiryLabel ? (
                                  <span className={`met-controls-expiry-label is-${evidence.expiryStatus}`}>
                                    {expiryLabel}
                                  </span>
                                ) : null}
                              </strong>
                              <div className="met-controls-evidence-aside">
                                {(evidence.approvalStatus !== 'approved' || evidence.expiryStatus !== 'expired') && (
                                  <span className={`met-controls-evidence-status is-${evidence.approvalStatus}`}>
                                    {evidenceStatusLabels[evidence.approvalStatus] || 'Unknown status'}
                                  </span>
                                )}
                              </div>
                            </div>
                            <p>Uploaded by {evidence.uploadedBy} · {formatDate(evidence.uploadedAt)}</p>
                            {evidence.approvedBy && evidence.approvedAt && (
                              <p>Approved by {evidence.approvedBy} · {formatDate(evidence.approvedAt)}</p>
                            )}
                            {evidence.approvalStatus === 'rejected' && evidence.reviewedBy && (
                              <p>Reviewed by {evidence.reviewedBy}</p>
                            )}
                            {evidence.description && <p>{evidence.description}</p>}
                            {evidence.approvalStatus === 'rejected' && evidence.reviewReason && (
                              <p><strong>Reason:</strong> {evidence.reviewReason}</p>
                            )}
                            <div className="met-controls-evidence-actions">
                              <div className="met-controls-evidence-primary-actions">
                                <button
                                  type="button"
                                  disabled={Boolean(fileOpeningId)}
                                  onClick={() => void openEvidenceFile(evidence)}
                                >
                                  {fileOpeningId === evidence.id ? 'Opening...' : 'Open file'}
                                </button>
                                <button
                                  className="met-controls-history-link"
                                  type="button"
                                  onClick={() => onOpenEvidenceHistory?.(evidence.id)}
                                >
                                  Show history
                                </button>
                              </div>
                              {evidence.notes?.length > 0 && (
                                <button type="button" onClick={() => setNotesEvidenceId(evidence.id)}>
                                  View notes{unreadNotesCount > 0 ? ` (${unreadNotesCount})` : ''}
                                </button>
                              )}
                            </div>
                          </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {notesEvidenceId && (
          <NotesViewer
            evidence={evidenceByControl[controls.find((control) => control.tenantControlId === expandedControlId)?.id]
              ?.find((evidence) => evidence.id === notesEvidenceId)}
            loading={evidenceLoading}
            onClose={() => setNotesEvidenceId('')}
            onMarkRead={onMarkNoteRead}
          />
        )}
      </aside>
    </div>
  );
}