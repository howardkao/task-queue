import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { emptyDailyPlanningRecord, type DailyPlanningRecord } from '@task-queue/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictError, registerAddTaskTool, registerPlanningTools, type PlanningStore, type TaskCreator, type TaskLike } from './index.js';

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
    getTask: vi.fn<PlanningStore['getTask']>(async id => ({ task: tasks.find(task => task.id === id) ?? null, token: 1 })),
    updateTaskPlacement: vi.fn<PlanningStore['updateTaskPlacement']>(async (id, placement, token) => {
      if (token !== 1) throw new ConflictError();
      tasks.find(task => task.id === id)!.placement = placement;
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
  return { id, title: id, status: 'active', deadline: null, householdId, ownerUid, ...fields };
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

  it('lists all seven tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'get_planning_day', 'get_tomorrow_plan', 'move_task', 'save_day_plan', 'save_day_retro',
      'start_evening_review', 'start_reentry_review',
    ]);
  });

  describe('add_task', () => {
    const createTask = vi.fn<TaskCreator['createTask']>();

    beforeEach(() => {
      createTask.mockReset().mockImplementation(async input => {
        fixture.tasks.push(task('new', { title: input.title, placement: input.placement }));
        return { id: 'new' };
      });
      registerAddTaskTool(server, { createTask }, { ownerUid });
    });

    it('trims the title and defaults to an unplaced Inbox task', async () => {
      expect(await callJson('add_task', { title: '  Read  ' })).toEqual({
        taskId: 'new', title: 'Read', triage: 'Inbox', deadline: null, placement: null,
      });
      expect(createTask).toHaveBeenCalledWith({
        ownerUid, title: 'Read', notes: '', vital: null, deadline: null, placement: null,
      });
    });

    it.each(['2026-03-08', '2026-07-01', '2026-12-01'])('stores a deadline as the app does, at UTC midnight (%s)', async deadline => {
      const args = { title: 'Read', notes: 'Chapter 2', vital: true, deadline };
      expect(await callJson('add_task', args)).toEqual({
        taskId: 'new', title: 'Read', triage: 'Vital', deadline, placement: null,
      });
      expect(createTask).toHaveBeenCalledWith({ ...args, ownerUid, deadline: new Date(`${deadline}T00:00:00.000Z`), placement: null });
    });

    it('returns a placement usable by move_task', async () => {
      const result = await callJson('add_task', { title: 'Read', vital: false, date, start: '23:30' });
      expect(result.triage).toBe('Other');
      expect(result.placement).toEqual({ date, start: '23:30', durationMinutes: 30, allDay: false });
      expect(createTask).toHaveBeenCalledWith(expect.objectContaining({
        vital: false, placement: { date, startHour: 23.5, duration: 0.5 },
      }));
      const moved = await callJson('move_task', { taskId: result.taskId, start: '10:00', expectedPlacement: result.placement });
      expect(moved.before).toEqual(result.placement);
    });

    it.each([
      { title: '  ' }, { title: 'x'.repeat(501) }, { notes: 'x'.repeat(10001) }, { vital: 'true' },
      { deadline: '' }, { deadline: '2026-02-29' }, { date }, { start: '09:00' }, { durationMinutes: 30 },
      { date, durationMinutes: 30 }, { date: '2026-02-29', start: '09:00' }, { date, start: '24:00' },
      { date, start: '23:31' }, { date, start: '09:00', durationMinutes: 4 },
      { date, start: '09:00', durationMinutes: 721 }, { date, start: '09:00', durationMinutes: 5.5 },
    ])('rejects invalid arguments without creating a task (%j)', async args => {
      const result = await client.callTool({ name: 'add_task', arguments: { title: 'Read', ...args } });
      expect(result.isError).toBe(true);
      expect(createTask).not.toHaveBeenCalled();
    });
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
        placedTasks: [{ id: 'placed', title: 'placed', startHour: 9, duration: 1, placement: { date, start: '09:00', durationMinutes: 60, allDay: false } }],
        planTaskDrift: [],
        note: expect.any(String),
      },
      planContext: { calendarEvents: [], placedTasks: [], planTaskDrift: [], note: expect.any(String) },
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
      task('routine', { ...routine, vital: true, deadline: '2026-12-11', responsibleUids: [], assigneeUids: ['other'],
        placement: { date: '2026-12-11', startHour: 10, duration: 1 } }),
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
        placement: { date, start: '00:00', durationMinutes: 1440, allDay: true },
      })),
      dueTasks: [
        { id: 'due', title: 'due', deadline: `${date}T00:00:00.000Z`, placement: null },
        { id: 'timed-due', title: 'timed-due', deadline: '2026-12-13T07:00:00.000Z', placement: null },
      ],
      routines: [{ id: 'routine', title: 'routine', ...routine.usualTime, placement: { date: '2026-12-11', start: '10:00', durationMinutes: 60, allDay: false }, projected: true, note: expect.any(String) }],
      vitalCandidates: [
        { id: 'owner-only', title: 'owner-only', placement: null },
        ...Array.from({ length: 14 }, (_, i) => ({ id: `candidate-${i}`, title: `candidate-${i}`, placement: null })),
      ],
      planTaskDrift: [],
      note: expect.any(String),
    });
    expect(fixture.store.savePlanningDay).not.toHaveBeenCalled();
    expect(fixture.store.listDayNotes).not.toHaveBeenCalled();
  });

  const before = { date, start: '09:00', durationMinutes: 60, allDay: false };
  const placed = { date, startHour: 9, duration: 1 };

  it('moves and unplaces a task using the returned snapshot', async () => {
    fixture.tasks.push(task('move', { placement: placed }));
    const result = await callJson('move_task', { taskId: 'move', start: '14:31', expectedPlacement: before });
    expect(result).toEqual({ taskId: 'move', title: 'move', before, after: { ...before, start: '14:31' } });
    expect(fixture.store.updateTaskPlacement).toHaveBeenCalledWith('move', { date, startHour: 871 / 60, duration: 1 }, 1);
    expect((await callJson('move_task', { taskId: 'move', unplace: true, expectedPlacement: result.after })).after).toBeNull();
    expect(fixture.store.updateTaskPlacement).toHaveBeenLastCalledWith('move', null, 1);
  });

  it.each([
    { date, start: '23:59', durationMinutes: 5, expectedPlacement: null },
    { date, start: '24:00', durationMinutes: 30, expectedPlacement: null },
    { date, start: '10:00', durationMinutes: 4, expectedPlacement: null },
    { start: '10:00', durationMinutes: 30, expectedPlacement: null },
    { date, start: '10:00', durationMinutes: 30 },
  ])('rejects invalid or incomplete move arguments (%j)', async args => {
    fixture.tasks.push(task('move'));
    const result = await client.callTool({ name: 'move_task', arguments: { taskId: 'move', ...args } });
    expect(result.isError).toBe(true);
    expect(fixture.store.updateTaskPlacement).not.toHaveBeenCalled();
  });

  it('allows an assigned user to place an unplaced task', async () => {
    fixture.tasks.push(task('move', { ownerUid: 'other', assigneeUids: [ownerUid] }));
    const result = await callJson('move_task', { taskId: 'move', date, start: '23:55', durationMinutes: 5, expectedPlacement: null });
    expect(result.after).toEqual({ date, start: '23:55', durationMinutes: 5, allDay: false });
  });

  it('clears all-day when moving to a timed slot', async () => {
    fixture.tasks.push(task('move', { placement: { date, startHour: 0, duration: 24 } }));
    const result = await callJson('move_task', { taskId: 'move', start: '10:00', durationMinutes: 45,
      expectedPlacement: { date, start: '00:00', durationMinutes: 1440, allDay: true } });
    expect(result.after).toEqual({ date, start: '10:00', durationMinutes: 45, allDay: false });
    expect(fixture.tasks[0].placement).toEqual({ date, startHour: 10, duration: 0.75 });
  });

  it.each([null, before])('reports a stale placement or write conflict (%j)', async expectedPlacement => {
    fixture.tasks.push(task('move', { placement: placed }));
    fixture.store.updateTaskPlacement.mockRejectedValueOnce(new ConflictError());
    const result = await client.callTool({ name: 'move_task', arguments: { taskId: 'move', unplace: true, expectedPlacement } });
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: 'This task moved elsewhere. Read it again before moving it.' }] });
    expect(fixture.store.updateTaskPlacement).toHaveBeenCalledTimes(expectedPlacement ? 1 : 0);
  });

  it.each([
    { householdId: 'other' }, { ownerUid: 'other', assigneeUids: [] },
    { status: 'completed' }, { responsibleUids: ['other'] },
  ])('refuses a forbidden move (%j)', async fields => {
    fixture.tasks.push(task('move', fields));
    const result = await client.callTool({ name: 'move_task', arguments: { taskId: 'move', unplace: true, expectedPlacement: null } });
    expect(result.isError).toBe(true);
    expect(fixture.store.updateTaskPlacement).not.toHaveBeenCalled();
  });

  const activity = (id: string, taskId: string, startMinute: number | null = 600) =>
    ({ id, taskId, title: id, startMinute, durationMinutes: 60 });

  it.each(['duplicate', 'unknown', 'invisible'])('rejects %s task links', async kind => {
    fixture.tasks.push(task('valid'), task('hidden', { responsibleUids: ['other'] }));
    const links = kind === 'duplicate' ? ['valid', 'valid'] : [kind === 'unknown' ? 'missing' : 'hidden'];
    const result = await client.callTool({ name: 'save_day_plan', arguments: {
      date, expectedVersion: 0, note: '', activities: links.map((id, i) => activity(String(i), id)),
    } });
    expect(result.isError).toBe(true);
    expect(fixture.store.savePlanningDay).not.toHaveBeenCalled();
  });

  it('reports linked drift across planning reads without moving tasks on save', async () => {
    fixture.tasks.push(
      task('same', { placement: { date, startHour: 10, duration: 1 } }),
      task('time', { placement: placed }),
      task('other-day', { placement: { ...placed, date: '2026-12-11' } }),
      task('unplaced'),
      task('choose', { placement: placed }),
    );
    const activities = ['same', 'time', 'other-day', 'unplaced', 'choose'].map(id =>
      activity(id, id, id === 'choose' ? null : 600));
    await callJson('save_day_plan', { date, expectedVersion: 0, note: '', activities });
    expect(fixture.store.updateTaskPlacement).not.toHaveBeenCalled();
    expect(fixture.days.get(date)?.record.revisions[0].plan?.activities).toEqual(activities);
    const { planTaskDrift } = await callJson('get_planning_day', { date });
    expect(planTaskDrift.map((entry: { taskId: string }) => entry.taskId)).toEqual(['time', 'other-day', 'unplaced', 'choose']);
    expect(planTaskDrift[0].suggestedMove).toEqual({ taskId: 'time', date, start: '10:00', durationMinutes: 60, expectedPlacement: before });
    expect(planTaskDrift[2].suggestedMove.expectedPlacement).toBeNull();
    expect(planTaskDrift[3].suggestedMove).toBeNull();
    expect((await callJson('get_tomorrow_plan', { date })).planTaskDrift).toEqual(planTaskDrift);
    expect((await callJson('start_evening_review', { reviewDate: '2026-12-11' })).planContext.planTaskDrift).toEqual(planTaskDrift);
  });

  it.each([
    ['2026-03-08', '2026-03-08T08:00:00.000Z', '2026-03-09T07:00:00.000Z'],
    ['2026-11-01', '2026-11-01T07:00:00.000Z', '2026-11-02T08:00:00.000Z'],
  ])('queries both local midnights on %s', async (day, start, end) => {
    await callJson('get_planning_day', { date: day });
    expect(fixture.store.listCalendarEvents).toHaveBeenCalledExactlyOnceWith(ownerUid, start, end);
  });
});
