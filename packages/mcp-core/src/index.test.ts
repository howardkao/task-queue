import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { emptyDailyPlanningRecord, type DailyPlanningRecord } from '@task-queue/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, registerPlanningTools, type PlanningStore, type TaskLike } from './index.js';

const ownerUid = 'owner';
const householdId = 'household';
const date = '2026-12-12';
const conflictMessage = 'This day changed elsewhere. Read it again before saving.';
const calendarEvent = {
  title: 'An event', start: `${date}T20:00:00.000Z`, end: `${date}T21:00:00.000Z`,
  busy: true, calendarName: 'Personal',
};

function fakeStore() {
  const days = new Map<string, { record: DailyPlanningRecord; token: number }>();
  const tasks: TaskLike[] = [];
  const store = {
    getOwnerHouseholdId: vi.fn(async () => householdId),
    getPlanningDay: vi.fn<PlanningStore['getPlanningDay']>(async key =>
      days.get(key) ?? { record: null, token: null },
    ),
    savePlanningDay: vi.fn<PlanningStore['savePlanningDay']>(async (key, record, token) => {
      const currentToken = days.get(key)?.token ?? null;
      if (token !== currentToken) throw new ConflictError();
      days.set(key, { record, token: (currentToken ?? 0) + 1 });
    }),
    listActiveHouseholdTasks: vi.fn(async () => tasks),
    listCalendarEvents: vi.fn<PlanningStore['listCalendarEvents']>(async (_owner, start, end) =>
      calendarEvent.end > start && calendarEvent.start < end ? [calendarEvent] : [],
    ),
    listDayNotes: vi.fn<PlanningStore['listDayNotes']>(async () => []),
  } satisfies PlanningStore;
  return { store, days, tasks };
}

function task(id: string, fields: Partial<TaskLike> = {}): TaskLike {
  return { id, title: id, status: 'active', deadline: null, ...fields };
}

