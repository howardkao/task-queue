# Initiatives

This directory is the working space for proposed Task Queue revisions that are
larger than a small product or implementation change.

Initiative material is not authoritative by itself. `../PRODUCT_CONSTITUTION.md`
records the approved premise; `../PRD.md`, `../SPEC.md`, `../TASK_POLICY.md`,
and the running implementation continue to describe the current product until
Howard explicitly approves a change and the relevant source-of-truth documents
are updated.

## Files and names

- `initiatives/YYYY-MM-DD-short-name.md` holds one initiative's diagnosis,
  product direction, hypotheses, open questions, and eventual approved brief.
- `initiatives/reviews/YYYY-MM-DD-short-name-review.md` holds the corresponding
  debate, independent reviews, and responses.
- Initiative files should be created before implementation begins. They should
  distinguish settled direction, testable hypotheses, and unresolved questions.
- Supporting artifacts may use a directory named after the initiative when the
  work grows beyond a brief and its review log.

## Active initiative

- [`2026-09-25-task-queue-redesign.md`](2026-09-25-task-queue-redesign.md) explores
  a redesign of Task Queue around human-authored priorities, planning rituals,
  realistic calendar allocation, lightweight capture, and provider-neutral AI
  collaboration.
- [`reviews/2026-09-25-task-queue-redesign-review.md`](reviews/2026-09-25-task-queue-redesign-review.md)
  is its append-only review log.

## Review convention

A review file is an append-only log. Each participant adds one numbered entry
at the end and never edits an earlier entry. A correction is a new entry that
identifies what it supersedes.

Each entry is headed with its number, author, and date:

```markdown
## Entry 1 — Claude, 2026-09-25
```

The goal is to reach an agreed diagnosis and expose disagreements while they
are still cheap. A review may end without agreement; the unresolved issue
should be recorded explicitly rather than smoothed over.

Every factual claim should be checkable by the next reader through a cited file
and section, a line reference, or a reproducible command. Claims that cannot be
checked should be labeled as inference or judgment.

Reviewers may criticize an initiative or recommend that a proposed decision be
returned to hypothesis status. They should not silently rewrite the initiative.
Accepted conclusions are incorporated into the initiative in a separate edit
authorized by Howard, with the review log preserved as the decision record.
