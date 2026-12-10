# Build plan: Today, Plan and Inbox

Date: 2026-12-09. Branch: `feature/today-plan-inbox` (cut from `feature/schedule-zones`, which is what production runs). Revised the same day after Codex's critique (decisions in "Rules every slice follows").

Approved prototype: `wireframes/2026-12-09-today-plan-inbox-prototype.dc.html` (live copy: https://claude.ai/artifact/GpWcyW9N1ooVmsMjEENk11#play-Main). The prototype's script holds the behavior and its markup holds the look. Where this plan and the prototype disagree, this plan wins. The real app's existing rules (routines, recurrence, Undo, visibility) always win over the prototype's simplified versions.

## Why

Captures pile up in the Me view's right rail and pull Howard into sorting them on the spot, which the workflow says should wait for the weekly sort (see `initiatives/2026-09-25-task-queue-redesign.md`). The Me view is also doing two jobs at once: planning (seeing everything you could do) and doing (staying on what you decided). Split them into three tabs.

## What ships

Top tabs become: **Today**, **Plan**, **Inbox** (badge with count), then the existing **Family**, **Investments**, and the existing Planning tab renamed **Retros** (its "Open current planner" goes to Plan). Keyboard shortcuts 1 to 6 in that order. Plan stays the default tab until the last slice switches the default to Today.

**Family keeps its own inbox cards, triage, and shared/private reorder.** It follows the same triage rule as everything else (untriaged = no Vital/Other), and loses its size controls with the rest of the app in S3.

### 1. Plan = the current Me view, with exactly these changes

Everything not listed here stays as it is today:
- calendar: free-form drag to any time on any day, the all-day row, move, resize, ×, 2 or 5 days, ← → and Today, refresh, the Now bar, zones, routines with projections, overlap layout, the event modal, Calendar Settings
- deadline behavior: the synthesized all-day blocks for unplaced due tasks; clicking a block expands and scrolls to its row (a block with no row, for example an untriaged routine, opens the task sheet)
- rail: the Vital/Other toggle, collapsible groups, drag to reorder within a group, greyed placed tasks, H avatars
- phone: the drawer, the sticky capture box, the calendar task sheet (with its single Complete action), and the actionable due banner

1. **No inbox in the rail.** Remove the untriaged cards with their sizing and Vital/Other chips (desktop rail and phone drawer). Keep the "+ Add a task..." box (desktop and phone). Under it show "N in Inbox", which links to the Inbox tab.
2. **No sizes in the UI.** Remove the size badge on rows, the size control in `TaskEditPanel`, the "only <15 min" filter, and Investment Detail's "Set size" lane (those tasks join their Vital/Other lists). Keep the `size` field in the data, and the placement duration for tasks that already have one. A task with no size drops onto the calendar as 1 hour (today the fallback is 2).
3. **Due dates inside the lists.** Remove `DueSoonSidebar` from the rail. On each row's meta line, color the due date:
   - overdue: red `#B4443A`, prefixed "Overdue ·"
   - due within 7 days: amber `#A15C07`, prefixed "Today ·" or "Tomorrow ·" where they apply
   - otherwise: grey, as now
   Ordering within each group: a due tier first (overdue and due within 7 days, by date, ties in manual order), then everyone else in manual order. Drag-reorder writes only the manual order, as now. The Vital and Other toggles show counts ("2 due", "1 overdue").
4. **Each investment is a box, in two columns.** One bordered box per group: a shaded header (caret, name, count), with rows separated by thin dividers. The groups flow in two CSS columns (`columns: 2 240px`, `break-inside: avoid`). The rail widens to about 560px on desktop and stays one column in the phone drawer.
5. **Complete only in an opened task.** Remove the ✓ from collapsed rows (rail and anywhere `TaskSidebar` renders). Add a primary "✓ Complete" button to the `TaskEditPanel` footer (it already receives an unused `onComplete` prop). It awaits any pending edit save, then completes through `useCompleteTask` (with Undo). Rename the footer's "Done" (which only closes) to "Close". The phone task sheet keeps exactly one Complete action.

### 2. Inbox tab (new `InboxView`)

- **Scope:** Me-scoped. Use the same visibility selector as Plan for the rows, the tab badge, the "N in Inbox" link, and duplicate flags. The tab shows only tasks the user may edit (the same check the rules enforce: `firestore.rules` 112-132).
- **What is in it:** a capture box at the top, then one row per untriaged task (oldest first).
- **Each row:** title, a "Captured <day>" line, and an "Already in <investment>" flag when an active triaged task in the same scope has the same title (case-insensitive, trimmed). Controls:
  - Vital / Other
  - an investment select. Blank means "leave the investment as is" (do not clear an existing link).
  - Icebox, Next week, Delete
- **Nothing is written until "Submit N decisions".** Then, per row, against its task ID, preserving all other fields:
  - Vital/Other (plus the optional investment): sets `vital` (and `investmentId` if chosen), so the task joins its list.
  - Icebox: icebox. Delete: delete.
  - Next week: stays in the Inbox; `inboxDeferCount` goes up by `increment(1)`, written once per submit. The row then shows "left for next week N× before".
  - Rows are written independently. A row that fails stays in the list with its decision and an error line, so you can submit it again. Undecided rows stay. Show a one-line result ("Done: 2 into your lists, 1 deleted, 1 failed.").

### 3. Today tab (new `FocusView`): only what is on today

- **Left: a one-day calendar for today.** It uses the same `DayCalendar` rendering as Plan (events, zones, routines, the now line, the all-day row), but behind an explicit `readOnly` prop: no drag, no resize, no ×.
  - Blocks are **Me-scoped actual placements on today** (timed, or all-day as defined in "Placement" below). No synthesized deadline blocks and no routine projections.
  - Every actual task block gets a completion circle on the left. Clicking it completes through `useCompleteTask`, so Undo works as everywhere else.
  - Tasks completed today whose placement is today stay on the calendar, struck through, with a filled circle and no controls.
- **Right, top: the Now card.** It shows the current zone ("Analytical until 1:30pm" and "next: …"), reusing the logic behind the existing Now bar. If no zone is active but tasks span now, it shows "Until <end>" for the one that ends first. Below that, the placed, not-completed tasks that overlap the current zone (or now), each with "✓ Complete" and "Not today".
- **Not today:**
  - ordinary task: clears its placement, so it returns to the lists.
  - routine: skips today's occurrence. The routine moves to its next date after today at its usual time, and today is added to `skippedOccurrences` (one transaction, same shape as `rollRoutinesForward`). It must not roll back onto today.
- **Right, below: Notes for tonight's retro.**
  - A text box: Enter adds a timestamped note.
  - "Send it to the Inbox" turns the text into a capture instead.
  - Actions taken **on the Today tab** also add entries by themselves: "✓ Completed: X" (written only after the completion commits, past the Undo window), "↩ Not today: X", "→ Inbox: X". Plan, Inbox, and MCP actions do not journal.
- **Nothing from the backlog** appears anywhere on Today: no lists, no due nudges, no inbox.
- **Phone:** stack the Now card, the notes, and then the calendar.
- **Prototype sections that ship:** the calendar, the Now card (zone, next, overlapping tasks), and the notes. Earlier/Later, Any Time, Done Today, the due nudge, and the "Open time" fallback in the prototype script do **not** ship.

## Rules every slice follows

**Triage rule and legacy data (S1).**
- New rule: a task is **untriaged when `vital == null`** after decoding. Size no longer counts. Put `isUntriaged(task)` and `isTriaged(task)` in `packages/shared`, with tests.
- Decoder (both `frontend/src/api/tasks.ts` ~95-109 and `mcp-server/src/tasks.ts` ~137-149): an explicit `vital` field (`true`, `false`, or `null`) always wins. `priority: 'high'` and the legacy size inference apply only when the `vital` field is missing.
- Migration, so no capture gets silently promoted: a one-off script `mcp-server/scripts/migrate-untriaged-vital.ts`. For every active or iceboxed task that is untriaged under the **old** rule (`size == null || vital === null`, as decoded today), write `vital: null`. Dry run by default (prints counts and titles); `--apply` writes. It must run before the new frontend is deployed. Tests for the decoder cover missing, null, false, and conflicting legacy priority.
- Replace every triage check: `frontend/src/hooks/useTasks.ts`, `TodayView`, `DueSoonSidebar`, `IceboxView` (including reactivation), `InvestmentDetailView`, and in the MCP server `list_inbox`, `list_other`, `list_vital`, `get_today`, `get_investment`, `suggest_tasks_for_investment`, re-entry review, and the schemas, descriptions, and result text of `add_task` and `triage_task` (size becomes optional and legacy).
- Classification stays in code after decoding. Firestore queries keep filtering by household and status only; no new index.

**Completion (S4a).** Make `completeTask` (frontend and MCP) atomic and safe to retry: in one transaction, re-read the task, do nothing if it is already completed, mark it completed, and create the successor occurrence (same occurrence rules as today: ordinary recurrence creates an unplaced next task; a routine's next occurrence is on or after today at its usual time). The completed document keeps its `placement` (it already does).

**Placement.** One shared decoder decides "on day D" and "all-day": a placement on D whose span is midnight to 24h (or flagged all-day) is all-day; otherwise timed. Plan and Today both use it.

**Day notes (S4b).**
- Storage: `dayNotes/{uid}/entries/{entryId}` with `{ ownerUid, date: 'YYYY-MM-DD' (local day where the entry was made), at: serverTimestamp(), kind: 'note'|'done'|'back'|'inbox', text, taskId? }`. The entry ID is generated client-side per action, so a retry writes the same document.
- Rules: only `request.auth.uid == uid` may read; create only, with validated fields (`ownerUid == uid`, kind in the list, text a string of at most 2000 chars, date matching `^\d{4}-\d{2}-\d{2}$`); no update or delete. No household access. Add emulator tests or, if the repo has no rules tests, a short script that asserts a second user is denied.
- Empty day: no documents; the UI shows a placeholder.
- If the journal write fails after a task action succeeded, retry it once in the background and otherwise drop it silently; the task action is never undone over a journal failure.
- MCP: both `start_evening_review` and `get_planning_day` read that date's entries for `OWNER_UID` and return them as a separate private field, never copied into the household-visible `planningDays` record. `save_day_retro` still saves only what Howard approves.

## Slices (Codex builds each one; Claude reviews before the next)

Each slice is one commit, builds cleanly (`npm run build` in `frontend` and `mcp-server`, `npm test` in `packages/shared`), and leaves the app usable on desktop, phone, Family, and MCP.

1. **S1, the triage rule.** Shared helpers and tests, the decoder change and its tests, the migration script (dry run only), and every predicate replaced in the frontend and the MCP server.
2. **S2, Inbox.** `InboxView`; tab wiring (Today placeholder pointing at Plan, Plan default, Inbox with badge, Retros rename, shortcuts 1-6); `inboxDeferCount`; the "N in Inbox" link; the inbox cards removed from Plan's rail and drawer (Family keeps its own).
3. **S3, the Plan rail.** Plan changes 2 to 5: Complete in `TaskEditPanel` lands before the row ✓ is removed, and due coloring and ordering land before `DueSoonSidebar` is removed.
4. **S4a, Today calendar and completion.** The shared placement decoder, `DayCalendar` `readOnly` and completion circles, `FocusView` with the calendar and Now card, atomic completion, and Not today (including the routine skip).
5. **S4b, notes.** `dayNotes` storage, rules, the notes panel and automatic entries, and the MCP reads.
6. **S5, switch the default.** Today becomes the default tab, after checks: reload, Undo, rule denial for another user, phone layout.

## Deploy order (Claude asks Howard once at the end)

1. Run the migration dry run; review the list; run `--apply`.
2. Deploy Firestore rules (dayNotes).
3. Deploy hosting.
4. Rebuild the MCP server; restart Claude Code to pick it up.

## Risks

- `DayCalendar` is 1,200 lines. The read-only mode and the circles should be props, not a fork.
- Two columns at 560px take width from the 5-day calendar. Accept for now.
- The migration touches production data. It only writes `vital: null` on tasks that already count as untriaged, so nothing changes lists for the user.
