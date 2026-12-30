import { ConflictError, type PlanningStore, type TaskCreator, type TaskLike } from '../../packages/mcp-core/src/index';
import {
  decodeTaskTriage,
  normalizeUsualTime,
  planningDayId,
  type DailyPlanningRecord,
  type RoutinePlacement,
} from '@task-queue/shared';

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number | 'NaN' | 'Infinity' | '-Infinity' }
  | { booleanValue: boolean }
  | { nullValue: null }
  | { timestampValue: string }
  | { mapValue: { fields?: Fields } }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { referenceValue: string };

type Fields = Record<string, FirestoreValue>;

export class FirestoreReference {
  constructor(readonly name: string) {}
}

interface FirestoreDocument {
  name: string;
  fields?: Fields;
  updateTime: string;
}

export function decodeValue(value: FirestoreValue): unknown {
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return value.booleanValue;
  if ('nullValue' in value) return null;
  if ('timestampValue' in value) return new Date(value.timestampValue).toISOString();
  if ('mapValue' in value) return decodeFields(value.mapValue.fields);
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ('referenceValue' in value) return value.referenceValue;
  throw new Error('Unsupported Firestore value');
}

function decodeFields(fields: Fields = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}

export function encodeValue(value: unknown): FirestoreValue {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return { integerValue: BigInt(value).toString() };
    if (Number.isFinite(value)) return { doubleValue: value };
    return { doubleValue: String(value) as 'NaN' | 'Infinity' | '-Infinity' };
  }
  if (typeof value === 'boolean') return { booleanValue: value };
  // Planning dates and timestamps are stored as strings. A Date or reference
  // object explicitly opts into a Firestore-specific field type.
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (value instanceof FirestoreReference) return { referenceValue: value.name };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return { mapValue: { fields: encodeFields(value) } };
  }
  throw new Error('Unsupported value for Firestore write');
}

function encodeFields(data: object): Fields {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encodeValue(value)]));
}

function encodePlacement(placement: RoutinePlacement): FirestoreValue {
  return { mapValue: { fields: {
    date: { stringValue: placement.date },
    startHour: { doubleValue: placement.startHour },
    duration: { doubleValue: placement.duration },
  } } };
}

function taskId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  while (id.length < 20) {
    for (const byte of crypto.getRandomValues(new Uint8Array(20))) {
      // Only use complete sets of the alphabet to avoid modulo bias.
      if (byte < 248) id += alphabet[byte % alphabet.length];
      if (id.length === 20) break;
    }
  }
  return id;
}

function topTaskOrders(docs: FirestoreDocument[], uid: string) {
  let personal = Infinity;
  let family = Infinity;
  for (const doc of docs) {
    const task = decodeFields(doc.fields);
    if (task.classification && task.classification !== 'unclassified') continue;
    const base = typeof task.sortOrder === 'number' ? task.sortOrder : 0;
    const assigned = (task.sortOrderByAssignee as Record<string, number> | undefined)?.[uid];
    personal = Math.min(personal, typeof assigned === 'number' ? assigned : base);
    family = Math.min(family, typeof task.sortOrderFamily === 'number' ? task.sortOrderFamily : base);
  }
  return {
    sortOrder: personal === Infinity ? 1000 : personal - 1000,
    sortOrderFamily: family === Infinity ? 1000 : family - 1000,
  };
}

