// 大富翁 32 格都市棋盘、地契租金表、机会/命运事件与策略锦囊卡定义
'use strict';

// 顺时针 32 格：0..7 底边(右->左), 8..15 左边(下->上), 16..23 顶边(左->右), 24..31 右边(上->下)
const TILES = [
  { id: 0,  type: 'start',   name: '起点·兰花广场', emoji: '🏁', desc: '经过或停留领取工资 ¥2000' },
  { id: 1,  type: 'prop',    name: '锦里小巷',      group: 'brown',  price: 600,  buildCost: 400,  rents: [60, 200, 500, 1100, 1800, 2600] },
  { id: 2,  type: 'fate',    name: '命运',          emoji: '🔮', desc: '抽取一张命运卡' },
  { id: 3,  type: 'prop',    name: '宽窄老街',      group: 'brown',  price: 700,  buildCost: 400,  rents: [70, 240, 600, 1250, 2000, 2900] },
  { id: 4,  type: 'tax',     name: '个人所得税',    emoji: '💸', amount: 800, desc: '缴纳税款 ¥800 注入公共奖池' },
  { id: 5,  type: 'station', name: '城南火车站',    emoji: '🚂', price: 1500, rents: [300, 600, 1200, 2200] },
  { id: 6,  type: 'prop',    name: '书院街',        group: 'sky',    price: 1000, buildCost: 500,  rents: [90, 320, 800, 1600, 2400, 3400] },
  { id: 7,  type: 'prop',    name: '兰花湖畔',      group: 'sky',    price: 1100, buildCost: 500,  rents: [100, 360, 880, 1750, 2600, 3600] },

  { id: 8,  type: 'jail',    name: '拘留所',        emoji: '🚔', desc: '路过探望无事；被抓入狱需停掷或交保释金 ¥500' },
  { id: 9,  type: 'prop',    name: '星光大道',      group: 'pink',   price: 1400, buildCost: 700,  rents: [130, 460, 1100, 2200, 3200, 4400] },
  { id: 10, type: 'util',    name: '国网电力局',    emoji: '⚡', price: 1400, desc: '过路费 = 骰子点数 × 120（水电齐聚 × 280）' },
  { id: 11, type: 'prop',    name: '次元夜市',      group: 'pink',   price: 1500, buildCost: 700,  rents: [140, 500, 1200, 2350, 3400, 4600] },
  { id: 12, type: 'chance',  name: '机会',          emoji: '🎁', desc: '抽取一张机会卡或获得锦囊卡' },
  { id: 13, type: 'station', name: '跨海轮渡港',    emoji: '⛴️', price: 1500, rents: [300, 600, 1200, 2200] },
  { id: 14, type: 'prop',    name: '烤串不夜城',    group: 'orange', price: 1800, buildCost: 900,  rents: [180, 620, 1500, 2800, 4000, 5400] },
  { id: 15, type: 'prop',    name: '火锅码头',      group: 'orange', price: 1900, buildCost: 900,  rents: [190, 660, 1600, 3000, 4200, 5600] },

  { id: 16, type: 'park',    name: '市政大红包',    emoji: '🅿️', desc: '免费停靠并领取奖池内的全部税金积累！' },
  { id: 17, type: 'prop',    name: '滨江长廊',      group: 'red',    price: 2200, buildCost: 1100, rents: [220, 760, 1850, 3400, 4800, 6400] },
  { id: 18, type: 'chance',  name: '机会',          emoji: '🎁', desc: '抽取一张机会卡或获得锦囊卡' },
  { id: 19, type: 'prop',    name: '摩天轮乐园',    group: 'red',    price: 2300, buildCost: 1100, rents: [230, 800, 1950, 3600, 5000, 6600] },
  { id: 20, type: 'station', name: '中央地铁站',    emoji: '🚇', price: 1500, rents: [300, 600, 1200, 2200] },
  { id: 21, type: 'prop',    name: '创业金融大厦',  group: 'yellow', price: 2600, buildCost: 1300, rents: [260, 900, 2200, 4000, 5600, 7400] },
  { id: 22, type: 'util',    name: '清泉水务局',    emoji: '💧', price: 1400, desc: '过路费 = 骰子点数 × 120（水电齐聚 × 280）' },
  { id: 23, type: 'prop',    name: '黄金交易所',    group: 'yellow', price: 2800, buildCost: 1300, rents: [280, 980, 2400, 4300, 6000, 7800] },

  { id: 24, type: 'gotojail', name: '违章查封',     emoji: '🚨', desc: '违反市规，直接送入拘留所（不领起点工资）' },
  { id: 25, type: 'prop',    name: '翠湖别墅区',    group: 'green',  price: 3000, buildCost: 1500, rents: [320, 1100, 2650, 4800, 6600, 8600] },
  { id: 26, type: 'fate',    name: '命运',          emoji: '🔮', desc: '抽取一张命运卡' },
  { id: 27, type: 'prop',    name: '兰苑山庄',      group: 'green',  price: 3200, buildCost: 1500, rents: [350, 1200, 2900, 5200, 7200, 9200] },
  { id: 28, type: 'station', name: '国际航空港',    emoji: '✈️', price: 1500, rents: [300, 600, 1200, 2200] },
  { id: 29, type: 'prop',    name: '东方星辰塔',    group: 'indigo', price: 3600, buildCost: 1800, rents: [420, 1400, 3400, 6000, 8200, 10600] },
  { id: 30, type: 'tax',     name: '奢侈消费税',    emoji: '💎', amount: 1000, desc: '缴纳税款 ¥1000 注入公共奖池' },
  { id: 31, type: 'prop',    name: '天际皇家中心',  group: 'indigo', price: 4200, buildCost: 1800, rents: [520, 1750, 4200, 7200, 9600, 12500] },
];

