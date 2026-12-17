# Build plan: visual pass

Date: 2026-12-17. Branch: `feature/visual-pass` (cut from `feature/remote-mcp`, which production runs). Revised the same day after Codex's critique; the section "Rules every slice follows" holds those decisions and wins over anything below it.

Approved prototype: https://claude.ai/artifact/KZPNYxz3GSvbhvCCe1AP8o (board `Main.dc.html` = clickable proposal with a Proposed/Current switch; board `System.dc.html` = the four rules). A local copy of the prototype source is committed beside this plan as `wireframes/2026-12-17-visual-pass-prototype.dc.html`. The prototype's markup holds the look. Where this plan and the prototype disagree, this plan wins. **This is a visual pass: no behavior, data or query changes.** Every control, handler, drag, keyboard shortcut, phone layout and modal that exists today keeps working exactly as it does.

## Why

Howard: "visually, everything kind of blends together, and that's the limiting factor in even using today's functionality well." Diagnosis from the live app:
- zones, calendar events, placed tasks and the page are all warm gray at 93 to 100% lightness
- coral (`#EA6657` / `#D95550` / `#B4443A`) means active tab, Add task, vital, investment names, Delete, links and the Now label at once
- almost all text is 11 to 14 px in similar weights; section headers are 10 px gray capitals
- actions (six equal buttons per Inbox row; Put on Hold / Delete per investment) are as loud as content


## Rules every slice follows (decided after Codex's critique)

