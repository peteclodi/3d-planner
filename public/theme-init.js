(() => {
  const STORAGE_KEY = '3d-planner-theme';
  const VALID = { system: true, light: true, dark: true };
  let mode = 'system';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored && VALID[stored]) {
      mode = stored;
    }
  } catch {
    mode = 'system';
  }
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') {
    root.dataset.theme = mode;
  } else {
    delete root.dataset.theme;
  }
})();
