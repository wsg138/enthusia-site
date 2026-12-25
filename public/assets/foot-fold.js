/* On phones, footer groups fold: tap a title to see its links. Without this script every link simply shows. */
(function () {
  'use strict';
  for (const group of document.querySelectorAll('.site-foot nav.foot')) {
    const title = group.querySelector('.foot-title'); if (!title) continue;
    const button = document.createElement('button'), links = document.createElement('div'), id = 'foot-' + (group.getAttribute('aria-label') || '').toLowerCase().replace(/\W+/g, '-');
    button.type = 'button'; button.className = 'foot-title foot-tap'; button.textContent = title.textContent; button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', id); links.className = 'foot-links'; links.id = id;
    title.after(links); links.append(...group.querySelectorAll('a')); title.classList.add('foot-wide'); title.before(button); group.classList.add('foot-folds');
    button.addEventListener('click', () => { const open = group.classList.toggle('open'); button.setAttribute('aria-expanded', String(open)); if (open) for (const other of document.querySelectorAll('.foot-folds.open')) if (other !== group) { other.classList.remove('open'); other.querySelector('.foot-tap').setAttribute('aria-expanded', 'false'); } });
  }
})();
