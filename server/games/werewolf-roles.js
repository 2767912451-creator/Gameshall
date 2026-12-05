// 网易狼人杀全角色定义与预设板子（6人/9人/10人/12人全系列 + 自定义）
'use strict';

const ROLES = {
  wolf:        { id: 'wolf',        name: '狼人',     camp: 'wolf', emoji: '🐺', desc: '每晚与狼同伴共同袭击一名玩家，白天可自爆直接入夜。' },
  wolf_king:   { id: 'wolf_king',   name: '狼王',     camp: 'wolf', emoji: '👑', desc: '具备普通狼人能力；被投票放逐或被猎人带走时可开枪带走 1 人（被毒死不能开枪）。' },
  white_wolf:  { id: 'white_wolf',  name: '白狼王',   camp: 'wolf', emoji: '🤍', desc: '具备普通狼人能力；白天随时自爆并可直接带走场上任意 1 名玩家。' },
  wolf_beauty: { id: 'wolf_beauty', name: '狼美人',   camp: 'wolf', emoji: '💋', desc: '每晚额外魅惑 1 名玩家；狼美人出局时被魅惑者一同殉情出局（不可自爆）。' },
  mech_wolf:   { id: 'mech_wolf',   name: '机械狼',   camp: 'wolf', emoji: '🤖', desc: '首夜单独学习 1 名玩家技能并伪装；不被普通预言家查杀，通灵师可验出真实身份。' },

  seer:        { id: 'seer',        name: '预言家',   camp: 'god',  emoji: '🔮', desc: '每晚查验 1 名玩家是好人还是狼人。' },
  psychic:     { id: 'psychic',     name: '通灵师',   camp: 'god',  emoji: '👁️', desc: '每晚查验 1 名玩家的精确身份牌名称（可验出狼王/机械狼等）。' },
  witch:       { id: 'witch',       name: '女巫',     camp: 'god',  emoji: '🧪', desc: '拥有 1 瓶解药和 1 瓶毒药（首夜可自救，同夜不可既救又毒）。' },
  hunter:      { id: 'hunter',      name: '猎人',     camp: 'god',  emoji: '🔫', desc: '出局时可开枪带走 1 名玩家（被女巫毒死或梦死时不能开枪）。' },
  guard:       { id: 'guard',       name: '守卫',     camp: 'god',  emoji: '🛡️', desc: '每晚守护 1 人免受狼刀（不可连续两晚守同一人，同守同救会奶穿）。' },
  idiot:       { id: 'idiot',       name: '白痴',     camp: 'god',  emoji: '🤡', desc: '白天被投票放逐时翻牌自证免死，之后失去投票权但可继续发言。' },
  knight:      { id: 'knight',      name: '骑士',     camp: 'god',  emoji: '⚔️', desc: '白天可随时发起决斗（限1次）：决狼则狼死入夜，决好人则骑士死。' },
  miracle:     { id: 'miracle',     name: '奇迹商人', camp: 'god',  emoji: '✨', desc: '首夜将一项神职技能交易给 1 名玩家（若发给狼人次日自己殉职）。' },
  dreamer:     { id: 'dreamer',     name: '摄梦人',   camp: 'god',  emoji: '🌙', desc: '每晚催眠 1 人使其免疫狼刀与毒药（连梦同一人2晚则梦死，出局时梦游者同死）。' },
  magician:    { id: 'magician',    name: '魔术师',   camp: 'god',  emoji: '🎩', desc: '每晚最先行动，互换 2 名玩家当夜所受技能目标（不可连续两晚换完全相同两人）。' },
  cupid:       { id: 'cupid',       name: '丘比特',   camp: 'god',  emoji: '💘', desc: '首夜连结 2 名情侣（一方死另一方殉情；若人狼相恋则成第三方情侣阵营）。' },

  villager:    { id: 'villager',    name: '平民',     camp: 'villager', emoji: '🧑', desc: '没有夜晚技能，依靠白天发言与投票揪出狼人。' },
};

const ROLE_ORDER = [
  'wolf', 'wolf_king', 'white_wolf', 'wolf_beauty', 'mech_wolf',
  'seer', 'psychic', 'witch', 'hunter', 'guard', 'idiot', 'knight',
  'miracle', 'dreamer', 'magician', 'cupid', 'villager',
];

