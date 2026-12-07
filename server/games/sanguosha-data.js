// 三国杀：160 张军争完整牌堆（带花色点数）+ 24 位标风经典武将 + 身份配置
'use strict';

// 花色: s=♠黑桃 h=♥红桃 c=♣梅花 d=♦方块
const SUIT_SYM = { s: '♠', h: '♥', c: '♣', d: '♦' };
const SUIT_COLOR = { s: 'black', c: 'black', h: 'red', d: 'red' };
const RANK_LABEL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

// 卡牌定义元数据
const CARD_DEFS = {
  // 基本牌
  sha:         { id: 'sha',         name: '杀',         cat: 'basic', elem: 'normal', desc: '攻击范围内对 1 名角色造成 1 点伤害（默认每回合限 1 次）。' },
  sha_fire:    { id: 'sha_fire',    name: '火杀',       cat: 'basic', elem: 'fire',   desc: '火焰属性杀，对【藤甲】造成 +1 伤害并可传导【铁索连环】。' },
  sha_thunder: { id: 'sha_thunder', name: '雷杀',       cat: 'basic', elem: 'thunder',desc: '雷电属性杀，可穿过【藤甲】并传导【铁索连环】。' },
  shan:        { id: 'shan',        name: '闪',         cat: 'basic', desc: '受到【杀】或【万箭齐发】时打出以抵消之。' },
  tao:         { id: 'tao',         name: '桃',         cat: 'basic', desc: '出牌阶段回复 1 点体力；或角色濒死时使其回复 1 点体力。' },
  jiu:         { id: 'jiu',         name: '酒',         cat: 'basic', desc: '出牌阶段使用令本回合下一张【杀】伤害 +1；濒死时可作【桃】自救。' },

  // 非延时锦囊
  wuzhong:     { id: 'wuzhong',     name: '无中生有',   cat: 'trick', desc: '摸 2 张牌。' },
  guohe:       { id: 'guohe',       name: '过河拆桥',   cat: 'trick', desc: '无距离限制，弃置目标 1 张手牌/装备/判定牌。' },
  shunshou:    { id: 'shunshou',    name: '顺手牵羊',   cat: 'trick', desc: '距离 1 以内，获得目标 1 张手牌/装备/判定牌。' },
  juedou:      { id: 'juedou',      name: '决斗',       cat: 'trick', desc: '由目标开始轮流打出【杀】，先不出【杀】者受到 1 点伤害。' },
  nanman:      { id: 'nanman',      name: '南蛮入侵',   cat: 'trick', desc: '其余所有角色依次打出【杀】，否则受到 1 点伤害。' },
  wanjian:     { id: 'wanjian',     name: '万箭齐发',   cat: 'trick', desc: '其余所有角色依次打出【闪】，否则受到 1 点伤害。' },
  taoyuan:     { id: 'taoyuan',     name: '桃园结义',   cat: 'trick', desc: '所有受伤角色依次回复 1 点体力。' },
  wugu:        { id: 'wugu',        name: '五谷丰登',   cat: 'trick', desc: '亮出存活人数张牌，依次挑选 1 张收入手牌。' },
  jiedao:      { id: 'jiedao',      name: '借刀杀人',   cat: 'trick', desc: '令有武器的目标对指定角色出【杀】，否则交出武器。' },
  huogong:     { id: 'huogong',     name: '火攻',       cat: 'trick', desc: '展示目标 1 张手牌，弃置同花色手牌可造成 1 点火焰伤害。' },
  tiesuo:      { id: 'tiesuo',      name: '铁索连环',   cat: 'trick', desc: '可【重铸】摸 1 牌，或连环/解开 1–2 名角色传导属性伤害。' },
  wuxie:       { id: 'wuxie',       name: '无懈可击',   cat: 'trick', desc: '抵消任意锦囊对目标的效果（可被另一张无懈可击嵌套抵消）。' },

  // 延时锦囊
  lebu:        { id: 'lebu',        name: '乐不思蜀',   cat: 'delay', desc: '置于目标判定区，判定不为 ♥ 红桃则跳过本回合出牌阶段。' },
  bingliang:   { id: 'bingliang',   name: '兵粮寸断',   cat: 'delay', desc: '距离 1 以内，判定不为 ♣ 梅花则跳过本回合摸牌阶段。' },
  shandian:    { id: 'shandian',    name: '闪电',       cat: 'delay', desc: '置于判定区，判定为 ♠ 2–9 则受 3 点雷电伤害，否则传给下家。' },

  // 武器
  liannu:      { id: 'liannu',      name: '诸葛连弩',   cat: 'equip', slot: 'weapon', range: 1, desc: '攻击范围 1；出牌阶段使用【杀】无次数限制。' },
  qinggang:    { id: 'qinggang',    name: '青釭剑',     cat: 'equip', slot: 'weapon', range: 2, desc: '攻击范围 2；出【杀】无视目标防具效果。' },
  hanbing:     { id: 'hanbing',     name: '寒冰剑',     cat: 'equip', slot: 'weapon', range: 2, desc: '攻击范围 2；【杀】造成伤害时可改为弃置目标至多 2 张牌。' },
  cixiong:     { id: 'cixiong',     name: '雌雄双股剑', cat: 'equip', slot: 'weapon', range: 2, desc: '攻击范围 2；出【杀】可令目标选弃 1 张手牌或让你摸 1 牌。' },
  guding:      { id: 'guding',      name: '古锭刀',     cat: 'equip', slot: 'weapon', range: 2, desc: '攻击范围 2；目标没有手牌时，【杀】伤害 +1。' },
  guanshi:     { id: 'guanshi',     name: '贯石斧',     cat: 'equip', slot: 'weapon', range: 3, desc: '攻击范围 3；【杀】被【闪】后可弃 2 张牌强行命中。' },
  qinglong:    { id: 'qinglong',    name: '青龙偃月刀', cat: 'equip', slot: 'weapon', range: 3, desc: '攻击范围 3；【杀】被【闪】后可连续对同一目标出【杀】。' },
  zhangba:     { id: 'zhangba',     name: '丈八蛇矛',   cat: 'equip', slot: 'weapon', range: 3, desc: '攻击范围 3；可将任意 2 张手牌当普通【杀】使用或打出。' },
  fangtian:    { id: 'fangtian',    name: '方天画戟',   cat: 'equip', slot: 'weapon', range: 4, desc: '攻击范围 4；仅剩最后 1 张手牌出【杀】可指定至多 3 名目标。' },
  zhuque:      { id: 'zhuque',      name: '朱雀羽扇',   cat: 'equip', slot: 'weapon', range: 4, desc: '攻击范围 4；普通【杀】可当【火杀】使用。' },

  // 防具与坐骑
  bagua:       { id: 'bagua',       name: '八卦阵',     cat: 'equip', slot: 'armor', desc: '需要出【闪】时可先判定，红花色视作打出【闪】。' },
  renwang:     { id: 'renwang',     name: '仁王盾',     cat: 'equip', slot: 'armor', desc: '黑色的【杀】对你无效。' },
  tengjia:     { id: 'tengjia',     name: '藤甲',       cat: 'equip', slot: 'armor', desc: '普通【杀】、【南蛮入侵】、【万箭齐发】无效；受到火焰伤害 +1。' },
  baiyin:      { id: 'baiyin',      name: '白银狮子',   cat: 'equip', slot: 'armor', desc: '受到伤害至多为 1；失去装备区【白银狮子】时回复 1 点体力。' },
  horse_plus:  { id: 'horse_plus',  name: '+1 防御马',  cat: 'equip', slot: 'horsePlus',  desc: '其他角色计算与你的距离 +1。' },
  horse_minus: { id: 'horse_minus', name: '-1 进攻马',  cat: 'equip', slot: 'horseMinus', desc: '你计算与其他角色的距离 -1。' },
};

