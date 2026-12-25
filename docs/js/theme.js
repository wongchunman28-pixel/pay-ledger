// Light or dark. A plain script in the head, so the choice is in place before the first paint.
(() => {
  const KEY = 'pay-ledger-theme'; // other apps share this web address, and so this storage
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  let choice = 'auto';
  try { choice = localStorage.getItem(KEY) ?? 'auto'; } catch { /* storage is off: follow the system */ }
  const apply = () => {
    const now = choice === 'light' || choice === 'dark' ? choice : system.matches ? 'dark' : 'light';
    root.dataset.theme = now;
    document.querySelector('meta[name=theme-color]').content = now === 'dark' ? '#000000' : '#efeff4';
  };
  window.theme = {
    get choice() { return choice; },
    set(next) {
      choice = next;
      try { localStorage.setItem(KEY, next); } catch { /* lasts until the app closes */ }
      apply();
    },
  };
  system.addEventListener('change', apply);
  apply();
})();