const BOARDS = [
  {
    id: 'p6_std',
    name: '6人新手局（屠城）',
    count: 6,
    winRule: 'city', // 屠城（狼杀光全部好人）
    defaultSheriff: false,
    roles: { wolf: 2, seer: 1, witch: 1, villager: 2 },
  },
  {
    id: 'p9_std',
    name: '9人标准局（预女猎）',
    count: 9,
    winRule: 'side', // 屠边
    defaultSheriff: false,
    roles: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 },
  },
  {
    id: 'p10_std',
    name: '10人标准局（预女猎）',
    count: 10,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 4 },
  },
  {
    id: 'p10_miracle',
    name: '10人奇迹商人局',
    count: 10,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 2, wolf_king: 1, seer: 1, witch: 1, miracle: 1, villager: 4 },
  },
  {
    id: 'p12_std',
    name: '12人标准局（预女猎白）',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 4, seer: 1, witch: 1, hunter: 1, idiot: 1, villager: 4 },
  },
  {
    id: 'p12_guard',
    name: '12人狼王守卫局',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 3, wolf_king: 1, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 },
  },
  {
    id: 'p12_white',
    name: '12人白狼王骑士局',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 3, white_wolf: 1, seer: 1, witch: 1, guard: 1, knight: 1, villager: 4 },
  },
  {
    id: 'p12_beauty',
    name: '12人狼美人骑士局',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 3, wolf_beauty: 1, seer: 1, witch: 1, guard: 1, knight: 1, villager: 4 },
  },
  {
    id: 'p12_dream',
    name: '12人魔术师摄梦人局',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 4, seer: 1, witch: 1, magician: 1, dreamer: 1, villager: 4 },
  },
  {
    id: 'p12_mech',
    name: '12人机械狼通灵师局',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 3, mech_wolf: 1, psychic: 1, witch: 1, guard: 1, hunter: 1, villager: 4 },
  },
  {
    id: 'p12_cupid',
    name: '12人丘比特情侣局',
    count: 12,
    winRule: 'side',
    defaultSheriff: true,
    roles: { wolf: 4, seer: 1, witch: 1, hunter: 1, cupid: 1, villager: 4 },
  },
];

// 夜晚行动顺序（网易标准顺序）
const NIGHT_STEP_ORDER = [
  { id: 'magician',    title: '🎩 魔术师请睁眼',   hint: '选择互换 2 名玩家的号码牌（当夜生效，不能连换完全相同两人）' },
  { id: 'cupid',       title: '💘 丘比特请睁眼',   hint: '仅首夜：选择 2 名玩家结为情侣（一方出局另一方殉情）', firstNightOnly: true },
  { id: 'guard',       title: '🛡️ 守卫请睁眼',     hint: '选择守护 1 名玩家免受狼刀（不可连续两晚守同一人）' },
  { id: 'dreamer',     title: '🌙 摄梦人请睁眼',   hint: '每晚必须催眠 1 名玩家免疫狼刀/毒（连梦两晚同人则梦死）' },
  { id: 'mech_wolf',   title: '🤖 机械狼请睁眼',   hint: '首夜：选择学习 1 名玩家的身份技能（并入对应能力）', firstNightOnly: true },
  { id: 'miracle',     title: '✨ 奇迹商人请睁眼', hint: '首夜：选择赐予 1 名玩家幸运技能（赐狼则次日殉职）', firstNightOnly: true },
  { id: 'wolves',      title: '🐺 狼人请睁眼',     hint: '狼人共同商议袭击 1 名玩家（可空刀）' },
  { id: 'wolf_beauty', title: '💋 狼美人请睁眼',   hint: '选择魅惑 1 名玩家（狼美人出局时被魅惑者殉情）' },
  { id: 'witch',       title: '🧪 女巫请睁眼',     hint: '告知女巫今晚倒牌对象；女巫决定是否使用解药或毒药' },
  { id: 'seer',        title: '🔮 预言家请睁眼',   hint: '选择查验 1 名玩家是好人还是狼人' },
  { id: 'psychic',     title: '👁️ 通灵师请睁眼',   hint: '选择查验 1 名玩家的精确身份牌' },
];

function getBoard(id) {
  return BOARDS.find(b => b.id === id) || BOARDS[1]; // 默认 9人标准局
}

function sanitizeCustomRoles(raw) {
  const clean = {};
  let total = 0;
  if (!raw || typeof raw !== 'object') return { roles: { wolf: 2, seer: 1, witch: 1, villager: 2 }, total: 6 };
  for (const roleId of ROLE_ORDER) {
    const n = Math.max(0, Math.min(8, parseInt(raw[roleId], 10) || 0));
    if (n > 0) {
      clean[roleId] = n;
      total += n;
    }
  }
  return { roles: clean, total };
}

function expandRoles(roleMap) {
  const deck = [];
  for (const roleId of ROLE_ORDER) {
    const cnt = roleMap[roleId] || 0;
    for (let i = 0; i < cnt; i++) deck.push(roleId);
  }
  return deck;
}

module.exports = {
  ROLES,
  ROLE_ORDER,
  BOARDS,
  NIGHT_STEP_ORDER,
  getBoard,
  sanitizeCustomRoles,
  expandRoles,
};
