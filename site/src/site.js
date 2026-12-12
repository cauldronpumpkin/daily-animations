/* Daily Animations gallery: live previews that only run on screen, filters, copy-to-embed. */
(() => {
  'use strict';
  const root = document.documentElement;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const motionOn = () => root.dataset.motion !== 'off';

  // ---------- toast + clipboard ----------
  const toastEl = $('[data-toast]');
  let toastTimer;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch {}
      ta.remove(); return ok;
    }
  }

  // ---------- script loading (once per file) ----------
  const scripts = new Map();
  function loadScript(src) {
    if (!scripts.has(src)) scripts.set(src, new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
      document.head.appendChild(s);
    }));
    return scripts.get(src);
  }

  // ---------- live previews ----------
  // A preview mounts its custom element only while it is on screen and motion is on
  // (or the visitor pressed Play). Off screen, the element is detached, which stops
  // its animation loop (components stop work in disconnectedCallback).
  const previews = $$('[data-preview]').map(el => ({ el, visible: false, forced: false, node: null, hiddenByTab: false }));
  function update(p) {
    const run = p.visible && !p.hiddenByTab && (motionOn() || p.forced);
    if (run && !p.node?.isConnected) {
      loadScript(p.el.dataset.src).then(() => {
        if (!(p.visible && !p.hiddenByTab && (motionOn() || p.forced))) return;
        if (!p.node) p.node = $('template', p.el).content.firstElementChild.cloneNode(true);
        if (!p.node.isConnected) p.el.prepend(p.node);
        p.el.classList.add('is-live');
      }).catch(err => console.warn(err));
    } else if (!run && p.node?.isConnected) {
      p.node.remove(); p.el.classList.remove('is-live');
    }
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const e of entries) {
      const p = previews.find(x => x.el === e.target);
      if (p) { p.visible = e.isIntersecting; update(p); }
    }
  }, { rootMargin: '150px 0px' }) : null;
  previews.forEach(p => {
    if (io) io.observe(p.el); else { p.visible = true; update(p); }
    const btn = $('[data-play]', p.el);
    if (btn) btn.addEventListener('click', e => { e.stopPropagation(); p.forced = true; update(p); });
  });
  function remount(p) {
    if (p.node) p.node.remove();
    p.node = null; p.el.classList.remove('is-live'); update(p);
  }

  // ---------- motion toggle ----------
  const motionBtn = $('[data-motion-toggle]');
  function syncMotionBtn() {
    if (!motionBtn) return;
    motionBtn.setAttribute('aria-checked', String(motionOn()));
    motionBtn.title = motionOn() ? 'Pause all live previews' : 'Play live previews';
  }
  syncMotionBtn();
  motionBtn?.addEventListener('click', () => {
    if (motionOn()) root.dataset.motion = 'off'; else delete root.dataset.motion;
    try { localStorage.setItem('da-motion', motionOn() ? 'on' : 'off'); } catch {}
    previews.forEach(p => { p.forced = false; update(p); });
    syncMotionBtn();
    toast(motionOn() ? 'Live previews on' : 'Live previews paused');
  });

  // ---------- embed snippets ----------
  function hostedUrl(slug, src) {
    const base = document.body.dataset.page === 'detail' ? '../../' : './';
    return new URL(`${base}${slug}/${src}`, location.href).href;
  }
  function pascal(tag) { return tag.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(''); }
  function styleObj(style) {
    const parts = (style || '').split(';').map(s => s.trim()).filter(Boolean).map(s => {
      const [k, ...v] = s.split(':');
      const key = k.trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      return `${key}: '${v.join(':').trim().replace(/'/g, "\\'")}'`;
    });
    return parts.length ? ` style={{ ${parts.join(', ')} }}` : '';
  }
  function snippet(d, kind, slug) {
    const url = hostedUrl(slug, d.src);
    if (kind === 'hosted') return d.embed.replace(/(<script[^>]+src=["'])([^"']+)(["'])/, `$1${url}$3`);
    if (kind === 'react') {
      const attrs = Object.entries(d.attrs || {}).filter(([k]) => k !== 'style' && k !== 'id' && k !== 'class')
        .map(([k, v]) => v === '' ? ` ${k}` : ` ${k}="${v}"`).join('');
      return `// 1. Load the script once, for example in index.html:\n//    <script src="${url}"></script>\n\n// 2. Use the element like any tag (React 19+ passes attributes through).\nexport function ${pascal(d.tag)}() {\n  return <${d.tag}${attrs}${styleObj((d.attrs || {}).style)} />;\n}`;
    }
    return d.embed;
  }
  const hints = {
    html: src => `Download <code>${src}</code> next to your page, then paste this.`,
    hosted: () => 'Loads the script straight from this site. Paste it into any page.',
    react: () => 'For events, attach a ref and use addEventListener on the element.',
  };

  // ---------- home page ----------
  if (document.body.dataset.page === 'home') {
    const grid = $('[data-grid]');
    const cards = $$('.card', grid);
    const input = $('[data-search-input]');
    const sortSel = $('[data-sort]');
    const countEl = $('[data-count]');
    const emptyEl = $('[data-empty]');
    const embeds = JSON.parse($('#embeds')?.textContent || '{}');
    const params = new URLSearchParams(location.search);
    let filter = params.get('type') || 'all';
    if (!$(`[data-filter="${CSS.escape(filter)}"]`)) filter = 'all';
    input.value = params.get('q') || '';
    sortSel.value = ['new', 'old', 'az'].includes(params.get('sort')) ? params.get('sort') : 'new';

    function apply(push) {
      const q = input.value.trim().toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      let n = 0;
      for (const c of cards) {
        const ok = (filter === 'all' || c.dataset.cat === filter) && words.every(w => c.dataset.search.includes(w));
        c.hidden = !ok; if (ok) n++;
      }
      const sorted = [...cards].sort((a, b) => sortSel.value === 'az' ? a.dataset.name.localeCompare(b.dataset.name)
        : sortSel.value === 'old' ? a.dataset.date.localeCompare(b.dataset.date) : b.dataset.date.localeCompare(a.dataset.date));
      sorted.forEach(c => grid.appendChild(c));
      $$('[data-filter]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.filter === filter)));
      countEl.textContent = `${n} ${n === 1 ? 'animation' : 'animations'}`;
      emptyEl.hidden = n > 0;
      if (push) {
        const p = new URLSearchParams();
        if (filter !== 'all') p.set('type', filter);
        if (q) p.set('q', q);
        if (sortSel.value !== 'new') p.set('sort', sortSel.value);
        history.replaceState(null, '', `${location.pathname}${p.toString() ? '?' + p : ''}`);
      }
    }
    $$('[data-filter]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.filter; apply(true); }));
    input.addEventListener('input', () => apply(true));
    sortSel.addEventListener('change', () => apply(true));
    $('[data-clear]').addEventListener('click', () => { filter = 'all'; input.value = ''; apply(true); input.focus(); });
    document.addEventListener('keydown', e => {
      if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
      if (e.key === 'Escape' && document.activeElement === input && input.value) { input.value = ''; apply(true); }
    });
    grid.addEventListener('click', async e => {
      const b = e.target.closest('[data-copy-embed]');
      if (!b) return;
      const d = embeds[b.dataset.copyEmbed];
      if (d && await copy(snippet(d, 'hosted', b.dataset.copyEmbed))) toast('Embed code copied');
    });
    apply(false);

    // showcase window: pick an animation in the sidebar to show it on the stage
    const show = $('[data-showcase]');
    const sp = show && previews.find(p => show.contains(p.el));
    if (show && sp) {
      const items = $$('[data-show]', show);
      const txt = s => document.createTextNode(s || '');
      function pick(btn) {
        const slug = btn.dataset.show, d = embeds[slug];
        if (!d) return;
        items.forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        const card = cards.find(c => c.dataset.slug === slug);
        const cardPreview = card && $('[data-preview]', card);
        const href = card && $('.card-link', card)?.getAttribute('href');
        if (href) $('[data-show-link]', show).setAttribute('href', href);
        const cat = $('[data-show-cat]', show); cat.replaceChildren();
        const dot = document.createElement('span'); dot.className = 'dot'; dot.dataset.cat = d.cat; dot.setAttribute('aria-hidden', 'true');
        cat.append(dot, txt(d.catLabel));
        $('[data-show-name]', show).textContent = d.name;
        $('[data-show-props]', show).replaceChildren(...[d.type, d.technique, d.palette].filter(Boolean).map(v => {
          const c = document.createElement('span'); c.className = 'chip-static'; c.textContent = v; return c;
        }));
        // swap the stage: same element markup, script and poster as the card in the grid
        if (sp.node) sp.node.remove();
        sp.node = null; sp.el.classList.remove('is-live');
        if (cardPreview) {
          sp.el.dataset.src = cardPreview.dataset.src;
          $('template', sp.el).innerHTML = $('template', cardPreview).innerHTML;
          const oldPoster = $('.poster', sp.el), newPoster = $('.poster', cardPreview);
          if (oldPoster && newPoster) { const n = newPoster.cloneNode(true); n.removeAttribute('loading'); oldPoster.replaceWith(n); }
          sp.el.setAttribute('aria-label', cardPreview.getAttribute('aria-label') || '');
        }
        update(sp);
      }
      items.forEach((b, i) => {
        b.addEventListener('click', () => pick(b));
        b.addEventListener('keydown', e => {
          const k = /^Arrow(Down|Right)$/.test(e.key) ? 1 : /^Arrow(Up|Left)$/.test(e.key) ? -1 : 0;
          if (k) { e.preventDefault(); const n = items[(i + k + items.length) % items.length]; n.focus(); pick(n); }
        });
      });
    }
  }

  // ---------- detail page ----------
  if (document.body.dataset.page === 'detail') {
    const d = JSON.parse($('#embed-data').textContent);
    const live = previews[0];

    // preview tabs (Live / Playground / Video)
    const tabs = $$('.tabs [role="tab"]');
    function selectTab(tab, focus) {
      tabs.forEach(t => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1;
        const panel = document.getElementById(t.getAttribute('aria-controls'));
        panel.hidden = !on;
        const iframe = $('iframe[data-src]', panel);
        if (on && iframe && !iframe.src) iframe.src = iframe.dataset.src;
        const video = $('video', panel);
        if (!on && video) video.pause();
      });
      if (live) { live.hiddenByTab = tab.id !== 'tab-live'; update(live); }
      if (focus) tab.focus();
    }
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => selectTab(t));
      t.addEventListener('keydown', e => {
        const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (k) { e.preventDefault(); selectTab(tabs[(i + k + tabs.length) % tabs.length], true); }
      });
    });

    // background + size + restart
    const stage = $('[data-stage]');
    $$('[data-bg-set]').forEach(b => b.addEventListener('click', () => {
      stage.dataset.bg = b.dataset.bgSet;
      $$('[data-bg-set]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    }));
    const size = $('[data-size]'), sizeOut = $('[data-size-out]'), box = $('[data-stage-box]');
    size?.addEventListener('input', () => { box.style.setProperty('--size', size.value + 'px'); sizeOut.textContent = size.value + 'px'; });
    $('[data-restart]')?.addEventListener('click', () => { if (live) { live.forced = true; remount(live); } });

    // embed tabs + copy
    const codeEl = $('[data-embed-code] code'), hintEl = $('[data-embed-hint]');
    const etabs = $$('[data-embed-tab]');
    let kind = 'html';
    function setKind(k) {
      kind = k;
      etabs.forEach(t => { const on = t.dataset.embedTab === k; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
      codeEl.textContent = snippet(d, k, d.slug);
      const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      hintEl.innerHTML = hints[k](esc(d.src));
    }
    etabs.forEach((t, i) => {
      t.addEventListener('click', () => setKind(t.dataset.embedTab));
      t.addEventListener('keydown', e => {
        const k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (k) { e.preventDefault(); const n = etabs[(i + k + etabs.length) % etabs.length]; setKind(n.dataset.embedTab); n.focus(); }
      });
    });
    $('[data-copy-code]').addEventListener('click', async e => {
      if (await copy(codeEl.textContent)) { e.currentTarget.textContent = 'Copied'; toast('Embed code copied'); setTimeout(() => { $('[data-copy-code]').textContent = 'Copy'; }, 1600); }
    });
  }
})();
