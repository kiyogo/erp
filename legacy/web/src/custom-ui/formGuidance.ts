interface Choice {
  value: unknown;
  disabled?: boolean;
}

export function onlyChoice(options: Choice[], current: unknown) {
  if (current != null && current !== '') return;
  let choice: string | number | undefined;
  for (const { value, disabled } of options) {
    if (disabled || value == null || value === '') continue;
    if (typeof value === 'string' ? !value.trim() : typeof value !== 'number' || !Number.isFinite(value)) return;
    if (choice !== undefined) return;
    choice = value as string | number;
  }
  return choice;
}

export function canFillList(name: unknown) {
  return ['unit', 'category', 'department', 'currency', 'position', 'project'].includes(String(name));
}

export function revealCollapsedAncestors(element: HTMLElement): boolean {
  let revealed = false;
  let node: HTMLElement | null = element;
  while (node) {
    if (node.tagName === 'DETAILS' && !(node as HTMLDetailsElement).open) {
      (node as HTMLDetailsElement).open = true;
      revealed = true;
    }
    if (node.hidden) {
      node.hidden = false;
      revealed = true;
    }
    const role = node.getAttribute('role');
    if (role === 'tabpanel' && node.id) {
      const owner = node.ownerDocument?.querySelector<HTMLElement>(
        `[role="tab"][aria-controls="${CSS?.escape ? CSS.escape(node.id) : node.id}"]`,
      );
      if (owner && owner.getAttribute('aria-selected') !== 'true') {
        owner.click();
        revealed = true;
      }
    }
    if (node.classList.contains('ant-tabs-tabpane') && !node.classList.contains('ant-tabs-tabpane-active')) {
      const key = node.getAttribute('data-node-key') || node.id;
      const tabBtn = key
        ? node.closest('.ant-tabs')?.querySelector<HTMLElement>(`[role="tab"][data-node-key="${key}"], [role="tab"][aria-controls="${key}"]`)
        : null;
      if (tabBtn) {
        tabBtn.click();
        revealed = true;
      }
    }
    node = node.parentElement;
  }
  return revealed;
}

export function focusFirstError(form: HTMLFormElement) {
  const invalidItems = Array.from(form.querySelectorAll<HTMLElement>('.ant-form-item[data-invalid]'))
    .filter((item) => item.closest('form') === form);
  if (!invalidItems.length) return;
  // Prefer already-visible error first; if only hidden/collapsed errors exist, expand their tab/details.
  const target = invalidItems.find((item) => item.getClientRects().length > 0) || invalidItems[0];
  if (!target.getClientRects().length) {
    revealCollapsedAncestors(target);
  }
  const focusControl = () => {
    const control = target.querySelector<HTMLElement>(
      'input:not([disabled],[type=hidden]),textarea:not([disabled]),select:not([disabled]),.ant-select:not(.ant-select-disabled),[tabindex="0"]',
    );
    target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    control?.focus({ preventScroll: true });
  };
  if (target.getClientRects().length) focusControl();
  else window.setTimeout(focusControl, 0);
}
