import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorker } from './index';

vi.mock('cloudflare:workers', () => ({ WorkerEntrypoint: class {} }));

const origin = 'https://task-queue-mcp.example.workers.dev';
const redirectUri = 'https://claude.ai/api/mcp/auth_callback';
const codeVerifier = 'a'.repeat(43);
const ownerUid = 'owner';

function fakeKv(): KVNamespace {
  const entries = new Map<string, { value: string; metadata: unknown }>();
  return {
    async get(key: string, options?: string | { type?: string }) {
      const entry = entries.get(key);
      if (!entry) return null;
      return options === 'json' || (typeof options === 'object' && options.type === 'json')
        ? JSON.parse(entry.value)
        : entry.value;
    },
    async put(key: string, value: string, options?: { metadata?: unknown }) {
      entries.set(key, { value, metadata: options?.metadata });
    },
    async list(options?: { prefix?: string }) {
      return {
        keys: Array.from(entries, ([name, entry]) => ({ name, metadata: entry.metadata }))
          .filter(({ name }) => name.startsWith(options?.prefix ?? '')),
        list_complete: true,
        cacheStatus: null,
      };
    },
    async delete(key: string) {
      entries.delete(key);
    },
  } as unknown as KVNamespace;
}

function fixture() {
  const verify = vi.fn(async (token: string) => ({ sub: token === 'owner-token' ? ownerUid : 'someone-else' }));
  const worker = createWorker(verify);
  const env = {
    PUBLIC_ORIGIN: origin,
    OAUTH_KV: fakeKv(),
    OWNER_UID: ownerUid,
    TIME_ZONE: 'America/Los_Angeles',
    FIREBASE_PROJECT_ID: 'project',
    FIREBASE_WEB_API_KEY: 'public-key',
    FIREBASE_AUTH_DOMAIN: 'project.firebaseapp.com',
    GCP_SERVICE_ACCOUNT: '',
  } as Parameters<typeof worker.fetch>[1];

  const ctx = {
    waitUntil() {},
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  const send = (path: string, init?: RequestInit) => worker.fetch(new Request(origin + path, init), env, ctx);
  const form = (path: string, fields: Record<string, string>, cookie = '') =>
    send(path, { method: 'POST', body: new URLSearchParams(fields), headers: cookie ? { Cookie: cookie } : {} });
  const bootstrap = (token?: string) => send('/admin/clients', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  async function registerClient() {
    env.SETUP_TOKEN = 'setup-secret';
    const result = await bootstrap(env.SETUP_TOKEN);
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
    const client = await result.json<{ clientId: string; clientSecret: string }>();
    expect(client.clientId).toBeTruthy();
    expect(client.clientSecret).toBeTruthy();
    return client;
  }

  async function authorizationUrl(clientId: string) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return '/authorize?' + new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope: 'planning',
      state: 'connector-state',
      resource: `${origin}/mcp`,
    });
  }

  async function begin(clientId: string) {
    const result = await send(await authorizationUrl(clientId));
    expect(result.status).toBe(200);
    const body = await result.text();
    const handle = /name="handle" value="([^"]+)"/.exec(body)?.[1];
    const cookie = result.headers.get('Set-Cookie')?.split(';')[0];
    expect(handle).toBeTruthy();
    expect(cookie).toMatch(/^__Host-oauth-consent-/);
    return { handle: handle!, cookie: cookie!, result, body };
  }

  return { env, send, form, bootstrap, registerClient, authorizationUrl, begin, verify };
}

