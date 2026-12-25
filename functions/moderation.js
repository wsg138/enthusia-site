// The old public list. Punishments does the same job.
export function onRequest({request}) {
  const target = new URL(request.url);
  target.pathname = '/punishments';
  return Response.redirect(target, 308);
}
