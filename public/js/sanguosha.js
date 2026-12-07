'use strict';

(function () {
  const SUIT_SYM = { s: '♠', h: '♥', c: '♣', d: '♦' };
  const RANK_LABEL = { 1: 'A', 11: 'J', 12: 'Q', 13: 'K' };
  const KINGDOM_CLASS = { '蜀': 'k-shu', '魏': 'k-wei', '吴': 'k-wu', '群': 'k-qun' };

  const CARD_TIPS = {
    sha: '对攻击范围内1名角色造成1点伤害',
    sha_fire: '火焰属性杀，对藤甲/连环角色生效',
    sha_thunder: '雷电属性杀，触发铁索连环传导',
    shan: '抵消对你使用的【杀】或【万箭齐发】',
    tao: '回复1点体力，或拯救濒死角色',
    jiu: '饮下后本回合下张杀伤害+1；濒死自救+1血',
    wuzhong: '出牌阶段使用，摸2张牌',
    guohe: '弃置任意1名其他角色1张牌',
    shunshou: '获得距离1内其他角色1张牌',
    juedou: '令1名角色与你轮流打杀，先不出者掉1血',
    nanman: '除你外全体需打杀，否则掉1血',
    wanjian: '除你外全体需打闪，否则掉1血',
    taoyuan: '所有受伤角色各回复1点体力',
    wugu: '亮出牌各取1张',
    jiedao: '令1名持武器角色对其攻击范围内另1人出杀',
    huogong: '展示对方1牌，若你弃同花色则造成1点火焰伤',
    tiesuo: '横置/重置1-2名角色，或重铸摸1牌',
    wuxie: '抵消即将生效的锦囊牌',
    lebu: '判定非红桃则跳过出牌阶段',
    bingliang: '判定非梅花则跳过摸牌阶段',
    shandian: '黑桃2-9受到3点雷电伤害',
  };

  let state = null;
  let selectedUids = [];
  let selectedTargets = [];

  const $ = (id) => document.getElementById(id);

  function fmtCard(c) {
    if (!c) return '';
    const r = RANK_LABEL[c.rank] || c.rank;
    return (SUIT_SYM[c.suit] || '') + r + ' ' + c.name;
  }

  function sendAct(payload) {
    Net.send('action', payload);
  }

  function clearSel() {
    selectedUids = [];
    selectedTargets = [];
  }

  function hpIcons(hp, maxHp) {
    let html = '';
    const total = Math.max(maxHp, hp, 1);
    for (let i = 0; i < total; i++) {
      const cls = i < hp ? (hp <= 1 ? 'sgs-magatama low' : 'sgs-magatama') : 'sgs-magatama empty';
      html += '<span class="' + cls + '"></span>';
    }
    html += ' <small style="color:var(--muted)">' + hp + '/' + maxHp + '</small>';
    return html;
  }

  function toggleUid(uid) {
    const idx = selectedUids.indexOf(uid);
    if (idx >= 0) selectedUids.splice(idx, 1);
    else selectedUids.push(uid);
    render();
  }

  function toggleTarget(seat) {
    const idx = selectedTargets.indexOf(seat);
    if (idx >= 0) selectedTargets.splice(idx, 1);
    else selectedTargets.push(seat);
    render();
  }

  function calcDistance(a, b, players) {
    if (!a || !b || a.seat === b.seat) return 0;
    const alive = players.filter(p => p.alive);
    const ia = alive.findIndex(p => p.seat === a.seat);
    const ib = alive.findIndex(p => p.seat === b.seat);
    if (ia < 0 || ib < 0) return 99;
    const d1 = (ib - ia + alive.length) % alive.length;
    const d2 = (ia - ib + alive.length) % alive.length;
    let dist = Math.min(d1, d2);
    if (a.equips && a.equips.horseMinus) dist -= 1;
    if (a.hero && a.hero.id === 'machao') dist -= 1;
    if (b.equips && b.equips.horsePlus) dist += 1;
    return Math.max(1, dist);
  }

  function renderStatusBar() {
    if (!state) return;
    const turnP = state.players.find(p => p.seat === state.turnSeat);
    const roleStr = state.yourRole ? (state.yourRole.emoji + ' ' + state.yourRole.name) : '';
    const wait = state.waitingLabel || (turnP ? ('当前回合：[' + turnP.no + '号] ' + turnP.name) : '');
    $('statusbar').innerHTML =
      '<span><b>第 ' + state.round + ' 轮</b> · 牌堆剩 <b>' + state.deckCount + '</b> 张</span>' +
      '<span>你的身份：<b>' + roleStr + '</b></span>' +
      '<span style="color:#d97706;font-weight:700">' + wait + '</span>';
  }

  function renderHeroPick() {
    const panel = $('hero-pick-panel');
    if (state.phase !== 'hero_pick' || !state.heroChoices) {
      panel.style.display = 'none';
      return;
    }
    panel.style.display = 'block';
    $('pick-role-badge').textContent = (state.yourRole.emoji || '') + ' 本局身份：' + state.yourRole.name;
    const grid = $('hero-pick-grid');
    grid.innerHTML = '';
    state.heroChoices.forEach((h) => {
      const btn = document.createElement('button');
      btn.className = 'sgs-hero-pick';
      const kCls = KINGDOM_CLASS[h.kingdom] || 'k-qun';
      btn.innerHTML =
        '<div class="h-top"><span><span class="sgs-k-tag ' + kCls + '">' + h.kingdom + '</span> ' + h.name + '</span><span>❤️ ' + h.maxHp + '血</span></div>' +
        '<div class="h-skill"><b>【' + h.skillName + '】</b>' + h.desc + '</div>';
      btn.onclick = () => {
        clearSel();
        sendAct({ pickHero: h.id });
      };
      grid.appendChild(btn);
    });
  }

  function renderSeats() {
    const wrap = $('sgs-seats');
    wrap.innerHTML = '';
    const me = state.players.find(p => p.seat === state.yourSeat);
    const others = state.players.filter(p => p.seat !== state.yourSeat);
    others.forEach((p) => {
      const div = document.createElement('div');
      const isTurn = p.seat === state.turnSeat && p.alive;
      const isSel = selectedTargets.includes(p.seat);
      div.className = 'sgs-seat' + (!p.alive ? ' dead' : '') + (isTurn ? ' active-turn' : '') + (isSel ? ' selected' : '');
      const dist = me && p.alive ? calcDistance(me, p, state.players) : '-';
      const hName = p.hero ? ('<span class="sgs-k-tag ' + (KINGDOM_CLASS[p.hero.kingdom] || 'k-qun') + '">' + p.hero.kingdom + '</span> ' + p.hero.name) : '选将中…';
      const rText = p.roleInfo ? '<span class="sgs-badge role">' + p.roleInfo.emoji + p.roleInfo.name + '</span>' : '<span class="sgs-badge">身份未知</span>';
      const eqBadges = Object.values(p.equips || {}).filter(Boolean).map(e => '<span class="sgs-badge">🛡️' + e.name + '</span>').join('');
      const jgBadges = (p.judges || []).map(j => '<span class="sgs-badge warn">⏳' + j.name + '</span>').join('');
      const chainBadge = p.chained ? '<span class="sgs-badge chain">⛓️连环</span>' : '';
      div.innerHTML =
        '<div class="sgs-seat-top">' +
          '<span class="sgs-seat-name">[' + p.no + '号] ' + p.name + (p.isBot ? ' 🤖' : '') + '</span>' +
          rText +
        '</div>' +
        '<div style="font-size:13px;font-weight:700">' + hName + ' <small style="color:var(--muted);font-weight:400">距离 ' + dist + '</small></div>' +
        '<div class="sgs-hp-row">' + (p.alive ? hpIcons(p.hp, p.maxHp) : '<span style="color:#ef4444;font-weight:700">💀 已阵亡</span>') + '</div>' +
        '<div class="sgs-meta-badges">' +
          '<span class="sgs-badge">🃏手牌 ' + p.handCount + '</span>' +
          chainBadge + eqBadges + jgBadges +
        '</div>';
      if (p.alive) {
        div.onclick = () => toggleTarget(p.seat);
      }
      wrap.appendChild(div);
    });
  }

  function renderPrompt() {
    const box = $('sgs-prompt');
    const pr = state.promptForMe;
    const me = state.players.find(p => p.seat === state.yourSeat);
    if (!pr) {
      box.innerHTML =
        '<div class="sgs-prompt-head">' +
          '<span class="sgs-prompt-title">⏳ ' + (state.waitingLabel || '牌局进行中…') + '</span>' +
        '</div>' +
        '<div class="sgs-prompt-msg">请观察场上身份与装备变化，等待你的响应时机。</div>';
      return;
    }

    if (pr.kind === 'play') {
      const selCards = selectedUids.map(u => state.yourHand.find(c => c.uid === u)).filter(Boolean);
      const tgtNames = selectedTargets.map(s => {
        const tp = state.players.find(p => p.seat === s);
        return tp ? ('[' + tp.no + '号]' + tp.name) : '';
      }).filter(Boolean);

      let btns = '';
      if (selCards.length === 1) {
        const c = selCards[0];
        btns += '<button class="primary" data-act="play-one">打出【' + c.name + '】</button>';
        if (c.key === 'tiesuo') {
          btns += '<button data-act="reforge">重铸铁索(摸1牌)</button>';
        }
        if (me && me.equips && me.equips.weapon && me.equips.weapon.key === 'zhuque' && c.key === 'sha') {
          btns += '<button data-act="play-fire">朱雀火杀</button>';
        }
        if (me && me.hero && me.hero.id === 'ganning' && c.color === 'black') {
          btns += '<button data-act="qixi">奇袭当过河拆桥</button>';
        }
        if (me && me.hero && me.hero.id === 'daqiao' && c.suit === 'd') {
          btns += '<button data-act="guose">国色当乐不思蜀</button>';
        }
      }
      if (selCards.length === 2) {
        if (me && me.equips && me.equips.weapon && me.equips.weapon.key === 'zhangba') {
          btns += '<button class="primary" data-act="zhangba">丈八蛇矛(2牌当杀)</button>';
        }
        if (me && me.hero && me.hero.id === 'yuanshao' && selCards[0].suit === selCards[1].suit) {
          btns += '<button class="primary" data-act="luanji">袁绍【乱击】当万箭</button>';
        }
      }

      // 主动武将技能栏
      if (me && me.hero) {
        const hid = me.hero.id;
        if (hid === 'huanggai') btns += '<button data-skill="kurou">🩸 苦肉(-1血摸2牌)</button>';
        if (hid === 'sunquan' && selectedUids.length >= 1) btns += '<button data-skill="zhiheng">⚖️ 制衡(弃' + selectedUids.length + '摸' + selectedUids.length + ')</button>';
        if (hid === 'liubei' && selectedUids.length >= 1 && selectedTargets.length === 1) btns += '<button data-skill="rende">🤝 仁德给牌</button>';
        if (hid === 'huatuo' && selectedUids.length === 1 && selectedTargets.length === 1) btns += '<button data-skill="qingnang">🌿 青囊回血</button>';
        if (hid === 'sunshangxiang' && selectedUids.length === 2 && selectedTargets.length === 1) btns += '<button data-skill="jieyin">💞 结姻各回1血</button>';
        if (hid === 'diaochan' && selectedUids.length === 1 && selectedTargets.length === 2) btns += '<button data-skill="lijian">💃 离间决斗</button>';
        if (hid === 'zhouyu' && selectedTargets.length === 1) btns += '<button data-skill="fanjian">🎭 反间猜花色</button>';
      }

      btns += '<button data-act="clear">清空选择</button>';
      btns += '<button style="background:#b91c1c;color:#fff;border-color:#991b1b" data-act="end-play">结束出牌</button>';

      box.innerHTML =
        '<div class="sgs-prompt-head">' +
          '<span class="sgs-prompt-title">⚡ 你的出牌阶段</span>' +
          '<span style="font-size:12px;color:var(--muted)">已选手牌 ' + selectedUids.length + ' 张' + (tgtNames.length ? (' · 已选目标：' + tgtNames.join('、')) : '') + '</span>' +
        '</div>' +
        '<div class="sgs-prompt-msg">先点击手牌，再按需要点击上方对应目标武将，最后点击执行按钮。</div>' +
        '<div class="sgs-prompt-btns">' + btns + '</div>';

      box.querySelectorAll('button').forEach((btn) => {
        btn.onclick = () => {
          const act = btn.dataset.act;
          const sk = btn.dataset.skill;
          if (act === 'clear') { clearSel(); render(); return; }
          if (act === 'end-play') { clearSel(); sendAct({ endPlay: true }); return; }
          if (act === 'play-one' && selectedUids[0]) {
            sendAct({ action: { uid: selectedUids[0], targets: selectedTargets.slice() } });
            clearSel();
          } else if (act === 'reforge' && selectedUids[0]) {
            sendAct({ action: { uid: selectedUids[0], reforge: true } });
            clearSel();
          } else if (act === 'play-fire' && selectedUids[0]) {
            sendAct({ action: { uid: selectedUids[0], targets: selectedTargets.slice(), asFire: true } });
            clearSel();
          } else if (act === 'qixi' && selectedUids[0]) {
            sendAct({ action: { uid: selectedUids[0], targets: selectedTargets.slice(), asTrick: 'guohe' } });
            clearSel();
          } else if (act === 'guose' && selectedUids[0]) {
            sendAct({ action: { uid: selectedUids[0], targets: selectedTargets.slice(), asTrick: 'lebu' } });
            clearSel();
          } else if (act === 'zhangba' && selectedUids.length === 2) {
            sendAct({ action: { zhangbaUids: selectedUids.slice(0, 2), targets: selectedTargets.slice() } });
            clearSel();
          } else if (act === 'luanji' && selectedUids.length === 2) {
            sendAct({ action: { luanjiUids: selectedUids.slice(0, 2) } });
            clearSel();
          } else if (sk) {
            sendAct({ action: { skill: sk, uids: selectedUids.slice(), targets: selectedTargets.slice() } });
            clearSel();
          }
        };
      });
      return;
    }

    if (pr.kind === 'wuxie') {
      const wxCards = state.yourHand.filter(c => c.key === 'wuxie');
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">✨ 无懈可击响应窗口</span></div>' +
        '<div class="sgs-prompt-msg">目标锦囊：【' + pr.trickName + '】 → ' + pr.targetLabel + '（当前：' + (pr.canceled ? '❌ 已抵消，可反无懈' : '✅ 生效中，可抵消') + '）</div>' +
        '<div class="sgs-prompt-btns">' +
          wxCards.map(c => '<button class="primary" data-wx="' + c.uid + '">打出 ' + fmtCard(c) + '</button>').join('') +
          '<button data-pass="1">不出无懈</button>' +
        '</div>';
      box.querySelectorAll('[data-wx]').forEach(b => {
        b.onclick = () => { clearSel(); sendAct({ wuxieUid: Number(b.dataset.wx) }); };
      });
      const passBtn = box.querySelector('[data-pass]');
      if (passBtn) passBtn.onclick = () => { clearSel(); sendAct({ passWuxie: true }); };
      return;
    }

    if (pr.kind === 'need_shan' || pr.kind === 'need_sha' || pr.kind === 'save_dying' || pr.kind === 'guicai' || pr.kind === 'qinglong_chase') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '（请点击下方1张对应手牌后确认，或点放弃）</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-confirm-card">打出所选手牌</button>' +
          '<button id="btn-skip-card">放弃 / 不出</button>' +
        '</div>';
      $('btn-confirm-card').onclick = () => {
        if (!selectedUids[0]) return;
        const uid = selectedUids[0];
        clearSel();
        sendAct({ uid });
      };
      $('btn-skip-card').onclick = () => { clearSel(); sendAct({}); };
      return;
    }

    if (pr.kind === 'discard') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '（已选 ' + selectedUids.length + ' / ' + pr.need + ' 张）</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-disc-ok">确认弃置</button>' +
        '</div>';
      $('btn-disc-ok').onclick = () => {
        if (selectedUids.length < pr.need) return;
        const uids = selectedUids.slice(0, pr.need);
        clearSel();
        sendAct({ uids });
      };
      return;
    }

    if (pr.kind === 'yesno') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-yes">是 / 发动</button>' +
          '<button id="btn-no">否 / 跳过</button>' +
        '</div>';
      $('btn-yes').onclick = () => { clearSel(); sendAct({ yes: true }); };
      $('btn-no').onclick = () => { clearSel(); sendAct({ yes: false }); };
      return;
    }

    if (pr.kind === 'wugu') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '</div>' +
        '<div class="sgs-wugu-pool">' +
          (pr.pool || []).map((c, idx) => '<button class="primary" data-pick="' + idx + '">' + fmtCard(c) + '</button>').join('') +
        '</div>';
      box.querySelectorAll('[data-pick]').forEach(b => {
        b.onclick = () => { clearSel(); sendAct({ pickIdx: Number(b.dataset.pick) }); };
      });
      return;
    }

    if (pr.kind === 'tuxi') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '（点击上方 1-2 名有手牌的武将，已选 ' + selectedTargets.length + '）</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-tuxi-ok">确认突袭</button>' +
          '<button id="btn-tuxi-no">不发动</button>' +
        '</div>';
      $('btn-tuxi-ok').onclick = () => { const t = selectedTargets.slice(0, 2); clearSel(); sendAct({ targets: t }); };
      $('btn-tuxi-no').onclick = () => { clearSel(); sendAct({ targets: [] }); };
      return;
    }

    if (pr.kind === 'fanjian_suit') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" data-suit="s">♠ 黑桃</button>' +
          '<button class="primary" data-suit="h">♥ 红桃</button>' +
          '<button class="primary" data-suit="c">♣ 梅花</button>' +
          '<button class="primary" data-suit="d">♦ 方块</button>' +
        '</div>';
      box.querySelectorAll('[data-suit]').forEach(b => {
        b.onclick = () => { clearSel(); sendAct({ suit: b.dataset.suit }); };
      });
      return;
    }

    if (pr.kind === 'ganglie') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-gl-disc">弃置 2 张手牌</button>' +
          '<button id="btn-gl-dmg">受到 1 点伤害</button>' +
        '</div>';
      $('btn-gl-disc').onclick = () => { clearSel(); sendAct({ discardTwo: true }); };
      $('btn-gl-dmg').onclick = () => { clearSel(); sendAct({ discardTwo: false }); };
      return;
    }

    if (pr.kind === 'cixiong') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-cx-disc">弃置 1 张手牌</button>' +
          '<button id="btn-cx-draw">让对方摸 1 张牌</button>' +
        '</div>';
      $('btn-cx-disc').onclick = () => { clearSel(); sendAct({ discard: true }); };
      $('btn-cx-draw').onclick = () => { clearSel(); sendAct({ discard: false }); };
      return;
    }

    if (pr.kind === 'liuli') {
      box.innerHTML =
        '<div class="sgs-prompt-head"><span class="sgs-prompt-title">' + pr.title + '</span></div>' +
        '<div class="sgs-prompt-msg">' + pr.msg + '（请选 1 张手牌 + 1 名上方角色）</div>' +
        '<div class="sgs-prompt-btns">' +
          '<button class="primary" id="btn-ll-ok">确认流离转移</button>' +
          '<button id="btn-ll-no">不转移</button>' +
        '</div>';
      $('btn-ll-ok').onclick = () => {
        if (!selectedUids[0] || selectedTargets[0] === undefined) return;
        const uid = selectedUids[0], target = selectedTargets[0];
        clearSel();
        sendAct({ uid, target });
      };
      $('btn-ll-no').onclick = () => { clearSel(); sendAct({}); };
    }
  }

  function renderMe() {
    const wrap = $('sgs-me');
    const me = state.players.find(p => p.seat === state.yourSeat);
    if (!me) { wrap.innerHTML = ''; return; }
    wrap.className = 'sgs-me' + (state.turnSeat === me.seat ? ' my-turn' : '');

    const heroBadge = me.hero
      ? ('<span class="sgs-k-tag ' + (KINGDOM_CLASS[me.hero.kingdom] || 'k-qun') + '">' + me.hero.kingdom + '</span> <b>' + me.hero.name + '</b>')
      : '<b>等待选将…</b>';
    const eq = me.equips || {};
    const slotText = (label, card) =>
      '<div class="sgs-equip-slot' + (card ? ' filled' : '') + '">' + label + '：' + (card ? ('<b>' + fmtCard(card) + '</b>') : '空') + '</div>';

    const judgesHtml = (me.judges || []).map(j => '<div class="sgs-equip-slot filled" style="border-color:#7c3aed">⏳ 判定：' + j.name + '</div>').join('');
    const chainHtml = me.chained ? '<div class="sgs-equip-slot filled" style="border-color:#0284c7">⛓️ 连环横置</div>' : '';

    const cardsHtml = (state.yourHand || []).map((c) => {
      const catCls = c.cat === 'equip' ? 'cat-equip' : (c.key === 'lebu' || c.key === 'bingliang' || c.key === 'shandian' ? 'cat-delay' : (c.cat === 'trick' ? 'cat-trick' : ''));
      const selCls = selectedUids.includes(c.uid) ? ' selected' : '';
      const suitCls = (c.color === 'red' || c.suit === 'h' || c.suit === 'd') ? 'red' : 'black';
      const tip = CARD_TIPS[c.key] || (c.cat === 'equip' ? '装备牌 · 增强属性' : '');
      return (
        '<button type="button" class="sgs-card ' + catCls + selCls + '" data-uid="' + c.uid + '">' +
          '<div class="sgs-card-suit ' + suitCls + '">' + (SUIT_SYM[c.suit] || '') + ' ' + (RANK_LABEL[c.rank] || c.rank) + '</div>' +
          '<div class="sgs-card-name">' + c.name + '</div>' +
          '<div class="sgs-card-desc">' + tip + '</div>' +
        '</button>'
      );
    }).join('');

    wrap.innerHTML =
      '<div class="sgs-me-head">' +
        '<div>' +
          '<div>[' + me.no + '号] ' + me.name + ' · ' + heroBadge + ' · ' + (state.yourRole ? state.yourRole.emoji + state.yourRole.name : '') + '</div>' +
          '<div class="sgs-me-skill">' + (me.hero ? ('【' + me.hero.skillName + '】' + me.hero.desc) : '') + '</div>' +
        '</div>' +
        '<div class="sgs-hp-row">' + (me.alive ? hpIcons(me.hp, me.maxHp) : '<span style="color:#ef4444;font-weight:800">💀 已阵亡</span>') + '</div>' +
      '</div>' +
      '<div class="sgs-zones">' +
        slotText('⚔️武器', eq.weapon) +
        slotText('🛡️防具', eq.armor) +
        slotText('🐎+1防御马', eq.horsePlus) +
        slotText('🐎-1进攻马', eq.horseMinus) +
        judgesHtml + chainHtml +
      '</div>' +
      '<div class="sgs-hand">' + (cardsHtml || '<span style="color:var(--muted);font-size:13px">当前手牌为空</span>') + '</div>';

    wrap.querySelectorAll('.sgs-card').forEach((cardBtn) => {
      cardBtn.onclick = () => toggleUid(Number(cardBtn.dataset.uid));
    });
  }

  function renderLogs() {
    const box = $('sgs-logs');
    box.innerHTML = (state.logs || []).map(l => '<div class="sgs-log-item">' + l + '</div>').join('');
    box.scrollTop = box.scrollHeight;
  }

  function render() {
    if (!state) return;
    renderStatusBar();
    renderHeroPick();
    renderSeats();
    renderPrompt();
    renderMe();
    renderLogs();
  }

  function init() {
    RoomUI.mount('roombar', 'sanguosha', () => {
      $('game-area').style.display = 'block';
    });

    Net.on('Gstate', (msg) => {
      if (msg.game !== 'sanguosha') return;
      state = msg;
      $('game-area').style.display = 'block';
      render();
    });

    Net.on('Gover', (msg) => {
      const m = $('over-modal');
      if (!m) return;
      $('over-title').textContent = msg.winner ? ('🏆 ' + msg.winner) : '⚔️ 战局终结';
      $('over-msg').textContent = msg.msg || msg.reason || '';
      m.style.display = 'flex';
    });
  }

  window.addEventListener('DOMContentLoaded', init);
})();
