/* Themed drop-down menus. Every <select class="field"> keeps working as before; this only replaces how it looks and opens.
Set option.picture = () => node, or option.note = 'text', to add a picture or a note to a row. Without this script the plain menu shows. */
(function () {
  'use strict';
  const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'), done = new WeakSet(), LONG = 10; let shut = null, serial = 0;
  const make = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; return node; };
  function enhance(select) {
    if (done.has(select) || select.multiple || select.size > 1) return; done.add(select);
    const id = 'menu-' + ++serial, button = make('button', select.className + ' pm-button'), face = make('span', 'pm-face'); button.type = 'button'; button.append(face);
    button.setAttribute('role', 'combobox'); button.setAttribute('aria-haspopup', 'listbox'); button.setAttribute('aria-expanded', 'false'); button.setAttribute('aria-controls', id);
    const caption = (select.getAttribute('aria-label') || select.closest('label')?.querySelector('span')?.textContent || select.closest('label')?.firstChild?.textContent || '').trim();
    const sync = () => { const text = select.selectedOptions[0]?.textContent || ''; face.textContent = text; button.setAttribute('aria-label', caption ? caption + ': ' + text : text); button.disabled = select.disabled; button.hidden = select.hidden; };
    select.before(button); select.classList.add('pm-native'); select.tabIndex = -1; select.setAttribute('aria-hidden', 'true');
    Object.defineProperty(select, 'value', { configurable: true, get() { return native.get.call(this); }, set(value) { native.set.call(this, value); sync(); } });
    new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'disabled'] }); select.addEventListener('change', sync); select.addEventListener('focus', () => button.focus()); sync();
    let typed = '', timer;
    const choices = () => [...select.options].filter(option => !option.disabled && !(option.value === '' && /^pick /i.test(option.textContent)));
    const choose = option => { shut?.(true); if (native.get.call(select) === option.value) return; select.value = option.value; select.dispatchEvent(new Event('input', { bubbles: true })); select.dispatchEvent(new Event('change', { bubbles: true })); };
    const open = () => {
      if (shut) shut(); const all = choices(), box = make('div', 'pm-menu en'), list = make('ul', 'pm-list'), find = all.length > LONG ? make('input', 'field') : null; let rows = [], at = -1;
      list.id = id; list.setAttribute('role', 'listbox'); if (caption) list.setAttribute('aria-label', caption); list.tabIndex = -1; if (find) { find.type = 'search'; find.placeholder = 'Search'; find.autocomplete = 'off'; find.setAttribute('aria-label', 'Search this menu'); find.setAttribute('aria-controls', id); box.append(find); } box.append(list);
      const mark = (i, scroll = true) => { rows[at]?.classList.remove('at'); at = Math.max(0, Math.min(rows.length - 1, i)); const row = rows[at]; if (!row) return; row.classList.add('at'); for (const node of [button, list, find]) node?.setAttribute('aria-activedescendant', row.id); if (scroll) { if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop; else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight; } };
      const fill = () => {
        const words = (find?.value ?? '').trim().toLowerCase(), shown = all.filter(option => option.textContent.toLowerCase().includes(words)); at = -1;
        rows = shown.map((option, i) => { const row = make('li'), text = make('span', 'pm-text', option.textContent); row.id = id + '-' + i; row.setAttribute('role', 'option'); const mine = option.selected; row.setAttribute('aria-selected', String(mine)); if (option.picture) row.append(option.picture()); row.append(text); if (option.note) row.append(make('small', '', option.note)); row.addEventListener('click', () => choose(option)); row.addEventListener('pointermove', () => { if (at !== i) mark(i, false); }); row.option = option; return row; });
        list.replaceChildren(...(rows.length ? rows : [make('li', 'pm-none', 'Nothing matches.')])); mark(Math.max(0, words ? 0 : rows.findIndex(row => row.option.selected)));
      };
      const place = () => { const r = button.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) { shut?.(); return; } const under = innerHeight - r.bottom - 12, over = r.top - 12, down = under >= Math.min(320, box.scrollHeight) || under >= over, wide = Math.min(innerWidth - 16, Math.max(r.width, 180)); box.style.width = wide + 'px'; box.style.left = Math.max(8, Math.min(r.left, innerWidth - wide - 8)) + 'px'; box.style.maxHeight = Math.min(420, down ? under : over) + 'px'; box.style.top = down ? r.bottom + 4 + 'px' : 'auto'; box.style.bottom = down ? 'auto' : innerHeight - r.top + 4 + 'px'; };
      const outside = event => { if (!box.contains(event.target) && !button.contains(event.target)) shut?.(); };
      shut = back => { shut = null; box.remove(); button.setAttribute('aria-expanded', 'false'); button.removeAttribute('aria-activedescendant'); removeEventListener('scroll', place, true); removeEventListener('resize', place); removeEventListener('pointerdown', outside, true); if (back) button.focus({ preventScroll: true }); };
      box.addEventListener('focusout', event => { if (event.relatedTarget && !box.contains(event.relatedTarget) && event.relatedTarget !== button) shut?.(); });
      function typeAhead(event) {
        if (find || event.key.length !== 1) return;
        clearTimeout(timer); typed += event.key.toLowerCase(); timer = setTimeout(() => { typed = ''; }, 700); const i = rows.findIndex(row => row.option.textContent.toLowerCase().startsWith(typed)); if (i >= 0) mark(i);
      }
      function move(event) {
        const steps = new Map([['ArrowDown', 1], ['ArrowUp', -1], ['PageDown', 8], ['PageUp', -8]]);
        const step = steps.get(event.key);
        if (step) mark(at + step);
        else if (event.target === find) return false;
        else if (event.key === 'Home') mark(0);
        else if (event.key === 'End') mark(rows.length - 1);
        else return false;
        return true;
      }
      box.addEventListener('keydown', event => {
        if (move(event)) event.preventDefault();
        else if (event.key === 'Enter' || event.key === ' ' && event.target !== find) {
          event.preventDefault();
          if (rows[at]) choose(rows[at].option);
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          shut?.(true);
        } else if (event.key === 'Tab') shut?.(true);
        else typeAhead(event);
      });
      find?.addEventListener('input', () => { fill(); place(); });
      document.body.append(box); fill(); place(); mark(at); button.setAttribute('aria-expanded', 'true'); addEventListener('scroll', place, true); addEventListener('resize', place); addEventListener('pointerdown', outside, true);
      (find && !matchMedia('(pointer:coarse)').matches ? find : list).focus({ preventScroll: true });              // on a phone the keyboard stays down until asked for
    };
    button.addEventListener('click', event => { event.preventDefault(); if (button.getAttribute('aria-expanded') === 'true') shut?.(true); else open(); });
    button.addEventListener('keydown', event => { if (/^Arrow(Up|Down)$/.test(event.key)) { event.preventDefault(); open(); } });
  }
  const sweep = root => { if (root.matches?.('select.field')) enhance(root); root.querySelectorAll?.('select.field').forEach(enhance); };
  sweep(document); new MutationObserver(list => { for (const change of list) for (const node of change.addedNodes) sweep(node); }).observe(document.body, { childList: true, subtree: true });
})();
