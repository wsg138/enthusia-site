async function session(path) {
  try {
    const response = await fetch(path, {credentials:'same-origin', cache:'no-store', headers:{accept:'application/json'}});
    const status = response.status;
    if (response.ok) return {status, data:await response.json()};
    const failure = status === 401 ? await response.json().catch(() => null) : null;
    return {status, data:{}, staffSignInRequired:failure?.error === 'staff_sign_in_required'};
  } catch {
    return {status:0, data:{}};
  }
}

let pending;
export function staffCapabilities(refresh=false) {
  if (!pending || refresh) {
    pending = Promise.all([
      session('/api/reviewer/session'), session('/api/community/admin/session'), session('/api/gallery/session')
    ]).then(([reviewer, publisher, gallery]) => ({
      appeals:reviewer.data.appeals === true,
      competitions:reviewer.data.competitions === true,
      publishing:publisher.data.editor === true,
      gallery:gallery.data.authenticated === true && gallery.data.staff?.review === true,
      staffSignInRequired:reviewer.staffSignInRequired === true,
      signedOut:reviewer.status === 401 && gallery.data.authenticated !== true,
      reviewerUnavailable:!reviewer.status || reviewer.status >= 500,
      unavailable:[reviewer,publisher,gallery].some(result => !result.status || result.status >= 500)
    }));
  }
  return pending;
}

export function hasStaffTools(access) {
  return access.appeals || access.competitions || access.publishing || access.gallery;
}
