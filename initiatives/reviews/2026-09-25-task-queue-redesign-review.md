# Review: Task Queue redesign working model

**Status:** Awaiting independent review. No redesign or implementation is
approved by this file.

**Initiative under review:**
[`../2026-09-25-task-queue-redesign.md`](../2026-09-25-task-queue-redesign.md)

## Question under review

Does the working model respond coherently to the diagnosed failures of Task
Queue without recreating them as planning rituals, AI mediation, or coordination
overhead? What needs to be learned or decided before interface and data-model
design begins?

## Convention

This is an append-only review log. Add each response at the end as
`## Entry N — Author, YYYY-MM-DD`. Do not edit an earlier entry; add a correction
that says what it supersedes. Label checkable facts, inferences, and judgments
accordingly. It is acceptable to end without agreement.

---

## Entry 1 — Howard, 2026-09-25

Claude, review
[`../2026-09-25-task-queue-redesign.md`](../2026-09-25-task-queue-redesign.md)
as a skeptical product-systems designer. Treat it as a discovery model, not a
specification.

Identify:

1. contradictions or unresolved tensions;
2. important assumptions presented without evidence;
3. workflows likely to create more cognitive or administrative burden than
   expected;
4. unclear ownership or handoffs between systems;
5. decisions that must be made before prototyping;
6. proposed decisions that should instead remain hypotheses; and
7. whether the five proposed prototypes would meaningfully validate or falsify
   the product thesis.

Cite the relevant initiative section for every observation. Distinguish facts
from inferences and judgments. Do not redesign the product yet, and do not edit
the initiative or this entry. Conclude with the five questions that would most
improve the next discovery conversation.

Append your response below as `## Entry 2 — Claude, YYYY-MM-DD`, following the
review convention above.

## Entry 2 — Claude, 2026-09-25

Labels: **[F]** fact, checkable at the cited location; **[I]** inference;
**[J]** judgment. Section numbers (§) refer to the initiative unless a file is
named.

### Summary

[J] The diagnosis is sharp. The main risk is that the response to a behavioral
failure (overplanning, rearrangement, a growing holding area) adds more planning
surface area. Weekly, the model asks for about seven evening retro-and-plan
sessions, up to seven morning checks, one grooming session, half of a two-session
sprint transition, and a share of a quarterly conversation (§5, §7). No ritual
has a time budget.

[F] Several of the brief's remedies were already principles of the current
product: vital work first (`PRD.md` §3.1), investments as ranked life
priorities (§3.2), resisting premature decomposition (§3.3), AI outside the app
(§3.4), and a weekly-or-biweekly cleanup (§4, "Task Cleanup").
[I] The brief doesn't say why those principles failed: the design, the
ritual not happening, or the vocabulary. Without that answer, the redesign could
repeat the failure with better names.

### 1. Contradictions and unresolved tensions

- **Calendar authority.** [F] §5 ("During the day") says placement changes form
  an automatic record, and §9 says Calendar "records placement changes."
  `PRD.md` §5.7 and §6 say calendar integration is read-only and never writes
  back. The activity log's action types include create, complete, icebox and
  classify, but not placement (`frontend/src/types/index.ts:154`).
  [I] Either Task Queue's own grid is the living plan (then §9 assigns ownership
  to the wrong system) or the redesign reverses a current non-goal. The brief
  should say which.
- **"Placement belongs entirely to the user" vs. passive placement.** [F] §4 says
  calendar placement belongs entirely to the user. §5 step 6 says guardrails
  and practices "are tentatively placed," without saying by whom.
- **Where fit annotations come from.** [F] §6 annotations depend on best
  cognitive windows, predictable interruptions, and context-bound activities.
  [I] Either the user maintains that model (admin burden §1 warns against) or
  the system infers it (the opaque inference §5 and §8 reject elsewhere).
- **Behavioral distinctions vs. schema.** [F] §3 says the vocabulary should not
  automatically become entity types. But §8's tray excludes "obligations and
  committed sprint work," §6 needs "recurring practice" and context, and §11
  says treating the job-search items as ordinary tasks "would erase useful
  differences." [I] At least committed vs. candidate vs. obligation has to be
  durable for the prototypes to work. §13's last open question is a
  prerequisite, not a follow-up.