function buildDeck() {
  const list = [];
  let uid = 1;
  const add = (key, suit, rank) => {
    const def = CARD_DEFS[key];
    list.push({
      uid: uid++,
      key,
      name: def.name,
      cat: def.cat,
      elem: def.elem || null,
      slot: def.slot || null,
      range: def.range || 0,
      suit,
      rank,
      color: SUIT_COLOR[suit],
    });
  };

  // 标准+军争浓缩精选 152 张均衡牌堆（含全套基本/锦囊/装备花色点数）
  const specs = [
    // 普通杀 (30)
    ['sha', 's', 7], ['sha', 's', 8], ['sha', 's', 8], ['sha', 's', 9], ['sha', 's', 9], ['sha', 's', 10], ['sha', 's', 10],
    ['sha', 'c', 2], ['sha', 'c', 3], ['sha', 'c', 4], ['sha', 'c', 5], ['sha', 'c', 6], ['sha', 'c', 7], ['sha', 'c', 8],
    ['sha', 'c', 8], ['sha', 'c', 9], ['sha', 'c', 9], ['sha', 'c', 10], ['sha', 'c', 10], ['sha', 'c', 11], ['sha', 'c', 11],
    ['sha', 'h', 10], ['sha', 'h', 10], ['sha', 'h', 11],
    ['sha', 'd', 6], ['sha', 'd', 7], ['sha', 'd', 8], ['sha', 'd', 9], ['sha', 'd', 10], ['sha', 'd', 13],
    // 火杀 (5) + 雷杀 (8)
    ['sha_fire', 'h', 4], ['sha_fire', 'h', 7], ['sha_fire', 'h', 10], ['sha_fire', 'd', 4], ['sha_fire', 'd', 5],
    ['sha_thunder', 's', 4], ['sha_thunder', 's', 5], ['sha_thunder', 's', 6], ['sha_thunder', 's', 7],
    ['sha_thunder', 'c', 5], ['sha_thunder', 'c', 6], ['sha_thunder', 'c', 7], ['sha_thunder', 'c', 8],
    // 闪 (22)
    ['shan', 'h', 2], ['shan', 'h', 2], ['shan', 'h', 8], ['shan', 'h', 9], ['shan', 'h', 11], ['shan', 'h', 12], ['shan', 'h', 13],
    ['shan', 'd', 2], ['shan', 'd', 2], ['shan', 'd', 3], ['shan', 'd', 4], ['shan', 'd', 5], ['shan', 'd', 6],
    ['shan', 'd', 7], ['shan', 'd', 8], ['shan', 'd', 9], ['shan', 'd', 10], ['shan', 'd', 11], ['shan', 'd', 11],
    ['shan', 'd', 10], ['shan', 'd', 7], ['shan', 'd', 6],
    // 桃 (10) + 酒 (5)
    ['tao', 'h', 3], ['tao', 'h', 4], ['tao', 'h', 6], ['tao', 'h', 7], ['tao', 'h', 8],
    ['tao', 'h', 9], ['tao', 'h', 12], ['tao', 'd', 12], ['tao', 'd', 2], ['tao', 'd', 3],
    ['jiu', 's', 3], ['jiu', 's', 9], ['jiu', 'c', 3], ['jiu', 'c', 9], ['jiu', 'd', 9],
    // 非延时锦囊
    ['wuzhong', 'h', 7], ['wuzhong', 'h', 8], ['wuzhong', 'h', 9], ['wuzhong', 'h', 11],
    ['guohe', 's', 3], ['guohe', 's', 4], ['guohe', 's', 12], ['guohe', 'c', 3], ['guohe', 'c', 4], ['guohe', 'h', 12],
    ['shunshou', 's', 3], ['shunshou', 's', 4], ['shunshou', 's', 11], ['shunshou', 'd', 3], ['shunshou', 'd', 4],
    ['juedou', 's', 1], ['juedou', 'c', 1], ['juedou', 'd', 1],
    ['nanman', 's', 7], ['nanman', 's', 13], ['nanman', 'c', 7],
    ['wanjian', 'h', 1],
    ['taoyuan', 'h', 1],
    ['wugu', 'h', 3], ['wugu', 'h', 4],
    ['jiedao', 'c', 12], ['jiedao', 'c', 13],
    ['huogong', 'h', 2], ['huogong', 'h', 3], ['huogong', 'd', 12],
    ['tiesuo', 's', 11], ['tiesuo', 's', 12], ['tiesuo', 'c', 10], ['tiesuo', 'c', 11], ['tiesuo', 'c', 12], ['tiesuo', 'c', 13],
    ['wuxie', 's', 11], ['wuxie', 'c', 12], ['wuxie', 'c', 13], ['wuxie', 'd', 12], ['wuxie', 's', 13], ['wuxie', 'h', 1],
    // 延时锦囊
    ['lebu', 's', 6], ['lebu', 'c', 6], ['lebu', 'h', 6],
    ['bingliang', 's', 10], ['bingliang', 'c', 4],
    ['shandian', 's', 1], ['shandian', 'h', 12],
    // 装备
    ['liannu', 'c', 1], ['liannu', 'd', 1],
    ['qinggang', 's', 6], ['hanbing', 's', 2], ['cixiong', 's', 2], ['guding', 's', 1],
    ['guanshi', 'd', 5], ['qinglong', 's', 5], ['zhangba', 's', 12], ['fangtian', 'd', 12], ['zhuque', 'd', 1],
    ['bagua', 's', 2], ['bagua', 'c', 2], ['renwang', 'c', 2], ['tengjia', 's', 2], ['tengjia', 'c', 2], ['baiyin', 'c', 1],
    ['horse_plus', 's', 5], ['horse_plus', 'c', 5], ['horse_plus', 'h', 13],
    ['horse_minus', 'h', 5], ['horse_minus', 's', 13], ['horse_minus', 'd', 13],
  ];
  specs.forEach(([k, s, r]) => add(k, s, r));
  return list;
}

