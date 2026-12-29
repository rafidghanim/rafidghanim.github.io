// Run after JEKYLL_ENV=production bundle exec jekyll build.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createContext, runInContext } = require('node:vm');
const { join } = require('node:path');

const site = process.argv[2] || '_site';
const chirpy = readFileSync(join(site, 'assets/js/dist/theme.min.js'), 'utf8');
const storage = new Map();
const localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value)
};

function visit(path, store = localStorage, { transitions = false, reduced = false } = {}) {
  const html = readFileSync(join(site, path, 'index.html'), 'utf8');
  const script = html.match(/<script id="color-mode">([\s\S]*?)<\/script>/);
  assert.ok(script && script.index < html.indexOf('rel="stylesheet"'));
  assert.match(html, /id="color-toggle"/);

  const root = { dataset: {
    mode: html.match(/<html[^>]*data-mode="(\w+)"/)[1],
    bsTheme: html.match(/<html[^>]*data-bs-theme="(\w+)"/)[1]
  } };
  function mode() {
    assert.equal(root.dataset.bsTheme, root.dataset.mode, 'Chirpy and site colors must agree');
    return root.dataset.mode;
  }
  mode();
  const styles = new Map();
  root.style = { setProperty: (name, value) => styles.set(name, value) };
  root.hasAttribute = name => name === 'data-mode';
  root.getAttribute = name => name === 'data-mode' ? root.dataset.mode : null;
  const meta = {};
  const button = new EventTarget();
  button.getBoundingClientRect = () => ({ left: 881, top: 17, width: 38, height: 38 });
  button.setAttribute = (name, value) => { button[name] = value; };
  const document = Object.assign(new EventTarget(), {
    documentElement: root,
    querySelector: () => meta,
    getElementById: () => null
  });
  const frames = [];
  if (transitions) document.startViewTransition = update => frames.push(update);
  const window = new EventTarget();
  window.matchMedia = query => ({ matches: reduced && query.includes('reduced-motion') });
  window.postMessage = () => {};
  const context = createContext({
    document, window, localStorage: store, sessionStorage: { getItem: () => null },
    innerWidth: 1000, innerHeight: 700, setTimeout, clearTimeout
  });
  runInContext(script[1], context, { filename: path + 'index.html' });
  const initial = mode();
  runInContext(chirpy, context);
  window.Theme = context.Theme;
  assert.equal(window.Theme.visualState, initial);
  document.getElementById = () => button;
  document.dispatchEvent(new Event('DOMContentLoaded'));
  assert.ok(button['aria-label'].includes(initial === 'dark' ? 'light' : 'dark'));
  return {
    initial, frames, styles,
    fading: () => 'themeFade' in root.dataset,
    mode,
    toggle: () => button.dispatchEvent(new Event('click')),
    restore: () => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })),
    sync: () => window.dispatchEvent(Object.assign(new Event('storage'), { key: 'color-mode' }))
  };
}

const home = visit('/');
home.toggle();
assert.ok(home.fading());
const selected = home.mode();
assert.notEqual(selected, home.initial);
const next = visit('/categories/');
assert.equal(next.initial, selected);
next.toggle();
assert.equal(next.mode(), home.initial);
assert.equal(storage.get('color-mode'), home.initial);
assert.equal(visit('/about/').initial, home.initial);
home.restore();
assert.equal(home.mode(), home.initial);
next.toggle();
home.sync();
assert.equal(home.mode(), selected);
storage.set('color-mode', 'invalid');
assert.equal(visit('/').initial, home.initial);
const blocked = visit('/', null);
blocked.toggle();
assert.equal(blocked.mode(), selected);

const animated = visit('/', localStorage, { transitions: true });
animated.toggle();
assert.equal(animated.frames.length, 1);
assert.equal(animated.styles.get('--theme-origin'), '900px 36px');
assert.equal(animated.styles.get('--theme-radius'), Math.ceil(Math.hypot(900, 664)) + 'px');
assert.equal(visit('/about/').initial, selected, 'save before the first animation frame');
animated.frames.shift()();
assert.equal(animated.mode(), selected);
animated.toggle();
animated.toggle();
animated.frames.forEach(update => update());
assert.equal(animated.mode(), selected);

const reduced = visit('/', localStorage, { transitions: true, reduced: true });
reduced.toggle();
assert.equal(reduced.mode(), home.initial);
assert.equal(reduced.frames.length, 0);
assert.ok(!reduced.fading());
console.log('Theme persistence, circular reveal, fallback and reduced motion checks passed.');
