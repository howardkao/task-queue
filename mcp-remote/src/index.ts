import OAuthProvider, {
  AuthorizationError,
  CimdFetchError,
  authorizationErrorRedirect,
  insufficientScope,
  type ConsentDescription,
  type OAuthHelpers,
  type OAuthResourceContext,
} from '@cloudflare/workers-oauth-provider';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { timingSafeEqual } from 'node:crypto';
import { registerAddTaskTool, registerPlanningTools } from '../../packages/mcp-core/src/index';
import { verifyFirebaseIdToken } from '../../packages/shared/src/firebaseIdToken';
import { version } from '../package.json';
import { createFirestorePlanningStore } from './firestoreRest';

interface Env {
  PUBLIC_ORIGIN: string;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
  OWNER_UID: string;
  TIME_ZONE: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_WEB_API_KEY: string;
  FIREBASE_AUTH_DOMAIN: string;
  GCP_SERVICE_ACCOUNT: string;
  SETUP_TOKEN?: string;
}

type AuthProps = { uid: string };
type VerifyIdToken = (...args: Parameters<typeof verifyFirebaseIdToken>) => Promise<{ sub: string }>;

const planningScope = 'planning';
const scopes = [planningScope];
const protectedMetadataPath = '/.well-known/oauth-protected-resource';
const firebaseSdk = 'https://www.gstatic.com/firebasejs/11.10.0';
const encoder = new TextEncoder();

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

function html(
  body: string,
  { status = 200, headers = new Headers(), policy = [] as string[], formAction = "'self'" } = {},
): Response {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  const framing = headers.get('Content-Security-Policy') ?? "frame-ancestors 'none'";
  headers.set('Content-Security-Policy', [framing, "default-src 'none'", "base-uri 'none'", `form-action ${formAction}`, ...policy].join('; '));
  return new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect to Task Queue</title>
<main>${body}</main>
</html>`, { status, headers });
}

function consentError(message: string, status = 400): Response {
  return html(`<h1>Could not connect to Task Queue</h1>
<p>${escapeHtml(message)}</p>
<p>Start again from your connector settings.</p>`, { status });
}

function consentPage(env: Env, details: ConsentDescription, handle: string, headers: Headers): Response {
  const nonce = crypto.randomUUID();
  const authOrigin = new URL(`https://${env.FIREBASE_AUTH_DOMAIN}`).origin;
  const config = JSON.stringify({
    apiKey: env.FIREBASE_WEB_API_KEY,
    authDomain: new URL(authOrigin).hostname,
    projectId: env.FIREBASE_PROJECT_ID,
  }).replace(/</g, '\\u003c');
  const handleInput = `<input type="hidden" name="handle" value="${escapeHtml(handle)}">`;
  const clientName = escapeHtml(details.clientName);
  const redirectHost = escapeHtml(details.redirectHost);
  return html(`<h1>Allow ${clientName} to connect to Task Queue?</h1>
<p>Access will be sent to <strong>${redirectHost}</strong>.</p>
<p><strong>Planning access</strong> lets ${clientName} read Task Queue planning data, including private day notes. With your approval, it can save retros and plans, add tasks, and move tasks.</p>
<form id="sign-in-form">
  <p>Sign in with your Task Queue account to allow access.</p>
  <label>Email <input id="email" type="email" autocomplete="username" required></label>
  <label>Password <input id="password" type="password" autocomplete="current-password" required></label>
  <button id="sign-in" type="submit" disabled>Sign in and allow</button>
</form>
<form id="approval" method="post" action="/authorize">
  ${handleInput}
  <input type="hidden" name="decision" value="approve">
  <input id="id-token" type="hidden" name="id_token">
</form>
<form method="post" action="/authorize">
  ${handleInput}
  <button name="decision" value="deny">Deny</button>
</form>
<p id="sign-in-error" role="alert"></p>
<noscript>Enable JavaScript to sign in.</noscript>
<script nonce="${nonce}" type="module">
  // The email and password go only to Firebase Auth. The fields have no name, so the
  // approval form posts just the resulting ID token to this server.
  const button = document.getElementById('sign-in');
  const errorMessage = document.getElementById('sign-in-error');
  try {
    const [{ initializeApp }, { initializeAuth, inMemoryPersistence, signInWithEmailAndPassword }] = await Promise.all([
      import('${firebaseSdk}/firebase-app.js'),
      import('${firebaseSdk}/firebase-auth.js'),
    ]);
    const auth = initializeAuth(initializeApp(${config}), { persistence: inMemoryPersistence });
    document.getElementById('sign-in-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      button.disabled = true;
      errorMessage.textContent = '';
      try {
        const { user } = await signInWithEmailAndPassword(
          auth, document.getElementById('email').value, document.getElementById('password').value,
        );
        document.getElementById('id-token').value = await user.getIdToken();
        document.getElementById('approval').requestSubmit();
      } catch (error) {
        errorMessage.textContent = 'Sign-in failed. Check your email and password and try again.';
        button.disabled = false;
      }
    });
    button.disabled = false;
  } catch {
    errorMessage.textContent = 'Sign-in could not load. Reload this page and try again.';
  }
</script>`, {
    headers,
    // The approve and deny posts answer with a redirect to the client's registered callback,
    // and browsers apply form-action to that redirect too.
    formAction: `'self' ${new URL(details.redirectUri).origin}`,
    policy: [
      `script-src 'nonce-${nonce}' https://www.gstatic.com`,
      'connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com',
    ],
  });
}