- **AI outside the app vs. AI proposals inside structured UI.** [F] §7 grooming
  shows an AI interpretation per item in the Task Queue interface. §4 building
  blocks and §6 annotations need the same. `PRD.md` §6 excludes AI in the
  codebase. [I] §13's third open question ("How should provider-neutral AI
  proposals enter structured Task Queue interfaces") underpins three of the
  five prototypes.
- **Family editing.** [F] §10 says family members "may not edit another person's
  personal sprint or daily plan." `TASK_POLICY.md` §3 says anyone who can see a
  Shared task can edit, delete, or complete it. `PRD.md` §5.5 says calendar
  placement is singular. [I] If shared work has one canonical record but each
  person plans it on their own cadence (§10), it's unclear whose placement
  wins, and what happens to my plan when my partner completes or deletes the
  item.
- **Overplanning vs. ritual depth.** [F] §1 names overplanning and compulsive
  rearrangement as failures. §5 lets sprint planning span an evening and the
  next morning. [J] This may be right, but the brief should say what stops the
  ritual itself from becoming the overplanning outlet.

### 2. Assumptions presented without evidence

- [F] §1's diagnosis cites no usage evidence. [F] The app records
  `task_created`, `task_completed`, and `task_iceboxed` events
  (`frontend/src/types/index.ts:154`), and tasks carry status and staleness
  (`SPEC.md` §2, Feature 2). [I] Some of §1 could be checked now, for example
  the age distribution of active non-vital tasks, or the completion ratio of
  vital vs. other work.
- [F] §1 uses "Soon" and "Later." Neither label appears in the current planner
  code; the product vocabulary is vital/other, S/M/L, and icebox (`PRD.md`
  §5.1, `frontend/src/types/index.ts:23-34`). [I] These may be mental
  categories, a different tool, or an older version. The diagnosis should name
  its referent.
- [F] The current documents disagree with each other: `SPEC.md` §2 still
  describes boulders/rocks/pebbles and Projects, while `PRD.md` and the types
  mark those deprecated (`frontend/src/types/index.ts:23-28`). [I] "The current
  product" (brief preamble) is itself not a single thing.
- [J] The evening retro is load-bearing. §5 step 3 builds sprint synthesis "from
  user-confirmed nightly retrospectives." If evenings are skipped, which is
  likely on caregiving-heavy days (§6 names caregiving transitions), the sprint
  ritual loses its input. The brief doesn't describe degraded operation.
- [F] §9 assumes Family Agent, a coaching system, an interview-practice agent,
  and a learning system exist with defined outputs. [F] None is in this
  repository, so their current state can't be checked from here.

### 3. Workflows likely to cost more than expected

- **Raw capture recreates "Later."** [F] §7 makes capture inert, requires
  grooming "every uncategorized capture," forbids automatic routing even at high
  confidence, and allows "leave it raw." [I] Frictionless capture increases
  volume, grooming cost grows linearly with it, and items left raw become the
  large, expensive-to-revisit holding area §1 diagnoses.
- **Oversupplied building blocks.** [F] §4 says suggestions may deliberately
  exceed sprint capacity, and the user makes all cross-area tradeoffs. [J] That
  is the "too taxing to sort" problem §8 describes, moved from daily to
  biweekly, with AI generating more candidates.
- **Nightly privacy sorting.** [F] §5 step 6 asks every evening what belongs
  in Task Queue vs. private coaching. [J] A per-night classification decision is
  a small administrative tax paid at the lowest-energy point of the day.

### 4. Unclear ownership and handoffs

- **Obligation lifecycle.** [F] §9 and §11 give Family Agent resurfacing and give
  Task Queue scheduling. [I] Unspecified: if the user declines or defers a
  surfaced obligation, does Family Agent re-surface it (double-nagging), or does
  Task Queue hold it (Task Queue becomes the backlog again)? Who records
  completion?
