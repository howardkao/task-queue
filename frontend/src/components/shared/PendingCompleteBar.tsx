import { useEffect } from 'react';
import { flushPendingCompletes, undoComplete, usePendingCompletes, useUndoableCompletes } from '../../lib/pendingComplete';

/** Bottom bar offering Undo for tasks completed in the last few seconds. */
export function PendingCompleteBar() {
  const pending = useUndoableCompletes();

  useEffect(() => {
    const flushIfHidden = () => {
      if (document.visibilityState === 'hidden') flushPendingCompletes();
    };
    document.addEventListener('visibilitychange', flushIfHidden);
    window.addEventListener('pagehide', flushPendingCompletes);
    return () => {
      document.removeEventListener('visibilitychange', flushIfHidden);
      window.removeEventListener('pagehide', flushPendingCompletes);
    };
  }, []);

  if (pending.length === 0) return <PendingRowStyles />;
  const latest = pending[pending.length - 1];
  const label = pending.length === 1 ? `Completed “${latest.title}”` : `Completed ${pending.length} tasks`;

  return (
    <>
    <PendingRowStyles />
    <div
      role="status"
      style={{
        position: 'fixed',
        left: '50%',
        bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))',
        transform: 'translateX(-50%)',
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        width: 'max-content',
        maxWidth: 'calc(100vw - 24px)',
        padding: '6px 6px 6px 16px',
        borderRadius: '12px',
        background: '#1D212B',
        color: '#fff',
        fontSize: '14px',
        fontFamily: "'DM Sans', sans-serif",
        boxShadow: '0 6px 20px rgba(0,0,0,0.25)',
      }}
    >
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      <button
        type="button"
        onClick={() => undoComplete(latest.id)}
        style={{
          flexShrink: 0,
          minHeight: '40px',
          padding: '0 14px',
          border: 'none',
          borderRadius: '8px',
          background: 'rgba(255,255,255,0.16)',
          color: '#fff',
          fontSize: '14px',
          fontWeight: 700,
          fontFamily: 'inherit',
          cursor: 'pointer',
        }}
      >
        {pending.length === 1 ? 'Undo' : 'Undo last'}
      </button>
    </div>
    </>
  );
}

/** Shows any list row for a just-completed task as done, wherever that row is rendered. */
function PendingRowStyles() {
  const all = usePendingCompletes();
  if (all.length === 0) return null;
  const css = all
    .map(({ id }) => {
      const row = `[data-task-row-id="${CSS.escape(id)}"]`;
      const block = `[data-calendar-task-id="${CSS.escape(id)}"]`;
      return `${block}{opacity:.45;text-decoration:line-through}${row}{opacity:.5}${row} span,${row} textarea{text-decoration:line-through}${row} button[title="Complete"]{background:#1D212B!important;color:#fff!important;box-shadow:inset 0 0 0 8px #fff}`;
    })
    .join('');
  return <style>{css}</style>;
}
