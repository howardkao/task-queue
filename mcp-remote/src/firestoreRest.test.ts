import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyDailyPlanningChange, emptyDailyPlanningRecord } from '@task-queue/shared';
import { ConflictError } from '../../packages/mcp-core/src/index';
import { createFirestorePlanningStore, decodeValue, encodeValue, FirestoreReference } from './firestoreRest';

const day = '2026-12-11';
const updateTime = '2026-12-11T01:02:03.123456Z';
const documents = 'projects/project/databases/(default)/documents';
const name = `${documents}/planningDays/owner_${day}`;
const record = applyDailyPlanningChange(
  emptyDailyPlanningRecord('owner', 'household', day),
  { kind: 'plan', value: { note: 'A plan', activities: [
    { id: 'walk', title: 'Walk', startMinute: 600, durationMinutes: 30 },
    { id: 'read', title: 'Read', startMinute: null, durationMinutes: null },
  ] } },
  'app',
  '2026-12-10T04:00:00.000Z',
);
let privateKey: string;
let publicKey: CryptoKey;
let fixtureId = 0;

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({
    name: 'RSASSA-PKCS1-v1_5',
    hash: 'SHA-256',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
  }, true, ['sign', 'verify']) as CryptoKeyPair;
  publicKey = pair.publicKey;
  const key = await crypto.subtle.exportKey('pkcs8', pair.privateKey) as ArrayBuffer;
  privateKey = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...new Uint8Array(key)))}\n-----END PRIVATE KEY-----`;
});

function fixture() {
  const google = vi.fn(async (_init?: RequestInit) => Response.json({ access_token: 'access', expires_in: 3600 }));
  const firestore = vi.fn<(url: string, init?: RequestInit) => Response>();
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    if (String(input) === 'https://oauth2.googleapis.com/token') return google(init);
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access');
    return firestore(String(input), init);
  });
  const store = createFirestorePlanningStore({
    projectId: 'project',
    ownerUid: 'owner',
    serviceAccount: JSON.stringify({
      client_email: 'account@example.invalid', private_key: privateKey, private_key_id: `key-${++fixtureId}`,
    }),
    fetcher,
  });
  return { store, google, firestore };
}

describe('Firestore REST planning store', () => {
  it('round-trips the planning record with integer minute and version fields', () => {
    const encoded = encodeValue(record);
    expect(encoded).toMatchObject({
      mapValue: { fields: {
        version: { integerValue: '1' },
        updatedAt: { stringValue: record.updatedAt },
        plan: { mapValue: { fields: { activities: { arrayValue: { values: [
          { mapValue: { fields: { startMinute: { integerValue: '600' }, durationMinutes: { integerValue: '30' } } } },
          { mapValue: { fields: { startMinute: { nullValue: null } } } },
        ] } } } } },
      } },
    });
    expect(decodeValue(encoded)).toStrictEqual(record);
    expect(encodeValue(1.5)).toEqual({ doubleValue: 1.5 });
    expect(decodeValue({ doubleValue: 1.5 })).toBe(1.5);
    expect(decodeValue({ booleanValue: false })).toBe(false);
    expect(decodeValue({ arrayValue: {} })).toEqual([]);
    expect(decodeValue({ mapValue: {} })).toEqual({});
    expect(decodeValue({ timestampValue: '2026-12-11T01:02:03.123456Z' })).toBe('2026-12-11T01:02:03.123Z');
    expect(decodeValue({ referenceValue: name })).toBe(name);
    expect(encodeValue(new Date(updateTime))).toEqual({ timestampValue: '2026-12-11T01:02:03.123Z' });
    expect(encodeValue(new FirestoreReference(name))).toEqual({ referenceValue: name });
  });

  it('reads the exact update time, and distinguishes a missing document from read errors', async () => {
    const { store, firestore } = fixture();
    const encoded = encodeValue(record);
    if (!('mapValue' in encoded)) throw new Error('Expected a Firestore map');
    firestore
      .mockReturnValueOnce(Response.json({ name, updateTime, fields: encoded.mapValue.fields }))
      .mockReturnValueOnce(new Response(null, { status: 404 }))
      .mockReturnValueOnce(new Response(null, { status: 403 }));
    await expect(store.getPlanningDay(day)).resolves.toStrictEqual({ record, token: updateTime });
    expect(firestore.mock.calls[0][0]).toBe(`https://firestore.googleapis.com/v1/${name}`);
    await expect(store.getPlanningDay(day)).resolves.toEqual({ record: null, token: null });
    await expect(store.getPlanningDay(day)).rejects.toThrow('Firestore read failed (403)');
  });

  it.each([
    [null, { exists: false }],
    [updateTime, { updateTime }],
  ])('commits the whole document with precondition %s', async (token, currentDocument) => {
    const { store, firestore } = fixture();
    firestore.mockReturnValue(Response.json({}));
    await store.savePlanningDay(day, record, token);
    expect(firestore).toHaveBeenCalledTimes(1);
    const [url, init] = firestore.mock.calls[0];
    expect(url).toBe(`https://firestore.googleapis.com/v1/${documents}:commit`);
    expect(init?.method).toBe('POST');
    const encoded = encodeValue(record);
    if (!('mapValue' in encoded)) throw new Error('Expected a Firestore map');
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      writes: [{ update: { name, fields: encoded.mapValue.fields }, currentDocument }],
    });
  });

  it.each([
    [400, 'FAILED_PRECONDITION'],
    [409, 'FAILED_PRECONDITION'],
    [400, 'ALREADY_EXISTS'],
    [409, 'ALREADY_EXISTS'],
  ])('maps %i %s to ConflictError', async (status, errorStatus) => {
    const { store, firestore } = fixture();
    firestore.mockReturnValue(Response.json({ error: { status: errorStatus } }, { status }));
    await expect(store.savePlanningDay(day, record, updateTime)).rejects.toBeInstanceOf(ConflictError);
  });

  it.each([null, true, false])('creates a private task in one guarded commit (vital: %s)', async vital => {
    const { store, firestore } = fixture();
    const placed = vital === true;
    const deadline = placed ? new Date('2026-07-01T00:00:00.000Z') : null;
    const placement = placed ? { date: day, startHour: 9, duration: 1 } : null;
    const notes = placed ? 'Chapter 2' : '';
    const existing = [
      { classification: 'rock', sortOrder: -9000 },
      { classification: 'unclassified', sortOrder: 200, sortOrderByAssignee: { owner: 800 }, sortOrderFamily: 300 },
      { sortOrder: 500, sortOrderFamily: 900 },
    ];
    firestore
      .mockReturnValueOnce(Response.json({ fields: { householdId: { stringValue: 'household' } } }))
      .mockReturnValueOnce(Response.json(placed ? existing.map(task => ({
        document: { fields: Object.fromEntries(Object.entries(task).map(([key, value]) => [key, encodeValue(value)])) },
      })) : []))
      .mockReturnValueOnce(Response.json({}));
    const { id } = await store.createTask({ ownerUid: 'owner', title: 'Read', notes, vital, deadline, placement });
    expect(id).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(firestore).toHaveBeenCalledTimes(3);
    const [url, init] = firestore.mock.calls[2];
    expect(url).toBe(`https://firestore.googleapis.com/v1/${documents}:commit`);
    expect(init?.method).toBe('POST');
    const order = { integerValue: placed ? '-500' : '1000' };
    const owner = { stringValue: 'owner' };
    const people = { arrayValue: { values: [owner] } };
    const empty = { nullValue: null };
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      writes: [{
        update: { name: `${documents}/tasks/${id}`, fields: {
          title: { stringValue: 'Read' }, notes: { stringValue: notes },
          classification: { stringValue: 'unclassified' }, status: { stringValue: 'active' },
          priority: { stringValue: placed ? 'high' : 'low' }, projectId: empty,
          vital: vital === null ? empty : { booleanValue: vital },
          size: empty, investmentId: empty, initiativeId: empty,
          deadline: placed ? { timestampValue: '2026-07-01T00:00:00.000Z' } : empty,
          recurrence: empty, lastOccurrenceCompletedAt: empty, usualTime: empty,
          ...(placed ? { placement: { mapValue: { fields: {
            date: { stringValue: day }, startHour: { doubleValue: 9 }, duration: { doubleValue: 1 },
          } } } } : {}),
          creatorUid: owner, ownerUid: owner, householdId: { stringValue: 'household' },
          responsibleUids: people, assigneeUids: people,
          privatePlacementByUser: { mapValue: { fields: {} } },
          excludeFromFamily: { booleanValue: false }, familyPinned: { booleanValue: false },
          sortOrder: order, sortOrderFamily: { integerValue: placed ? '-700' : '1000' },
          sortOrderByAssignee: { mapValue: { fields: { owner: order } } },
        } },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      }],
    });
  });

  it.each([null, { date: day, startHour: 9, duration: 0.5 }])('commits only task placement and server timestamp (%j)', async placement => {
    const { store, firestore } = fixture();
    firestore.mockReturnValue(Response.json({}));
    await store.updateTaskPlacement('task', placement, updateTime);
    expect(firestore.mock.calls[0][0]).toBe(`https://firestore.googleapis.com/v1/${documents}:commit`);
    expect(JSON.parse(String(firestore.mock.calls[0][1]?.body))).toEqual({
      writes: [{
        update: { name: `${documents}/tasks/task`, fields: {
          placement: placement === null ? { nullValue: null } : { mapValue: { fields: {
            date: { stringValue: day }, startHour: { doubleValue: 9 }, duration: { doubleValue: 0.5 },
          } } },
        } },
        updateMask: { fieldPaths: ['placement'] },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime },
      }],
    });
    firestore.mockReturnValue(Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 }));
    await expect(store.updateTaskPlacement('task', placement, updateTime)).rejects.toBeInstanceOf(ConflictError);
  });

  it('preserves other commit errors', async () => {
    const { store, firestore } = fixture();
    firestore.mockReturnValue(Response.json({ error: { status: 'INVALID_ARGUMENT' } }, { status: 400 }));
    await expect(store.savePlanningDay(day, record, updateTime)).rejects.toThrow('Firestore commit failed (400)');
  });

  it('queries the owner household, overlapping calendar events, and private notes', async () => {
    const { store, firestore } = fixture();
    const timestamp = '2026-12-11T12:00:00.100Z';
    firestore
      .mockReturnValueOnce(Response.json({ fields: { householdId: { stringValue: 'household' } } }))
      .mockReturnValueOnce(Response.json([
        { document: { name: `${documents}/tasks/read`, fields: {
          title: { stringValue: 'Read' }, status: { stringValue: 'active' }, deadline: { timestampValue: timestamp },
        } } },
        { readTime: updateTime },
      ]))
      .mockReturnValueOnce(Response.json([
        { document: { fields: {
          start: { stringValue: '2026-12-10T20:00:00.000Z' }, end: { stringValue: '2026-12-11T00:00:00.000Z' },
        } } },
        { document: { fields: {
          title: { stringValue: 'Overnight' }, start: { stringValue: '2026-12-10T21:00:00.000Z' },
          end: { stringValue: '2026-12-11T01:00:00.000Z' },
        } } },
      ]))
      .mockReturnValueOnce(Response.json([
        { document: { fields: {
          at: { timestampValue: '2026-12-11T12:00:00.100001Z' }, kind: { stringValue: 'note' },
          text: { stringValue: 'Second' }, taskId: { stringValue: 'read' },
        } } },
        { document: { fields: {
          at: { timestampValue: timestamp }, kind: { stringValue: 'note' }, text: { stringValue: 'First' },
        } } },
      ]));

    await expect(store.listActiveHouseholdTasks()).resolves.toMatchObject([
      { id: 'read', title: 'Read', status: 'active', deadline: timestamp },
    ]);
    const rangeEnd = '2026-12-12T00:00:00.000Z';
    await expect(store.listCalendarEvents('owner', '2026-12-11T00:00:00.000Z', rangeEnd)).resolves.toMatchObject([
      { title: 'Overnight' },
    ]);
    await expect(store.listDayNotes('owner', day)).resolves.toStrictEqual([
      { atIso: timestamp, kind: 'note', text: 'First' },
      { atIso: timestamp, kind: 'note', text: 'Second', taskId: 'read' },
    ]);

    const calls = firestore.mock.calls;
    const queryAt = (index: number) => JSON.parse(String(calls[index][1]?.body)).structuredQuery;
    const condition = (fieldPath: string, op: string, stringValue: string) => ({
      fieldFilter: { field: { fieldPath }, op, value: { stringValue } },
    });
    expect(calls[0][0]).toBe(`https://firestore.googleapis.com/v1/${documents}/users/owner`);
    expect(queryAt(1)).toEqual({
      from: [{ collectionId: 'tasks' }],
      where: { compositeFilter: { op: 'AND', filters: [
        condition('householdId', 'EQUAL', 'household'), condition('status', 'EQUAL', 'active'),
      ] } },
    });
    expect(queryAt(2)).toEqual({
      from: [{ collectionId: 'calendarMirrorEvents' }],
      where: { compositeFilter: { op: 'AND', filters: [
        condition('ownerUid', 'EQUAL', 'owner'), condition('start', 'LESS_THAN', rangeEnd),
      ] } },
      orderBy: [{ field: { fieldPath: 'start' }, direction: 'ASCENDING' }],
    });
    expect(calls[3][0]).toBe(`https://firestore.googleapis.com/v1/${documents}/dayNotes/owner:runQuery`);
    expect(queryAt(3)).toEqual({ from: [{ collectionId: 'entries' }], where: condition('date', 'EQUAL', day) });
  });

  it('signs the datastore JWT and reuses the token until 60 seconds before expiry', async () => {
    const { store, firestore, google } = fixture();
    firestore.mockImplementation(() => Response.json({ fields: { householdId: { stringValue: 'household' } } }));
    vi.useFakeTimers();
    try {
      const initial = Date.now();
      await Promise.all([store.getOwnerHouseholdId(), store.getOwnerHouseholdId()]);
      vi.setSystemTime(initial + 3_539_000);
      await store.getOwnerHouseholdId();
      expect(google).toHaveBeenCalledTimes(1);
      vi.setSystemTime(initial + 3_541_000);
      await store.getOwnerHouseholdId();
      expect(google).toHaveBeenCalledTimes(2);

      const grant = google.mock.calls[0][0]?.body as URLSearchParams;
      expect(grant.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
      const [header, payload, signature] = grant.get('assertion')!.split('.');
      expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toMatchObject({ alg: 'RS256' });
      expect(JSON.parse(Buffer.from(payload, 'base64url').toString())).toMatchObject({
        iss: 'account@example.invalid',
        aud: 'https://oauth2.googleapis.com/token',
        scope: 'https://www.googleapis.com/auth/datastore',
        iat: Math.floor(initial / 1000),
        exp: Math.floor(initial / 1000) + 3600,
      });
      expect(await crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5', publicKey, new Uint8Array(Buffer.from(signature, 'base64url')),
        new TextEncoder().encode(`${header}.${payload}`),
      )).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