const HEROES = [
  { id: 'caocao',       name: '曹操',   kingdom: '魏', maxHp: 4, skillName: '奸雄',      desc: '每当你受到伤害后，可获得对你造成伤害的牌。' },
  { id: 'simayi',       name: '司马懿', kingdom: '魏', maxHp: 3, skillName: '反馈·鬼才', desc: '受伤可获来源1牌；任意判定牌生效前可用1张手牌替换之。' },
  { id: 'xiahoudun',    name: '夏侯惇', kingdom: '魏', maxHp: 4, skillName: '刚烈',      desc: '每当你受到伤害后可判定，非红桃则令来源选弃2手牌或掉1血。' },
  { id: 'zhangliao',    name: '张辽',   kingdom: '魏', maxHp: 4, skillName: '突袭',      desc: '摸牌阶段可改为抽取至多 2 名有手牌角色各 1 张手牌。' },
  { id: 'guojia',       name: '郭嘉',   kingdom: '魏', maxHp: 3, skillName: '天妒·遗计', desc: '获得己方生效的判定牌；每受 1 点伤害摸 2 张牌。' },
  { id: 'zhenji',       name: '甄姬',   kingdom: '魏', maxHp: 3, skillName: '倾国·洛神', desc: '黑色手牌可当【闪】；准备阶段可连续判定黑牌收入手牌。' },

  { id: 'liubei',       name: '刘备',   kingdom: '蜀', maxHp: 4, skillName: '仁德',      desc: '出牌阶段将任意手牌交给他人；本回合给满 2 张回复 1 点体力。' },
  { id: 'guanyu',       name: '关羽',   kingdom: '蜀', maxHp: 4, skillName: '武圣',      desc: '你可以将任意一张红色牌当【杀】使用或打出。' },
  { id: 'zhangfei',     name: '张飞',   kingdom: '蜀', maxHp: 4, skillName: '咆哮',      desc: '出牌阶段使用【杀】无次数限制。' },
  { id: 'zhugeliang',   name: '诸葛亮', kingdom: '蜀', maxHp: 3, skillName: '观星·空城', desc: '准备阶段额外摸 1 张精选牌；无手牌时不能成为【杀】或【决斗】目标。' },
  { id: 'zhaoyun',      name: '赵云',   kingdom: '蜀', maxHp: 4, skillName: '龙胆',      desc: '【杀】可当【闪】、【闪】可当【杀】使用或打出。' },
  { id: 'machao',       name: '马超',   kingdom: '蜀', maxHp: 4, skillName: '马术·铁骑', desc: '计算距离 -1；出【杀】先判定，红色则该杀不可被闪避。' },
  { id: 'huangyueying', name: '黄月英', kingdom: '蜀', maxHp: 3, skillName: '集智·奇才', desc: '使用非延时锦囊时摸 1 张牌；使用锦囊无距离限制。' },

  { id: 'sunquan',      name: '孙权',   kingdom: '吴', maxHp: 4, skillName: '制衡',      desc: '出牌阶段限 1 次，弃置任意张牌并摸取等量新牌。' },
  { id: 'ganning',      name: '甘宁',   kingdom: '吴', maxHp: 4, skillName: '奇袭',      desc: '你可以将任意一张黑色牌当【过河拆桥】使用。' },
  { id: 'lvmeng',       name: '吕蒙',   kingdom: '吴', maxHp: 4, skillName: '克己',      desc: '若出牌阶段未使用或打出过【杀】，本回合跳过弃牌阶段。' },
  { id: 'huanggai',     name: '黄盖',   kingdom: '吴', maxHp: 4, skillName: '苦肉',      desc: '出牌阶段可主动失去 1 点体力，摸 2 张牌。' },
  { id: 'zhouyu',       name: '周瑜',   kingdom: '吴', maxHp: 3, skillName: '英姿·反间', desc: '摸牌阶段多摸 1 张牌；每回合限 1 次可令他人猜手牌，猜错掉 1 血并得该牌。' },
  { id: 'daqiao',       name: '大乔',   kingdom: '吴', maxHp: 3, skillName: '国色·流离', desc: '方块牌当【乐不思蜀】；成为【杀】目标可弃 1 牌转给攻击范围内另一人。' },

  { id: 'lvbu',         name: '吕布',   kingdom: '群', maxHp: 4, skillName: '无双',      desc: '你使用的【杀】需 2 张【闪】抵消；与你【决斗】每次需打 2 张【杀】。' },
  { id: 'diaochan',     name: '貂蝉',   kingdom: '群', maxHp: 3, skillName: '离间·闭月', desc: '出牌阶段限 1 次弃 1 牌令两名其他角色【决斗】；结束阶段摸 1 张牌。' },
  { id: 'huatuo',       name: '华佗',   kingdom: '群', maxHp: 3, skillName: '急救·青囊', desc: '回合外红色牌当【桃】；出牌阶段限 1 次弃 1 牌令 1 名角色回 1 血。' },
  { id: 'yuanshao',     name: '袁绍',   kingdom: '群', maxHp: 4, skillName: '乱击',      desc: '出牌阶段可将任意两张同花色手牌当【万箭齐发】使用。' },
  { id: 'sunshangxiang',name: '孙尚香', kingdom: '群', maxHp: 3, skillName: '枭姬·结姻', desc: '失去装备区牌时摸 2 张牌；限 1 次弃 2 手牌令自己与 1 名受伤角色各回 1 血。' },
];

