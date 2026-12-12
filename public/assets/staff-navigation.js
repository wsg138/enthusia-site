import './site-search.js';
import { staffCapabilities, hasStaffTools } from './staff-capabilities.js';

const template = document.querySelector('template[data-staff-entry]');
const account = document.querySelector('#account-session');
let canReview = false;
let generation = 0;

function showReviewShortcut() {
  const actions = account?.querySelector('.account-session-actions');
  if (!canReview || !actions || actions.querySelector('[data-review-appeals]')) return;
  const link = document.createElement('a');
  link.dataset.reviewAppeals = '';
  link.className = 'btn btn-gold';
  link.href = '/reviewer/appeals.html';
  link.textContent = 'Review appeals';
  actions.prepend(link);
}

async function update(refresh=false) {
  const revision = ++generation;
  const previous = template.nextElementSibling;
  if (previous?.matches('[data-staff-link]')) previous.remove();
  canReview = false;
  account?.querySelector('[data-review-appeals]')?.remove();
  const access = await staffCapabilities(refresh).catch(() => null);
  if (revision !== generation || !access || !hasStaffTools(access)) return;
  const link = template.content.firstElementChild.cloneNode(true);
  link.dataset.staffLink = '';
  template.after(link);
  canReview = access.appeals === true;
  showReviewShortcut();
}
if (template) {
  update();
  if (account) window.addEventListener('enthusia:account-rendered', showReviewShortcut);
  window.addEventListener('pageshow', event => { if (event.persisted) update(true); });
}