describe('remote planning OAuth', () => {
  let api: ReturnType<typeof fixture>;

  beforeEach(() => {
    api = fixture();
  });

  it('advertises MCP discovery without dynamic client registration', async () => {
    const challenge = await api.send('/mcp');
    expect(challenge.status).toBe(401);
    expect(challenge.headers.get('WWW-Authenticate')).toContain(
      `resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
    );
    for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const resource = await api.send(path);
      expect(resource.status).toBe(200);
      expect(await resource.json()).toMatchObject({
        resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ['planning'],
      });
    }

    const response = await api.send('/.well-known/oauth-authorization-server');
    expect(response.status).toBe(200);
    const issuer = await response.json();
    expect(issuer).toMatchObject({
      issuer: origin, token_endpoint: `${origin}/oauth/token`, code_challenge_methods_supported: ['S256'],
      grant_types_supported: expect.arrayContaining(['refresh_token']),
    });
    expect(issuer).not.toHaveProperty('registration_endpoint');
    expect((await api.send('/register', { method: 'POST' })).status).toBe(404);
    expect((await api.send('/mcp/other')).status).toBe(404);
  });

  it('requires the setup secret to create a confidential Claude client', async () => {
    expect((await api.bootstrap()).status).toBe(404);
    expect((await api.bootstrap('wrong')).status).toBe(404);
    api.env.SETUP_TOKEN = 'setup-secret';
    expect((await api.bootstrap()).status).toBe(401);
    expect((await api.bootstrap('wrong')).status).toBe(401);
    const { clientId } = await api.registerClient();
    expect(await api.env.OAUTH_PROVIDER.lookupClient(clientId)).toMatchObject({
      clientName: 'Claude', tokenEndpointAuthMethod: 'client_secret_post',
      redirectUris: [redirectUri, 'https://claude.com/api/mcp/auth_callback'],
    });
  });

  it('requires S256 and only redirects errors to the registered callback', async () => {
    const { clientId } = await api.registerClient();
    const url = new URL(origin + await api.authorizationUrl(clientId));
    url.searchParams.delete('code_challenge_method');
    url.searchParams.delete('code_challenge');
    const rejected = await api.send(url.pathname + url.search);
    expect(rejected.status).toBe(302);
    const location = new URL(rejected.headers.get('Location')!);
    expect(location.origin + location.pathname).toBe(redirectUri);
    expect(location.searchParams.get('error')).toBe('invalid_request');
    expect(location.searchParams.get('state')).toBe('connector-state');
    expect(location.searchParams.get('iss')).toBe(origin);

    url.searchParams.set('redirect_uri', 'https://example.com');
    const untrusted = await api.send(url.pathname + url.search);
    expect(untrusted.status).toBe(400);
    expect(untrusted.headers.has('Location')).toBe(false);
  });

  it('renders a protected consent page and rejects missing and unbound handles', async () => {
    const { clientId } = await api.registerClient();
    const { handle, body, result } = await api.begin(clientId);
    expect(body).toContain('private day notes');
    expect(body).toContain('claude.ai');
    expect(result.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(result.headers.get('Content-Security-Policy')).toContain("script-src 'nonce-");
    expect(result.headers.get('X-Frame-Options')).toBe('DENY');

    const fields = { decision: 'approve', id_token: 'owner-token' };
    for (const input of [fields, { ...fields, handle }]) {
      const rejected = await api.form('/authorize', input);
      expect(rejected.status).toBe(400);
      expect(rejected.headers.has('Location')).toBe(false);
    }
  });

  it('rejects a valid non-owner identity and leaves consent open for denial', async () => {
    const { clientId } = await api.registerClient();
    const { handle, cookie } = await api.begin(clientId);
    const rejected = await api.form('/authorize', { handle, decision: 'approve', id_token: 'other-token' }, cookie);
    expect(rejected.status).toBe(403);
    expect(rejected.headers.has('Location')).toBe(false);
    expect(await rejected.text()).toContain('This connector belongs to another account.');
    expect(api.verify).toHaveBeenCalledWith('other-token', { projectId: 'project' });

    const denied = await api.form('/authorize', { handle, decision: 'deny' }, cookie);
    expect(denied.status).toBe(302);
    expect(new URL(denied.headers.get('Location')!).searchParams.get('error')).toBe('access_denied');
    expect((await api.form('/authorize', { handle, decision: 'deny' }, cookie)).status).toBe(400);
  });

  it('exchanges the owner approval for a token that can list tools over stateless MCP', async () => {
    const { clientId, clientSecret } = await api.registerClient();
    const { handle, cookie } = await api.begin(clientId);
    const approved = await api.form('/authorize', { handle, decision: 'approve', id_token: 'owner-token' }, cookie);
    expect(approved.status).toBe(302);
    const code = new URL(approved.headers.get('Location')!).searchParams.get('code');
    expect(code).toBeTruthy();
    const exchanged = await api.form('/oauth/token', {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code: code!,
      code_verifier: codeVerifier,
    });
    expect(exchanged.status).toBe(200);
    const token = await exchanged.json<{ access_token: string; refresh_token: string; expires_in: number }>();
    expect(token).toMatchObject({ expires_in: 3600, refresh_token: expect.any(String) });

    const headers = {
      Authorization: `Bearer ${token.access_token}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
    };
    for (const method of ['GET', 'DELETE']) {
      expect((await api.send('/mcp', { method, headers })).status).toBe(405);
    }
    expect((await api.send('/mcp', { headers: { ...headers, Origin: 'https://example.com' } })).status).toBe(403);
    const tools = await api.send('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(tools.status).toBe(200);
    expect(tools.headers.has('Mcp-Session-Id')).toBe(false);
    expect(await tools.json()).toMatchObject({
      result: {
        tools: expect.arrayContaining([
          expect.objectContaining({ name: 'add_task' }),
          expect.objectContaining({ name: 'move_task' }),
          expect.objectContaining({ name: 'save_day_plan', inputSchema: expect.objectContaining({ type: 'object' }) }),
        ]),
      },
    });

    api.env.OWNER_UID = 'new-owner';
    expect((await api.send('/mcp', { headers })).status).toBe(403);
  });
});
