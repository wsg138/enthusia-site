const issuer = 'https://token.actions.githubusercontent.com';
export const guildMirrorAudience = 'https://enthusia.info/api/community/ingest/guild-rosters';
const workflow = 'wsg138/Enthusia-Server/.github/workflows/guild-roster-sync.yml@refs/heads/main';
const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytes(part) {
  return Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
}

function trustedClaims(claims, now) {
  return claims.iss === issuer && claims.aud === guildMirrorAudience &&
    claims.repository_id === '1321388518' && claims.repository_owner_id === '208424056' &&
    claims.workflow_ref === workflow && claims.ref === 'refs/heads/main' &&
    ['schedule', 'workflow_dispatch'].includes(claims.event_name) &&
    Number.isInteger(claims.exp) && claims.exp > now &&
    Number.isInteger(claims.nbf) && claims.nbf <= now &&
    Number.isInteger(claims.iat) && claims.iat >= now - 600 && claims.iat <= now + 30 &&
    typeof claims.jti === 'string' && /^[a-z0-9-]{16,80}$/i.test(claims.jti);
}

export async function verifyGuildMirror(request, fetchKeys = fetch, now = Math.floor(Date.now() / 1000)) {
  const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(
    request.headers.get('authorization') ?? '')?.[1];
  if (!token || token.length > 8192) return null;
  try {
    const parts = token.split('.');
    const header = JSON.parse(decoder.decode(bytes(parts[0])));
    const claims = JSON.parse(decoder.decode(bytes(parts[1])));
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !trustedClaims(claims, now)) return null;
    const response = await fetchKeys(issuer + '/.well-known/jwks', {
      redirect: 'error', signal: globalThis.AbortSignal.timeout(5000),
    });
    if (!response.ok) return null;
    const jwk = (await response.json()).keys?.find(key => key.kid === header.kid && key.kty === 'RSA');
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
    const valid = await crypto.subtle.verify(algorithm, key, bytes(parts[2]), encoder.encode(parts[0] + '.' + parts[1]));
    return valid ? 'guild-mirror-' + claims.jti : null;
  } catch { return null; }
}
