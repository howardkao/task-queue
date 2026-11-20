# Task Queue Redesign — Product Discovery Brief

**Status:** Working model v0.4, amended on 2026-11-15 (continuity rule; capture moved first)  
**Purpose:** Preserve the current product diagnosis and design direction before schema, interface, or implementation decisions are made.

This is not an implementation specification or an approved replacement for the existing product documents. `../PRD.md`, `../SPEC.md`, and `../TASK_POLICY.md` still describe the current product. Where this brief conflicts with them, it records the direction being explored for a redesign.

Personal examples in this document are intentionally generalized because this repository is sanitized for public use.

## 1. Diagnosis

The current Task Queue makes it too easy to create and rearrange a large backlog, but too hard to make deliberate choices about limited time. Its vital-first lane works; the failure is concentrated in the varied work outside that lane. The redesign should preserve that success.

The failure is not primarily a lack of information. It is behavioral:

- Historical “Soon” and “Later” were mental categories from the earlier task-system diagnosis, not labels in the current interface. The current planner uses vital/other and an icebox; the underlying holding-area problem persists.
- Urgent or easy work crowds out strategically important work.
- “Later” becomes a large holding area that is cognitively expensive to revisit.
- Maintenance and low-stakes chores compete visually with strategic work.
- Annual, quarterly, and biweekly intentions are not represented strongly enough to govern daily choices.
- Planning can become overplanning, decomposition, or compulsive rearrangement rather than action.
- The existing investment → initiative → task hierarchy flattens aspirations, goals, obligations, practices, experiments, and possible activities into objects that behave too similarly.

The redesign should therefore optimize for judgment, reflection, and realistic allocation—not backlog administration.

## 2. Product thesis

Task Queue is the product. It is the front door for extremely lightweight capture and the system of record for how intentions, obligations, and opportunities become allocations of limited time.

It is not the universal repository for every domain. Other systems can own household obligations, learning resources, career artifacts, coaching memory, and calendars. Task Queue connects those systems at the point where their contents become candidates for attention or commitments of time.

The durable planning memory belongs to Task Queue. The conversational intelligence does not have to. Open-ended work should happen in a native AI interface, connected to Task Queue through MCP, so that the user can benefit from voice, files, broad conversational context, and whichever AI provider is most useful at the time.

The core promise is:

> Help a person repeatedly translate what matters into a realistic, revisable use of time—without pretending the system knows their priorities better than they do.

## 3. The planning vocabulary

These are behavioral distinctions first. They should not automatically become database entity types or a rigid hierarchy.

| Concept | How it behaves | Example |
| --- | --- | --- |
| Raw capture | Records a thought with no implied commitment or planning pressure. | A squeaky-door reminder, link, photo, or voice note. |
| Aspiration | Expresses a durable direction or hope. Periodically resurfaces for strategic reflection, but is never “overdue.” | Build a stronger partnership; raise a child intentionally. |
| Quarterly priority | A human-authored focus for a season. Governs tradeoffs and should be considered during sprint planning. | Find a new job. |
| Sprint goal | Describes progress worth making during the next roughly two weeks. | Improve the interview-practice system. |
| Exploratory goal | Commits to learning or clarifying something before the next action is knowable. It need not be decomposed prematurely. | Determine how to approach a shared parenting conversation. |
| Provisional activity | A possible concrete way to advance a goal. It can be replaced when a better route emerges. | Revise an interview project's instructions. |
| Recurring practice | Repeated activity that maintains or develops a capability. | Interview drills during a regular drive. |
| Experiment | A time-bounded test with a question, not a permanent habit masquerading as a decision. | Try meditation after evening cleanup as a better transition. |
| Guardrail | Protects a neglected foundation without competing as another strategic initiative. | Three 30-minute exercise blocks per week. |
| Obligation | Work that must eventually happen because of deadline, risk, or responsibility. Another system may own its resurfacing policy. | A surfaced baby-proofing item from Family Agent. |

Activities are not the plan merely because they were identified during sprint planning. They remain provisional until the user selects and places them.

## 4. Human agency and the AI's role

Priorities remain human-authored. The AI is a critic, synthesizer, and source of options—not an autonomous planner.

For each area under consideration, the AI should offer building blocks rather than one drafted plan to approve. It is acceptable, and often desirable, for the combined suggestions to exceed the capacity of the sprint. The user makes the cross-area tradeoffs and assembles the plan.

A useful building block may include:

- why it might matter now;
- the intended contribution to a goal;
- a rough time or attention shape;
- dependencies or uncertainty; and
- whether it is a one-off activity, recurring practice, experiment, or guardrail.

