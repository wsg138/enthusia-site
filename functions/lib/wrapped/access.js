export const wrappedEnabled = env => env?.WRAPPED_ENABLED === 'true';
export const validToken = token => /^[A-Za-z0-9_-]{32,64}$/.test(token);

export async function tokenHash(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