async function showConsent(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  try {
    const authRequest = await oauth.parseAuthRequest(request);
    if (authRequest.codeChallengeMethod !== 'S256' || !/^[\w-]{43}$/.test(authRequest.codeChallenge ?? '')) {
      const location = authorizationErrorRedirect(authRequest, 'invalid_request', 'PKCE with S256 is required.');
      return Response.redirect(location, 302);
    }
    // Clients may omit scope or ask for extras such as offline_access. Grant only the one
    // scope this server has, which is what the page shows.
    authRequest.scope = [...scopes];
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return consentPage(env, details, consent.handle, consent.headers);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      if (error.redirectTo) return Response.redirect(error.redirectTo, 302);
      return consentError(error.description);
    }
    if (error instanceof CimdFetchError) return consentError('This app could not be verified.');
    throw error;
  }
}

async function submitConsent(request: Request, env: Env, verifyIdToken: VerifyIdToken): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return consentError('Submit the authorization form to continue.');
  }
  const handle = form.get('handle');
  if (typeof handle !== 'string' || !handle) return consentError('This authorization form is missing its handle.');

  const oauth = env.OAUTH_PROVIDER;
  const decision = form.get('decision');
  try {
    if (decision === 'deny') {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }
    if (decision !== 'approve') return consentError('Choose whether to allow access.');

    const idToken = form.get('id_token');
    if (typeof idToken !== 'string' || !idToken) return consentError('Sign in to continue.', 401);
    let sub: string;
    try {
      ({ sub } = await verifyIdToken(idToken, { projectId: env.FIREBASE_PROJECT_ID }));
    } catch {
      return consentError('Sign-in could not be verified. Try again.', 401);
    }
    if (!env.OWNER_UID || sub !== env.OWNER_UID) return consentError('This connector belongs to another account.', 403);

    // With no scope override, the helper returns the scopes from the browser-bound request.
    const approved = await oauth.approveConsent(request, handle);
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: sub,
      metadata: {},
      scope: approved.request.scope,
      props: { uid: sub } satisfies AuthProps,
    });
    approved.headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers: approved.headers });
  } catch (error) {
    if (error instanceof AuthorizationError) return consentError(error.description);
    throw error;
  }
}

