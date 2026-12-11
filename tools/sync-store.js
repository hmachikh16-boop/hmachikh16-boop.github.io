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

/*
 * المانيفست المضمّن داخل التطبيق لا يمكن أن يحمل بصمة حزمته نفسها (مرجعية
 * ذاتية مستحيلة)، لذا نُزيل البصمات من النسخ المضمّنة فقط. التطبيق يجلب
 * المانيفست الحيّ أولًا (وهو يحمل البصمات الصحيحة دائمًا)، وتُترك البصمة
 * فارغة في الوضع الاحتياطي ليتجاوز الفحص بدل رفض تحديث صحيح.
 */
function copyManifest(src, dest) {
  copy(src, dest);
  try {
    const data = JSON.parse(fs.readFileSync(dest, 'utf8'));
    let changed = false;
    for (const key of ['apkSha256', 'desktopSha256']) {
      if (data[key]) { delete data[key]; changed = true; }
    }
    if (changed) fs.writeFileSync(dest, JSON.stringify(data, null, 2) + '\n');
  } catch (e) {
    console.warn('warn: could not strip hashes from', dest, '-', e.message);
  }
}

for (const target of targets) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of entries) {
    const src = path.join(root, entry);
    if (!fs.existsSync(src)) continue;
    if (entry === 'store-latest.json') copyManifest(src, path.join(target, entry));
    else copy(src, path.join(target, entry));
  }
  console.log('synced ->', path.relative(project, target));
}
