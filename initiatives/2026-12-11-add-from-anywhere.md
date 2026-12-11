# Add a task from anywhere (approved 2026-12-11)

Prototype: `wireframes/2026-12-11-add-from-anywhere-prototype.dc.html` (look and behavior; ship the app's real styles, light mode only).
Howard approved it with one change: click-to-create on the calendar has NO length chips. It always makes a 30-minute block; he resizes or moves it by dragging afterward.

## A. Header add (every tab)

- A coral "+ Add task" button in the header, just left of Menu, on every tab, desktop and phone. Pressing `n` (when focus is not in an input, textarea, select or contenteditable, and no modifier key) opens it too.
- It opens a small popover anchored under the button (on a phone: full-width under the header). Fields:
  - Title (autofocused). Enter submits; Esc closes.
  - "+ Add details: notes, due date, where it goes" reveals, all optional:
    - Notes (textarea; saved to the task's `notes`).
    - Due: chips Today, Tomorrow, Next Fri (the next Friday after today), Pick a date (shows a date input). Clicking the selected chip clears it. Saved as the task's deadline, the same way the task editor saves a due date.
    - Goes to: Inbox (default) | Vital | Other. Inbox = untriaged (vital null). Vital/Other = triaged into that list with no investment (uncategorized), exactly as Inbox triage would file it. The submit button's label follows: "Add to Inbox" / "Add to Vital" / "Add to Other", and a one-line note under the toggle explains it.
- On submit: create the task, close and reset the popover, and show a toast "Added to Inbox: <title>" (or Vital / Other) with Undo that deletes the new task. Reuse the app's existing toast if there is one.
- The Plan task list's "+ Add a task…" box (desktop and phone) is removed; its "N in Inbox" link stays. The Inbox page keeps its own add box. Today's retro-notes "Send it to the Inbox" link stays.

## B. Click an open slot on the calendar (Today and Plan, and Family's calendar if it is the same component)

- Hovering an empty part of a day column shows a faint highlight of the half hour under the pointer with "+ 1:30pm". Clicking it creates a draft block there: start = that half hour, length 30 minutes, dashed coral outline, labeled with the title as typed ("New task" when empty) and the time range.
- Next to the draft, a small popover (it must stay on screen: flip to the left of the column near the right edge; on Today's single wide column, put it inside the column's right side):
  - "<Day>, <date> · 1:30–2pm" line.
  - Title input (autofocused). Enter saves; Esc cancels.
  - Vital | Other toggle, default Other.
  - "+ Add a note" reveals a notes textarea.
  - Cancel and "Put on calendar".
- Save creates the task already triaged (Vital or Other, uncategorized) with a placement on that date at that start, duration 0.5 hours, so it shows as a normal placed block. Toast "On the calendar, <day> at <time>: <title>" with Undo (deletes it).
- Cancel, Esc, clicking outside, or clicking a different slot discards the draft (a different slot starts a new draft there). Nothing is written until save.
- Clicks on existing events, task blocks, the all-day row, resize handles and the × must keep doing what they do now; only empty grid space starts a draft. Dragging (tasks from the list, moving or resizing placed blocks) must keep working and must not start a draft.
- Today's calendar is read-only today. Make placed, not-completed task blocks on Today movable and resizable (and removable with ×) the same way they are on Plan, reusing Plan's handlers, so a 30-minute block made there can be stretched or moved. Completed blocks stay read-only with their completion circle.
- Phone: the same click (tap) behavior works; the popover may be a bottom sheet if that fits the existing phone layout better.
