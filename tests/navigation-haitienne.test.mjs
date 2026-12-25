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
  assert.match(sw, /valex-static-v104/);
  assert.match(sw, /navigation-haitienne\.css\?v=20261211-1/);
  assert.match(sw, /navigation-haitienne\.js\?v=20261211-1/);
});


test('the runtime navigation override keeps the CSS/JS visibility contract', () => {
  const start = html.indexOf('paintTabbar=function(){');
  const end = html.indexOf('/* ---------- en-tête de recherche', start);
  assert.ok(start >= 0 && end > start);
  const runtime = html.slice(start, end);
  assert.match(runtime, /nav\.dataset\.vxNav='true'/);
  assert.match(runtime, /class="vx-nav-list"/);
  assert.match(runtime, /class="vx-nav-item"/);
  assert.match(css, /#tabbar:not\(\[data-vx-nav="true"\]\)\{visibility:hidden!important\}/);
});

test('catalog requests are cached briefly and duplicate in-flight reads are shared', () => {
  assert.match(html, /const CATALOG_CACHE=new Map\(\), CATALOG_INFLIGHT=new Map\(\)/);
  assert.match(html, /const CATALOG_CACHE_TTL=20000/);
  assert.match(html, /CATALOG_INFLIGHT\.get\(key\)/);
  assert.match(html, /invalidateCatalogCache\(\)/);
});

test('seller product list distinguishes pending private media from products visible in the catalog', () => {
  const start = html.indexOf('async myProducts(){');
  const end = html.indexOf('/* ---------- FORMULAIRE PRODUIT ---------- */', start);
  assert.ok(start >= 0 && end > start);
  const view = html.slice(start, end);
  assert.match(view, /En attente de modération/);
  assert.match(view, /La photo doit être validée avant que l’article soit visible/);
  assert.match(view, /bucket==='media-staging'/);
});

test('startup renders the public shell without waiting for Supabase session hydration', () => {
  const start = html.indexOf('async function start(){');
  const end = html.indexOf('/* Checkout sécurisé VAlex', start);
  assert.ok(start >= 0 && end > start);
  const boot = html.slice(start, end);
  assert.match(boot, /const categoryTask=loadCategories\(\)/);
  assert.match(boot, /const sessionTask=loadSession\(\)/);
  assert.match(boot, /sessionTask\.then/);
  assert.doesNotMatch(boot, /await Promise\.allSettled/);
});