**Preserve, untouched in behavior:** calendar lane/overlap layout, drag and resize geometry and handles, the × remove button, 300 ms touch-hold, overflow lists, the event-detail modal, quick-add slot buttons and their anchored dialogs and pointer guards, the zone-label rail reservation, projected routines (dashed) and recurrence markers, conflict warnings, unplaced-due all-day task chips, completed-today handling in Focus (visible, unmovable, out of Now's actionable list), Undo, action journaling, pending-complete disabling, Plan's phone drawer and TaskSheet routing, compact phone calendars, header keyboard shortcuts (N, 1 to 6) and focus restoration, sidebar reorder and inline editing, the H sharing modal, editor autosave and two-step delete, Inbox staged decisions (select, deselect, `aria-pressed`, owner-only Delete, execution only on Submit, disabled while submitting, partial-failure reporting, duplicate and deferral notes), investment reorder, On Hold, Reactivate and delete confirmation. If a visual instruction below conflicts with one of these, keep the behavior and pick the closest look.

**Completion control.** Howard rejected check rings. The existing `CompletionCircle` on Today's calendar is a real action and stays wherever it exists today (timed, all-day, overflow), with its handler and accessible name. Restyle it as a small check icon button (lucide `Check`, 14px icon, 24px hit area, no circle, ink3, ink on hover/focus); the completed state shows a small filled ink check. Add no completion control anywhere it does not exist today.

**Feed and zone colors.** No palette id is collapsed into another, and legacy hex normalization stays. `calendarFeedPalette.ts` stays the single source: adjust its entries so the settings swatches show what renders. Change only `neutral` to the slate values (bg `#E4E8EF`, title `#1F2A3C`, stroke `#C6CEDB`). Events: solid `bg` at full strength, 1px border from a darkened `bg`, title from the entry's dark `border` channel, meta `#4A5568`-equivalent darkened (≥4.5:1 on the bg). Zones: band at the entry's `bg` full strength; the current zone 5 lightness points darker; label in the entry's dark `border` channel (check ≥4.5:1 on both shades). `getCalendarEventChrome`, `getPlacedTaskCalendarChrome` and the zone band code take these from the palette.

**Task identity on the calendar.** Real placements (`type` vital or task, not projected) are white cards with shadow; vital = 1.5px `coral` border + small coral star; other = 1px `controlBorder`. Projected routines keep a dashed border (`#7D8796`) on translucent white, so they read as "not placed yet". Unplaced due tasks in the all-day row stay task chips (white, with their due color), not slate. Only calendar events get slate/feed colors.

**Placed rows in the list (option B).** Use `decodePlacementOnDay()` to decide whether a time shows (midnight is a valid time; legacy all-day = midnight plus ≥24h). Show day + time, or day only for all-day. Keep existing meta such as last completed and the ↻ marker; add nothing else.

**Now / Next.** Use `getNowZones()` as both views do today (timed background events, exclusive end). Next = the first zone starting at or after the current zone's end (or after now when there is no current zone). Next card text: "2:00 – 2:15 PM · nothing planned" or "· N planned" counting incomplete timed placements overlapping that zone. No current zone: Now card on white with today's fallback title (or "Nothing scheduled right now" when that is null), no progress bar. Plan's Now bar keeps its until time and next text. Minutes left update on the view's existing clock.

**Contrast tokens (computed).** `coralSolid #BF3F35` for any coral fill carrying white text (5.3:1); `coral #D9534A` only for borders, stars, icons. `controlBorder #8A8478` (3.7:1) for inputs, selects, checkboxes and bordered buttons; `line #E3E0D9` only for decorative card edges and dividers. Free-event dashed border `#7D8796`. Green zone label `#256A40`. Never put ink3 text on a tint; use the tint's label color. Global `:focus-visible` = 2px ink outline, 2px offset.

**Investments list.** Active investments sit in one white card with row dividers under an "Active N" heading, same as Uncategorized; On Hold section the same treatment.

**Slices (replaces the list below where they differ):** S1 tokens + shell; S2 calendar rendering in every state (timed, all-day, projected, completed, overflow, zones, now line, toolbars); S3 Today layout (Now/Next); S4 Plan/Family list + task editor + shared pieces; S5 Inbox, Investments, Icebox, Completed, Retros.

## The four rules (apply everywhere you touch)

1. **Depth shows ownership.** Zones = background tint bands, no border. Calendar events = solid slate blocks (or their feed color, see below). Your tasks placed on the calendar = white cards with a shadow, on top. Vital placed tasks: 1.5px coral border plus a small coral star. **No check rings anywhere** (Howard rejected them).
2. **Each color has one job.** Coral = vital only. Ink = selected state and the one primary action. Amber text = due. Red text plus the word "Overdue" = overdue. Slate = fixed calendar commitments. Pastel tints = zones only.
3. **Four text sizes that differ.** Display 22 to 52 px bold (page titles, Now card); section 15 px bold (days, investment group names); body 14 to 14.5 px medium (task titles); meta 12 px, never lighter than `#676D7C`.
4. **Content first, actions quiet.** One solid button per decision. Secondary actions are text buttons; destructive actions are gray text that turns red on hover. White surfaces on a slightly darker paper.

## Tokens (new file `frontend/src/theme/tokens.ts`)

Styling is inline `style={{}}` throughout; keep that approach, but every color and size in touched code comes from this module (no new raw hex in components).

```
paper #F4F3EF   surface #FFFFFF   line #E3E0D9   lineSoft #ECE9E3   lineStrong #D3CFC6
ink #1A1D24     ink2 #4A5060      ink3 #676D7C   (ink3 is the lightest allowed text)
coral #D9534A   coralTint #FCEBE9 coralDeep #A3322A          (vital only)
amber #9A5B00   red #B42318
slate: bg #E4E8EF  border #C6CEDB  text #1F2A3C  meta #4A5568   placedRowTint #EDF0F5
quiet button hover #ECEAE4; segmented track #E9E6E0
zone tints (bg / current / label):
  blue #E8EFFB / #D3E2FA / #2C5AA0     green #E5F3EA / #D0EBDA / #2B7448
  sand #F6EEE0 / #EEDFC4 / #7A5216     lavender #EFEAF9 / #E0D6F4 / #58479A
  night #EAEBF0 / #DADDE6 / #4A5266
radius: 6 (chips, events), 8 (buttons, task cards), 10 to 12 (cards), 16 (Now card); pills 999
shadow card: 0 1px 3px rgba(26,29,36,0.14); segmented active: 0 1px 2px rgba(26,29,36,0.12)
type: display 22/700 (page titles), now 52/700, next 28/700, section 15/700, group 13.5/700, body 14.5/500, meta 12/400-600, label 11-13/700 letter-spacing .08em uppercase only for NOW/NEXT
```

Zones keep their user-chosen feed color (`calendarFeedPalette.ts`): map each palette id to one of the tints above (sage/teal → green, lavender/rose → lavender, sky/low → blue, warm/med → sand, neutral/grayscale → night, high → sand). Events keep feed colors where the user chose one; feeds on neutral/grayscale/warm (what Howard uses now) render as the slate block. Update `index.css` `:root` (`--background` → paper, `--primary` → ink, `--ring` → ink) so Tailwind-classed bits follow.

## Slices

Each slice: `npm run build` in `frontend/` passes; `npm run lint` has no new errors; one commit per slice.

### S1. Tokens, app shell, calendar layers
- `theme/tokens.ts`; `index.css` root vars.
- Header (`App.tsx` header styles, `components/shared/TabBar.tsx`): white bar, bottom border `line`. Active tab = ink pill with white text (was coral). Inbox count chip neutral (`#E9E6E0`/ink; on the active tab white at 20%). "Add task" = ink pill with the `N` hint. Menu = white pill with border. Drawer buttons and badge follow (badge ink, not coral).
- Page background = paper on every tab.
- `TodayView/DayCalendar.tsx`:
  - zones: band at the zone tint (current zone darker), labels 11px/600 in the label color, rendered **above** events/tasks with a band-colored pill background so they are never hidden; current zone label gets a small "NOW" tag.
  - hour lines `rgba(26,29,36,0.07)`, hour labels 11px ink3.
  - events: slate block (or feed color), radius 6, title 12.5/600, time line 11px when tall enough; "available"/free events dashed `#AEB7C5` on translucent white.
  - placed tasks: white card, 1px `lineStrong` border (1.5px coral if vital), shadow card, radius 8, title 12.5/600 ink, small coral star if vital. Replaces today's dashed coral box. Completed placed tasks keep today's completed treatment but on paper.
  - now line: 2px ink with a 10px ink dot (was red).
  - day header: 15/700; today chip = ink pill "Today".
  - all-day chips: slate.
- Calendar toolbars (Today, Plan, Family): replace the 🔄 ⚙️ ⏳ emoji with `lucide-react` `RefreshCw` / `Settings` / spinner icons in 34x32 bordered buttons; Today / ← → / days select restyled the same way.
- The Plan "Now" bar above the calendar: zone-tinted strip, "NOW" label, bold zone title, "next: X" right.

### S2. Today (`FocusView.tsx`, `DayNotesPanel.tsx`)
Layout flips: **Now and Next are the primary column (left, about 60%)**; the calendar is a narrower side column (about 40%, max ~460px) headed "Rest of today". Phone keeps its current column order logic but with the new cards.
- Page title "Thursday, Dec 17" style (display 22/700) above the Now card.
- **Now card**: current zone tint (current shade), radius 16, padding 26/28. Row: "NOW" label, "N min left", right-aligned "12:30 – 2:00 PM". Zone title at 52/700. A progress bar (8px, track white 65%, fill zone label color) for elapsed share of the block, `role="img"` with an aria-label. Then the existing content: "Nothing planned for this block." (17px) or the existing now-task cards with their existing ✓ Complete (ink) and Not today (quiet) buttons. With no current zone, keep today's fallback title ("Until …") in the same card on paper/white.
- **Next card**: white card, radius 16, a 6px rounded bar in the next zone's color on the left, "NEXT" label + "in N min", next zone title 28/700, "2:00 – 2:15 PM · nothing planned" (or the count of placed tasks in it). Hidden when there is no next zone.
- No "pick a vital task" button (Howard rejected it).
- Notes for tonight's retro (`DayNotesPanel`): white card radius 12, title 15/700, input with `lineStrong` border, "Add" quiet button, "Send it to the Inbox" link in ink (not coral).
- Minutes left / next-in should update on the same timer the view already uses for "now".

### S3. Plan and Family list (`TaskSidebar.tsx`, `TodayView.tsx`), task editor (`TaskEditPanel.tsx` and its sections)
- "N in Inbox" link: neutral pill (ink text, white, border), not coral.
- Vital/Other toggle: segmented control on `#E9E6E0` track; active segment white with shadow; "Vital" has a small coral star; counts in amber ("3 due") / red ("1 overdue").
- Group header: 13.5/700 ink sentence case (no more 10px gray caps), count in ink3; caret kept. Group box: white, border `line`, radius 10, rows separated by `lineSoft`.
- Rows: title 14.5/500 ink; padding 10/12; min height 44. Meta line 12px: due amber, overdue red with "Overdue ·", repeat marker ink3.
- **Placed tasks (Howard chose option B):** title stays full-strength ink (no more `#9ca3af`); the row background is `placedRowTint #EDF0F5`; the meta line gains a slate calendar icon + the placement time, e.g. "Fri 12:30 PM" (date only if it has no time). Use the data the sidebar already gets in `placedTasks`.
- H avatar unchanged.
- Task editor: sections labelled "When" and "Repeats" (12/700 ink3); inputs white with `lineStrong` border, radius 8; Vital toggle = pill, coral fill when on, coral outline when off; investment chip neutral; footer: Complete = ink solid with check icon; Icebox = quiet text; Delete = gray text, red on hover; Close = white bordered, right-aligned.
- Shared pieces the editor uses (`TaskScheduleSection`, `TaskRecurrenceSection`, `AddTaskPopover`, `TaskRowMeta`, `PendingCompleteBar`, `Toast`) adopt tokens; primary buttons ink, not coral.

### S4. Inbox and Investments (`InboxView.tsx`, `InvestmentListView.tsx`, light touch on `InvestmentDetailView.tsx`, `IceboxView.tsx`, `CompletedView.tsx`, `PlanningView.tsx`)
- Inbox: page title "Inbox" 22/700 + "N to decide". Capture input white, radius 10. Each item a white card radius 12: title 16/600, "Captured …" 12.5 ink3, trash icon button (aria-label "Delete task") top-right replacing the Delete text button. Decision buttons Vital / Other / Icebox / Next week: white with `lineStrong` border; selected = filled (Vital coral with "★ Vital" label, others ink). Investment select restyled. Submit: ink when ≥1 decision, `#E9E6E0`/disabled otherwise.
- Investments list: page title; "+ New investment" white bordered pill; names ink 15.5/600 (not coral); meta 12.5 ink3; Put on hold = quiet text; Delete = gray text, red on hover. Uncategorized panel = white card with row dividers.
- Detail, Icebox, Completed, Retros: tokens only (paper, surfaces, ink text, coral only for vital, quiet destructive buttons). No layout changes.

### Out of scope
Login, AdminPanel, ProjectsView (not reachable from tabs), dark mode, data or behavior changes.

## Verification
- After each slice: build + lint (no new lint findings beyond the baseline).
- Before deploy: Gemini and Codex review the full diff against this plan.
- No local signed-in run is possible (local dev talks to production Firebase and there is no Java for the emulator), so the live check after deploy is the acceptance test; the previous release stays one command away.
- Deploy `frontend/dist` with `firebase deploy --only hosting`, then check every tab on https://hkao-task-queue.web.app in a signed-in browser (Today, Plan with an open task, Family, Inbox, Investments, Retros, phone width). Roll back by redeploying the previous build if anything is broken.