After the user composes a plan, the AI may automatically flag conflicts, overcapacity, poor calendar fit, neglected quarterly priorities, or weak assumptions. It should not silently decompose, schedule, reorder, substitute, or remove anything. If the user wants help decomposing an item, they will ask. A systematic, area-by-area presentation with a visible draft is the starting hypothesis for handling an intentionally generous set of building blocks; the exact interaction still needs testing.

Calendar placement belongs entirely to the user.

## 5. Planning horizons and rituals

### Aspirations and quarterly planning

Aspirations should periodically reappear in strategic conversations. They are prompts for reconsideration, not obligations that accumulate lateness.

Quarterly priorities are confirmed by the user. A priority should be considered during each sprint transition, but it need not advance in every sprint. If the quarter is well underway and a priority has not advanced, that is a qualitative yellow flag rather than a missed quota.

The quarterly conversation crosses a boundary between coaching and planning:

- A coaching system owns meaning-making: mission, vision, values, identity, tension, avoidance, broad life and career reflection, and private unvarnished thinking.
- Task Queue owns the confirmed planning consequences: quarterly priorities, deliberate deprioritization, constraints, qualitative expectations, and later revisions.

This may feel like one continuous conversation in a native AI client. The system boundary is established by an explicit handoff and where the durable record is written, not by forcing the user into separate chat windows. Mission, vision, and values are consulted during quarterly planning; they are not reinvented every quarter.

At a quarterly or sprint coaching handoff, the AI shows the exact conclusions it proposes writing to Task Queue. The user may edit or redact them. Nothing is written until the user approves.

### Sprint transition

A sprint transition should follow this sequence:

1. A coach-led retrospective explores what the sprint meant.
2. Confirmed conclusions are handed to Task Queue.
3. Task Queue synthesizes the sprint from user-confirmed nightly retrospectives, then asks for the user's own retrospective take.
4. Task Queue proposes possible next-step building blocks within each area.
5. The user selects across areas and assembles the sprint.
6. The user tentatively places guardrails and fixed recurring practices across the sprint.
7. Most non-recurring activities remain unscheduled until daily planning.

The sprint synthesis should not merely recite database events. It should form a grounded view of what advanced, stalled, changed, or repeatedly lost out—and invite correction. The resulting plan is directional rather than exhaustive: new activities may emerge during the sprint and supersede activities identified at its start.

Because sprint planning is substantial work, it should receive protected time and may deliberately span an evening and the following morning. Sleeping on the first pass is a feature, not a failure to finish the ritual.

### Evening daily cycle

Thoughtful planning usually happens the evening before. The agent runs the meeting while the user controls its depth. The format has a stable purpose and opening, with room to dwell or end early:

1. Ask, “How did today go?”
2. Let the user narrate first, preferably by voice when convenient.
3. Ask appropriate follow-ups based primarily on that story.
4. Use task and calendar records only to clarify gaps or contradictions.
5. Summarize what happened, what was learned, and what should carry forward.
6. Save only a concise, user-approved planning summary in Task Queue; private reflection need not be sorted or recorded every night.
7. Make an effort at the next day's plan in the context of the actual calendar, even on a short night.

Task Queue has limited visibility. It should not open the retro with a clever inferred account of the user's day and make the user spend time correcting it. The daily record is a cross-check, not the narrator.

A sprint retrospective can be more synthesis-led because it draws on two weeks of retrospectives the user has already confirmed.

Nightly is the intended cadence, but missing several nights creates no catch-up debt. On return, briefly invite anything worth carrying forward from the gap, then focus on the current day. Daily planning still works from existing commitments and calendar context; sprint synthesis acknowledges missing narrative evidence rather than inventing it. The morning revisit can finish or adjust an incomplete evening plan.

### Morning revisit

The morning is a lightweight check, not another planning ritual. If nothing material changed overnight, no interaction is necessary. If new Family Agent obligations or meaningful context arrived, show the delta without reopening or challenging the settled plan.

### During the day

Task Queue's planning calendar is a living plan; external calendars remain read-only context. Changes to placement should form an automatic record of how the plan evolved, but the product should not require timers, start/stop tracking, explanations, or extra administrative work during the day. The evening retrospective is the place to capture why the day changed.

## 6. Calendar and capacity

Capacity is temporal, not just numerical. Two activities that fit in the day's total free hours may not fit the available kinds of attention, the household schedule, or the physical constraints of particular time windows.

Daily planning should therefore consider:

- fixed calendar commitments and caregiving transitions;
- the user's best windows for cognitively demanding work;
- interruptions that predictably break a work block;
- activities that work only in a particular context, such as hands-free practice during a drive; and
- activities that are physically incompatible with a time or place.

The planner should show a broad palette of sprint activities, including poor-fit choices, rather than filtering them away. Each can carry a transparent annotation such as:

