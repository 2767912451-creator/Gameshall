// 阿瓦隆前端
'use strict';
(() => {
  RoomUI.mount(document.getElementById('roombar'));
  let st = null;
  let teamPicked = [];
  let showRole = true;

  function render() {
    if (!st) return;
    document.getElementById('game-area').style.display = 'block';
    const phases = { team: '🚩 队长选队', vote: '🗳️ 全场投票出车', quest: '⚔️ 秘密执行任务', assassinate: '🗡️ 刺客刺杀梅林', done: '🏆 结束' };
    document.getElementById('statusbar').innerHTML =
      '<span>第 <b>' + (st.round + 1) + '</b>/5 轮 · 连续否决：<b>' + st.rejectCount + '</b>/5</span>' +
      '<span class="turn">' + (phases[st.phase] || st.phase) + '</span>';

    const rc = document.getElementById('av-role');
    rc.innerHTML = '<div><b>你是 ' + st.yourNo + '号</b> · 身份：' +
      (showRole ? ('<b>' + escapeHtml(st.yourRole.emoji + ' ' + st.yourRole.name) + '</b>（' + (st.yourRole.camp === 'good' ? '🔵 蓝方' : '🔴 红方') + '）<div style="font-size:12px;color:var(--muted);margin-top:3px">' + escapeHtml(st.yourRole.desc) + '</div>') : '<b>🙈 已遮住身份</b>') +
      '</div><button type="button" class="mini" id="av-hide">' + (showRole ? '🙈 遮住' : '👁️ 查看') + '</button>';
    document.getElementById('av-hide').onclick = () => { showRole = !showRole; render(); };

    document.getElementById('av-missions').innerHTML = st.missionSizes.map((sz, i) => {
      const res = st.missions[i];
      const cls = res ? (res.ok ? ' ok' : ' fail') : (i === st.round ? ' cur' : '');
      const twoFail = (st.twoFailRound4 && i === 3) ? '<div style="font-size:10px;color:var(--muted)">需2破坏</div>' : '';
      const txt = res ? (res.ok ? '🛡️ 成功' : ('🔥 失败(' + res.fails + ')')) : ('第' + (i + 1) + '轮');
      return '<div class="av-ms' + cls + '"><b>' + txt + '</b><div>' + sz + '人出征</div>' + twoFail + '</div>';
    }).join('');

    document.getElementById('av-seats').innerHTML = st.players.map(p => {
      const isLeader = p.seat === st.leaderSeat;
      const onTeam = st.proposedTeam.includes(p.seat);
      return '<li class="av-seat' + (isLeader ? ' leader' : '') + (onTeam ? ' onteam' : '') + '">' +
        '<div><b>' + p.no + '号 ' + escapeHtml(p.name) + (p.seat === st.yourSeat ? '（你）' : '') + '</b></div>' +
        '<div style="font-size:11.5px;color:var(--muted);margin-top:3px">' +
        (isLeader ? '👑队长 ' : '') + (onTeam ? '🚩出征 ' : '') + (p.visionTag ? escapeHtml(p.visionTag) : '') +
        '</div></li>';
    }).join('');

    const panel = document.getElementById('av-panel');
    panel.innerHTML = '';
    if (st.phase === 'team') {
      const need = st.missionSizes[st.round];
      if (st.leaderSeat === st.yourSeat) {
        panel.innerHTML = '<b>你是本轮队长，请选择 ' + need + ' 名玩家出征：</b>';
        const grid = document.createElement('div');
        grid.className = 'av-grid';
        teamPicked = teamPicked.filter(s => st.players.some(p => p.seat === s));
        st.players.forEach(p => {
          const b = document.createElement('button');
          b.textContent = p.no + '号 ' + p.name;
          b.className = teamPicked.includes(p.seat) ? 'picked' : '';
          b.onclick = () => {
            if (teamPicked.includes(p.seat)) teamPicked = teamPicked.filter(x => x !== p.seat);
            else if (teamPicked.length < need) teamPicked.push(p.seat);
            render();
          };
          grid.appendChild(b);
        });
        const ok = document.createElement('button');
        ok.className = 'primary';
        ok.style.marginTop = '10px';
        ok.textContent = '确认提交名单 (' + teamPicked.length + '/' + need + ')';
        ok.disabled = teamPicked.length !== need;
        ok.onclick = () => { const list = teamPicked.slice(); teamPicked = []; Net.send('action', { propose: list }); };
        panel.append(grid, ok);
      } else {
        const l = st.players.find(p => p.seat === st.leaderSeat);
        panel.textContent = '等待队长 ' + (l ? l.no + '号 ' + l.name : '') + ' 挑选 ' + need + ' 名出征队员…';
      }
    } else if (st.phase === 'vote') {
      const names = st.proposedTeam.map(s => { const p = st.players.find(x => x.seat === s); return p ? p.no + '号' + p.name : s; }).join('、');
      panel.innerHTML = '<b>本轮出征名单：' + escapeHtml(names) + '</b>';
      if (st.hasVotedTeam) {
        panel.append(' — 你已投票，等待其他玩家…');
      } else {
        const g = document.createElement('div');
        g.className = 'av-grid';
        const y = document.createElement('button'); y.className = 'primary'; y.textContent = '✅ 赞成出征';
        y.onclick = () => Net.send('action', { vote: true });
        const n = document.createElement('button'); n.className = 'danger'; n.textContent = '❌ 反对出征';
        n.onclick = () => Net.send('action', { vote: false });
        g.append(y, n);
        panel.appendChild(g);
      }
    } else if (st.phase === 'quest') {
      if (!st.proposedTeam.includes(st.yourSeat)) {
        panel.textContent = '队员正在秘密执行任务，请稍候…';
      } else if (st.hasVotedQuest) {
        panel.textContent = '你已投出任务票，等待其余出征队员…';
      } else {
        panel.innerHTML = '<b>你正在执行任务，请选择任务牌：</b>';
        const g = document.createElement('div');
        g.className = 'av-grid';
        const sBtn = document.createElement('button'); sBtn.className = 'primary'; sBtn.textContent = '🛡️ 任务成功';
        sBtn.onclick = () => Net.send('action', { quest: true });
        g.appendChild(sBtn);
        if (st.yourRole.camp === 'evil') {
          const fBtn = document.createElement('button'); fBtn.className = 'danger'; fBtn.textContent = '🔥 破坏任务';
          fBtn.onclick = () => Net.send('action', { quest: false });
          g.appendChild(fBtn);
        }
        panel.appendChild(g);
      }
    } else if (st.phase === 'assassinate') {
      if (st.canAssassinate) {
        panel.innerHTML = '<b>🗡️ 你是红方刺客，请选择你认为的【梅林】进行刺杀：</b>';
        const g = document.createElement('div');
        g.className = 'av-grid';
        st.players.filter(p => p.seat !== st.yourSeat && !p.visionTag).forEach(p => {
          const b = document.createElement('button');
          b.className = 'danger';
          b.textContent = '🗡️ 刺杀 ' + p.no + '号 ' + p.name;
          b.onclick = () => Net.send('action', { assassinate: p.seat });
          g.appendChild(b);
        });
        panel.appendChild(g);
      } else {
        panel.textContent = '🗡️ 蓝方已赢 3 轮任务！紧张等待红方刺客选择刺杀目标…';
      }
    }

    document.getElementById('av-logs').innerHTML = st.logs.map(l => '<div>' + escapeHtml(l) + '</div>').join('');
    document.getElementById('av-chat').innerHTML = st.chat.map(c => '<div><b>' + c.no + '号:</b> ' + escapeHtml(c.text) + '</div>').join('');
  }

  document.getElementById('av-chat-form').onsubmit = (e) => {
    e.preventDefault();
    const inp = document.getElementById('av-chat-in');
    if (inp.value.trim()) {
      Net.send('action', { chat: inp.value.trim() });
      inp.value = '';
    }
  };

  Net.on('Gstate', m => { if (m.game === 'avalon') { st = m; render(); } });
  Net.on('Gerr', m => toast(m.msg, true));
  Net.on('Gover', m => {
    const won = Array.isArray(m.winners) && m.winners.includes(Net.seat());
    document.getElementById('over-title').textContent = won ? '🏆 阵营胜利！' : '💀 对局结束';
    document.getElementById('over-msg').textContent = m.msg || '';
    document.getElementById('over-modal').style.display = 'flex';
  });
})();
