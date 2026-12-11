#!/usr/bin/env node
// Builds the gallery site from the animation folders in the repo.
// Usage: node site/build.mjs [--out _site]
// No dependencies: Node 18+ only. ffmpeg is optional (used to make poster frames).

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SITE_DIR, '..');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const OUT = outIdx >= 0 && args[outIdx + 1] ? path.resolve(process.cwd(), args[outIdx + 1]) : path.join(ROOT, '_site');

const SKIP_DIRS = new Set(['site', 'node_modules', '_site', 'session_handoffs']);
const exclude = new Set(readJson(path.join(SITE_DIR, 'exclude.json'), []));
const NOT_COPIED = new Set(['.gif']); // GIFs are large; they're linked from GitHub instead
const NEW_DAYS = 3;
// --explicit-index links to .../index.html instead of folder URLs (for hosts without directory indexes).
const EXPLICIT_INDEX = args.includes('--explicit-index');
function finalize(html) {
  if (!EXPLICIT_INDEX) return html;
  return html.replace(/href="((?:\.\.\/)*)(a\/[^"\/]+\/)?"/g, (m, up, a) => `href="${up}${a || ''}index.html"`);
}

// ---------- helpers ----------
function readJson(p, fallback) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; } }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function sh(cmd, argv, opts = {}) { try { return execFileSync(cmd, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'], ...opts }).toString().trim(); } catch { return ''; } }
function has(cmd) { try { execFileSync(cmd, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } }
function copyDir(src, dst, filter) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, filter);
    else if (e.isFile() && filter(e.name)) fs.copyFileSync(s, d);
  }
}
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function repoSlug() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  const url = sh('git', ['config', '--get', 'remote.origin.url']);
  const m = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/);
  return m ? m[1] : '';
}

