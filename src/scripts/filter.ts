// Live search for the catalogue and the elastomer guide: rows carry data-text (lower case) and optionally data-family.
function setup(root: HTMLElement): void {
  const input = root.querySelector<HTMLInputElement>('[data-filter-input]');
  const rows = [...root.querySelectorAll<HTMLElement>('[data-text]')];
  const count = root.querySelector<HTMLElement>('[data-filter-count]');
  const none = root.querySelector<HTMLElement>('[data-filter-none]');
  let family = '';
  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const apply = () => {
    const words = norm(input?.value ?? '').split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const row of rows) {
      const ok = (!family || row.dataset.family === family) && words.every((w) => (row.dataset.text ?? '').includes(w));
      row.hidden = !ok;
      if (ok) shown++;
    }
    if (count) count.textContent = (count.dataset.template ?? '{n}').replace('{n}', String(shown));
    if (none) none.hidden = shown > 0;
  };
  input?.addEventListener('input', apply);
  root.querySelectorAll<HTMLElement>('[data-filter-family]').forEach((btn) => {
    btn.addEventListener('click', () => {
      family = btn.dataset.filterFamily ?? '';
      root.querySelectorAll<HTMLElement>('[data-filter-family]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      apply();
    });
  });
  // A family named in the address (catalogue/#stoppers, as linked from the home page) is selected on arrival,
  // and again when only that part of the address changes (back / forward).
  const fromHash = (): boolean => {
    const hash = decodeURIComponent(location.hash.slice(1));
    const preset = hash ? root.querySelector<HTMLElement>(`[data-filter-family="${CSS.escape(hash)}"]`) : null;
    preset?.click();
    return Boolean(preset);
  };
  if (!fromHash()) apply();
  window.addEventListener('hashchange', fromHash);
}
document.querySelectorAll<HTMLElement>('[data-filter]').forEach(setup);

// A catalogue row opens its product wherever it is clicked (the name stays a normal link for keyboards and readers).
document.querySelectorAll<HTMLElement>('tr[data-href]').forEach((row) => {
  row.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a, button, input, select, label') || window.getSelection()?.toString()) return;
    const url = row.dataset.href!;
    if (e.metaKey || e.ctrlKey) window.open(url, '_blank');
    else location.href = url;
  });
});
