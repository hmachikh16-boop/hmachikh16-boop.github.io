#!/usr/bin/env node
/*
 * يزرع apps-catalog.json داخل index.html بين علامتي APPS-CATALOG.
 *
 * الاستخدام:
 *   node tools/inject-catalog.js          كتابة (فقط إذا تغيّر شيء)
 *   node tools/inject-catalog.js --check  فحص فقط، exit 1 عند الاختلاف
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const catalogPath = path.join(root, 'apps-catalog.json');
const indexPath = path.join(root, 'index.html');
const START = '/* APPS-CATALOG:START */';
const END = '/* APPS-CATALOG:END */';

const checkOnly = process.argv.includes('--check');

function fail(message) {
  console.error('inject-catalog: ' + message);
  process.exit(2);
}

if (!fs.existsSync(catalogPath)) fail('apps-catalog.json غير موجود');
if (!fs.existsSync(indexPath)) fail('index.html غير موجود');

let catalog;
try {
  catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
} catch (e) {
  fail('apps-catalog.json ليس JSON صالحًا: ' + e.message);
}
if (!Array.isArray(catalog)) fail('apps-catalog.json يجب أن يكون مصفوفة تطبيقات');
catalog.forEach(function (app, i) {
  if (!app || typeof app.name !== 'string' || !app.name.trim()) fail('التطبيق رقم ' + i + ' بلا اسم');
  if (!Array.isArray(app.platforms) || !app.platforms.length) fail('التطبيق "' + app.name + '" بلا منصات');
});

const html = fs.readFileSync(indexPath, 'utf8');
const startAt = html.indexOf(START);
const endAt = html.indexOf(END);
if (startAt < 0 || endAt < 0 || endAt < startAt) fail('علامتا APPS-CATALOG غير موجودتين في index.html');

/* JSON صالح داخل JS، مع بادئة سطرين ليتناسب مع تنسيق السكربت. */
const arrayText = JSON.stringify(catalog, null, 2).replace(/\n/g, '\n  ');
const block = START + '\n  var APPS = ' + arrayText + ';\n  ' + END;

const before = html.slice(0, startAt);
const after = html.slice(endAt + END.length);
const next = before + block + after;

if (next === html) {
  console.log('inject-catalog: المتجر متزامن مع الكتالوج (لا تغيير)');
  process.exit(0);
}

if (checkOnly) {
  console.log('inject-catalog: يوجد اختلاف بين apps-catalog.json و index.html');
  process.exit(1);
}

fs.writeFileSync(indexPath, next, 'utf8');
console.log('inject-catalog: حُقن ' + catalog.length + ' تطبيقًا في index.html');