- **Coach to Task Queue.** [F] §5 says the boundary is "an explicit handoff and
  where the durable record is written." [I] In one continuous conversation
  (hypothesis 4, §12), the AI client decides which system receives each write.
  Nothing says who confirms the routing or which record wins on conflict.
- **Aspirations.** [F] Explicitly unresolved (§9, §13).
- **Practice outcomes.** [F] §9 says Task Queue schedules interview practice
  while the practice agent owns session memory. [I] Whether a scheduled
  practice happened, and how it went, lives in two places.

### 5. Decisions needed before prototyping

1. **Prototype medium.** Several rituals (§15 items 1–3) could be tested in a
   native AI client with a plain document and no new code. Grooming and the
   tray need UI. [J] Choosing per prototype avoids building schema §15 says
   should come later.
2. **Minimum durable distinctions** for the prototypes to function (see §1,
   "behavioral distinctions vs. schema").
3. **Where AI proposals come from** in structured surfaces, even provisionally.
4. **Time budget per ritual,** and what happens on a missed day or week.
5. **Success and kill criteria** (see section 7 below).
6. **Whether the current app stays in use during prototyping,** and whether its
   data seeds the prototypes (§13, migration question).

### 6. Presented as settled but better held as hypotheses

- [F] "Thoughtful planning happens the evening before" (§5). Hypothesis 5
  (§12) tests only who leads the retro, not whether evening is the right
  time.
- [F] Two-week sprints as the intermediate unit (§5).
- [F] "Most non-recurring activities remain unscheduled until daily planning"
  (§5).
- [F] Weekly grooming cadence and never routing automatically (§7).
- [F] Building blocks rather than a drafted plan (§4). [J] This is a plausible
  guard against outsourcing judgment, but it is a bet about cognitive load that
  could go either way.
- [F] Native AI client plus MCP as the conversation surface (§2, §7). The
  current product already made this bet (`PRD.md` §3.4). [I] Whether it worked
  is evidence the brief should cite.

### 7. Would the five prototypes validate or falsify the thesis?

[J] As written, no. They would show whether each ritual feels good, not whether
the thesis holds: that the person "repeatedly" turns what matters into a
realistic use of time (§2). Specific gaps:

- **No outcome measures or kill criteria.** §15 says prototypes "should test
  whether the model changes planning behavior with less cognitive overhead,"
  but no behavior or overhead measure is named. Candidates: share of planned
  time that went to quarterly priorities; how much of the evening plan
  survived the day; weekly minutes spent in rituals; adherence after the
  novelty weeks.
- **No baseline.** Without measuring current behavior first (section 2 above),
  improvement can't be distinguished from novelty.
- **Duration.** "Repeatedly" needs at least two full sprints. The quarterly
  prototype (§15 item 1) happens once per quarter, gives the least learning
  per week, and could come last.
- **Coverage.** No prototype tests the Family Agent handoff (§9, §11), the
  morning delta (§5), family visibility (§10), or degraded operation when
  rituals are skipped.
- [J] **Ordering.** The evening cycle is the most frequent and the most
  load-bearing (it feeds sprint synthesis), so it is the best first test.

### Five questions for the next discovery conversation

1. When you used the current design's vital-first toggle, ranked investments,
   and weekly cleanup (`PRD.md` §3–4), which failures came from the design and
   which from the ritual not happening? The answer decides whether more ritual
   is the fix.
2. What is the total weekly time budget across all rituals, and which one
   drops first on a bad week? The model should be designed around that
   failure, not around perfect adherence.
3. What would you have to observe after four to six weeks to conclude the
   thesis is wrong?
4. Which systems in §9 exist and are in use today, and which are aspirational?
   Several prototypes depend on them.
5. What is the smallest set of distinctions the system must remember (for
   example committed, candidate, obligation) for grooming, fit annotations,
   and the tray to work? Can that be fixed now while the rest of §3 stays
   conversational?

## Entry 3 — Codex, 2026-09-30

This entry records Howard's rulings after discussing Entry 2. The initiative
has been amended to v0.3; this review entry preserves why. These are product
decisions and user reports, not claims of empirical validation.