// ---------- tiny, safe markdown renderer (escapes everything) ----------
function inline(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  return out;
}
function markdown(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const html = []; let i = 0; let list = null; let para = [];
  const flushPara = () => { if (para.length) { html.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
  const flushList = () => { if (list) { html.push(`</${list}>`); list = null; } };
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      flushPara(); flushList();
      const buf = []; i++;
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      html.push(`<pre class="code"><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)/);
    if (h) { flushPara(); flushList(); const lvl = Math.min(6, h[1].length + 1); html.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); i++; continue; }
    const li = line.match(/^\s*([-*]|\d+\.)\s+(.*)/);
    if (li) {
      flushPara();
      const type = /\d/.test(li[1]) ? 'ol' : 'ul';
      if (list !== type) { flushList(); html.push(`<${type}>`); list = type; }
      html.push('<li>' + inline(li[2]) + '</li>'); i++; continue;
    }
    if (/^\|.*\|\s*$/.test(line)) {
      flushPara(); flushList();
      const rows = [];
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const body = rows.filter(r => !/^\|[\s:|-]+\|$/.test(r.trim()));
      html.push('<div class="table-wrap"><table>' + body.map((r, k) => '<tr>' + cells(r).map(c => k === 0 ? `<th>${inline(c)}</th>` : `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table></div>');
      continue;
    }
    if (!line.trim()) { flushPara(); flushList(); i++; continue; }
    if (list && /^\s{2,}\S/.test(line)) { html[html.length - 1] = html[html.length - 1].replace(/<\/li>$/, ' ' + inline(line.trim()) + '</li>'); i++; continue; }
    flushList(); para.push(line.trim()); i++;
  }
  flushPara(); flushList();
  return html.join('\n');
}

// ---------- README parsing ----------
const CATEGORIES = [
  ['characters', 'Characters', /\b(?:mascot|character|creature|critter|pet|animal|bird|cat|dog|robot|monster|figure)s?\b/],
  ['scenery', 'Scenery', /\b(?:scene|scenery|landscape|sky|ocean|sea|forest|city|weather|night|day|planet|space|garden)s?\b/],
  ['abstract', 'Abstract', /\b(?:abstract|generative|pattern|shader|blob|flow|particle|art|gradient|geometric)s?\b/],
  ['loaders', 'Loaders', /\b(?:loader|loading|spinner|progress|skeleton|wait)s?\b/],
  ['ui', 'UI touches', /\b(?:button|toggle|switch|checkbox|empty state|icon|badge|toast|tab|slider|ui\b|micro)s?\b/],
];
function categorize(text) {
  const t = (text || '').toLowerCase();
  for (const [id, label, re] of CATEGORIES) if (re.test(t)) return { id, label };
  return { id: 'other', label: 'Other' };
}
function parseCatalogueValue(v) {
  v = v.trim().replace(/^`|`$/g, '');
  const kv = {};
  const kvRe = /(type|technique|palette)\s*[:=]\s*([^;|·]+?)(?=\s*(?:[;|·]|,\s*(?:type|technique|palette)\s*[:=]|$))/gi;
  let m; while ((m = kvRe.exec(v))) kv[m[1].toLowerCase()] = m[2].trim();
  if (kv.type || kv.technique) return { type: kv.type || '', technique: kv.technique || '', palette: kv.palette || '' };
  if (v.includes('|')) {
    const c = v.replace(/^\||\|$/g, '').split('|').map(x => x.trim()).filter(Boolean);
    if (c.length >= 5) return { type: c[2], technique: c[3], palette: c[4] };
    if (c.length >= 3) return { type: c[0], technique: c[1], palette: c[2] };
  }
  for (const sep of ['·', ';', ' — ', ' – ', ' / ']) {
    if (v.includes(sep)) { const c = v.split(sep).map(x => x.trim()); return { type: c[0] || '', technique: c[1] || '', palette: c[2] || '' }; }
  }
  return { type: v, technique: '', palette: '' };
}
function catalogueFromRoot(name, folder) {
  // Fallback: a matching row in CATALOGUE.md (by name or folder slug).
  const text = fs.existsSync(path.join(ROOT, 'CATALOGUE.md')) ? fs.readFileSync(path.join(ROOT, 'CATALOGUE.md'), 'utf8') : '';
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const row of text.split('\n')) {
    const c = row.replace(/^\||\|\s*$/g, '').split('|').map(x => x.trim());
    if (c.length < 5 || /^-+$/.test(c[0]) || c[0] === 'Date') continue;
    const n = norm(c[1]);
    if (n && (norm(name).startsWith(n) || norm(folder).includes(n))) return { type: c[2], technique: c[3], palette: c[4] };
  }
  return null;
}
function parseReadme(md, folder) {
  const lines = md.replace(/\r/g, '').split('\n');
  const titleLine = lines.find(l => /^#\s+/.test(l)) || '';
  const fullTitle = titleLine.replace(/^#\s+/, '').trim();
  // "Pip — interactive mascot (sample 2)" -> name "Pip", subtitle "interactive mascot"
  const [namePart, ...rest] = fullTitle.split(/\s+[—–-]\s+/);
  const name = (namePart || folder).replace(/\s*\(.*?\)\s*$/, '').trim();
  const subtitle = rest.join(' — ').replace(/\s*\(.*?\)\s*$/, '').trim();
  // first paragraph after the title
  let desc = ''; let started = false;
  for (const l of lines.slice(lines.indexOf(titleLine) + 1)) {
    if (/^#|^```|^\s*[-*]\s|^\|/.test(l)) { if (started) break; else continue; }
    if (!l.trim()) { if (started) break; continue; }
    started = true; desc += (desc ? ' ' : '') + l.trim();
  }
  desc = desc.replace(/`/g, '');
  // catalogue line
  let cat = null;
  const catLine = lines.find(l => /^\s*(?:[-*]\s*)?\**\s*catalogue(?:\s+(?:entry|line))?\s*\**\s*[:—–-]/i.test(l));
  if (catLine) cat = parseCatalogueValue(catLine.replace(/^\s*(?:[-*]\s*)?\**\s*catalogue(?:\s+(?:entry|line))?\s*\**\s*[:—–-]\s*\**/i, ''));
  // embed: first ```html block that has a <script src>
  const blocks = [...md.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map(m => ({ lang: m[1].toLowerCase(), code: m[2].trim() }));
  const embedBlock = blocks.find(b => /<script[^>]+src=/.test(b.code) && /<[a-z]+-[a-z0-9-]*/.test(b.code)) || blocks.find(b => b.lang === 'html');
  const embed = embedBlock ? embedBlock.code : '';
  const src = (embed.match(/<script[^>]+src=["']([^"']+)["']/) || [])[1] || '';
  const elMatch = embed.match(/<([a-z][a-z0-9]*-[a-z0-9-]*)([^>]*)>/);
  const tag = elMatch ? elMatch[1] : '';
  const attrs = {};
  if (elMatch) for (const a of elMatch[2].matchAll(/([a-zA-Z][\w-]*)(?:=(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) {
    const k = a[1].toLowerCase(); if (k.startsWith('on')) continue;
    attrs[k] = a[2] ?? a[3] ?? a[4] ?? '';
  }
  return { name, subtitle, desc, cat, embed, src, tag, attrs };
}

// ---------- discover animations ----------
function discover() {
  const items = [];
  for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.') || SKIP_DIRS.has(e.name) || exclude.has(e.name)) continue;
    const dir = path.join(ROOT, e.name);
    const readmePath = path.join(dir, 'README.md');
    if (!fs.existsSync(readmePath)) { console.warn(`skip ${e.name}: no README.md`); continue; }
    const md = fs.readFileSync(readmePath, 'utf8');
    const r = parseReadme(md, e.name);
    const files = fs.readdirSync(dir);
    let src = r.src && fs.existsSync(path.join(dir, r.src)) ? r.src : '';
    if (!src && r.tag) src = files.find(f => f === `${r.tag}.js`) || '';
    if (!r.tag || !src) { console.warn(`skip ${e.name}: README has no embed code with a <script src> and a custom element`); continue; }
    const mp4 = files.find(f => f.toLowerCase().endsWith('.mp4')) || '';
    const gif = files.find(f => f.toLowerCase().endsWith('.gif')) || '';
    const poster = files.find(f => /^poster\.(png|jpe?g|webp)$/i.test(f)) || '';
    const playground = files.includes('index.html') ? 'index.html' : '';
    const dateFromName = (e.name.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1];
    const gitDate = sh('git', ['log', '--reverse', '--format=%cs', '--', e.name]).split('\n')[0];
    const date = dateFromName || gitDate || new Date().toISOString().slice(0, 10);
    const cat = r.cat || catalogueFromRoot(r.name, e.name) || { type: r.subtitle, technique: '', palette: '' };
    const category = categorize(`${cat.type} ${r.subtitle} ${e.name}`);
    items.push({ slug: e.name, ...r, src, mp4, gif, poster, playground, date, cat, category, readme: md, files });
  }
  items.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  return items;
}

// ---------- page templates ----------
const REPO = repoSlug();
const GH = REPO ? `https://github.com/${REPO}` : '';
const today = new Date();
function isNew(date) { return (today - new Date(date + 'T00:00:00Z')) / 864e5 <= NEW_DAYS; }

function elementHtml(it, extraStyle = 'width:100%;height:100%') {
  const attrs = { ...it.attrs };
  delete attrs.style; delete attrs.id; delete attrs.class;
  const a = Object.entries(attrs).map(([k, v]) => v === '' ? ` ${esc(k)}` : ` ${esc(k)}="${esc(v)}"`).join('');
  return `<${it.tag}${a} style="${extraStyle}"></${it.tag}>`;
}
function layout({ title, description, body, rel, page }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${rel}assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${rel}assets/site.css">
<script>try{var m=localStorage.getItem('da-motion');if(m==='off'||(m===null&&matchMedia('(prefers-reduced-motion: reduce)').matches))document.documentElement.dataset.motion='off'}catch(e){}</script>
</head>
<body data-page="${page}">
<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <div class="wrap topbar-inner">
    <a class="brand" href="${rel}" aria-label="Daily Animations, home">
      <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="17" r="11" fill="currentColor" opacity=".18"/><path d="M8 18c2-6 6-9 8-9s6 3 8 9c-2 4-5 6-8 6s-6-2-8-6z" fill="currentColor"/><circle cx="13" cy="17" r="1.6" fill="var(--bg)"/><circle cx="19" cy="17" r="1.6" fill="var(--bg)"/></svg>
      <span>Daily Animations</span>
    </a>
    <div class="topbar-actions">
      <button class="motion-toggle" type="button" aria-pressed="true" data-motion-toggle>
        <span class="motion-dot" aria-hidden="true"></span><span class="motion-label">Motion on</span>
      </button>
      ${GH ? `<a class="ghost-btn" href="${GH}" rel="noopener">GitHub</a>` : ''}
    </div>
  </div>
</header>
<main id="main">
${body}
</main>
<footer class="foot"><div class="wrap">Every piece is made in code and drops into a web or mobile app as a single script. ${GH ? `<a href="${GH}" rel="noopener">Source on GitHub</a>.` : ''}</div></footer>
<script src="${rel}assets/site.js" defer></script>
</body>
</html>
`;
}

function card(it, rel) {
  const meta = [it.category.label, fmtDate(it.date)].filter(Boolean).join(' · ');
  return `<li class="card" data-slug="${esc(it.slug)}" data-cat="${esc(it.category.id)}" data-date="${esc(it.date)}" data-name="${esc(it.name.toLowerCase())}" data-search="${esc([it.name, it.subtitle, it.desc, it.cat.type, it.cat.technique, it.cat.palette].join(' ').toLowerCase())}">
  <div class="preview" data-preview data-src="${rel}${esc(it.slug)}/${esc(it.src)}" data-tag="${esc(it.tag)}" aria-label="Live preview of ${esc(it.name)}. Move your pointer or tap to interact." role="group">
    <template>${elementHtml(it)}</template>
    ${it.poster ? `<img class="poster" src="${rel}${esc(it.slug)}/${esc(it.poster)}" alt="" loading="lazy" decoding="async">` : `<div class="poster poster-empty" aria-hidden="true">${esc(it.name.slice(0, 1))}</div>`}
    <button class="play-btn" type="button" data-play>Play preview</button>
    ${isNew(it.date) ? '<span class="badge-new">New</span>' : ''}
  </div>
  <div class="card-body">
    <a class="card-title stretched" href="${rel}a/${esc(it.slug)}/">${esc(it.name)}</a>
    <p class="card-meta">${esc(meta)}</p>
  </div>
  <div class="card-actions">
    <button class="icon-btn" type="button" data-copy-embed="${esc(it.slug)}" aria-label="Copy embed code for ${esc(it.name)}" title="Copy embed code">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  </div>
</li>`;
}

function homePage(items) {
  const rel = '';
  const counts = {};
  for (const it of items) counts[it.category.id] = (counts[it.category.id] || 0) + 1;
  const chips = [['all', 'All', items.length], ...CATEGORIES.concat([['other', 'Other']]).filter(([id]) => counts[id]).map(([id, label]) => [id, label, counts[id]])];
  const body = `
<section class="hero wrap">
  <h1>Animations you can drop into an app</h1>
  <p class="lede">Characters, scenery, abstract art, loaders and small UI touches. Each one is a single dependency-free script with live states. New pieces land here as they're merged.</p>
</section>
<section class="wrap" aria-label="Gallery">
  <div class="toolbar" role="search">
    <label class="search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <span class="sr-only">Search animations</span>
      <input type="search" placeholder="Search animations" autocomplete="off" data-search-input>
      <kbd aria-hidden="true">/</kbd>
    </label>
    <div class="chips" role="group" aria-label="Filter by type">
      ${chips.map(([id, label, n]) => `<button type="button" class="chip" data-filter="${id}" aria-pressed="${id === 'all'}">${esc(label)} <span class="chip-n">${n}</span></button>`).join('')}
    </div>
    <label class="sort"><span class="sr-only">Sort</span>
      <select data-sort>
        <option value="new">Newest first</option>
        <option value="old">Oldest first</option>
        <option value="az">A to Z</option>
      </select>
    </label>
  </div>
  <p class="count" aria-live="polite" data-count>${items.length} ${items.length === 1 ? 'animation' : 'animations'}</p>
  <ul class="grid" data-grid>
    ${items.map(it => card(it, rel)).join('\n')}
  </ul>
  <div class="empty" data-empty hidden>
    <p>No animations match that.</p>
    <button type="button" class="ghost-btn" data-clear>Clear filters</button>
  </div>
</section>
<div class="toast" role="status" aria-live="polite" data-toast></div>
<script type="application/json" id="embeds">${JSON.stringify(Object.fromEntries(items.map(it => [it.slug, { embed: it.embed, src: it.src, tag: it.tag, attrs: it.attrs }]))).replace(/</g, '\\u003c')}</script>`;
  return layout({ title: 'Daily Animations', description: 'App-ready animations made in code: characters, scenery, abstract art, loaders and UI touches.', body, rel, page: 'home' });
}

function detailPage(it, prev, next) {
  const rel = '../../';
  const folder = `${rel}${it.slug}/`;
  const ghFolder = GH ? `${GH}/tree/main/${encodeURI(it.slug)}` : '';
  const gifUrl = it.gif && GH ? `${GH}/raw/main/${encodeURI(it.slug)}/${encodeURI(it.gif)}` : '';
  // README without the title, first paragraph and the embed block (shown elsewhere)
  let readme = it.readme.replace(/^#\s+.*\n/, '');
  if (it.embed) readme = readme.replace(/```\w*\n([\s\S]*?)```\n?/, (m, code) => code.trim() === it.embed ? '' : m);
  readme = readme.replace(/^\s*(?:[-*]\s*)?\**\s*catalogue(?:\s+(?:entry|line))?\s*\**\s*[:—–-].*\n?/im, '');
  if (it.desc) readme = readme.replace(/^\s*[^#\n`|*-][^\n]*(\n[^\n#`|*-][^\n]*)*\n?/, '');
  const facts = [['Type', it.cat.type], ['Technique', it.cat.technique], ['Palette', it.cat.palette], ['Added', fmtDate(it.date)]].filter(([, v]) => v);
  const body = `
<div class="wrap crumbs"><a href="${rel}">Gallery</a> <span aria-hidden="true">/</span> <span aria-current="page">${esc(it.name)}</span></div>
<article class="wrap detail" data-detail data-slug="${esc(it.slug)}">
  <div class="detail-stage">
    <div class="tabs" role="tablist" aria-label="Preview">
      <button role="tab" id="tab-live" aria-controls="panel-live" aria-selected="true" type="button">Live</button>
      ${it.playground ? `<button role="tab" id="tab-play" aria-controls="panel-play" aria-selected="false" tabindex="-1" type="button">Playground</button>` : ''}
      ${it.mp4 ? `<button role="tab" id="tab-video" aria-controls="panel-video" aria-selected="false" tabindex="-1" type="button">Video</button>` : ''}
    </div>
    <div role="tabpanel" id="panel-live" aria-labelledby="tab-live" class="panel">
      <div class="stage" data-bg="light" data-stage>
        <div class="stage-box" data-stage-box style="--size:320px">
          <div class="preview stage-preview" data-preview data-src="${folder}${esc(it.src)}" data-tag="${esc(it.tag)}" aria-label="Live preview of ${esc(it.name)}. Move your pointer or tap to interact." role="group">
            <template>${elementHtml(it)}</template>
            ${it.poster ? `<img class="poster" src="${folder}${esc(it.poster)}" alt="">` : `<div class="poster poster-empty" aria-hidden="true">${esc(it.name.slice(0, 1))}</div>`}
            <button class="play-btn" type="button" data-play>Play preview</button>
          </div>
        </div>
      </div>
      <div class="stage-controls">
        <div class="seg" role="group" aria-label="Background">
          <button type="button" data-bg-set="light" aria-pressed="true">Light</button>
          <button type="button" data-bg-set="dark" aria-pressed="false">Dark</button>
          <button type="button" data-bg-set="checker" aria-pressed="false">Checker</button>
        </div>
        <label class="size">Size <input type="range" min="96" max="560" step="8" value="320" data-size aria-label="Preview size in pixels"> <output data-size-out>320px</output></label>
        <button type="button" class="ghost-btn" data-restart>Restart</button>
      </div>
    </div>
    ${it.playground ? `<div role="tabpanel" id="panel-play" aria-labelledby="tab-play" class="panel" hidden>
      <iframe title="${esc(it.name)} playground" data-src="${folder}${esc(it.playground)}" loading="lazy" class="playground"></iframe>
      <p class="hint"><a href="${folder}${esc(it.playground)}">Open the playground on its own page</a></p>
    </div>` : ''}
    ${it.mp4 ? `<div role="tabpanel" id="panel-video" aria-labelledby="tab-video" class="panel" hidden>
      <video controls playsinline preload="none" ${it.poster ? `poster="${folder}${esc(it.poster)}"` : ''} src="${folder}${esc(it.mp4)}" class="video"></video>
    </div>` : ''}
  </div>
  <div class="detail-info">
    <h1>${esc(it.name)}</h1>
    ${it.subtitle ? `<p class="subtitle">${esc(it.subtitle)}</p>` : ''}
    ${it.desc ? `<p class="lede">${inline(it.desc)}</p>` : ''}
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <section class="embed" aria-labelledby="embed-h">
      <div class="embed-head">
        <h2 id="embed-h">Embed it</h2>
        <div class="seg small" role="tablist" aria-label="Embed format">
          <button role="tab" type="button" aria-selected="true" data-embed-tab="html">HTML</button>
          <button role="tab" type="button" aria-selected="false" tabindex="-1" data-embed-tab="hosted">Hosted</button>
          <button role="tab" type="button" aria-selected="false" tabindex="-1" data-embed-tab="react">React</button>
        </div>
      </div>
      <div class="code-box">
        <pre class="code" data-embed-code tabindex="0"><code>${esc(it.embed)}</code></pre>
        <button type="button" class="copy-btn" data-copy-code>Copy</button>
      </div>
      <p class="hint" data-embed-hint>Download <code>${esc(it.src)}</code> next to your page, then paste this.</p>
    </section>
    <section aria-labelledby="dl-h">
      <h2 id="dl-h">Downloads</h2>
      <ul class="downloads">
        <li><a class="dl" href="${folder}${esc(it.src)}" download>${esc(it.src)}<span>Web component</span></a></li>
        ${it.mp4 ? `<li><a class="dl" href="${folder}${esc(it.mp4)}" download>${esc(it.mp4)}<span>Preview video</span></a></li>` : ''}
        ${gifUrl ? `<li><a class="dl" href="${gifUrl}" rel="noopener">${esc(it.gif)}<span>Preview GIF</span></a></li>` : ''}
        ${ghFolder ? `<li><a class="dl" href="${ghFolder}" rel="noopener">Source folder<span>On GitHub</span></a></li>` : ''}
      </ul>
    </section>
  </div>
  <section class="readme" aria-label="Details">
    ${markdown(readme)}
  </section>
  ${prev || next ? `<nav class="pager" aria-label="More animations">
    ${prev ? `<a href="${rel}a/${esc(prev.slug)}/" rel="prev"><span>Newer</span>${esc(prev.name)}</a>` : '<span></span>'}
    ${next ? `<a href="${rel}a/${esc(next.slug)}/" rel="next"><span>Older</span>${esc(next.name)}</a>` : '<span></span>'}
  </nav>` : ''}
</article>
<div class="toast" role="status" aria-live="polite" data-toast></div>
<script type="application/json" id="embed-data">${JSON.stringify({ embed: it.embed, src: it.src, tag: it.tag, attrs: it.attrs, slug: it.slug }).replace(/</g, '\\u003c')}</script>`;
  return layout({ title: `${it.name} · Daily Animations`, description: it.desc || `${it.name}, an app-ready animation.`, body, rel, page: 'detail' });
}

// ---------- build ----------
function build() {
  const items = discover();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
  for (const f of fs.readdirSync(path.join(SITE_DIR, 'src'))) fs.copyFileSync(path.join(SITE_DIR, 'src', f), path.join(OUT, 'assets', f));
  const ffmpeg = has('ffmpeg');
  for (const it of items) {
    const dst = path.join(OUT, it.slug);
    copyDir(path.join(ROOT, it.slug), dst, name => !NOT_COPIED.has(path.extname(name).toLowerCase()));
    if (!it.poster && it.mp4 && ffmpeg) {
      try {
        execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '3', '-i', path.join(ROOT, it.slug, it.mp4), '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '4', path.join(dst, 'poster.jpg')], { stdio: 'ignore' });
        if (fs.existsSync(path.join(dst, 'poster.jpg'))) it.poster = 'poster.jpg';
      } catch { /* no poster */ }
    }
  }
  fs.writeFileSync(path.join(OUT, 'index.html'), finalize(homePage(items)));
  items.forEach((it, k) => {
    const d = path.join(OUT, 'a', it.slug); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'index.html'), finalize(detailPage(it, items[k - 1], items[k + 1])));
  });
  fs.writeFileSync(path.join(OUT, 'animations.json'), JSON.stringify(items.map(it => ({
    slug: it.slug, name: it.name, subtitle: it.subtitle, description: it.desc, date: it.date, category: it.category.id,
    type: it.cat.type, technique: it.cat.technique, palette: it.cat.palette, tag: it.tag, script: `${it.slug}/${it.src}`, page: `a/${it.slug}/`,
  })), null, 2));
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  console.log(`Built ${items.length} animation(s) into ${path.relative(ROOT, OUT) || OUT}: ${items.map(i => i.slug).join(', ')}`);
}
build();