async function createClaudeClient(request: Request, env: Env): Promise<Response> {
  if (!env.SETUP_TOKEN) return new Response(null, { status: 404 });
  const [provided, expected] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(request.headers.get('Authorization') ?? '')),
    crypto.subtle.digest('SHA-256', encoder.encode(`Bearer ${env.SETUP_TOKEN}`)),
  ]);
  if (!timingSafeEqual(new Uint8Array(provided), new Uint8Array(expected))) {
    return new Response(null, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });
  }

  const path = new URL(request.url).pathname;
  if (request.method === 'DELETE') {
    await env.OAUTH_PROVIDER.deleteClient(decodeURIComponent(path.slice('/admin/clients/'.length)));
    return new Response(null, { status: 204 });
  }
  // A test client may use a loopback callback; anything else gets Claude's callbacks.
  const body = await request.json().catch(() => ({})) as { testCallback?: unknown };
  const testCallback = typeof body.testCallback === 'string' && /^http:\/\/localhost:\d+\/callback$/.test(body.testCallback)
    ? body.testCallback : null;
  const { clientId, clientSecret } = await env.OAUTH_PROVIDER.createClient({
    redirectUris: testCallback
      ? [testCallback]
      : ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'],
    clientName: testCallback ? 'Task Queue test client' : 'Claude',
    tokenEndpointAuthMethod: 'client_secret_post',
  });
  return Response.json({ clientId, clientSecret }, { headers: { 'Cache-Control': 'no-store' } });
}

async function handleMcp(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { props, auth } = ctx as OAuthResourceContext<AuthProps>;
  if (!env.OWNER_UID || props?.uid !== env.OWNER_UID) return new Response(null, { status: 403 });
  if (!auth.scope.includes(planningScope)) return insufficientScope(auth, scopes);
  const origin = request.headers.get('Origin');
  if (origin !== null && ![new URL(env.PUBLIC_ORIGIN).origin, 'https://claude.ai', 'https://claude.com'].includes(origin)) {
    return new Response(null, { status: 403 });
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  const server = new McpServer({ name: 'task-queue', version });
  const store = createFirestorePlanningStore({
    projectId: env.FIREBASE_PROJECT_ID,
    ownerUid: env.OWNER_UID,
    serviceAccount: env.GCP_SERVICE_ACCOUNT,
  });
  const options = { ownerUid: env.OWNER_UID, timeZone: env.TIME_ZONE };
  registerPlanningTools(server, store, options);
  registerAddTaskTool(server, store, options);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } finally {
    await server.close();
  }
}

export function createWorker(verifyIdToken: VerifyIdToken = verifyFirebaseIdToken) {
  let configured: { origin: string; provider: OAuthProvider<Env> } | undefined;

  return {
    fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      const origin = new URL(env.PUBLIC_ORIGIN).origin;
      const url = new URL(request.url);
      if (url.origin !== origin || url.pathname.startsWith('/mcp/')) {
        return Promise.resolve(new Response(null, { status: 404 }));
      }

      // OAuthProvider requires its canonical resource at construction. Worker bindings
      // arrive with fetch, so construct it on the first request for this origin.
      if (configured?.origin !== origin) {
        configured = {
          origin,
          provider: new OAuthProvider<Env>({
            apiRoute: '/mcp',
            apiHandler: { fetch: handleMcp },
            defaultHandler: {
              async fetch(req, bindings) {
                const { pathname } = new URL(req.url);
                if (pathname === '/authorize') {
                  if (req.method === 'GET') return showConsent(req, bindings);
                  if (req.method === 'POST') return submitConsent(req, bindings, verifyIdToken);
                }
                if ((pathname === '/admin/clients' && req.method === 'POST') ||
                  (pathname.startsWith('/admin/clients/') && req.method === 'DELETE')) {
                  return createClaudeClient(req, bindings);
                }
                return new Response(null, { status: 404 });
              },
            },
            authorizeEndpoint: '/authorize',
            tokenEndpoint: '/oauth/token',
            accessTokenTTL: 3600,
            scopesSupported: scopes,
            requiredScopes: scopes,
            resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
          }),
        };
      }
      if (url.pathname === protectedMetadataPath) {
        url.pathname = `${protectedMetadataPath}/mcp`;
        request = new Request(url, request);
      }
      return configured.provider.fetch(request, env, ctx);
    },
  };
}

export default createWorker();