- good fit;
- possible if split or moved;
- poor fit;
- blocked; or
- conditional.

The user chooses and places the work. Fit annotations preserve agency while making the consequences of a choice visible.

Calendar busy/free data needs a small, user-confirmed interpretation layer. A recurring event can be fixed but compatible with voice practice, or appear busy while actually being optional. The initial planning profile should remember objective weekday routines and recurring-event interpretations, then highlight deviations such as a unique event or changed drive. Subjective energy patterns can be added later if useful.

## 7. Capture and weekly grooming

Task Queue has one universal capture front door. Capture should accept only the thought itself—a short note, link, photo, or voice input. It should not demand a category, priority, due date, or reconsideration window.

Raw capture is inert. Capturing something does not create a commitment or add pressure to daily planning.

Once a week, preferably near the end of a day, the user grooms every uncategorized capture in a structured Task Queue interface. This is not primarily a chat workflow.

For each item:

- AI proposes an interpretation and destination;
- the interface provides a separate feedback field for that item;
- the user can approve the route, correct or add context, leave it raw for the next grooming, or delete it; and
- no item is routed automatically, even when confidence is high.

The user should be able to review items independently and submit decisions in a batch. “One at a time” describes the unit of thought, not a requirement for repeated chat turns or individual network submissions.

Hard or ambiguous items may branch into a native AI conversation. Deferring a borderline item means punting its routing decision until another grooming session, outside the active backlog. Repeated deferral is visible evidence that it may deserve iceboxing or deletion; the system does not force either outcome or automatically promote it.

### Interface boundary

Use a native AI interface for open-ended reflection, coaching, retrospectives, and difficult ambiguity. Use the Task Queue interface for rapid capture, structured grooming, selection of building blocks, calendar placement, and history. MCP connects the two.

## 8. The low-stakes candidate problem

A full backlog of dozens of optional maintenance items is too taxing to sort during daily planning. An opaque AI ranking is also unacceptable because Task Queue will often lack the context needed to decide what deserves promotion.

The current hypothesis is a small, transparent, rotating **opportunity tray**:

- show perhaps two or three low-stakes candidates;
- select them using only legible signals such as current context, rough duration, and rotation;
- explain why each appeared;
- allow the user to choose none or request more; and
- exclude obligations and committed sprint work, which have stronger planning semantics.

This is explicitly a testable hypothesis, not a settled architecture. Its usefulness is hard to determine without trying it.

## 9. Ecosystem boundaries

| System | Owns | Relationship to Task Queue |
| --- | --- | --- |
| Task Queue | Universal capture; planning-facing intentions and commitments; selected allocation of time; confirmed outcomes; links and planning history. | The system of record for planning. |
| Family Agent | Recurring household obligations, deadlines, risk, and resurfacing policy. | Surfaces obligations for Task Queue to consider and schedule. |
| External calendars | Dated events and availability signals; integration remains read-only. | Supply context, subject to user-confirmed interpretation. |
| Task Queue planning calendar | The user's selected time allocations and their revisions. | Holds the living plan and its history. |
| Personal OS | Career artifacts and work output, including reusable interview stories. | Supplies source material; Task Queue decides when related work receives time. |
| Interview-practice agent/project | Curriculum, session memory, drills, and feedback. | Task Queue schedules and coordinates the practice. |
| Learning system (conceptual) | Resources, opportunities, notes, and learning history. | Only selected learning commitments enter Task Queue. |
| Coaching system (conceptual) | Broad and potentially private career and life reflection. | Hands user-approved priorities and planning consequences to Task Queue. |

The exact canonical storage location for aspirations can remain unresolved if the user experiences one coherent planning flow and ownership is explicit at handoff points.

Task Queue does not retain a Family Agent obligation merely because it was surfaced. If it is not selected, Family Agent retains the obligation and decides when to resurface it. If selected, Task Queue records the user's time allocation and completion flows back to Family Agent's canonical record.

**Interim (2026-11-15).** Family Agent currently holds recurring household obligations only. Ad hoc household obligations stay in Task Queue until Family Agent is extended to hold them and that extension is in real use. Rows in the table above marked conceptual own nothing yet; their jobs stay wherever they are served today.

Old “house improvement” or recurring-maintenance buckets should not survive merely as backlog categories. Household obligations belong in Family Agent; optional desirable improvements can remain candidates; substantial chosen work can become an active priority or initiative.

## 10. Individual planning and family visibility

Quarterly, sprint, and daily planning are individual cadences. The product should not impose one person's planning method on every family member.

“Personal” means individually governed, not necessarily hidden:

