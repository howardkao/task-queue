import { colors, radius, shadow, typeSize } from '../../theme/tokens';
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
        borderRadius: radius.card,
        background: colors.ink,
        color: colors.surface,
        fontSize: typeSize.body,
        fontFamily: "'DM Sans', sans-serif",
        boxShadow: shadow.card,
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
          borderRadius: radius.button,
          background: colors.activeBadge,
          color: colors.surface,
          fontSize: typeSize.body,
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
      return `${block}{opacity:.45;text-decoration:line-through}${row}{opacity:.5}${row} span,${row} textarea{text-decoration:line-through}`;
    })
    .join('');
  return <style>{css}</style>;
}
