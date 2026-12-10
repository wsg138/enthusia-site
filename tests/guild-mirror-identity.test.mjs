import assert from 'node:assert/strict';
import test from 'node:test';
import { guildMirrorAudience, verifyGuildMirror, voteMirrorAudience, verifyVoteMirror, communityMirrorAudience, verifyCommunityMirror } from '../functions/lib/community/guild-mirror-identity.js';

test('the roster mirror accepts only the identified main-branch GitHub workflow', async () => {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
  const keys = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = 1800000000;
  const claims = {
    iss: 'https://token.actions.githubusercontent.com', aud: guildMirrorAudience,
    repository_id: '1321388518', repository_owner_id: '208424056',
    workflow_ref: 'wsg138/Enthusia-Server/.github/workflows/guild-roster-sync.yml@refs/heads/main',
    ref: 'refs/heads/main', event_name: 'workflow_dispatch',
    iat: now, nbf: now, exp: now + 300, jti: 'cbba0cb6-866e-4d27-b79d-111b4aa333b2',
  };
  const fetchKeys = async (url, options) => {
    assert.equal(url, 'https://token.actions.githubusercontent.com/.well-known/jwks');
    assert.equal(options.redirect, 'manual');
    return Response.json({ keys: [{ ...jwk, kid: 'unit' }] });
  };
  async function verify(overrides, corrupt = false, verifier = verifyGuildMirror) {
    const content = encode({ alg: 'RS256', kid: 'unit' }) + '.' + encode({ ...claims, ...overrides });
    const signature = Buffer.from(await crypto.subtle.sign(algorithm, keys.privateKey, Buffer.from(content)));
    if (corrupt) signature[0] ^= 1;
    const request = new Request('https://enthusia.info/api/community/ingest', {
      headers: { Authorization: 'Bearer ' + content + '.' + signature.toString('base64url') },
    });
    return verifier(request, fetchKeys, now);
  }
  assert.equal(await verify({}), 'guild-mirror-' + claims.jti);
  assert.equal(await verify({ workflow_ref: claims.workflow_ref.replace('guild-roster-sync', 'anything') }), null);
  assert.equal(await verify({ repository_id: '1' }), null);
  assert.equal(await verify({ aud: 'another-service' }), null);
  assert.equal(await verify({ event_name: 'pull_request' }), null);
  assert.equal(await verify({ exp: now - 1 }), null);
  assert.equal(await verify({}, true), null);
  const voteClaims = {aud:voteMirrorAudience, workflow_ref:claims.workflow_ref.replace('guild-roster-sync','monthly-vote-sync')};
  assert.equal(await verify(voteClaims, false, verifyVoteMirror), 'vote-mirror-' + claims.jti);
  assert.equal(await verify(voteClaims), null);
  assert.equal(await verify({}, false, verifyVoteMirror), null);
  assert.equal(await verify({aud:voteMirrorAudience}, false, verifyVoteMirror), null);
  assert.equal(await verify({...voteClaims, ref:'refs/heads/another'}, false, verifyVoteMirror), null);
  const questClaims = {aud:communityMirrorAudience('guildquests'), workflow_ref:claims.workflow_ref.replace('guild-roster-sync','community-feed-sync')};
  assert.equal(await verify(questClaims, false, verifyCommunityMirror.bind(null,'guildquests')), 'guildquests-mirror-' + claims.jti);
  assert.equal(await verify(questClaims, false, verifyCommunityMirror.bind(null,'bounties')), null);
  assert.equal(await verify({...questClaims, workflow_ref:claims.workflow_ref}, false, verifyCommunityMirror.bind(null,'guildquests')), null);
  assert.equal(await verify(questClaims, false, verifyCommunityMirror.bind(null,'players')), null);
});
