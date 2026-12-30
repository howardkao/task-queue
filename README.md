# Task Queue

This repository has been sanitized for public use. It does not include live Firebase project bindings, local assistant tooling config, private calendar feed URLs, or local `.env` files.

## Product documents

- [`PRODUCT_CONSTITUTION.md`](PRODUCT_CONSTITUTION.md) records the approved premise and the tests that could disprove it.
- [`initiatives/2026-09-25-task-queue-redesign.md`](initiatives/2026-09-25-task-queue-redesign.md) captures the current product diagnosis and redesign working model. It is a discovery brief, not an implementation specification. Its independent feedback is recorded in an [append-only review log](initiatives/reviews/2026-09-25-task-queue-redesign-review.md).
- [`PRD.md`](PRD.md), [`SPEC.md`](SPEC.md), and [`TASK_POLICY.md`](TASK_POLICY.md) describe the current product and its implementation.

## Daily planning pilot

Both MCP servers expose `add_task` and `move_task`. The remote `add_task` creates a private task for the owner in Inbox by default. Set `vital` to true for Vital or false for Other. To place it, supply `date` and `start` with an optional `durationMinutes` (default 30). Use the returned `placement` as `expectedPlacement` for a later approved move.

The **Planning** tab keeps a dated, editable summary of a day and the next-day plan. Planned activities can be left unplaced or given a start time and duration. Each save adds a revision to that day's record. The tab shows existing calendar events and task placements as context; it does not edit external calendars or migrate the existing tasks.

The local MCP server exposes `start_reentry_review` for returning after a gap and `start_evening_review` for the ordinary nightly ritual, plus `get_planning_day`, `save_day_retro`, and `save_day_plan`. Re-entry starts with the user's account of what is current; old tasks are treated as unverified archive material, with no backlog-grooming or missed-retro requirement. Both save tools require the version returned by a read tool, preventing a stale client from overwriting newer edits. The calendar context comes from the app's cached calendar mirror and may lag a recent event change. Review tools default to the MCP host's local date; pass `reviewDate` when the host is in another time zone.

Planning records contain only approved, household-visible summaries. Every saved revision remains readable to household members, so later edits do not redact earlier text. Keep private coaching material in the conversation and redact it before saving. This pilot does not yet model sprints, recurring-event meaning, Family Agent handoffs, or private portions of a daily record.

## Required configuration

### Frontend

Copy `frontend/.env.example` to a local `.env` file and fill in your Firebase web app config plus the calendar worker URL.

### MCP server

Set the Firebase config values from `mcp-server/.env.example` in the environment before starting the server.

### Cloudflare Worker

Update `worker/wrangler.toml` with your Firebase project ID and allowed frontend origin, then set your calendar feed secret with Wrangler.