- the user's plans are visible to family by default;
- planning rationale is shareable by default, with private or redacted exceptions;
- family members may see, contribute to, claim, or complete shared work; and
- they may not edit another person's personal sprint or daily plan.

Shared work should have one canonical record even when different family members plan it differently. This makes the existing symmetric “Me” and “Family” planners suspect: the redesign likely needs asymmetric surfaces for individual planning and shared participation.

When another family member completes a shared item that the user had scheduled, Task Queue releases the personal block automatically and preserves the reason in plan history. This proposed governance deliberately differs from parts of today's `TASK_POLICY.md`.

## 11. Concrete working examples

These examples ground the model; they are not a committed sprint plan.

### Job search as a quarterly priority

Possible sprint building blocks include:

- run the weekly job-board review;
- process any leads it produces;
- connect existing interview-story files to the interview-practice agent;
- revise that agent's instructions to add story-recall practice; and
- test the revision during several regular drives.

The board review is recurring and bounded. Lead processing is conditional and potentially unbounded. Revising the practice system is a one-off activity. Testing it is a short experiment or practice sequence. Treating all four as ordinary tasks would erase useful differences.

### Parenting as an exploratory area

“Determine how to approach a shared parenting conversation” is a legitimate goal even when the user does not yet want to strategize or decompose it. The system should preserve the concern without manufacturing action items.

### Health as a guardrail

Three 30-minute exercise blocks per week, on weekdays only, can be scheduled up front across a sprint. This protects a neglected foundation without pretending health is a third strategic initiative.

An evening meditation test is different: it is an experiment intended to explore a better transition after responsibilities end, not a compulsory new habit.

### Household safety as an obligation

Finite safety work may be non-urgent today while its risk or urgency rises over time. Family Agent should own that resurfacing logic. Task Queue should consider and schedule an item once it is surfaced, without forcing the user to stare at it every day beforehand.

## 12. Testable hypotheses

The following require prototyping and lived use:

1. A small, transparent opportunity tray can reduce backlog burden without pretending to know the user's priorities.
2. Structured grooming with per-item feedback and batch submission is lighter than either a long form or a turn-by-turn chat.
3. Calendar-fit annotations can expose constraints without taking scheduling authority away from the user.
4. One continuous native-AI conversation with explicit coach → Task Queue handoffs is smoother than separate rituals.
5. An agent-led nightly retro, grounded first in the user's account and flexible in depth, produces useful planning memory without demanding adherence to a rigid process.

## 13. Open questions

- Where should shared family aspirations live canonically?
- What belongs in private coaching memory versus shareable Task Queue rationale?
- How should provider-neutral AI proposals enter structured Task Queue interfaces through MCP?
- What exact questions, beyond the opening prompt, belong in every nightly retrospective?
- How often should unchosen low-stakes candidates reappear?
- What governance is needed for shared family work without imposing a shared planning method?
- How should existing Task Queue data be migrated, reinterpreted, or archived?
- Which of the behavioral distinctions need durable schema support, and which should remain conversational interpretation?

## 14. Non-goals

The redesign is not intended to become:

- a universal repository for every artifact and domain;
- a large, constantly sorted backlog;
- an autonomous AI planner;
- a machine that converts every aspiration into tasks;
- a rigid or exhaustive work-breakdown hierarchy;
- a quantitative progress tracker for inherently qualitative goals;
- a mandatory morning ritual;
- a daytime activity tracker requiring administrative updates;
- a symmetric planning system imposed on every family member; or
- an embedded chat experience tied to one AI provider.

## 15. Next discovery step

Test the core rituals and handoffs with real use, without leaving any currently served job unserved (constitution, 2026-11-15 amendment).

**Standing rule.** The current app remains in daily use throughout. Everyday tasks are captured there with the existing quick-add and `add_task`, and existing tasks keep their standing, until a replacement for that job is in real use.

**Built.** The evening retrospective, next-day plan, calendar context, and durable plan revisions (the Planning tab and its MCP tools). Available for use; not a precondition for anything else.

**Next slices, in order:**

1. the capture front door, starting from the smallest change to the existing quick-add that makes a capture inert until groomed;
2. structured weekly capture grooming;
3. sprint retrospective → building blocks → user-composed sprint;
4. the transparent opportunity tray; and
5. quarterly coaching → confirmed priorities.

Extending Family Agent to ad hoc obligations is a separate decision, to be taken when holding them in Task Queue proves costly.

The weekly success test is qualitative: can the user say what was accomplished and know it was worth accomplishing? An unplanned choice may count as intentional either when consciously made or when recognized in hindsight as the right tradeoff. Necessary household work can pass this test. Track whether the ritual itself feels like work the user must muster willpower to serve. Data modeling should follow the behaviors that prove useful rather than determine them in advance.
