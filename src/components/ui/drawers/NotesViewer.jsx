import { useEffect, useRef, useState } from 'react';
import { useBodyScrollLock } from '@/hooks/useBodyScrollLock.js';
import { LoadingDots } from '@/components/ui/LoadingDots.jsx';
import './styles/NotesViewer.css';

function formatNoteDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
}

function noteSubject(note) {
  const subject = note.subject?.trim();
  if (subject) return subject;
  const bodyLine = note.note?.trim().split(/\r?\n/, 1)[0];
  return bodyLine || 'Untitled note';
}

export function NotesViewer({ evidence, loading = false, onClose, onMarkRead, initialNoteId }) {
  useBodyScrollLock(true);

  const [expandedNoteId, setExpandedNoteId] = useState('');
  const [readNoteIds, setReadNoteIds] = useState(() => new Set());
  const [error, setError] = useState('');
  const initialNoteButtonRef = useRef(null);
  const initialNoteOpenedRef = useRef(false);
  const notes = [...(evidence?.notes || [])].sort((first, second) => (
    new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime()
  ));

  useEffect(() => {
    if (!initialNoteId || loading || initialNoteOpenedRef.current || !initialNoteButtonRef.current) return;
    initialNoteOpenedRef.current = true;
    initialNoteButtonRef.current.click();
    initialNoteButtonRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [initialNoteId, loading, evidence]);

  async function toggleNote(note) {
    const shouldExpand = expandedNoteId !== note.id;
    setExpandedNoteId(shouldExpand ? note.id : '');
    setError('');

    if (!shouldExpand || !note.isUnread || readNoteIds.has(note.id)) return;

    const result = await onMarkRead?.(note.id);
    if (result?.success) {
      setReadNoteIds((current) => new Set(current).add(note.id));
    } else {
      setError(result?.error || 'Unable to save the note as read.');
    }
  }

  return (
    <div className="notes-viewer-overlay" onClick={onClose}>
      <aside
        className="notes-viewer-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notes-viewer-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="notes-viewer-header">
          <div>
            <span className="notes-viewer-eyebrow">EVIDENCE NOTES</span>
            <h2 id="notes-viewer-title">Notes</h2>
            {evidence?.fileName && <p>{evidence.fileName}</p>}
          </div>
          <button className="notes-viewer-close" type="button" onClick={onClose} aria-label="Close notes">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        {error && <p className="notes-viewer-error" role="alert">{error}</p>}

        {loading ? (
          <p className="notes-viewer-empty" role="status">Loading notes<LoadingDots /></p>
        ) : notes.length === 0 ? (
          <p className="notes-viewer-empty">No notes for this evidence.</p>
        ) : (
          <ol className="notes-viewer-list">
            {notes.map((note) => {
              const isExpanded = expandedNoteId === note.id;
              const isUnread = note.isUnread && !readNoteIds.has(note.id);
              return (
                <li className="notes-viewer-item" key={note.id}>
                  <button
                    ref={note.id === initialNoteId ? initialNoteButtonRef : undefined}
                    className={`notes-viewer-summary${isUnread ? ' is-unread' : ''}${isExpanded ? ' is-expanded' : ''}`}
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => void toggleNote(note)}
                  >
                    <span className="notes-viewer-subject">{noteSubject(note)}</span>
                    {isExpanded ? (
                      <span className="notes-viewer-full-body">{note.note}</span>
                    ) : (
                      <span className="notes-viewer-preview">{note.note}</span>
                    )}
                    <time dateTime={note.createdAt}>{formatNoteDate(note.createdAt)}</time>
                    {isExpanded && <span className="notes-viewer-author">{note.createdBy}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </aside>
    </div>
  );
}