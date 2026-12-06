'use strict';

(() => {
  let st = null;
  let revealRole = false;
  let multiTargets = [];

  const byId = id => document.getElementById(id);

  RoomUI.mount(byId('roombar'));
  Net.on('error', m => toast(m.msg || '出错', true));
  Net.on('Gerr', m => toast(m.msg || '操作无效', true));

  Net.on('Gstate', msg => {
    st = msg;
    byId('game-area').style.display = 'block';
    byId('roombar').style.display = 'none';
    multiTargets = [];
    render();
  });

  Net.on('Gover', m => {
    byId('over-title').textContent = m.winnerCamp === 'wolf' ? '🐺 狼人阵营获胜'
      : m.winnerCamp === 'lovers' ? '💘 第三方情侣获胜'
      : '☀️ 好人阵营获胜';
    byId('over-msg').textContent = m.msg || '';
    byId('over-modal').style.display = 'flex';
  });

  function pLabel(seat) {
    const p = st && st.players.find(x => x.seat === seat);
    return p ? p.no + '号 ' + p.name : '未知';
  }

  function renderStatus() {
    const phaseMap = {
      night: '🌙 夜晚行动',
      sheriff_signup: '🎖️ 警长上警',
      sheriff_speech: '🎙️ 警上发言',
      sheriff_vote: '🗳️ 竞选投票',
      day_speech: '💬 白天发言',
      day_vote: '🗳️ 白天放逐投票',
      shoot: '🔫 临终开枪',
      badge: '🎖️ 移交警徽',
      done: '🏆 对局结束',
    };
    const modeTag = st.mode === 'face' ? '⚖️ 面杀法官版' : '🌐 网杀自动法官';
    const sheriffTxt = st.sheriffSeat !== null && st.sheriffSeat !== undefined ? ' · 警长 ' + pLabel(st.sheriffSeat) : '';
    byId('statusbar').innerHTML =
      '<span><b>' + modeTag + '</b> · ' + escapeHtml(st.boardName) + '</span>' +
      '<span>第 <b>' + st.day + '</b> 天 · <span class="turn">' + (phaseMap[st.phase] || st.phase) + '</span>' + escapeHtml(sheriffTxt) + '</span>' +
      (st.isJudge ? '<span class="ww-badge god">你的身份：⚖️ 法官上帝</span>' : '');
  }

  function renderRoleCard() {
    const box = byId('ww-role-card');
    if (st.isJudge) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const role = st.yourRole;
    if (st.mode === 'online' && !revealRole) revealRole = true;
    const extras = [];
    if (st.openReveal) extras.push('📜 明牌局（出局亮牌）');
    if (st.yourLoverSeat !== null && st.yourLoverSeat !== undefined) extras.push('💘 情侣对象：' + pLabel(st.yourLoverSeat));
    if (st.yourMiracleGift) extras.push('✨ 奇迹赐福：' + st.yourMiracleGift);
    if (st.yourMechLearned) extras.push('🤖 已学习：' + pLabel(st.yourMechLearned.seat) + '（' + st.yourMechLearned.roleName + '）');
    if (role.id === 'wolf_crow') extras.push(st.yourCrowAwakened ? (st.yourCrowSlashUsed ? '🪶 已觉醒（绝杀已用）' : '🪶 已觉醒（含无视防御绝杀）') : '🔒 封印中（存活狼人＜3人解锁）');
    if (role.id === 'gargoyle') extras.push(st.yourGargoyleAwakened ? '🗿 已觉醒（接管狼刀）' : '🗿 未接刀（独立查验中）');
    if (role.id === 'alchemist') extras.push((st.yourHasAlchemistFog ? '未明之雾✓' : '未明之雾✗') + ' / ' + (st.yourHasAlchemistSave ? '法老解药✓' : '法老解药✗'));
    if (role.id === 'evil_knight') extras.push(st.yourEvilReflectUsed ? '🐴 反伤已触发' : '🐴 夜间反伤待机');
    if (st.yourGraveInfo) extras.push('⚰️ 昨放逐 ' + st.yourGraveInfo.no + '号【' + st.yourGraveInfo.campLabel + '】');

    box.innerHTML =
      '<div>' +
        '<div><b>你是 ' + st.yourNo + '号</b> · 状态：' + (st.yourAlive ? '存活' : '💀已出局') + '</div>' +
        '<div class="ww-role-secret' + (revealRole ? ' open' : '') + '">' +
          '<strong>' + escapeHtml(role.emoji + ' ' + role.name) + '</strong> — ' + escapeHtml(role.desc) +
          (extras.length ? '<div style="margin-top:4px;font-weight:700">' + escapeHtml(extras.join(' · ')) + '</div>' : '') +
        '</div>' +
      '</div>' +
      '<button type="button" id="ww-toggle-role" class="mini">' + (revealRole ? '🙈 遮住底牌' : '👁️ 查看身份') + '</button>';

    byId('ww-toggle-role').onclick = () => {
      revealRole = !revealRole;
      renderRoleCard();
    };
  }

  function renderSeats() {
    byId('ww-seats').innerHTML = st.players.map(p => {
      const isMe = !st.isJudge && p.seat === st.yourSeat;
      const isSpeaking = p.seat === st.speakingSeat;
      const isSheriff = p.seat === st.sheriffSeat;
      const badge = st.isJudge
        ? '<span class="ww-badge ' + escapeHtml(p.camp) + '">' + escapeHtml(p.roleEmoji + p.roleName) + '</span>'
        : (p.knownRole ? '<span class="ww-badge ' + escapeHtml(p.knownRole.camp) + '">' + escapeHtml(p.knownRole.emoji + p.knownRole.name) + '</span>' : '');
      const statusExtra = [];
      if (isSheriff) statusExtra.push('🎖️警长');
      if (p.idiotRevealed) statusExtra.push('🤡白痴翻牌');
      if (p.isBot) statusExtra.push('机器人');
      if (st.isJudge && p.role === 'witch') {
        statusExtra.push((p.hasAntidote ? '救✓' : '救✗') + '/' + (p.hasPoison ? '毒✓' : '毒✗'));
      }
      return '<li class="ww-seat' + (p.alive ? '' : ' dead') + (isSpeaking ? ' speaking' : '') + '">' +
        '<div class="ww-seat-top"><span><span class="ww-seat-no">' + p.no + '</span> <b>' + escapeHtml(p.name) + (isMe ? '（你）' : '') + '</b></span>' + badge + '</div>' +
        '<div class="ww-seat-meta"><span>' + (p.alive ? '存活' : '💀出局') + '</span>' +
        (statusExtra.length ? '<span>' + escapeHtml(statusExtra.join(' · ')) + '</span>' : '') + '</div>' +
      '</li>';
    }).join('');
  }

  function seatButtons(list, onPick, emptyLabel) {
    const grid = document.createElement('div');
    grid.className = 'ww-btn-grid';
    list.forEach(p => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p.no + '号 ' + p.name;
      b.onclick = () => onPick(p);
      grid.appendChild(b);
    });
    if (emptyLabel) {
      const nb = document.createElement('button');
      nb.type = 'button';
      nb.className = 'mini';
      nb.textContent = emptyLabel;
      nb.onclick = () => onPick(null);
      grid.appendChild(nb);
    }
    return grid;
  }

  function renderPanel() {
    const panel = byId('ww-action-panel');
    panel.innerHTML = '';

    if (st.isJudge) {
      renderJudgePanel(panel);
      return;
    }

    if (st.mode === 'face') {
      renderFacePlayerPanel(panel);
      return;
    }

    renderOnlinePlayerPanel(panel);
  }

  // ==================== 网杀玩家交互面板 ====================
  function renderOnlinePlayerPanel(panel) {
    const alive = st.players.filter(p => p.alive);
    const nonSelfAlive = alive.filter(p => p.seat !== st.yourSeat);

    if (st.phase === 'night') {
      const step = st.nightStep;
      const h = document.createElement('div');
      h.innerHTML = '<b>' + escapeHtml(step ? step.title : '夜晚进行中…') + '</b>' +
        (step ? '<div style="font-size:12px;color:var(--muted);margin-top:3px">' + escapeHtml(step.hint) + '</div>' : '');
      panel.appendChild(h);

      if (!st.isMyNightTurn) {
        const wait = document.createElement('div');
        wait.textContent = st.yourAlive ? '当前不是你的行动顺序，请保持安静等待其他角色行动…' : '你已出局，可旁观等待天亮。';
        panel.appendChild(wait);
        return;
      }

      const sid = step.id;
      if (sid === 'magician' || sid === 'cupid') {
        const tip = document.createElement('div');
        tip.textContent = '请选择 2 名玩家（点击凑齐 2 人后点确认）：';
        const grid = document.createElement('div');
        grid.className = 'ww-btn-grid';
        const pool = sid === 'magician' ? nonSelfAlive : alive;
        pool.forEach(p => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = p.no + '号 ' + p.name;
          b.onclick = () => {
            if (multiTargets.includes(p.seat)) multiTargets = multiTargets.filter(x => x !== p.seat);
            else if (multiTargets.length < 2) multiTargets.push(p.seat);
            grid.querySelectorAll('button[data-s]').forEach(btn => {
              btn.classList.toggle('picked', multiTargets.includes(parseInt(btn.dataset.s, 10)));
            });
          };
          b.dataset.s = p.seat;
          grid.appendChild(b);
        });
        const ok = document.createElement('button');
        ok.className = 'primary';
        ok.textContent = '确认提交';
        ok.onclick = () => {
          if (multiTargets.length !== 2) return toast('请选满 2 名玩家', true);
          Net.send('action', { nightAction: { stepId: sid, targets: multiTargets } });
        };
        const skip = document.createElement('button');
        skip.textContent = '跳过不使用';
        skip.onclick = () => Net.send('action', { nightAction: { stepId: sid, skip: true } });
        panel.append(tip, grid, ok, skip);
        return;
      }

      if (sid === 'witch') {
        const vic = st.witchVictimSeat;
        const hasVic = vic !== null && vic !== undefined;
        const info = document.createElement('div');
        info.innerHTML = hasVic ? ('今晚倒牌的是：<b>' + escapeHtml(pLabel(vic)) + '</b>') : '今晚狼人空刀，无人倒牌';
        panel.appendChild(info);
        const acts = document.createElement('div');
        acts.className = 'ww-btn-grid';
        if (hasVic && st.yourHasAntidote) {
          const b = document.createElement('button');
          b.className = 'primary';
          b.textContent = '🧪 使用解药救 ' + pLabel(vic);
          b.onclick = () => Net.send('action', { nightAction: { stepId: 'witch', save: true } });
          acts.appendChild(b);
        }
        const skip = document.createElement('button');
        skip.textContent = '跳过不用药';
        skip.onclick = () => Net.send('action', { nightAction: { stepId: 'witch', skip: true } });
        acts.appendChild(skip);
        panel.appendChild(acts);
        if (st.yourHasPoison) {
          const pTip = document.createElement('div');
          pTip.textContent = '或选择 1 名玩家使用【毒药】：';
          panel.append(pTip, seatButtons(nonSelfAlive, tgt => {
            if (tgt) Net.send('action', { nightAction: { stepId: 'witch', poison: tgt.seat } });
          }));
        }
        return;
      }

      if (sid === 'alchemist_fog') {
        const tip = document.createElement('div');
        tip.textContent = '选择 3 名玩家释放【未明之雾】（当晚狼队只能从中袭击）：';
        const grid = document.createElement('div');
        grid.className = 'ww-btn-grid';
        alive.forEach(p => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = p.no + '号 ' + p.name;
          b.onclick = () => {
            if (multiTargets.includes(p.seat)) multiTargets = multiTargets.filter(x => x !== p.seat);
            else if (multiTargets.length < 3) multiTargets.push(p.seat);
            grid.querySelectorAll('button[data-s]').forEach(btn => {
              btn.classList.toggle('picked', multiTargets.includes(parseInt(btn.dataset.s, 10)));
            });
          };
          b.dataset.s = p.seat;
          grid.appendChild(b);
        });
        const ok = document.createElement('button');
        ok.className = 'primary';
        ok.textContent = '释放未明之雾（需选3人）';
        ok.onclick = () => {
          if (multiTargets.length !== 3) return toast('请选满 3 名玩家', true);
          Net.send('action', { nightAction: { stepId: 'alchemist_fog', targets: multiTargets } });
        };
        const skip = document.createElement('button');
        skip.textContent = '本晚不使用';
        skip.onclick = () => Net.send('action', { nightAction: { stepId: 'alchemist_fog', skip: true } });
        panel.append(tip, grid, ok, skip);
        return;
      }

      if (sid === 'alchemist') {
        const vic = st.witchVictimSeat;
        const hasVic = vic !== null && vic !== undefined;
        const info = document.createElement('div');
        info.innerHTML = hasVic ? ('今晚倒牌的是：<b>' + escapeHtml(pLabel(vic)) + '</b>') : '今晚狼人空刀，无人倒牌';
        panel.appendChild(info);
        const acts = document.createElement('div');
        acts.className = 'ww-btn-grid';
        if (hasVic && st.yourHasAlchemistSave) {
          const b = document.createElement('button');
          b.className = 'primary';
          b.textContent = '⚗️ 使用法老之蛇救 ' + pLabel(vic);
          b.onclick = () => Net.send('action', { nightAction: { stepId: 'alchemist', save: true } });
          acts.appendChild(b);
        }
        const skip = document.createElement('button');
        skip.textContent = '不用解药';
        skip.onclick = () => Net.send('action', { nightAction: { stepId: 'alchemist', skip: true } });
        acts.appendChild(skip);
        panel.appendChild(acts);
        return;
      }

      if (sid === 'gravedigger') {
        const gi = st.yourGraveInfo;
        const info = document.createElement('div');
        info.innerHTML = gi
          ? ('⚰️ 昨日白天放逐的 <b>' + gi.no + '号 ' + escapeHtml(gi.name) + '</b> 阵营为：<b>' + escapeHtml(gi.campLabel) + '</b>')
          : '昨日无人被投票放逐';
        const ok = document.createElement('button');
        ok.className = 'primary';
        ok.textContent = '确认信息并闭眼';
        ok.onclick = () => Net.send('action', { nightAction: { stepId: 'gravedigger', skip: true } });
        panel.append(info, ok);
        return;
      }

      if (sid === 'miracle') {
        const sel = document.createElement('select');
        sel.className = 'lobby-input';
        sel.innerHTML = '<option value="seer">🔮 给予一次性查验</option><option value="witch_poison">🧪 给予一次性毒药</option><option value="guard">🛡️ 给予一次性守护</option>';
        panel.appendChild(sel);
        panel.appendChild(seatButtons(nonSelfAlive, tgt => {
          if (tgt) Net.send('action', { nightAction: { stepId: 'miracle', target: tgt.seat, skill: sel.value } });
        }, '不交易'));
        return;
      }

      let pool = (sid === 'seer' || sid === 'psychic' || sid === 'dreamer' || sid === 'mech_wolf' ||
        sid === 'wolf_beauty' || sid === 'gargoyle' || sid === 'wolf_witch' || sid === 'pure_white' || sid === 'wolf_crow')
        ? nonSelfAlive : alive;
      if (sid === 'wolves' && Array.isArray(st.alchemistFogSeats) && st.alchemistFogSeats.length) {
        const tipFog = document.createElement('div');
        tipFog.innerHTML = '<b>⚗️ 受【未明之雾】限制，今晚狼队只能袭击以下 3 位之一：</b>';
        panel.appendChild(tipFog);
        pool = alive.filter(p => st.alchemistFogSeats.includes(p.seat));
      }
      panel.appendChild(seatButtons(pool, tgt => {
        Net.send('action', { nightAction: { stepId: sid, target: tgt ? tgt.seat : -1 } });
      }, (sid === 'wolves' || sid === 'guard' || sid === 'wolf_crow') ? '空过/不选' : null));
      return;
    }

    if (st.phase === 'sheriff_signup') {
      const tip = document.createElement('div');
      tip.textContent = '🎖️ 第 1 天警长竞选开启（当选后拥有 1.5 票归票权重）';
      panel.appendChild(tip);
      if (!st.hasSignedSheriff) {
        const box = document.createElement('div');
        box.className = 'ww-btn-grid';
        const yes = document.createElement('button');
        yes.className = 'primary';
        yes.textContent = '🙋 我要上警';
        yes.onclick = () => Net.send('action', { signupSheriff: true });
        const no = document.createElement('button');
        no.textContent = '不上警（警下投票）';
        no.onclick = () => Net.send('action', { signupSheriff: false });
        box.append(yes, no);
        panel.appendChild(box);
      } else {
        panel.append('已表态，等待其余玩家…');
      }
      return;
    }

    if (st.phase === 'sheriff_speech' || st.phase === 'day_speech') {
      const sp = st.speakingSeat;
      const isMeSpeaking = sp === st.yourSeat;
      const header = document.createElement('div');
      header.innerHTML = (isMeSpeaking ? '<b>🎙️ 现在轮到你发言！</b>（在右下聊天框输入后点“过麦”结束）' : '当前正在发言：<b>' + escapeHtml(pLabel(sp)) + '</b>');
      panel.appendChild(header);

      const acts = document.createElement('div');
      acts.className = 'ww-btn-grid';
      if (isMeSpeaking) {
        const passB = document.createElement('button');
        passB.className = 'primary';
        passB.textContent = '✅ 结束发言（过麦）';
        passB.onclick = () => Net.send('action', { endSpeech: true });
        acts.appendChild(passB);
      }
      if (st.phase === 'sheriff_speech' && st.sheriffCandidates.includes(st.yourSeat)) {
        const dropB = document.createElement('button');
        dropB.textContent = '🏳️ 退水放弃警长';
        dropB.onclick = () => Net.send('action', { dropSheriff: true });
        acts.appendChild(dropB);
      }
      if (st.yourAlive && st.yourRole.camp === 'wolf' &&
          !['wolf_beauty', 'evil_knight', 'gargoyle', 'mech_wolf'].includes(st.yourRole.id) &&
          (st.yourRole.id !== 'wolf_crow' || st.yourCrowAwakened)) {
        const boomB = document.createElement('button');
        boomB.className = 'danger';
        boomB.textContent = st.yourRole.id === 'white_wolf' ? '💥 白狼王带人自爆' : '💣 狼人自爆入夜';
        boomB.onclick = () => {
          if (st.yourRole.id === 'white_wolf') {
            const pickBox = document.createElement('div');
            pickBox.innerHTML = '<b>选择随白狼王自爆带走的玩家：</b>';
            pickBox.appendChild(seatButtons(nonSelfAlive, tgt => {
              if (tgt) Net.send('action', { boom: true, targetSeat: tgt.seat });
            }));
            panel.appendChild(pickBox);
          } else if (confirm('确认自爆亮出狼身份并立即结束白天吗？')) {
            Net.send('action', { boom: true });
          }
        };
        acts.appendChild(boomB);
      }
      if (st.yourAlive && st.yourRole.id === 'knight' && !st.yourKnightUsed) {
        const duelB = document.createElement('button');
        duelB.className = 'primary';
        duelB.textContent = '⚔️ 骑士发起决斗';
        duelB.onclick = () => {
          const pickBox = document.createElement('div');
          pickBox.innerHTML = '<b>选择骑士决斗对象（验狼狼死入夜，验好人骑士死）：</b>';
          pickBox.appendChild(seatButtons(nonSelfAlive, tgt => {
            if (tgt) Net.send('action', { duel: true, targetSeat: tgt.seat });
          }));
          panel.appendChild(pickBox);
        };
        acts.appendChild(duelB);
      }
      panel.appendChild(acts);
      return;
    }

    if (st.phase === 'sheriff_vote' || st.phase === 'day_vote') {
      const isSheriffVote = st.phase === 'sheriff_vote';
      const title = document.createElement('div');
      title.innerHTML = '<b>' + (isSheriffVote ? '🗳️ 警下投票选举警长' : '🗳️ 白天放逐投票') + '</b>';
      panel.appendChild(title);
      if (st.hasVoted) {
        panel.append('已投票，等待其余玩家…');
        return;
      }
      if (isSheriffVote && st.sheriffCandidates.includes(st.yourSeat)) {
        panel.append('你是警上候选人，等待警下玩家投票…');
        return;
      }
      if (!isSheriffVote && (!st.yourAlive || !st.yourCanVote)) {
        panel.append(st.yourAlive ? '你已翻牌白痴，没有投票权。' : '你已出局，无法投票。');
        return;
      }
      const candSeats = isSheriffVote ? st.sheriffCandidates : st.revoteCandidates;
      const candPlayers = candSeats.map(s => st.players.find(p => p.seat === s)).filter(Boolean);
      panel.appendChild(seatButtons(candPlayers, tgt => {
        Net.send('action', { vote: tgt ? tgt.seat : -1 });
      }, '弃票'));
      return;
    }

    if (st.phase === 'shoot') {
      if (st.pendingShotSeat === st.yourSeat) {
        panel.innerHTML = '<b>🔫 你临终可开枪带走 1 名玩家：</b>';
        panel.appendChild(seatButtons(nonSelfAlive, tgt => {
          Net.send('action', { shootTarget: tgt ? tgt.seat : -1 });
        }, '压枪不开'));
      } else {
        panel.textContent = '🔫 等待 ' + pLabel(st.pendingShotSeat) + ' 决定开枪带走谁…';
      }
      return;
    }

    if (st.phase === 'badge') {
      if (st.pendingBadgeSeat === st.yourSeat) {
        panel.innerHTML = '<b>🎖️ 你临终可移交警徽：</b>';
        panel.appendChild(seatButtons(nonSelfAlive, tgt => {
          Net.send('action', { badgeTarget: tgt ? tgt.seat : -1 });
        }, '撕毁警徽'));
      } else {
        panel.textContent = '🎖️ 等待 ' + pLabel(st.pendingBadgeSeat) + ' 移交或撕毁警徽…';
      }
    }
  }

  // ==================== 面杀普通玩家（可悄悄提交夜操作给法官） ====================
  function renderFacePlayerPanel(panel) {
    if (st.phase !== 'night') {
      panel.innerHTML = '<b>☀️ 当前为面杀白天阶段</b><div style="font-size:13px;color:var(--muted)">请根据法官口令线下发言与投票，法官会在上帝端记录出局与胜负。</div>';
      return;
    }
    const roleId = st.yourRole.id;
    const alive = st.players.filter(p => p.alive);
    const nonSelfAlive = alive.filter(p => p.seat !== st.yourSeat);
    const isWolf = ['wolf', 'wolf_king', 'white_wolf', 'wolf_beauty', 'wolf_witch', 'evil_knight'].includes(roleId) ||
      (roleId === 'wolf_crow' && st.yourCrowAwakened) || (roleId === 'gargoyle' && st.yourGargoyleAwakened);

    if (!st.yourAlive) {
      panel.textContent = '💀 你已出局，请保持闭眼或静音等待本局结束。';
      return;
    }
    if (roleId === 'villager' || roleId === 'hunter' || roleId === 'idiot' || roleId === 'knight' ||
        roleId === 'gravedigger' || (roleId === 'wolf_crow' && !st.yourCrowAwakened)) {
      const tipExtra = roleId === 'gravedigger' && st.yourGraveInfo
        ? ('昨放逐 ' + st.yourGraveInfo.no + '号 阵营为【' + st.yourGraveInfo.campLabel + '】，也可留意法官手势。')
        : '你的身份当前夜间无主动技能，请听从法官口令。';
      panel.innerHTML = '<b>🌙 面杀黑夜中</b><div style="font-size:13px;color:var(--muted)">' + escapeHtml(tipExtra) + '</div>';
      return;
    }

    const head = document.createElement('div');
    head.innerHTML = '<b>🌙 悄悄提交夜晚技能给法官（也可用手势）</b>' +
      '<div style="font-size:12px;color:var(--muted)">提交后房主法官的控制台会立刻收到你的动作提醒，由法官确认结算。</div>';
    panel.appendChild(head);

    if (isWolf) {
      panel.appendChild(seatButtons(alive, tgt => {
        Net.send('action', { nightAction: { stepId: 'wolves', target: tgt ? tgt.seat : -1 } });
        toast('已提交狼人袭击目标给法官');
      }, '空刀'));
      if (roleId === 'wolf_beauty') {
        const bDiv = document.createElement('div');
        bDiv.innerHTML = '<b style="font-size:13px">💋 狼美人魅惑目标：</b>';
        bDiv.appendChild(seatButtons(nonSelfAlive, tgt => {
          if (tgt) {
            Net.send('action', { nightAction: { stepId: 'wolf_beauty', target: tgt.seat } });
            toast('已提交魅惑目标给法官');
          }
        }));
        panel.appendChild(bDiv);
      }
      if (roleId === 'wolf_witch') {
        const wDiv = document.createElement('div');
        wDiv.innerHTML = '<b style="font-size:13px">🦇 狼巫单独查验目标：</b>';
        wDiv.appendChild(seatButtons(nonSelfAlive, tgt => {
          if (tgt) {
            Net.send('action', { nightAction: { stepId: 'wolf_witch', target: tgt.seat } });
            toast('已提交狼巫查验给法官');
          }
        }));
        panel.appendChild(wDiv);
      }
      if (roleId === 'wolf_crow' && st.yourCrowAwakened && !st.yourCrowSlashUsed) {
        const cDiv = document.createElement('div');
        cDiv.innerHTML = '<b style="font-size:13px">🪶 狼鸦之爪·觉醒绝杀：</b>';
        cDiv.appendChild(seatButtons(nonSelfAlive, tgt => {
          Net.send('action', { nightAction: { stepId: 'wolf_crow', target: tgt ? tgt.seat : -1 } });
          toast('已提交绝杀操作给法官');
        }, '保留不用'));
        panel.appendChild(cDiv);
      }
      return;
    }

    if (roleId === 'alchemist') {
      if (st.yourHasAlchemistFog) {
        const tip = document.createElement('div');
        tip.textContent = '⚗️ 释放【未明之雾】（选满 3 人提交给法官）：';
        const grid = document.createElement('div');
        grid.className = 'ww-btn-grid';
        alive.forEach(p => {
          const b = document.createElement('button');
          b.textContent = p.no + '号 ' + p.name;
          b.onclick = () => {
            if (multiTargets.includes(p.seat)) multiTargets = multiTargets.filter(x => x !== p.seat);
            else if (multiTargets.length < 3) multiTargets.push(p.seat);
            b.classList.toggle('picked', multiTargets.includes(p.seat));
          };
          grid.appendChild(b);
        });
        const ok = document.createElement('button');
        ok.className = 'primary';
        ok.textContent = '提交未明之雾（3人）';
        ok.onclick = () => {
          if (multiTargets.length !== 3) return toast('请选满 3 人', true);
          Net.send('action', { nightAction: { stepId: 'alchemist_fog', targets: multiTargets } });
          toast('已提交未明之雾给法官');
        };
        panel.append(tip, grid, ok);
      }
      if (st.yourHasAlchemistSave) {
        const vic = st.witchVictimSeat;
        const sDiv = document.createElement('div');
        sDiv.innerHTML = vic ? ('⚗️ 今晚倒牌：<b>' + escapeHtml(pLabel(vic)) + '</b>') : '等待狼刀结果或法官告知';
        const sb = document.createElement('button');
        sb.className = 'primary';
        sb.textContent = '提交：使用法老之蛇救人';
        sb.onclick = () => { Net.send('action', { nightAction: { stepId: 'alchemist', save: true } }); toast('已提交解药给法官'); };
        panel.append(sDiv, sb);
      }
      return;
    }

    if (roleId === 'witch') {
      const vic = st.witchVictimSeat;
      const vTxt = document.createElement('div');
      vTxt.innerHTML = vic ? ('今晚倒牌：<b>' + escapeHtml(pLabel(vic)) + '</b>') : '等待狼人选择刀口（或由法官告知）';
      panel.appendChild(vTxt);
      const btns = document.createElement('div');
      btns.className = 'ww-btn-grid';
      if (vic && st.yourHasAntidote) {
        const sb = document.createElement('button');
        sb.className = 'primary';
        sb.textContent = '🧪 提交：用解药救 ' + pLabel(vic);
        sb.onclick = () => { Net.send('action', { nightAction: { stepId: 'witch', save: true } }); toast('已向法官提交解药'); };
        btns.appendChild(sb);
      }
      const skipB = document.createElement('button');
      skipB.textContent = '提交：不用药';
      skipB.onclick = () => { Net.send('action', { nightAction: { stepId: 'witch' } }); toast('已告知法官不用药'); };
      btns.appendChild(skipB);
      panel.appendChild(btns);
      if (st.yourHasPoison) {
        const pTip = document.createElement('div');
        pTip.textContent = '或提交毒药目标：';
        panel.append(pTip, seatButtons(nonSelfAlive, tgt => {
          if (tgt) { Net.send('action', { nightAction: { stepId: 'witch', poison: tgt.seat } }); toast('已向法官提交毒药'); }
        }));
      }
      return;
    }

    if (roleId === 'magician' || roleId === 'cupid') {
      const tip = document.createElement('div');
      tip.textContent = '选择 2 名玩家后提交给法官：';
      const grid = document.createElement('div');
      grid.className = 'ww-btn-grid';
      alive.forEach(p => {
        const b = document.createElement('button');
        b.textContent = p.no + '号 ' + p.name;
        b.onclick = () => {
          if (multiTargets.includes(p.seat)) multiTargets = multiTargets.filter(x => x !== p.seat);
          else if (multiTargets.length < 2) multiTargets.push(p.seat);
          b.classList.toggle('picked', multiTargets.includes(p.seat));
        };
        grid.appendChild(b);
      });
      const ok = document.createElement('button');
      ok.className = 'primary';
      ok.textContent = '提交 2 人给法官';
      ok.onclick = () => {
        if (multiTargets.length !== 2) return toast('请选满 2 人', true);
        Net.send('action', { nightAction: { stepId: roleId, targets: multiTargets } });
        toast('已提交给法官');
      };
      panel.append(tip, grid, ok);
      return;
    }

    panel.appendChild(seatButtons(nonSelfAlive, tgt => {
      if (tgt) {
        Net.send('action', { nightAction: { stepId: roleId, target: tgt.seat } });
        toast('已提交技能目标给法官');
      }
    }));
  }

  // ==================== 面杀法官上帝控制台 ====================
  function renderJudgePanel(panel) {
    const alive = st.players.filter(p => p.alive);

    // 1) 实时玩家提交动作提醒流
    const alerts = document.createElement('div');
    alerts.className = 'ww-judge-alerts';
    alerts.innerHTML = '<b>📡 玩家夜晚行动实时提醒（谁动了什么）</b>';
    if (!st.faceSubmissions || !st.faceSubmissions.length) {
      alerts.innerHTML += '<div style="font-size:12px;color:var(--muted)">暂未收到玩家手机提交的动作（线下手势也可由下方法官面板直接代点）。</div>';
    } else {
      st.faceSubmissions.forEach(sub => {
        const item = document.createElement('div');
        item.className = 'ww-alert-item';
        item.innerHTML = '<span><b>' + sub.actorNo + '号(' + escapeHtml(sub.roleName) + ')</b>：' + escapeHtml(sub.summary) + '</span>';
        if (st.phase === 'night') {
          const btn = document.createElement('button');
          btn.className = 'mini primary';
          btn.textContent = '✅ 采纳此操作';
          btn.onclick = () => Net.send('action', { faceApply: sub.payload });
          item.appendChild(btn);
        }
        alerts.appendChild(item);
      });
    }
    panel.appendChild(alerts);

    if (st.phase === 'night') {
      const steps = st.nightSteps || [];
      const curStep = steps[st.faceStepIdx];
      const box = document.createElement('div');
      box.className = 'ww-judge-box';
      box.innerHTML = '<div><b>⚖️ 夜晚法官引导（第 ' + (st.faceStepIdx + 1) + '/' + Math.max(1, steps.length) + ' 步）：' +
        escapeHtml(curStep ? curStep.title : '全部夜晚步骤完毕') + '</b>' +
        (curStep ? '<div style="font-size:12px;color:var(--muted)">' + escapeHtml(curStep.hint) + '</div>' : '') + '</div>';

      if (st.facePrompts && st.facePrompts.length) {
        const tipBox = document.createElement('div');
        tipBox.className = 'ww-judge-tips';
        tipBox.innerHTML = '<b>💡 系统智能提醒法官：</b><br>' + st.facePrompts.map(t => escapeHtml(t)).join('<br>');
        box.appendChild(tipBox);
      }

      // 法官当前步骤快速代点区
      if (curStep) {
        const sid = curStep.id;
        if (sid === 'wolves') {
          box.append('法官代记狼人刀口：', seatButtons(alive, tgt => {
            Net.send('action', { faceApply: { wolfTarget: tgt ? tgt.seat : -1 } });
          }, '空刀'));
        } else if (sid === 'witch') {
          const wActs = document.createElement('div');
          wActs.className = 'ww-btn-grid';
          const saveB = document.createElement('button');
          saveB.className = st.nightActions.witchSave ? 'picked' : 'primary';
          saveB.textContent = st.nightActions.witchSave ? '✓ 已记录解药救人（点此撤销）' : '🧪 女巫使用解药救昨晚刀口';
          saveB.onclick = () => Net.send('action', { faceApply: { witchSave: !st.nightActions.witchSave } });
          wActs.appendChild(saveB);
          box.appendChild(wActs);
          box.append('或记录女巫毒杀：', seatButtons(alive, tgt => {
            Net.send('action', { faceApply: { witchPoison: tgt ? tgt.seat : null } });
          }, '清除毒药'));
        } else if (sid === 'alchemist') {
          const aActs = document.createElement('div');
          aActs.className = 'ww-btn-grid';
          const saveB = document.createElement('button');
          saveB.className = st.nightActions.witchSave ? 'picked' : 'primary';
          saveB.textContent = st.nightActions.witchSave ? '✓ 已记录法老之蛇救人（撤销）' : '⚗️ 炼金魔女使用法老之蛇救人';
          saveB.onclick = () => Net.send('action', { faceApply: { alchemistSave: !st.nightActions.witchSave } });
          aActs.appendChild(saveB);
          box.appendChild(aActs);
        } else if (sid === 'alchemist_fog') {
          const fogTip = document.createElement('div');
          fogTip.textContent = '选满 3 人记录未明之雾（或点下方跳过）：';
          const grid = document.createElement('div');
          grid.className = 'ww-btn-grid';
          alive.forEach(p => {
            const b = document.createElement('button');
            b.textContent = p.no + '号 ' + p.name;
            b.onclick = () => {
              if (multiTargets.includes(p.seat)) multiTargets = multiTargets.filter(x => x !== p.seat);
              else if (multiTargets.length < 3) multiTargets.push(p.seat);
              b.classList.toggle('picked', multiTargets.includes(p.seat));
            };
            grid.appendChild(b);
          });
          const ok = document.createElement('button');
          ok.className = 'primary';
          ok.textContent = '登记未明之雾(3人)';
          ok.onclick = () => {
            if (multiTargets.length !== 3) return toast('请选满 3 人', true);
            Net.send('action', { faceApply: { alchemistFogSeats: multiTargets.slice() } });
          };
          box.append(fogTip, grid, ok);
        } else if (sid === 'guard' || sid === 'dreamer' || sid === 'wolf_beauty' || sid === 'seer' ||
                   sid === 'psychic' || sid === 'mech_wolf' || sid === 'wolf_crow' ||
                   sid === 'gargoyle' || sid === 'wolf_witch' || sid === 'pure_white') {
          const fieldMap = {
            guard: 'guardTarget', dreamer: 'dreamTarget', wolf_beauty: 'beautyTarget',
            seer: 'seerTarget', psychic: 'psychicTarget', mech_wolf: 'mechTarget',
            wolf_crow: 'crowTarget', gargoyle: 'gargoyleTarget',
            wolf_witch: 'wolfWitchTarget', pure_white: 'pureWhiteTarget',
          };
          box.append('法官代点目标：', seatButtons(alive, tgt => {
            Net.send('action', { faceApply: { [fieldMap[sid]]: tgt ? tgt.seat : null } });
          }, '清除/不选'));
        }
      }

      // 今晚已记录汇总
      const na = st.nightActions;
      const hasSeat = s => typeof s === 'number' && s >= 0;
      const summary = [
        na.magicianPair ? '🎩换号:' + na.magicianPair.map(pLabel).join('⇄') : '',
        na.alchemistFogSeats ? '⚗️雾:' + na.alchemistFogSeats.map(pLabel).join('/') : '',
        hasSeat(na.guardTarget) ? '🛡️守:' + pLabel(na.guardTarget) : '',
        hasSeat(na.dreamTarget) ? '🌙梦:' + pLabel(na.dreamTarget) : '',
        hasSeat(na.wolfTarget) ? '🐺刀:' + pLabel(na.wolfTarget) : (na.wolfTarget === -1 ? '🐺空刀' : ''),
        hasSeat(na.crowTarget) ? '🪶绝杀:' + pLabel(na.crowTarget) : '',
        na.witchSave ? '🧪解药救' : '',
        hasSeat(na.witchPoison) ? '☠️毒:' + pLabel(na.witchPoison) : '',
        na.seerResult ? '🔮' + na.seerResult : '',
        na.psychicResult ? '👁️' + na.psychicResult : '',
        na.gargoyleResult ? '🗿' + na.gargoyleResult : '',
        na.wolfWitchResult ? '🦇' + na.wolfWitchResult : '',
        na.pureWhiteResult ? '🕊️' + na.pureWhiteResult : '',
      ].filter(Boolean).join(' · ');
      const sumDiv = document.createElement('div');
      sumDiv.style.fontSize = '12.5px';
      sumDiv.innerHTML = '<b>今晚已登记行动：</b>' + escapeHtml(summary || '尚未登记');
      box.appendChild(sumDiv);

      const nav = document.createElement('div');
      nav.className = 'ww-btn-grid';
      const prevB = document.createElement('button');
      prevB.textContent = '← 上一步';
      prevB.disabled = st.faceStepIdx <= 0;
      prevB.onclick = () => Net.send('action', { faceStepNav: 'prev' });
      const nextB = document.createElement('button');
      nextB.textContent = '下一步 →';
      nextB.onclick = () => Net.send('action', { faceStepNav: 'next' });
      const dawnB = document.createElement('button');
      dawnB.className = 'primary';
      dawnB.textContent = '☀️ 结算今晚并天亮';
      dawnB.onclick = () => Net.send('action', { faceResolveDawn: true });
      nav.append(prevB, nextB, dawnB);
      box.appendChild(nav);
      panel.appendChild(box);
      return;
    }

    // 面杀白天法官面板
    const dayBox = document.createElement('div');
    dayBox.className = 'ww-judge-box';
    if (st.faceLastDawnText) {
      const tip = document.createElement('div');
      tip.className = 'ww-judge-tips';
      tip.innerHTML = '<b>📢 法官天亮播报稿：</b>' + escapeHtml(st.faceLastDawnText);
      dayBox.appendChild(tip);
    }

    const row1 = document.createElement('div');
    row1.innerHTML = '<b>🗳️ 记录白天出局（投票放逐 / 自爆 / 猎人狼王带走）：</b>';
    row1.appendChild(seatButtons(alive, tgt => {
      if (tgt && confirm('确认将 ' + pLabel(tgt) + ' 判定出局（若是白痴首次放逐会自动翻牌免死）？')) {
        Net.send('action', { faceExile: tgt.seat });
      }
    }));
    dayBox.appendChild(row1);

    const knight = alive.find(p => p.role === 'knight' && !p.knightUsed);
    if (knight) {
      const kRow = document.createElement('div');
      kRow.innerHTML = '<b>⚔️ 骑士（' + pLabel(knight) + '）决斗对象（系统自动判生死）：</b>';
      kRow.appendChild(seatButtons(alive.filter(x => x.seat !== knight.seat), tgt => {
        if (tgt) Net.send('action', { faceDuel: true, knightSeat: knight.seat, targetSeat: tgt.seat });
      }));
      dayBox.appendChild(kRow);
    }

    const shRow = document.createElement('div');
    shRow.innerHTML = '<b>🎖️ 警徽记录：</b>';
    shRow.appendChild(seatButtons(alive, tgt => {
      Net.send('action', { faceSetSheriff: tgt ? tgt.seat : null });
    }, '撕毁警徽'));
    dayBox.appendChild(shRow);

    const endBtns = document.createElement('div');
    endBtns.className = 'ww-btn-grid';
    const nextNight = document.createElement('button');
    nextNight.className = 'primary';
    nextNight.textContent = '🌙 天黑进入下一夜';
    nextNight.onclick = () => Net.send('action', { faceNextNight: true });
    const gWin = document.createElement('button');
    gWin.textContent = '🏆 判好人胜';
    gWin.onclick = () => { if (confirm('直接结算好人阵营获胜？')) Net.send('action', { faceFinishWinner: 'good' }); };
    const wWin = document.createElement('button');
    wWin.className = 'danger';
    wWin.textContent = '🐺 判狼人胜';
    wWin.onclick = () => { if (confirm('直接结算狼人阵营获胜？')) Net.send('action', { faceFinishWinner: 'wolf' }); };
    endBtns.append(nextNight, gWin, wWin);
    dayBox.appendChild(endBtns);
    panel.appendChild(dayBox);
  }

  function renderLogsAndChat() {
    byId('ww-logs').innerHTML = (st.logs || []).slice().reverse().map(l => '<div>' + escapeHtml(l) + '</div>').join('');
    byId('ww-chat-list').innerHTML = (st.chat || []).map(c =>
      '<div><b>' + c.no + '号 ' + escapeHtml(c.name) + '：</b>' + escapeHtml(c.text) + '</div>'
    ).join('') || '<div style="color:var(--muted)">暂无白天发言</div>';
    const wolfWrap = byId('ww-wolf-chat-wrap');
    const isWolf = !st.isJudge && st.yourRole && ['wolf', 'wolf_king', 'white_wolf', 'wolf_beauty'].includes(st.yourRole.id);
    if (st.mode === 'online' && isWolf && st.yourAlive) {
      wolfWrap.hidden = false;
      byId('ww-wolf-chat-list').innerHTML = (st.wolfChat || []).map(c =>
        '<div><b>' + c.no + '号：</b>' + escapeHtml(c.text) + '</div>'
      ).join('') || '<div style="color:var(--muted)">暂无狼队密聊</div>';
    } else {
      wolfWrap.hidden = true;
    }
    const chatForm = byId('ww-chat-form');
    chatForm.hidden = st.mode === 'face' || st.isJudge;
  }

  function render() {
    if (!st) return;
    renderStatus();
    renderRoleCard();
    renderSeats();
    renderPanel();
    renderLogsAndChat();
  }

  byId('ww-chat-form').onsubmit = (e) => {
    e.preventDefault();
    const inp = byId('ww-chat-input');
    const txt = inp.value.trim();
    if (!txt) return;
    Net.send('action', { chat: txt });
    inp.value = '';
  };

  byId('ww-wolf-chat-form').onsubmit = (e) => {
    e.preventDefault();
    const inp = byId('ww-wolf-chat-input');
    const txt = inp.value.trim();
    if (!txt) return;
    Net.send('action', { chat: txt, wolfOnly: true });
    inp.value = '';
  };
})();
