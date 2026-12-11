#!/usr/bin/env node
/*
 * يتحقق من سلامة مانيفست التحديث قبل نشره — حتى لا يصل تحديث معطوب للأجهزة.
 *
 * Usage:
 *   node tools/verify-release.js                     # تحقق من apps-site/store-latest.json
 *   node tools/verify-release.js --apk <path> --exe <path>   # + مطابقة البصمات محليًا
 *   node tools/verify-release.js --file <manifest>   # ملف مانيفست آخر
 *
 * يفحص: الحقول الأساسية، صيغ الإصدارات، صحة الروابط (https/tel/mailto)،
 * وصول كل رابط حقيقي (HTTP 200 بعد التوجيه)، ونطاق rollout، و opcjonalnie
 * مطابقة بصمة SHA-256 للملفات المحلية مع المانيفست.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const http = require('http');

const args = process.argv.slice(2);
function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : null;
}

const manifestPath = argValue('--file') || path.join(__dirname, '..', 'store-latest.json');
const apkPath = argValue('--apk');
const exePath = argValue('--exe');

let failures = 0;
let checks = 0;
function ok(msg) { checks++; console.log('  ✓ ' + msg); }
function fail(msg) { checks++; failures++; console.log('  ✗ ' + msg); }

function isValidVersion(v) {
  return typeof v === 'string' && /^\d+(\.\d+){0,3}$/.test(v);
}

function fetchStatus(url, redirectsLeft) {
  return new Promise((resolve) => {
    if (redirectsLeft === undefined) redirectsLeft = 5;
    let settled = false;
    const done = (status, note) => {
      if (settled) return;
      settled = true;
      resolve({ status, note: note || '' });
    };
    let parsed;
    try { parsed = new URL(url); } catch (e) { return done(0, 'invalid URL'); }
    const lib = parsed.protocol === 'http:' ? http : https;
    const req = lib.request(
      url,
      { method: 'HEAD', timeout: 20000, headers: { 'User-Agent': 'apps-store-verify' } },
      (res) => {
        const code = res.statusCode || 0;
        res.resume();
        if (code >= 300 && code < 400 && res.headers.location && redirectsLeft > 0) {
          return resolve(fetchStatus(new URL(res.headers.location, url).toString(), redirectsLeft - 1));
        }
        if (code === 405 || code === 403) {
          // بعض الخوادم ترفض HEAD: نجرّب GET محدود.
          const g = lib.get(url, { timeout: 20000, headers: { 'User-Agent': 'apps-store-verify', Range: 'bytes=0-0' } }, (gr) => {
            gr.resume();
            done(gr.statusCode || 0, 'via GET');
          });
          g.on('error', (e) => done(0, e.message));
          g.on('timeout', () => { g.destroy(); done(0, 'timeout'); });
          return;
        }
        done(code);
      }
    );
    req.on('error', (e) => done(0, e.message));
    req.on('timeout', () => { req.destroy(); done(0, 'timeout'); });
    req.end();
  });
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (c) => hash.update(c))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });
}

async function main() {
  console.log('--- verify-release: ' + manifestPath);

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    ok('الملف JSON صالح');
  } catch (e) {
    fail('تعذّر قراءة المانيفست: ' + e.message);
    process.exit(1);
  }

  // 1) الحقول الأساسية
  if (isValidVersion(manifest.version)) ok('version = ' + manifest.version);
  else fail('version غير صالح: ' + JSON.stringify(manifest.version));

  if (isValidVersion(manifest.desktopVersion)) ok('desktopVersion = ' + manifest.desktopVersion);
  else fail('desktopVersion غير صالح: ' + JSON.stringify(manifest.desktopVersion));

  if (isValidVersion(manifest.minSupportedVersion)) ok('minSupportedVersion = ' + manifest.minSupportedVersion);
  else fail('minSupportedVersion غير صالح');

  if (manifest.rollout == null || (Number(manifest.rollout) >= 0 && Number(manifest.rollout) <= 100)) {
    ok('rollout = ' + (manifest.rollout == null ? '(افتراضي 100)' : manifest.rollout));
  } else fail('rollout خارج النطاق 0..100: ' + manifest.rollout);

  if (!manifest.releaseAt || !isNaN(new Date(manifest.releaseAt).getTime())) ok('releaseAt صالح');
  else fail('releaseAt غير صالح: ' + manifest.releaseAt);

  // 2) صحة الروابط
  const urlFields = ['apkUrl', 'desktopUrl', 'siteUrl', 'supportUrl', 'contactUrl', 'notificationsUrl', 'downloadsUrl'];
  for (const field of urlFields) {
    const v = manifest[field];
    if (v == null || v === '') { ok(field + ' غير موجود (اختياري)'); continue; }
    if (/^(https|tel|mailto):/i.test(String(v))) ok(field + ' صيغته صحيحة');
    else fail(field + ' صيغته غير مقبولة: ' + v);
  }

  // 3) بصمات SHA-256
  for (const field of ['apkSha256', 'desktopSha256']) {
    const v = manifest[field];
    if (v == null || v === '') { fail(field + ' مفقود — التنزيل لن يُتحقق منه'); continue; }
    if (/^[0-9a-f]{64}$/i.test(String(v))) ok(field + ' بصمة SHA-256 صالحة');
    else fail(field + ' ليس بصمة SHA-256: ' + v);
  }

  // 4) وصول الروابط الحقيقية (يتطلب اتصالًا)
  const liveUrls = ['apkUrl', 'desktopUrl', 'siteUrl', 'downloadsUrl']
    .filter((f) => /^https:\/\//i.test(String(manifest[f] || '')));
  for (const field of liveUrls) {
    const { status, note } = await fetchStatus(manifest[field]);
    if (status === 200) ok(field + ' يمكن الوصول إليه (200 ' + note + ')');
    else fail(field + ' لا يستجيب — HTTP ' + status + ' ' + note + ' ← ' + manifest[field]);
  }

  // 5) مطابقة الملفات المحلية اختياريًا
  if (apkPath) {
    if (!fs.existsSync(apkPath)) fail('ملف APK غير موجود: ' + apkPath);
    else {
      const actual = await sha256File(apkPath);
      if (actual === String(manifest.apkSha256 || '').toLowerCase()) ok('بصمة APK مطابقة للمانيفست');
      else fail('بصمة APK لا تطابق المانيفست:\n      محلي  ' + actual + '\n      مانيفست ' + manifest.apkSha256);
    }
  }
  if (exePath) {
    if (!fs.existsSync(exePath)) fail('ملف EXE غير موجود: ' + exePath);
    else {
      const actual = await sha256File(exePath);
      if (actual === String(manifest.desktopSha256 || '').toLowerCase()) ok('بصمة EXE مطابقة للمانيفست');
      else fail('بصمة EXE لا تطابق المانيفست:\n      محلي  ' + actual + '\n      مانيفست ' + manifest.desktopSha256);
    }
  }

  console.log('--- النتيجة: ' + (checks - failures) + '/' + checks + ' ناجح' + (failures ? ' — ' + failures + ' فشل' : ''));
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error('خطأ غير متوقع:', e);
  process.exit(1);
});
