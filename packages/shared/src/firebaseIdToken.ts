/**
 * Verifies a Firebase Auth ID token with WebCrypto only, so it runs in Workers, browsers and Node.
 * Checks the RS256 signature against Google's published keys and every claim Firebase requires:
 * https://firebase.google.com/docs/auth/admin/verify-id-tokens
 */

export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

export interface FirebaseIdTokenClaims {
  aud: string;
  iss: string;
  sub: string;
  exp: number;
  iat: number;
  auth_time: number;
  email?: string;
  [claim: string]: unknown;
}

export interface VerifyOptions {
  projectId: string;
  /** Seconds since epoch; defaults to now. */
  now?: number;
  /** Returns the JWK set and how long it may be cached, in seconds. */
  fetchKeys?: () => Promise<{ keys: Array<JsonWebKey & { kid?: string }>; maxAgeSeconds: number }>;
}

const SKEW_SECONDS = 60;
let cache: { expiresAt: number; keys: Map<string, CryptoKey> } | null = null;

async function defaultFetchKeys() {
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) throw new Error(`JWKS fetch failed (${res.status})`);
  const maxAge = /max-age=(\d+)/.exec(res.headers.get('Cache-Control') ?? '');
  const body = await res.json() as { keys: Array<JsonWebKey & { kid?: string }> };
  return { keys: body.keys, maxAgeSeconds: maxAge ? Number(maxAge[1]) : 3600 };
}

async function signingKey(kid: string, fetchKeys: NonNullable<VerifyOptions['fetchKeys']>): Promise<CryptoKey | undefined> {
  if (!cache || Date.now() >= cache.expiresAt || !cache.keys.has(kid)) {
    const { keys, maxAgeSeconds } = await fetchKeys();
    const imported = new Map<string, CryptoKey>();
    for (const jwk of keys) {
      if (!jwk.kid) continue;
      imported.set(jwk.kid, await crypto.subtle.importKey(
        'jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
      ));
    }
    cache = { expiresAt: Date.now() + maxAgeSeconds * 1000, keys: imported };
  }
  return cache.keys.get(kid);
}

export function resetFirebaseKeyCache(): void {
  cache = null;
}

function base64UrlBytes(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64UrlJson(input: string): Record<string, unknown> {
  const value = JSON.parse(new TextDecoder().decode(base64UrlBytes(input)));
  if (!value || typeof value !== 'object') throw new Error('Malformed token');
  return value;
}

export async function verifyFirebaseIdToken(token: string, options: VerifyOptions): Promise<FirebaseIdTokenClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = base64UrlJson(headerPart);
  const claims = base64UrlJson(payloadPart);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new Error('Unsupported token header');

  const key = await signingKey(header.kid, options.fetchKeys ?? defaultFetchKeys);
  if (!key) throw new Error('Unknown signing key');
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key, base64UrlBytes(signaturePart), new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  if (!valid) throw new Error('Invalid signature');

  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (claims.aud !== options.projectId) throw new Error('Token is for another project');
  if (claims.iss !== `https://securetoken.google.com/${options.projectId}`) throw new Error('Token has the wrong issuer');
  if (typeof claims.exp !== 'number' || claims.exp <= now - SKEW_SECONDS) throw new Error('Token expired');
  if (typeof claims.iat !== 'number' || claims.iat > now + SKEW_SECONDS) throw new Error('Token issued in the future');
  if (typeof claims.auth_time !== 'number' || claims.auth_time > now + SKEW_SECONDS) throw new Error('Sign-in time is in the future');
  if (typeof claims.sub !== 'string' || claims.sub.length === 0 || claims.sub.length > 128) throw new Error('Token has no subject');
  return claims as FirebaseIdTokenClaims;
}
