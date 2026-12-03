#!/usr/bin/env node
'use strict';
const path = require('path');
const { Accounts } = require('./accounts');

const args = process.argv.slice(2);
const revoke = args.includes('--revoke');
const name = args.find(a => !a.startsWith('-'));

if (!name) {
  console.log('用法: node server/set-admin.js <用户名> [--revoke]');
  process.exit(1);
}

const file = process.env.ACCOUNTS_FILE || path.join(__dirname, '..', 'data', 'accounts.json');
const accounts = new Accounts(file);
const id = name.trim().toLowerCase();
const user = accounts.user(id);

if (!user) {
  console.error('找不到用户:', name, '(请先在网页注册该账号，或改用控制台认领密钥)');
  process.exit(1);
}

accounts.setRole(id, !revoke);
console.log((revoke ? '已取消管理员权限:' : '已设为管理员:'), user.name);
console.log('提示: 若兰花游戏厅进程正在运行，请重启服务 (如 sudo systemctl restart gameshall.service) 或直接用 /admin.html 认领密钥即时生效。');