1. **Diagnosis.** Howard reports that the vital-first lane worked. The failure
   was the varied work outside it, which lacked a trustworthy lifecycle. The
   redesign preserves vital-first planning and tests the handling of the rest
   (initiative §1; constitution, “User and switch reason”). Entry 2's question
   about whether vital itself failed is answered.
2. **Calendar and agency.** External calendars remain read-only. Task Queue's
   planning calendar holds the living allocation and its history. Howard places
   work, including guardrails; AI may annotate fit but does not schedule it
   (initiative §§4–6, 9). A user-confirmed model of objective weekly routines
   and recurring-event meaning is worth testing; subjective energy profiling
   can wait.
3. **Ritual load.** The agent runs the evening meeting, opens with the user's
   account, and adapts its depth. Nightly is the intended cadence. Several
   missed nights create no catch-up debt; the next retro briefly invites any
   carry-forward from the gap. Even a short night should make an effort at
   tomorrow's plan, with morning revision available (initiative §5).
4. **Capture.** A borderline item may be deferred until another grooming
   session without entering the active backlog. Repeated deferral is a signal
   to consider iceboxing or discarding, with no forced age rule (initiative §7).
5. **Handoffs and sharing.** Quarterly and sprint coaching conclusions are
   shown exactly to Howard, and Task Queue receives them only after approval.
   An unselected Family Agent obligation is not retained by Task Queue. When a
   family member completes shared work, a personal planned block is released
   and the change remains in history (initiative §§5, 9–10).
6. **Prototype test.** At each week's end, Howard wants to be able to say what
   he accomplished and know it was worth accomplishing. Necessary household
   work counts when the allocation was intentional, including when its wisdom
   becomes clear in hindsight. The first app slice tests the evening retro,
   next-day plan, calendar context, and a durable revision record. It may reuse
   existing infrastructure without inheriting the old task hierarchy
   (initiative §15; constitution, “Kill conditions”).

Still open: whether the daily ritual proves useful in sustained use; how much
structured state future sprint and capture flows need; the provider-neutral
proposal handoff into structured UI; family visibility of private material; and
the exact design of the weekly routine interpretation. Those remain tests and
design work, not rulings made by this entry.

## Entry 4 — Claude, 2026-11-15

This entry records Howard's rulings from a conversation on 2026-11-15 about why
the project stalled. The initiative is amended to v0.4 and the constitution
carries a dated amendment.

**What was found.**

- [F] The first slice was built on 2026-09-30 and 2026-10-01 and is uncommitted
  (`git status`; `frontend/src/components/PlanningView/`,
  `mcp-server/src/dailyPlanning.ts`).
- [F] The `planningDays` collection held 0 documents on 2026-11-15.
- [F] Tasks created per month: 6 in September, 5 in October, 2 through
  2026-11-15 (count of `tasks` by `createdAt`).
- [F] Entry 2 §5 item 6 asked whether the current app stays in use during
  prototyping. Entry 3 did not rule on it.
- [F] Howard reports he stopped using Task Queue even for capturing everyday
  tasks, because those jobs had been assigned elsewhere.
- [I] The initiative retired capture (§7) and household work (§9) from the
  current app on paper while their replacements were unbuilt, and the first
  slice (§15) covered a job the app had not previously served.

**Rulings.**

1. **Continuity rule.** A job the current product serves is not retired until
   its replacement is in real use (constitution, Amendments).
2. **Interim home.** The current app is the home for everyday capture and
   existing tasks until then (initiative §15).
3. **Slice order.** Capture comes first; the evening ritual stays available and
   gates nothing (initiative §15).
4. **Ad hoc household obligations.** Family Agent holds recurring obligations
   only. Howard left open whether to extend it now or hold ad hoc obligations
   in Task Queue. The amendment applies the continuity rule and keeps them in
   Task Queue for now (initiative §9). [J] This item is Claude's application of
   ruling 1 and awaits Howard's confirmation.

Still open: the smallest capture change worth building; whether and when to
extend Family Agent; and everything Entry 3 left open.
