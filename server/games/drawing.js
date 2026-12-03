'use strict';

const MAX_INK = 9_000;
const WORDS = [
  ['动物', '长颈鹿', '大熊猫/熊猫', '企鹅', '大象', '章鱼', '海豚', '螃蟹', '乌龟', '蝴蝶', '小猫/猫'],
  ['食物', '冰淇淋/雪糕', '西瓜', '汉堡/汉堡包', '薯条', '蛋糕', '煎蛋/荷包蛋', '披萨/比萨', '寿司', '饺子', '糖葫芦'],
  ['日用品', '雨伞/伞', '牙刷', '剪刀', '闹钟', '眼镜', '钥匙', '书包', '手电筒', '耳机', '水壶'],
  ['户外', '雪人', '风筝', '帐篷', '彩虹', '雪山', '瀑布', '火山', '滑梯', '摩天轮', '跷跷板'],
  ['交通工具', '自行车/单车', '公交车/公共汽车/巴士', '火车', '帆船', '直升机', '热气球', '校车', '救护车'],
].flatMap(([category, ...words]) => words.map(word => ({ category, answers: word.split('/') })));

// Each segment contains [color, size, x1, y1, x2, y2], with coordinates on a 0–1000 grid.
function validSegment(segment) {
  return Array.isArray(segment) && segment.length === 6 && segment.every(Number.isInteger) &&
    segment[0] >= 0 && segment[0] <= 7 && segment[1] >= 0 && segment[1] <= 2 &&
    segment.slice(2).every(value => value >= 0 && value <= 1000);
}

function validInk(ink) {
  return Array.isArray(ink) && ink.length > 0 && ink.length <= 64 && ink.every(validSegment);
}

module.exports = { WORDS, MAX_INK, validInk };
