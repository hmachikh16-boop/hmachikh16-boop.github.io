#!/usr/bin/env node
/*
 * يصلح النصوص العربية المشوّرة في ملفات JSON (UTF-8 قُرئ خطأً كـ Windows-1256).
 * الاستخدام: node tools/fix-mojibake.js <file.json> [--write]
 */
'use strict';
const fs = require('fs');

const file = process.argv[2];
const write = process.argv.includes('--write');
if (!file) { console.error('usage: node fix-mojibake.js file.json [--write]'); process.exit(2); }

const decoder = new TextDecoder('windows-1256');
const byteOf = new Map();
for (let b = 0; b < 256; b++) {
  const ch = decoder.decode(Uint8Array.from([b]));
  if (!byteOf.has(ch)) byteOf.set(ch, b);
}
function encode1256(str) {
  const out = [];
  for (const ch of str) {
    const b = byteOf.get(ch);
    if (b == null) return null;
    out.push(b);
  }
  return Buffer.from(out);
}
function repairString(str) {
  if (typeof str !== 'string' || !str) return str;
  /* النص السليم لن يتغيّر: إعادة الترميز ستنتج بايتات غير صالحة كـ UTF-8. */
  const bytes = encode1256(str);
  if (!bytes) return str;
  const fixed = bytes.toString('utf8');
  if (fixed.includes('\uFFFD')) return str;
  if (!/[\u0600-\u06FF]/.test(fixed)) return str;
  return fixed;
}

let repaired = 0;
const samples = [];
function walk(value, where) {
  if (typeof value === 'string') {
    const fixed = repairString(value);
    if (fixed !== value) {
      repaired++;
      if (samples.length < 6) samples.push({ where, from: value.slice(0, 40), to: fixed.slice(0, 40) });
    }
    return fixed;
  }
  if (Array.isArray(value)) return value.map((v, i) => walk(v, where + '[' + i + ']'));
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value)) out[key] = walk(value[key], where + '.' + key);
    return out;
  }
  return value;
}

const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
const data = JSON.parse(raw);
const fixedData = walk(data, '$');
console.log('strings repaired:', repaired);
samples.forEach(s => console.log('  ' + s.where + ': "' + s.from + '" -> "' + s.to + '"'));
if (write && repaired) {
  fs.writeFileSync(file, JSON.stringify(fixedData, null, 2) + '\n', 'utf8');
  console.log('written:', file);
}
