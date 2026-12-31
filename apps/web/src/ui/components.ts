/** Shared behaviours for static markup and dynamically mounted game controls. */
export function syncChoices(root: ParentNode) {
  for (const b of root.querySelectorAll<HTMLButtonElement>('.ui-choice > button, .ui-multi > button, .ui-swatch, .ui-item')) {
    const selected = String(b.classList.contains('active'));
    const role = b.parentElement?.getAttribute('role');
    if (role === 'tablist' || role === 'listbox') {
      b.setAttribute('role', role === 'tablist' ? 'tab' : 'option');
      b.setAttribute('aria-selected', selected);
    } else if (role === 'radiogroup') {
      b.setAttribute('role','radio');
      b.setAttribute('aria-checked',selected);
    } else b.setAttribute('aria-pressed', selected);
  }
}

export function mountControls() {
  syncChoices(document);
  // Existing screens render new buttons or change selection without remounting their container.
  const observer = new MutationObserver(records => {
    const roots = new Set<HTMLElement>();
    for (const {target,type} of records) {
      if (!(target instanceof HTMLElement)) continue;
      if (type === 'attributes' && !target.matches('.ui-choice > button,.ui-multi > button,.ui-item,.ui-swatch')) continue;
      const root = type === 'attributes' ? target.parentElement : target;
      if (root) roots.add(root);
    }
    roots.forEach(syncChoices);
  });
  document.querySelectorAll('#titleModalBackdrop,#characterWorkbench,#backpackModal,#menu').forEach(el =>
    observer.observe(el,{childList:true,subtree:true,attributeFilter:['class']}));
}

let timer = 0;
export function dismissToast() {
  window.clearTimeout(timer);
  document.getElementById('toast')!.hidden = true;
}
export function showToast(message: string, duration = 2400) {
  const el = document.getElementById('toast')!;
  el.textContent = message;
  el.hidden = false;
  el.getAnimations().forEach(a => { a.currentTime = 0; });
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { el.hidden = true; },duration);
}

export function confirmAction(title: string, detail: string, label: string): Promise<boolean> {
  const dialog = document.getElementById('uiConfirm') as HTMLDialogElement;
  if (dialog.open) return Promise.resolve(false);
  dialog.querySelector('h2')!.textContent = title;
  dialog.querySelector('p')!.textContent = detail;
  dialog.querySelector('button[value="accept"]')!.textContent = label;
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), {once:true});
    dialog.showModal();
  });
}
