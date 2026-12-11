'use strict';
/*
 * مصدر واحد للمتجر: ننسخ صفحة الويب من apps-site إلى تطبيقي الهاتف والحاسوب.
 * الاستخدام: node tools/sync-store.js
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');            // apps-site
const project = path.resolve(root, '..');              // Default Project
const targets = [
  path.join(project, 'apps-store-mobile', 'www'),
  // Capacitor يحزم الويب من هنا داخل الـAPK.
  path.join(project, 'apps-store-mobile', 'android', 'app', 'src', 'main', 'assets', 'public'),
  path.join(project, 'apps-store-desktop', 'app')
];
/* ملفات المتجر فقط: صفحات quran/pdf-reader موقعية وثقيلة ولا تُحزم داخل التطبيقات. */
const entries = [
  'index.html',
  'manifest.webmanifest',
  'store-latest.json',
  'assets'
];

function copy(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) copy(path.join(src, name), path.join(dest, name));
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

for (const target of targets) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of entries) {
    const src = path.join(root, entry);
    if (!fs.existsSync(src)) continue;
    copy(src, path.join(target, entry));
  }
  console.log('synced ->', path.relative(project, target));
}