const GROUP_COLORS = {
  brown:  { name: '城南老街', color: '#8d5524' },
  sky:    { name: '学府湖畔', color: '#38bdf8' },
  pink:   { name: '潮流商圈', color: '#ec4899' },
  orange: { name: '美食夜市', color: '#f97316' },
  red:    { name: '滨江文旅', color: '#ef4444' },
  yellow: { name: '金融中心', color: '#eab308' },
  green:  { name: '生态豪宅', color: '#22c55e' },
  indigo: { name: '巅峰地标', color: '#4f46e5' },
};

const CARDS = {
  remote:   { id: 'remote',   name: '遥控骰子', emoji: '🎛️', desc: '掷骰前使用，指定本次两颗骰子的总点数（2–12）！' },
  shield:   { id: 'shield',   name: '免租护盾', emoji: '🛡️', desc: '被动或主动使用：拥有时踩中敌方地盘可一键免除该次租金！' },
  demolish: { id: 'demolish', name: '拆迁卡',   emoji: '🚧', desc: '指定对手一座已建房屋的地块，使其建筑等级 -1！' },
  bail:     { id: 'bail',     name: '出狱金牌', emoji: '🔑', desc: '在拘留所时立即免费无条件出狱！' },
};

const CHANCE_EVENTS = [
  { id: 'c_start',   text: '专车接送直达【起点】，立刻领取 ¥2000 工资！', kind: 'move', target: 0, collectStart: true },
  { id: 'c_tower',   text: '受邀参观【天际皇家中心】，立即前往该地！', kind: 'move', target: 31, collectStart: true },
  { id: 'c_div',     text: '年终股票分红，入账现金 ¥1200！', kind: 'cash', delta: 1200 },
  { id: 'c_gift_all', text: '全城发红包！每位对手向你敬献 ¥300 贺礼', kind: 'collectAll', amount: 300 },
  { id: 'c_card_r',  text: '科技大爆发！获得一张【🎛️ 遥控骰子】锦囊卡', kind: 'giveCard', card: 'remote' },
  { id: 'c_card_s',  text: '商保理赔到位！获得一张【🛡️ 免租护盾】锦囊卡', kind: 'giveCard', card: 'shield' },
  { id: 'c_upgrade', text: '市政旧改补贴：随机一座己方地产免费升 1 级房屋！', kind: 'freeBuild' },
  { id: 'c_back3',   text: '走错了出口，向后退 3 步！', kind: 'moveRel', steps: -3 },
  { id: 'c_repair',  text: '城市环保排查：每座房屋缴纳维护费 ¥200（注入奖池）', kind: 'houseTax', perHouse: 200 },
  { id: 'c_bail',    text: '市政荣誉市民：获得一张【🔑 出狱金牌】！', kind: 'giveCard', card: 'bail' },
];

const FATE_EVENTS = [
  { id: 'f_inherit', text: '远房亲戚遗产继承，获得现金 ¥1500！', kind: 'cash', delta: 1500 },
  { id: 'f_lotto',   text: '福彩刮刮乐中奖，喜提 ¥1000！', kind: 'cash', delta: 1000 },
  { id: 'f_speed',   text: '超速飙车被罚 ¥600（注入公共奖池）', kind: 'tax', amount: 600 },
  { id: 'f_med',     text: '体检保健开销 ¥500（注入公共奖池）', kind: 'tax', amount: 500 },
  { id: 'f_jail',    text: '税务稽查被带走调查，直接送入拘留所！', kind: 'jail' },
  { id: 'f_demo',    text: '获赠城市规划审批权：获得一张【🚧 拆迁卡】！', kind: 'giveCard', card: 'demolish' },
  { id: 'f_treat',   text: '请全桌朋友喝兰花茶！向每位存活对手支付 ¥250', kind: 'payAll', amount: 250 },
  { id: 'f_park',    text: '顺风车直达【市政大红包】停车场！', kind: 'move', target: 16, collectStart: false },
  { id: 'f_bonus',   text: '房产增值退税，返还现金 ¥800！', kind: 'cash', delta: 800 },
  { id: 'f_shield',  text: '锦鲤附体！获得一张【🛡️ 免租护盾】锦囊卡', kind: 'giveCard', card: 'shield' },
];

module.exports = {
  TILES,
  GROUP_COLORS,
  CARDS,
  CHANCE_EVENTS,
  FATE_EVENTS,
};