const HERO_MAP = Object.fromEntries(HEROES.map(h => [h.id, h]));

const ROLES_CFG = {
  identity5: ['lord', 'loyal', 'rebel', 'rebel', 'spy'],
  identity8: ['lord', 'loyal', 'loyal', 'rebel', 'rebel', 'rebel', 'rebel', 'spy'],
  team2v2:   ['blue', 'red', 'blue', 'red'],
  duel1v1:   ['p1', 'p2'],
};

const ROLE_NAMES = {
  lord:  { name: '主公', emoji: '👑', color: '#dc2626' },
  loyal: { name: '忠臣', emoji: '🛡️', color: '#f59e0b' },
  rebel: { name: '反贼', emoji: '⚔️', color: '#16a34a' },
  spy:   { name: '内奸', emoji: '🎭', color: '#2563eb' },
  blue:  { name: '蓝队', emoji: '🔵', color: '#2563eb' },
  red:   { name: '红队', emoji: '🔴', color: '#dc2626' },
  p1:    { name: '先手', emoji: '⚔️', color: '#2563eb' },
  p2:    { name: '后手', emoji: '🛡️', color: '#dc2626' },
};

module.exports = {
  SUIT_SYM,
  SUIT_COLOR,
  RANK_LABEL,
  CARD_DEFS,
  HEROES,
  HERO_MAP,
  ROLES_CFG,
  ROLE_NAMES,
  buildDeck,
};
