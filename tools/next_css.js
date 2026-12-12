// The new layout (app/next.html) shares the old page's look: colours, boxes, buttons, type chips and every screen the ☰
// menu opens. This copies that part of app/index.html's <style> (everything before its Play screen layout) into
// app/next/base.css, so the old page stays untouched until the switch-over. tests/next.test.js checks the copy is current.
//   node tools/next_css.js          write app/next/base.css
//   node tools/next_css.js --check  exit 1 if it is out of date
const fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..', 'app');
const HEAD = '/* A copy of the shared part of index.html\'s styles, made by tools/next_css.js: change index.html, then run it. */\n';
function baseCss() {
  const html = fs.readFileSync(path.join(APP, 'index.html'), 'utf8');
  const start = html.indexOf('<style>\n'), end = html.indexOf('/* the Play screen: the game in a frame');
  if (start < 0 || end < start) throw new Error('index.html: the <style> block or its Play screen section is not where tools/next_css.js expects it');
  // base.css sits in app/next/, one folder below the page: the sprite sheets' paths go up one
  return HEAD + html.slice(start + 8, end).replace(/url\((['"]?)(?!data:|https?:|\/)([^)'"]+)\1\)/g, 'url($1../$2$1)');   // quoted or not
}
module.exports = { baseCss, file: path.join(APP, 'next', 'base.css') };
if (require.main === module) {
  const want = baseCss(), f = module.exports.file;
  if (process.argv.includes('--check')) {
    const have = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    if (have !== want) { console.log('app/next/base.css is out of date: run node tools/next_css.js'); process.exit(1); }
    console.log('app/next/base.css is current');
  } else { fs.writeFileSync(f, want); console.log('wrote', path.relative(process.cwd(), f), want.length, 'bytes'); }
}
