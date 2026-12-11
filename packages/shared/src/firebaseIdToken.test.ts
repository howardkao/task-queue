import { beforeEach, describe, expect, it } from 'vitest';
import { resetFirebaseKeyCache, verifyFirebaseIdToken } from './firebaseIdToken.js';

const projectId = 'demo-project';
const now = 1_800_000_000;

async function setup() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  ) as CryptoKeyPair;
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const fetchKeys = async () => ({ keys: [jwk], maxAgeSeconds: 3600 });
  const b64 = (value: Uint8Array | string) => Buffer.from(value).toString('base64url');
  async function sign(claims: Record<string, unknown>, kid = 'k1', key = pair.privateKey) {
    const head = b64(JSON.stringify({ alg: 'RS256', kid }));
    const body = b64(JSON.stringify(claims));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${body}`));
    return `${head}.${body}.${b64(new Uint8Array(sig))}`;
  }
  const good = {
    aud: projectId, iss: `https://securetoken.google.com/${projectId}`, sub: 'owner',
    iat: now - 10, auth_time: now - 10, exp: now + 3000,
  };
  return { sign, good, verify: (token: string) => verifyFirebaseIdToken(token, { projectId, now, fetchKeys }) };
}

describe('verifyFirebaseIdToken', () => {
  beforeEach(() => resetFirebaseKeyCache());

  it('accepts a valid token', async () => {
    const { sign, good, verify } = await setup();
    await expect(verify(await sign(good))).resolves.toMatchObject({ sub: 'owner' });
  });

  it.each([
    ['another project', { aud: 'other' }, /another project/],
    ['wrong issuer', { iss: 'https://securetoken.google.com/other' }, /issuer/],
    ['expired', { exp: now - 3600 }, /expired/],
    ['future iat', { iat: now + 3600 }, /future/],
    ['empty subject', { sub: '' }, /subject/],
  ])('rejects %s', async (_name, override, message) => {
    const { sign, good, verify } = await setup();
    await expect(verify(await sign({ ...good, ...override }))).rejects.toThrow(message);
  });

  it('rejects an unknown key and a bad signature', async () => {
    const { sign, good, verify } = await setup();
    await expect(verify(await sign(good, 'k2'))).rejects.toThrow(/Unknown signing key/);
    const other = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true, ['sign', 'verify'],
    ) as CryptoKeyPair;
    await expect(verify(await sign(good, 'k1', other.privateKey))).rejects.toThrow(/Invalid signature/);
  });
});
