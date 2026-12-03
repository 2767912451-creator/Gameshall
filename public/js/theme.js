'use strict';

(() => {
  const themes = {
    party: '欢乐派对',
    beach: '海边夏日',
    arcade: '复古街机',
    forest: '森林',
  };
  const root = document.documentElement;
  const storageKey = 'gh_theme';

  function apply(theme) {
    root.dataset.theme = Object.prototype.hasOwnProperty.call(themes, theme) ? theme : 'party';
    return root.dataset.theme;
  }

  try {
    apply(localStorage.getItem(storageKey));
  } catch (error) {
    apply('party');
  }
  document.addEventListener('DOMContentLoaded', () => {
    const mount = document.querySelector('[data-theme-switch]');
    if (!mount) return;
    const control = document.createElement('label');
    control.className = 'theme-control';
    const label = document.createElement('span');
    label.className = 'visually-hidden';
    label.textContent = '切换背景主题';
    const select = document.createElement('select');
    for (const [value, name] of Object.entries(themes)) {
      select.add(new Option(name, value, false, value === root.dataset.theme));
    }
    select.addEventListener('change', () => {
      const theme = apply(select.value);
      try { localStorage.setItem(storageKey, theme); } catch (error) { /* 当前页面仍可切换 */ }
    });
    window.addEventListener('storage', event => {
      if (event.key === storageKey) select.value = apply(event.newValue);
    });
    control.append(label, select);
    mount.append(control);
  });
})();
