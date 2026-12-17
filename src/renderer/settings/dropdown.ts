interface Choice { value: string; label: string }

/** A single-select list in the top layer. Focus stays on the button while the active
 * option follows the keyboard, so Tab moves on to the next control in the form. */
export function dropdown(parent: HTMLElement, id: string, label: string, options: Choice[], value: string, change: (v: string) => void) {
  const button = document.createElement('button');
  const menu = document.createElement('div');
  menu.id = id + '-options';
  menu.className = 'choices';
  menu.popover = 'auto';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', label);
  button.type = 'button';
  button.id = id;
  button.className = 'choice';
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-controls', menu.id);
  button.setAttribute('aria-expanded', 'false');
  button.popoverTargetElement = menu;

  let current = Math.max(0, options.findIndex(item => item.value === value));
  let active = current, query = '', lastKey = 0;
  let listeners: AbortController | undefined;
  const items = options.map((o, index) => {
    const row = document.createElement('div');
    row.id = menu.id + '-' + index;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(index === current));
    row.textContent = o.label;
    row.onpointerdown = e => e.preventDefault();
    row.onclick = () => select(index);
    menu.append(row);
    return row;
  });
  const isOpen = () => menu.matches(':popover-open');

  function update(index: number) {
    items[current].setAttribute('aria-selected', 'false');
    current = index;
    items[index].setAttribute('aria-selected', 'true');
    button.textContent = options[index].label;
  }
  function select(index: number) {
    menu.hidePopover();
    button.focus({ preventScroll: true });
    if (current === index) return;
    update(index);
    change(options[index].value);
  }
  function highlight(index: number) {
    items[active].classList.remove('active');
    active = Math.max(0, Math.min(index, items.length - 1));
    items[active].classList.add('active');
    button.setAttribute('aria-activedescendant', items[active].id);
    items[active].scrollIntoView({ block: 'nearest' });
  }
  function place() {
    const box = button.getBoundingClientRect();
    const below = innerHeight - box.bottom, above = box.top;
    const up = below < 300 && above > below;
    const width = Math.min(innerWidth - 24, Math.max(box.width, 286));
    menu.style.width = width + 'px';
    menu.style.left = Math.max(12, Math.min(innerWidth - width - 12, box.right - width)) + 'px';
    menu.style.maxHeight = Math.min(336, Math.max(60, (up ? above : below) - 18)) + 'px';
    menu.style.top = up ? 'auto' : box.bottom + 5 + 'px';
    menu.style.bottom = up ? innerHeight - box.top + 5 + 'px' : 'auto';
    menu.style.transformOrigin = up ? 'bottom right' : 'top right';
  }

  menu.addEventListener('beforetoggle', e => {
    const opening = e.newState === 'open';
    listeners?.abort();
    query = '';
    button.setAttribute('aria-expanded', String(opening));
    if (!opening) {
      button.removeAttribute('aria-activedescendant');
      return;
    }
    place();
    listeners = new AbortController();
    const { signal } = listeners;
    window.addEventListener('resize', place, { signal });
    window.addEventListener('scroll', event => {
      if (event.target !== menu && isOpen()) menu.hidePopover();
    }, { signal, capture: true });
    button.focus({ preventScroll: true });
    items[active].classList.remove('active');
    active = current;
    queueMicrotask(() => { if (isOpen()) highlight(active); });
  });
  button.onkeydown = e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Tab') {
      if (isOpen()) menu.hidePopover();
      return;
    }
    const open = isOpen();
    const typing = e.key.length === 1 && (e.key !== ' ' || (query && e.timeStamp - lastKey < 900));
    if (e.key === 'Escape') {
      if (!open) return;
      menu.hidePopover();
    } else if (e.key === 'Enter' || (e.key === ' ' && !typing)) {
      if (open) select(active);
      else menu.showPopover();
    } else if (typing || ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      if (!open) menu.showPopover();
      if (typing) {
        query = (e.timeStamp - lastKey > 900 ? '' : query) + e.key.toLowerCase();
        lastKey = e.timeStamp;
        const index = options.findIndex(o => o.label.toLowerCase().startsWith(query));
        if (index >= 0) highlight(index);
      } else {
        const offsets: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -9, PageDown: 9 };
        highlight(e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : active + offsets[e.key]);
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  update(current);
  parent.append(button, menu);
  return button;
}
