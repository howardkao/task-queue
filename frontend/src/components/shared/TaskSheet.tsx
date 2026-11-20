import { Check, X } from 'lucide-react';
import type { Task } from '../../types';
import { TaskEditPanel } from './TaskEditPanel';

interface TaskSheetProps {
  task: Task;
  onClose: () => void;
  onComplete: (id: string) => void;
  onIcebox: (id: string) => void;
}

/**
 * One task, opened in place from the calendar: complete it, reschedule it or edit it
 * without going to the task list to find it again.
 */
export function TaskSheet({ task, onClose, onComplete, onIcebox }: TaskSheetProps) {
  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-40 cursor-pointer bg-foreground/20 animate-in fade-in duration-200"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={task.title}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-b-0 border-border bg-card shadow-xl animate-in slide-in-from-bottom duration-200"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
          <button
            type="button"
            onClick={() => {
              onComplete(task.id);
              onClose();
            }}
            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-md bg-primary text-[14px] font-semibold text-primary-foreground"
          >
            <Check className="h-4 w-4" />
            Complete
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <TaskEditPanel key={task.id} task={task} onClose={onClose} onIcebox={onIcebox} />
        </div>
      </div>
    </>
  );
}
