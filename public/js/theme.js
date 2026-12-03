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
  const muteKey = 'gh_mute';
  let muted = false;
  let audioCtx = null;

  try {
    muted = localStorage.getItem(muteKey) === '1';
  } catch (e) { muted = false; }

  function getCtx() {
    if (muted) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      try { audioCtx = new AC(); } catch (e) { return null; }
    }
    if (audioCtx.state === 'suspended') {
      try { audioCtx.resume(); } catch (e) {}
    }
    return audioCtx;
  }

  function tone(freq, dur, type = 'sine', gain = 0.08, delay = 0, slideTo) {
    const ctx = getCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + dur);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gain, now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch (e) {}
  }

  window.SFX = {
    isMuted: () => muted,
    click: () => tone(560, 0.055, 'triangle', 0.05, 0, 380),
    move: () => tone(330, 0.075, 'triangle', 0.07, 0, 180),
    notice: () => { tone(587.33, 0.09, 'sine', 0.06, 0); tone(880, 0.14, 'sine', 0.06, 0.08); },
    boom: () => tone(150, 0.22, 'sawtooth', 0.08, 0, 42),
    win: () => {
      tone(523.25, 0.12, 'triangle', 0.07, 0);
      tone(659.25, 0.12, 'triangle', 0.07, 0.09);
      tone(783.99, 0.14, 'triangle', 0.07, 0.18);
      tone(1046.5, 0.28, 'sine', 0.08, 0.27);
    },
  };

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
    const wrap = document.createElement('div');
    wrap.className = 'theme-wrap';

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
      window.SFX.click();
    });
    window.addEventListener('storage', event => {
      if (event.key === storageKey) select.value = apply(event.newValue);
    });
    control.append(label, select);

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'mute-btn';
    const syncMuteUI = () => {
      muteBtn.textContent = muted ? '🔇' : '🔊';
      muteBtn.title = muted ? '点击开启音效' : '点击关闭音效';
      muteBtn.setAttribute('aria-pressed', String(muted));
    };
    syncMuteUI();
    muteBtn.addEventListener('click', () => {
      muted = !muted;
      try { localStorage.setItem(muteKey, muted ? '1' : '0'); } catch (e) {}
      syncMuteUI();
      if (!muted) window.SFX.click();
    });

    wrap.append(control, muteBtn);
    mount.append(wrap);
  });
})();