describe('planning tools', () => {
  let client: Client;
  let server: McpServer;
  let fixture: ReturnType<typeof fakeStore>;

  beforeEach(async () => {
    fixture = fakeStore();
    client = new Client({ name: 'planning-test', version: '1.0.0' });
    server = new McpServer({ name: 'planning-test', version: '1.0.0' });
    registerPlanningTools(server, fixture.store, { ownerUid, timeZone: 'America/Los_Angeles' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await client.close();
    await server.close();
  });

  async function callJson(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBeFalsy();
    const [content] = result.content as { type: 'text'; text: string }[];
    return JSON.parse(content.text);
  }

  it('lists all six tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'get_planning_day', 'get_tomorrow_plan', 'save_day_plan', 'save_day_retro',
      'start_evening_review', 'start_reentry_review',
    ]);
  });

  it('defaults the evening review to the configured local day and keeps private notes separate', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T03:00:00.000Z'));
    fixture.tasks.push(
      task('placed', { placement: { date, startHour: 9, duration: 1 }, assigneeUids: [ownerUid] }),
      task('other', {
        placement: { date, startHour: 10, duration: 1 }, responsibleUids: ['other'], assigneeUids: [ownerUid],
      }),
    );
    const at = `${date}T20:00:00.000Z`;
    fixture.store.listDayNotes.mockResolvedValue([{ atIso: at, kind: 'done', text: 'Private', taskId: 'placed' }]);

    expect(await callJson('start_evening_review', {})).toEqual({
      reviewDate: date,
      planDate: '2026-12-13',
      reviewRecord: emptyDailyPlanningRecord(ownerUid, householdId, date),
      planRecord: emptyDailyPlanningRecord(ownerUid, householdId, '2026-12-13'),
      reviewContext: {
        calendarEvents: [calendarEvent],
        placedTasks: [{ id: 'placed', title: 'placed', startHour: 9, duration: 1 }],
        note: expect.any(String),
      },
      planContext: { calendarEvents: [], placedTasks: [], note: expect.any(String) },
      privateDayNotes: {
        label: 'Private day notes, not part of the shareable record',
        entries: [{ at, kind: 'done', text: 'Private', taskId: 'placed' }],
      },
      meetingGuidance: expect.arrayContaining([expect.stringContaining('How did today go?')]),
    });
    expect(fixture.store.listDayNotes).toHaveBeenCalledWith(ownerUid, date);
  });

  const retro = { summary: 'Finished the call. It went well.', carryForward: 'Follow up Tuesday.' };

  it('saves an approved retro and skips an unchanged save', async () => {
    const result = { date, version: 1, retro };
    expect(await callJson('save_day_retro', { date, expectedVersion: 0, ...retro })).toEqual(result);
    expect(fixture.days.get(date)?.record.revisions).toEqual([
      { version: 1, kind: 'retro', source: 'mcp', changedAt: expect.any(String), retro },
    ]);
    expect(await callJson('save_day_retro', { date, expectedVersion: 1, ...retro })).toEqual(result);
    expect(fixture.store.savePlanningDay).toHaveBeenCalledTimes(1);
  });

  it('reports a version mismatch without writing', async () => {
    const result = await client.callTool({ name: 'save_day_retro', arguments: { date, expectedVersion: 1, ...retro } });
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: conflictMessage }] });
    expect(fixture.store.savePlanningDay).not.toHaveBeenCalled();
  });

  it('reports a conflict if the day is created after the read', async () => {
    const getPlanningDay = fixture.store.getPlanningDay.getMockImplementation()!;
    fixture.store.getPlanningDay.mockImplementationOnce(async key => {
      const read = await getPlanningDay(key);
      fixture.days.set(key, { record: emptyDailyPlanningRecord(ownerUid, householdId, key), token: 1 });
      return read;
    });
    const result = await client.callTool({ name: 'save_day_retro', arguments: { date, expectedVersion: 0, ...retro } });
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: conflictMessage }] });
    expect(fixture.days.get(date)?.record.retro).toBeNull();
  });

  it('rejects a save for a record in another household', async () => {
    fixture.days.set(date, { record: emptyDailyPlanningRecord(ownerUid, 'other-household', date), token: 1 });
    const result = await client.callTool({ name: 'save_day_retro', arguments: { date, expectedVersion: 0, ...retro } });
    expect(result).toEqual({
      isError: true, content: [{ type: 'text', text: 'Planning record ownership mismatch' }],
    });
    expect(fixture.store.savePlanningDay).not.toHaveBeenCalled();
  });

  it('groups tomorrow tasks by priority, filters responsibility, and caps vital candidates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T03:00:00.000Z'));
    const routine = { recurrence: { freq: 'daily' } as const, usualTime: { startHour: 10, duration: 1 } };
    const placement = { date, startHour: 0, duration: 24 };
    fixture.tasks.push(
      task('placed', { placement, vital: true, deadline: date, responsibleUids: [ownerUid] }),
      task('due', { ...routine, vital: true, deadline: `${date}T00:00:00.000Z`, assigneeUids: [ownerUid] }),
      task('timed-due', { deadline: '2026-12-13T07:00:00.000Z' }),
      task('routine', { ...routine, vital: true, deadline: '2026-12-11', responsibleUids: [], assigneeUids: ['other'] }),
      task('placed-routine', { ...routine, placement, deadline: '2026-12-11' }),
      task('owner-only', { vital: true, ownerUid: 'other' }),
      task('other', { placement, vital: true, deadline: date, responsibleUids: ['other'], assigneeUids: [ownerUid] }),
      task('other-legacy', { vital: true, deadline: date, assigneeUids: ['other'] }),
      task('completed', { status: 'completed', deadline: date, vital: true }),
      task('inbox', { vital: null }),
      task('non-vital', { vital: false }),
      ...Array.from({ length: 20 }, (_, i) => task(`candidate-${i}`, { vital: true })),
    );

    expect(await callJson('get_tomorrow_plan', {})).toEqual({
      date,
      record: { plan: null, version: 0, retro: null },
      calendarEvents: [calendarEvent],
      placedTasks: ['placed', 'placed-routine'].map(id => ({
        id, title: id, startHour: 0, duration: 24, allDay: true,
      })),
      dueTasks: [
        { id: 'due', title: 'due', deadline: `${date}T00:00:00.000Z` },
        { id: 'timed-due', title: 'timed-due', deadline: '2026-12-13T07:00:00.000Z' },
      ],
      routines: [{ id: 'routine', title: 'routine', ...routine.usualTime }],
      vitalCandidates: [
        { id: 'owner-only', title: 'owner-only' },
        ...Array.from({ length: 14 }, (_, i) => ({ id: `candidate-${i}`, title: `candidate-${i}` })),
      ],
      note: expect.any(String),
    });
    expect(fixture.store.savePlanningDay).not.toHaveBeenCalled();
    expect(fixture.store.listDayNotes).not.toHaveBeenCalled();
  });

  it.each([
    ['2026-03-08', '2026-03-08T08:00:00.000Z', '2026-03-09T07:00:00.000Z'],
    ['2026-11-01', '2026-11-01T07:00:00.000Z', '2026-11-02T08:00:00.000Z'],
  ])('queries both local midnights on %s', async (day, start, end) => {
    await callJson('get_planning_day', { date: day });
    expect(fixture.store.listCalendarEvents).toHaveBeenCalledExactlyOnceWith(ownerUid, start, end);
  });
});
