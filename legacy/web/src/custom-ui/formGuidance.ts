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

export function focusFirstError(form: HTMLFormElement) {
  for (const item of form.querySelectorAll<HTMLElement>('.ant-form-item[data-invalid]')) {
    if (item.closest('form') !== form || !item.getClientRects().length) continue;
    const control = item.querySelector<HTMLElement>(
      'input:not([disabled],[type=hidden]),textarea:not([disabled]),select:not([disabled]),.ant-select:not(.ant-select-disabled),[tabindex="0"]',
    );
    item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    control?.focus({ preventScroll: true });
    return;
  }
}
