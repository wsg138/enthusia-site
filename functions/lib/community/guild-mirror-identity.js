const issuer = 'https://token.actions.githubusercontent.com';
export const guildMirrorAudience = 'https://enthusia.info/api/community/ingest/guild-rosters';
export const voteMirrorAudience = 'https://enthusia.info/api/community/ingest/monthly-votes';
const voteWorkflow = 'wsg138/Enthusia-Server/.github/workflows/monthly-vote-sync.yml@refs/heads/main';
const workflow = 'wsg138/Enthusia-Server/.github/workflows/guild-roster-sync.yml@refs/heads/main';
const communityWorkflow = 'wsg138/Enthusia-Server/.github/workflows/community-feed-sync.yml@refs/heads/main';
const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const fetchIssuer = (url, options) => fetch(url, options);

function bytes(part) {
  const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0));
}

function trustedClaims(claims, now, audience, workflowRef) {
  return claims.iss === issuer && claims.aud === audience &&
    claims.repository_id === '1321388518' && claims.repository_owner_id === '208424056' &&
    claims.workflow_ref === workflowRef && claims.ref === 'refs/heads/main' &&
    ['schedule', 'workflow_dispatch'].includes(claims.event_name) &&
    Number.isInteger(claims.exp) && claims.exp > now &&
    Number.isInteger(claims.nbf) && claims.nbf <= now &&
    Number.isInteger(claims.iat) && claims.iat >= now - 600 && claims.iat <= now + 30 &&
    typeof claims.jti === 'string' && /^[a-z0-9-]{16,80}$/i.test(claims.jti);
}

export function verifyGuildMirror(request, fetchKeys, now, onFailure) {
  return verifyMirror(request, guildMirrorAudience, workflow, fetchKeys, now, onFailure);
}

export function verifyVoteMirror(request, fetchKeys, now, onFailure) {
  return verifyMirror(request, voteMirrorAudience, voteWorkflow, fetchKeys, now, onFailure);
}

export function communityMirrorAudience(kind) {
  return ['guildquests', 'bounties', 'koth', 'market-cards'].includes(kind) ? 'https://enthusia.info/api/community/ingest/' + kind : null;
}

export function verifyCommunityMirror(kind, request, fetchKeys, now, onFailure) {
  const audience = communityMirrorAudience(kind);
  return audience ? verifyMirror(request, audience, communityWorkflow, fetchKeys, now, onFailure) : null;
}

async function verifyMirror(request, audience, workflowRef, fetchKeys = fetchIssuer, now = Math.floor(Date.now() / 1000), onFailure = () => {}) {
  const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(
    request.headers.get('authorization') ?? '')?.[1];
  if (!token || token.length > 8192) return null;
  try {
    const parts = token.split('.');
    const header = JSON.parse(decoder.decode(bytes(parts[0])));
    const claims = JSON.parse(decoder.decode(bytes(parts[1])));
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !trustedClaims(claims, now, audience, workflowRef)) {
      onFailure('claims');
      return null;
    }
    const response = await fetchKeys(issuer + '/.well-known/jwks', {
      redirect: 'manual', signal: globalThis.AbortSignal.timeout(5000), headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      onFailure('issuer-http-' + response.status);
      return null;
    }
    const jwk = (await response.json()).keys?.find(key => key.kid === header.kid && key.kty === 'RSA');
    if (!jwk) {
      onFailure('issuer-key');
      return null;
    }
    const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, algorithm, false, ['verify']);
    const valid = await crypto.subtle.verify(algorithm, key, bytes(parts[2]), encoder.encode(parts[0] + '.' + parts[1]));
    if (!valid) onFailure('signature');
    const scope = { [guildMirrorAudience]: 'guild', [voteMirrorAudience]: 'vote' }[audience]
      ?? audience.split('/').at(-1);
    return valid ? scope + '-mirror-' + claims.jti : null;
  } catch (error) {
    onFailure(error?.name ?? 'verification-error');
    return null;
  }
}
