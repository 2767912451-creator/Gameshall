// 卡牌渲染共用工具（斗地主 / 7王523）
'use strict';

const RANK_NAMES = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2', '王', '王'];
const SUIT_CHARS = ['♠', '♥', '♣', '♦'];
const RANK_ORDER_CLIENT = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

function cardRankText(c) {
  if (c.r === 13) return '小王';
  if (c.r === 14) return '大王';
  return RANK_NAMES[c.r];
}
function isRedSuit(c) {
  return c.r <= 12 && (c.s === 1 || c.s === 3);
}

// 生成一张牌的 DOM（size: '' | 'sm'）
function cardDom(c, size) {
  const d = document.createElement('div');
  d.className = 'pcard ' + (size || '') + (isRedSuit(c) ? ' red' : '') + (c.r >= 13 ? ' joker' : '');
  if (c.r === -1) {
    d.classList.add('sm');
    d.style.background = '#3b5a7a';
    d.textContent = '🂠';
    return d;
  }
  if (c.r >= 13) {
    d.textContent = c.r === 14 ? '大\n王' : '小\n王';
    d.style.color = c.r === 14 ? '#d63031' : '#2c3e50';
    d.style.whiteSpace = 'pre';
  } else {
    const rank = document.createElement('div');
    rank.textContent = RANK_NAMES[c.r];
    const suit = document.createElement('div');
    suit.className = 'suit';
    suit.textContent = SUIT_CHARS[c.s];
    d.appendChild(rank);
    d.appendChild(suit);
  }
  return d;
}

// 手牌排序显示（斗地主习惯：从大到小）
function sortHandDesc(cards) {
  return cards.slice().sort((a, b) => b.r - a.r || a.s - b.s);
}
function sortHandAsc(cards) {
  return cards.slice().sort((a, b) => a.r - b.r || a.s - b.s);
}
