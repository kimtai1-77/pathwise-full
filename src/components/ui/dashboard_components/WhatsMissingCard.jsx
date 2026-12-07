
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import ControlsImplemented from './ControlsImplemented.jsx';
import { LoadingDots } from '@/components/ui/LoadingDots.jsx';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock.js';
import './styles/WhatsMissingCard.css';

function countControlNotifications(evidenceFiles) {
  return evidenceFiles.reduce((count, evidence) => (
    count
    + Number(evidence.approvalStatus === 'pending_approval' && evidence.isUnread)
    + Number(evidence.isRejectedUnresolved)
    + (evidence.notes?.filter((note) => note.isUnread).length || 0)
  ), 0);
}

function getNotificationItems(evidenceFiles) {
  return evidenceFiles.flatMap((evidence) => [
    ...(evidence.approvalStatus === 'pending_approval' && evidence.isUnread
      ? [{ type: 'pending', label: 'Pending approval', evidence }] : []),
    ...(evidence.isRejectedUnresolved
      ? [{ type: 'rejected', label: 'Rejected file', evidence }] : []),
    ...(evidence.notes || []).filter((note) => note.isUnread).map((note) => ({
      type: 'note', label: 'Note', evidence, note,
    })),
  ]);
}

export function WhatsMissingCard({ 
  whatsMissing = [], 
  loading = false, 
  error = '',
  evidenceByControl = {},
  evidenceError = '',
  notificationLoading = false,
  notificationError = '',
  onOpenFixDrawer,
  canResetControls = false,
  onResetControls,
}) {
  const [selectedNote, setSelectedNote] = useState(null);
  const [listExpanded, setListExpanded] = useState(false);
  const [listOverflows, setListOverflows] = useState(false);
  const [statusTooltip, setStatusTooltip] = useState(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const noteDialogRef = useRef(null);
  const missingListRef = useRef(null);
  const notificationButtonRef = useRef(null);
  const notificationCloseRef = useRef(null);
  const missingListId = useId();
  const notificationsTitleId = useId();
  const notificationCount = whatsMissing.reduce((count, control) => (
    count + countControlNotifications(evidenceByControl[control.id] || [])
  ), 0);
  const notificationControls = whatsMissing.map((control) => ({
    control,
    items: getNotificationItems(evidenceByControl[control.id] || []),
  })).filter(({ items }) => items.length > 0);
  useBodyScrollLock(Boolean(selectedNote));
  useBodyScrollLock(notificationsOpen);

  useEffect(() => {
    if (!notificationsOpen) return undefined;
    const notificationButton = notificationButtonRef.current;
    notificationCloseRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setNotificationsOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      notificationButton?.focus();
    };
  }, [notificationsOpen]);

  useEffect(() => {
    const list = missingListRef.current;
    if (!list) return;

    const updateOverflow = () => {
      setListOverflows(list.scrollHeight > list.clientHeight + 1);
    };

    updateOverflow();
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(list);
    return () => observer.disconnect();
  }, [loading, listExpanded, whatsMissing.length]);

  useEffect(() => {
    if (selectedNote && noteDialogRef.current && !noteDialogRef.current.open) {
      noteDialogRef.current.showModal();
    }
  }, [selectedNote]);

  const showStatusTooltip = (event, indicator, controlId) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const tooltipWidth = 260;
    const left = Math.min(
      Math.max(bounds.left + bounds.width / 2, tooltipWidth / 2 + 8),
      window.innerWidth - tooltipWidth / 2 - 8
    );
    const isBelow = bounds.top < 64;

    setStatusTooltip({
      id: `missing-card-status-tooltip-${controlId}-${indicator.value}`,
      label: indicator.label,
      left,
      top: isBelow ? bounds.bottom + 8 : bounds.top - 8,
      isBelow,
    });
  };

  if (!notificationsOpen && (loading || (notificationLoading && whatsMissing.length === 0))) {
    return (
      <div className="missing-card-cont loading">
        <p role="status">Loading control gaps<LoadingDots /></p>
      </div>
    );
  }

  if (!notificationsOpen && (error || (notificationError && whatsMissing.length === 0))) {
    return (
      <div className="missing-card-cont loading" role="alert">
        <p>{error || notificationError}</p>
      </div>
    );
  }

  if (whatsMissing.length === 0 && !notificationsOpen && !notificationLoading && !notificationError) {
    return (
      <div className="missing-card-cont all-compliant">
        <ControlsImplemented canReset={canResetControls} onReset={onResetControls} />
      </div>
    );
  }

  return (
    <div className="missing-card-cont">
      <div className="missing-card-heading">
        <div className="missing-card-heading-title">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 -960 960 960"
            >
            <path d="M508.5-331.5Q520-343 520-360t-11.5-28.5Q497-400 480-400t-28.5 11.5Q440-377 440-360t11.5 28.5Q463-320 480-320t28.5-11.5ZM440-480h80v-200h-80v200Zm40 400q-139-35-229.5-159.5T160-516v-244l320-120 320 120v244q0 152-90.5 276.5T480-80Zm0-84q104-33 172-132t68-220v-189l-240-90-240 90v189q0 121 68 220t172 132Zm0-316Z"/>
          </svg>
          <h6>Unmet Controls ({whatsMissing.length})</h6>
        </div>
        {notificationCount > 0 && (
          <button ref={notificationButtonRef} type="button" className="missing-card-notification-count" aria-haspopup="dialog" onClick={() => setNotificationsOpen(true)}>
            Notifications: {notificationCount}
          </button>
        )}
      </div>
      {evidenceError && (
        <p className="missing-card-evidence-error" role="alert">{evidenceError}</p>
      )}
      <ul
        className={`missing-card-text missing-card-text-cont${listExpanded ? ' is-expanded' : ''}`}
        id={missingListId}
        ref={missingListRef}
      >
        {whatsMissing.map((control) => (
          <li key={control.id} className="missing-card-row">
            <div className="missing-card-row-left">
              <div className="missing-card-code-wrapper">
                <h6 className="missing-card-code">{control.control_code}</h6>
                {(() => {
                  const evidenceFiles = evidenceByControl[control.id] || [];
                  const indicators = [
                    {
                      value: 'pending_approval',
                      className: 'pending',
                      label: 'One or more files are pending approval',
                      visible: evidenceFiles.some((evidence) => evidence.approvalStatus === 'pending_approval'),
                    },
                    {
                      value: 'rejected',
                      className: 'rejected',
                      label: 'One or more files were rejected',
                      visible: evidenceFiles.some((evidence) => evidence.isRejectedUnresolved),
                    },
                    {
                      value: 'approved',
                      className: 'approved',
                      label: 'One or more files have been approved',
                      visible: evidenceFiles.some((evidence) => (
                        evidence.isCurrent && evidence.expiryStatus !== 'expired' && evidence.approvalStatus === 'approved'
                      )),
                    },
                    {
                      value: 'admin_note',
                      className: 'note',
                      label: 'One or more files have an admin note',
                      visible: evidenceFiles.some((evidence) => evidence.notes?.some((note) => note.isUnread)),
                    },
                  ].filter((indicator) => indicator.visible);

                  if (indicators.length === 0) return null;

                  return (
                    <span className="missing-card-evidence-status-wrapper" aria-label={`Evidence statuses for ${control.control_code}`}>
                      {indicators.map((indicator) => (
                        <span
                          key={indicator.value}
                          className={`missing-card-evidence-status-cont is-${indicator.className}`}
                          aria-label={indicator.label}
                          aria-describedby={`missing-card-status-tooltip-${control.id}-${indicator.value}`}
                          onMouseEnter={(event) => showStatusTooltip(event, indicator, control.id)}
                          onMouseLeave={() => setStatusTooltip(null)}
                          onFocus={(event) => showStatusTooltip(event, indicator, control.id)}
                          onBlur={() => setStatusTooltip(null)}
                          role="img"
                          tabIndex={0}
                        >
                          <span className="missing-card-evidence-status-dot" aria-hidden="true" />
                        </span>
                      ))}
                    </span>
                  );
                })()}
              </div>
              <div className="missing-card-name">
                <p>{control.name}</p>
                {/* <span className="missing-card-ism">({control.ism_id})</span> */}
              </div>
            </div>
            
            <div className="control-actions">
              {typeof control.admin_note === 'string' && control.admin_note.trim() && (
                <button 
                  type="button" 
                  className="action-btn note-btn" 
                  onClick={() => setSelectedNote(control)}
                  title="View Admin Note"
                >
                  Note
                </button>
              )}

              <button 
                type="button" 
                className="action-btn start-fix-btn" 
                onClick={() => onOpenFixDrawer?.(control)}
                title="Remediate Control"
              >
                <svg
                  className="fix-arrow-icon"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 -960 960 960"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z" />
                </svg>
              </button>
            </div>
          </li>
        ))}
      </ul>
      {(listOverflows || listExpanded) && (
        <button
          className="missing-card-expand"
          type="button"
          aria-expanded={listExpanded}
          aria-controls={missingListId}
          onClick={() => setListExpanded((expanded) => !expanded)}
        >
          {listExpanded ? 'See less' : 'See all'}
        </button>
      )}
      <dialog
        ref={noteDialogRef}
        className="admin-note-dialog"
        aria-labelledby="admin-note-dialog-title"
        onClose={() => setSelectedNote(null)}
      >
        {selectedNote && (
          <>
            <div className="admin-note-dialog-heading">
              <div>
                <p className="admin-note-dialog-code">{selectedNote.control_code}</p>
                <h2 id="admin-note-dialog-title">{selectedNote.name}</h2>
              </div>
              <button type="button" onClick={() => noteDialogRef.current?.close()}>
                Close
              </button>
            </div>
            <p className="admin-note-dialog-content">{selectedNote.admin_note}</p>
          </>
        )}
      </dialog>
      {notificationsOpen && createPortal(
        <div className="notifications-drawer-overlay" onClick={() => setNotificationsOpen(false)}>
          <aside className="notifications-drawer" role="dialog" aria-modal="true" aria-labelledby={notificationsTitleId} onClick={(event) => event.stopPropagation()}>
            <header className="notifications-drawer-header">
              <h2 id={notificationsTitleId}>Notifications</h2>
              <button ref={notificationCloseRef} type="button" className="notifications-drawer-close" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </header>
            {notificationLoading ? (
              <p className="notifications-drawer-empty" role="status">Loading<LoadingDots /></p>
            ) : notificationError ? (
              <p className="notifications-drawer-empty" role="alert">{notificationError}</p>
            ) : notificationControls.length === 0 ? (
              <p className="notifications-drawer-empty">No notifications.</p>
            ) : (
            <ul className="notifications-drawer-list">
              {notificationControls.map(({ control, items }) => (
                <li className="notifications-drawer-control" key={control.id}>
                  <div className="notifications-drawer-control-heading">
                    <strong>{control.control_code}</strong>
                    <span>{control.name}</span>
                  </div>
                  <p className="notifications-drawer-summary">
                    {[
                      ['note', 'Notes'],
                      ['rejected', 'Rejected files'],
                      ['pending', 'Pending files'],
                      ['approved', 'Approved files'],
                    ].map(([type, label]) => {
                      const count = items.filter((item) => item.type === type).length;
                      return count ? `${label}: ${count}` : null;
                    }).filter(Boolean).join(' · ')}
                  </p>
                  <ul className="notifications-drawer-items">
                    {items.map((item) => (
                      <li key={`${item.type}-${item.note?.id || item.evidence.id}`}>
                        <button type="button" className={`notifications-drawer-item is-${item.type}`} onClick={() => {
                          setNotificationsOpen(false);
                          onOpenFixDrawer?.(control, item);
                        }}>
                          <span className="notifications-drawer-item-content">
                            <span className="notifications-drawer-item-type">{item.label}</span>
                            <span className="notifications-drawer-item-name">{item.note?.subject?.trim() || item.evidence.fileName}</span>
                            {item.note?.subject?.trim() && <span className="notifications-drawer-item-file">{item.evidence.fileName}</span>}
                          </span>
                          <svg className="notifications-drawer-item-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" /></svg>
                        </button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
            )}
          </aside>
        </div>,
        document.body
      )}
      {statusTooltip && createPortal(
        <div
          className={`missing-card-evidence-tooltip${statusTooltip.isBelow ? ' is-below' : ''}`}
          id={statusTooltip.id}
          role="tooltip"
          style={{ left: statusTooltip.left, top: statusTooltip.top }}
        >
          {statusTooltip.label}
        </div>,
        document.body
      )}
    </div>
  );
}