const googleTokenUrl = 'https://oauth2.googleapis.com/token';
const datastoreScope = 'https://www.googleapis.com/auth/datastore';
const signingAlgorithm = 'RSASSA-PKCS1-v1_5';
const encoder = new TextEncoder();
let cachedToken: { credentials: string; value: string; expiresAt: number } | undefined;

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getAccessToken(credentials: string, fetcher: typeof fetch): Promise<string> {
  if (cachedToken?.credentials === credentials && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.value;
  }

  const { client_email, private_key, private_key_id } = JSON.parse(credentials) as {
    client_email: string;
    private_key: string;
    private_key_id?: string;
  };
  const pkcs8 = Uint8Array.from(
    atob(private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')),
    (character) => character.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    'pkcs8', pkcs8, { name: signingAlgorithm, hash: 'SHA-256' }, false, ['sign'],
  );
  const now = Date.now();
  const iat = Math.floor(now / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: private_key_id };
  const payload = { iss: client_email, scope: datastoreScope, aud: googleTokenUrl, iat, exp: iat + 3600 };
  const unsigned = [header, payload].map((part) => base64Url(encoder.encode(JSON.stringify(part)))).join('.');
  const signature = await crypto.subtle.sign(signingAlgorithm, key, encoder.encode(unsigned));
  const response = await fetcher(googleTokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${base64Url(new Uint8Array(signature))}`,
    }),
  });
  if (!response.ok) throw new Error(`Google token exchange failed (${response.status})`);
  const { access_token, expires_in } = await response.json() as { access_token: string; expires_in: number };
  if (typeof access_token !== 'string' || !access_token || !Number.isFinite(expires_in) || expires_in <= 0) {
    throw new Error('Google token exchange returned an invalid response');
  }
  cachedToken = { credentials, value: access_token, expiresAt: now + expires_in * 1000 };
  return access_token;
}

function filter(fieldPath: string, op: 'EQUAL' | 'LESS_THAN', value: string) {
  return { fieldFilter: { field: { fieldPath }, op, value: { stringValue: value } } };
}

interface StoreOptions {
  projectId: string;
  ownerUid: string;
  serviceAccount: string;
  fetcher?: typeof fetch;
}

export function createFirestorePlanningStore({
  projectId, ownerUid, serviceAccount, fetcher = fetch,
}: StoreOptions): PlanningStore & TaskCreator {
  const documents = `projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const base = `https://firestore.googleapis.com/v1/${documents}`;
  // Coalesce token exchanges within this MCP request only.
  let tokenRequest: Promise<string> | undefined;

  async function request(path: string, body?: object): Promise<Response> {
    tokenRequest ??= getAccessToken(serviceAccount, fetcher).finally(() => { tokenRequest = undefined; });
    const token = await tokenRequest;
    const headers = new Headers({ Authorization: `Bearer ${token}` });
    if (body === undefined) return fetcher(base + path, { headers });
    headers.set('Content-Type', 'application/json');
    return fetcher(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  async function read(path: string): Promise<FirestoreDocument | null> {
    const response = await request(path);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Firestore read failed (${response.status})`);
    return response.json<FirestoreDocument>();
  }

  async function query(
    parent: string,
    collectionId: string,
    filters: ReturnType<typeof filter>[],
    orderBy?: { field: { fieldPath: string }; direction: 'ASCENDING' }[],
  ): Promise<FirestoreDocument[]> {
    const where = filters.length === 1 ? filters[0] : { compositeFilter: { op: 'AND', filters } };
    const response = await request(`${parent}:runQuery`, {
      structuredQuery: { from: [{ collectionId }], where, orderBy },
    });
    if (!response.ok) throw new Error(`Firestore query failed (${response.status})`);
    const rows = await response.json<{ document?: FirestoreDocument }[]>();
    return rows.flatMap(({ document }) => document ? [document] : []);
  }

  async function getOwnerHouseholdId(): Promise<string> {
    const user = await read(`/users/${encodeURIComponent(ownerUid)}`);
    const householdId = user?.fields?.householdId;
    if (householdId && 'stringValue' in householdId && householdId.stringValue) return householdId.stringValue;
    throw new Error('Owner household is not configured');
  }

  const planningDayPath = (date: string) => `/planningDays/${encodeURIComponent(planningDayId(ownerUid, date))}`;

  function activeTasks(householdId: string) {
    return query('', 'tasks', [
      filter('householdId', 'EQUAL', householdId),
      filter('status', 'EQUAL', 'active'),
    ]);
  }

  return {
    getOwnerHouseholdId,

    async getPlanningDay(date) {
      const doc = await read(planningDayPath(date));
      if (!doc) return { record: null, token: null };
      if (!doc.updateTime) throw new Error('Firestore planning day is missing its update time');
      const data = decodeFields(doc.fields) as Partial<DailyPlanningRecord>;
      const record = {
        date: data.date,
        ownerUid: data.ownerUid,
        householdId: data.householdId,
        version: data.version ?? 0,
        plan: data.plan ?? null,
        retro: data.retro ?? null,
        revisions: data.revisions ?? [],
        updatedAt: data.updatedAt ?? '',
      } as DailyPlanningRecord;
      return { record, token: doc.updateTime };
    },

    async savePlanningDay(date, next, token) {
      if (token !== null && (typeof token !== 'string' || !token)) {
        throw new Error('Invalid Firestore planning day update time');
      }
      const response = await request(':commit', {
        writes: [{
          update: { name: documents + planningDayPath(date), fields: encodeFields(next) },
          currentDocument: token === null ? { exists: false } : { updateTime: token },
        }],
      });
      if (response.ok) return;
      if (response.status === 409 || response.status === 400) {
        const body = await response.json<{ error?: { status?: string } }>().catch(() => null);
        if (body?.error?.status === 'FAILED_PRECONDITION' || body?.error?.status === 'ALREADY_EXISTS') {
          throw new ConflictError();
        }
      }
      throw new Error(`Firestore commit failed (${response.status})`);
    },

    async createTask(input) {
      if (input.ownerUid !== ownerUid) throw new Error('Task owner does not match the configured owner');
      const { title, notes, vital, deadline, placement } = input;
      const householdId = await getOwnerHouseholdId();
      const orders = topTaskOrders(await activeTasks(householdId), ownerUid);
      const fields = encodeFields({
        title, notes, classification: 'unclassified', status: 'active',
        priority: vital ? 'high' : 'low', projectId: null,
        vital, size: null, investmentId: null, initiativeId: null,
        deadline, recurrence: null, lastOccurrenceCompletedAt: null, usualTime: null,
        creatorUid: ownerUid, ownerUid, householdId,
        responsibleUids: [ownerUid], assigneeUids: [ownerUid],
        privatePlacementByUser: {}, excludeFromFamily: false, familyPinned: false,
        ...orders, sortOrderByAssignee: { [ownerUid]: orders.sortOrder },
      });
      if (placement) fields.placement = encodePlacement(placement);
      const id = taskId();
      const response = await request(':commit', {
        writes: [{
          update: { name: `${documents}/tasks/${id}`, fields },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        }],
      });
      if (!response.ok) throw new Error(`Firestore commit failed (${response.status})`);
      return { id };
    },

    async getTask(id) {
      const doc = await read(`/tasks/${encodeURIComponent(id)}`);
      if (!doc) return { task: null, token: null };
      if (!doc.updateTime) throw new Error('Firestore task is missing its update time');
      return { task: { ...decodeFields(doc.fields), id } as unknown as TaskLike, token: doc.updateTime };
    },

    async updateTaskPlacement(id, placement, token) {
      if (typeof token !== 'string' || !token) throw new Error('Invalid Firestore task update time');
      const response = await request(':commit', {
        writes: [{
          update: {
            name: `${documents}/tasks/${encodeURIComponent(id)}`,
            fields: { placement: placement === null ? { nullValue: null } : encodePlacement(placement) },
          },
          updateMask: { fieldPaths: ['placement'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { updateTime: token },
        }],
      });
      if (response.ok) return;
      if (response.status === 404) throw new ConflictError();
      if (response.status === 400 || response.status === 409) {
        const body = await response.json<{ error?: { status?: string } }>().catch(() => null);
        if (body?.error?.status === 'FAILED_PRECONDITION' || body?.error?.status === 'ABORTED') {
          throw new ConflictError();
        }
      }
      throw new Error(`Firestore commit failed (${response.status})`);
    },

    async listActiveHouseholdTasks() {
      const docs = await activeTasks(await getOwnerHouseholdId());
      return docs.map((doc) => {
        const data = decodeFields(doc.fields);
        const task = data as unknown as TaskLike;
        return {
          id: doc.name.slice(doc.name.lastIndexOf('/') + 1),
          title: String(data.title ?? ''),
          status: task.status,
          vital: decodeTaskTriage(data).vital,
          deadline: typeof data.deadline === 'string' ? data.deadline : null,
          recurrence: task.recurrence,
          placement: task.placement,
          usualTime: normalizeUsualTime(data.usualTime),
          responsibleUids: task.responsibleUids,
          assigneeUids: task.assigneeUids,
          ownerUid: task.ownerUid,
        };
      });
    },

    async listCalendarEvents(uid, rangeStartIso, rangeEndIso) {
      const docs = await query('', 'calendarMirrorEvents', [
        filter('ownerUid', 'EQUAL', uid),
        filter('start', 'LESS_THAN', rangeEndIso),
      ], [{ field: { fieldPath: 'start' }, direction: 'ASCENDING' }]);
      const start = Date.parse(rangeStartIso);
      const end = Date.parse(rangeEndIso);
      return docs.flatMap(({ fields }) => {
        const event = decodeFields(fields);
        if (typeof event.start !== 'string' || typeof event.end !== 'string') return [];
        if (!(Date.parse(event.end) > start && Date.parse(event.start) < end)) return [];
        return [{
          title: String(event.title ?? ''),
          start: event.start,
          end: event.end,
          busy: event.busy !== false,
          calendarName: String(event.calendarName ?? ''),
        }];
      });
    },

    async listDayNotes(uid, date) {
      const docs = await query(`/dayNotes/${encodeURIComponent(uid)}`, 'entries', [filter('date', 'EQUAL', date)]);
      return docs.map(({ fields = {} }) => {
        const { at, kind, text, taskId } = fields;
        if (!at || !('timestampValue' in at) || !kind || !('stringValue' in kind) || !text || !('stringValue' in text)) {
          throw new Error('Invalid Firestore day note');
        }
        // Firestore returns UTC timestamps with 0, 3, 6 or 9 fractional digits.
        const sortKey = at.timestampValue.replace(/(?:\.(\d+))?Z$/, (_, fraction = '') => `.${fraction.padEnd(9, '0')}Z`);
        return {
          sortKey,
          atIso: new Date(at.timestampValue).toISOString(),
          kind: kind.stringValue,
          text: text.stringValue,
          ...(taskId && 'stringValue' in taskId ? { taskId: taskId.stringValue } : {}),
        };
      }).sort((a, b) => a.sortKey.localeCompare(b.sortKey))
        .map(({ sortKey: _, ...note }) => note);
    },
  };
}
