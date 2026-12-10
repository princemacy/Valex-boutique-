import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../site/navigation-haitienne.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../site/navigation-haitienne.js', import.meta.url), 'utf8');
const sw = await readFile(new URL('../site/sw.js', import.meta.url), 'utf8');

test('the Haitian navigation assets are loaded by the public frontend', () => {
  assert.match(html, /navigation-haitienne\.css/);
  assert.match(html, /navigation-haitienne\.js/);
});

test('the fixed navigation renders the five approved destinations and labels', () => {
  const start = html.indexOf('function paintTabbar()');
  const end = html.indexOf('function topbar(', start);
  assert.ok(start >= 0 && end > start);
  const tabbar = html.slice(start, end);
  for (const [label, route] of [['Akèy','#/'],['Kategori','#/categories'],['Videyo','#/videos'],['Notifikasyon','#/messages'],['Kont','#/compte']]) {
    assert.ok(tabbar.includes("label:'"+label+"'"), label);
    assert.ok(tabbar.includes("href:'"+route+"'"), route);
  }
  assert.match(css, /position:fixed/);
  assert.match(css, /safe-area-inset-bottom/);
});

test('the navigation preserves accessible active state, unread badge, and reduced-motion support', () => {
  assert.match(js, /aria-current/);
  assert.match(html, /vx-nav-badge bellcnt/);
  assert.match(html, /aria-label','Navigation principale'/);
  assert.match(js, /sessionStorage\.setItem\('valex_inb','notif'\)/);
  assert.match(js, /dispatchEvent\(new Event\('hashchange'\)\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /\.vx-nav-badge\{[^}]*display:grid!important/);
});

test('the fixed navigation assets are precached and invalidate the previous offline shell', () => {
  assert.match(sw, /valex-static-v30/);
  assert.match(sw, /navigation-haitienne\.css\?v=20261210-3/);
  assert.match(sw, /navigation-haitienne\.js\?v=20261210-2/);
});
