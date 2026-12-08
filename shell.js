// Top navigation: four sections in the title bar, the pages of the open section as a second row.
// The old sidebar buttons stay in the page (hidden) as the single source of truth for routes, so setView() and the
// router in core.js are untouched. A MutationObserver on their "active" class keeps the tabs in sync.
(() => {
  const SECTIONS = [
    { id: 'home', label: 'Overview', views: ['home'] },
    { id: 'opt', label: 'Optimize', views: ['cat/cpu', 'cat/gpu', 'cat/net', 'cat/mem', 'cat/svc', 'cat/win', 'cat/disk', 'cat/input'] },
    { id: 'games', label: 'Games', views: ['booster', 'fivem', 'game', 'launcher'] },
    { id: 'tools', label: 'Tools', views: ['sound', 'music', 'tools', 'settings'] }
  ];
  const nav = $('nav'), tabs = $('tabs'), subs = $('subtabs'), last = {};
  const label = v => { const b = nav.querySelector(`button[data-view="${v}"]`); return b ? b.textContent.trim() : v; };
  const sectionOf = v => SECTIONS.find(s => s.views.includes(v)) || SECTIONS[0];

  tabs.innerHTML = SECTIONS.map(s => `<button type="button" data-sec="${s.id}">${s.label}</button>`).join('');
  tabs.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const s = SECTIONS.find(x => x.id === b.dataset.sec);
    setView(last[s.id] || s.views[0]);
  });
  subs.addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.view); });

  let shown = '';
  function sync() {
    const act = nav.querySelector('button.active'); if (!act) return;
    const view = act.dataset.view, sec = sectionOf(view);
    last[sec.id] = view;
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.sec === sec.id));
    if (shown !== sec.id) {
      shown = sec.id;
      subs.innerHTML = sec.views.length > 1 ? sec.views.map(v => `<button type="button" data-view="${v}">${label(v)}</button>`).join('') : '';
    }
    subs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  }
  new MutationObserver(sync).observe(nav, { attributes: true, attributeFilter: ['class'], subtree: true });
  sync();
})();

// ----- Accent color: one set of CSS variables, picked in Settings > Appearance -----
(() => {
  const SETS = {
    turquoise: { n: 'Turquoise', a: '#22d3c5', hi: '#5eead8', lo: '#14b8a6', ink: '#02130f', rgb: '34,211,197' },
    blue:      { n: 'Blue',      a: '#3fa7ff', hi: '#6dbbff', lo: '#2a8de6', ink: '#02101c', rgb: '63,167,255' },
    orange:    { n: 'Orange',    a: '#ff7a3d', hi: '#ff9461', lo: '#e5611f', ink: '#1a0a02', rgb: '255,122,61' },
    pink:      { n: 'Pink',      a: '#ff5fa2', hi: '#ff82b8', lo: '#e43f86', ink: '#1c0210', rgb: '255,95,162' },
    violet:    { n: 'Violet',    a: '#8b6cff', hi: '#a68cff', lo: '#7552f5', ink: '#0d0620', rgb: '139,108,255' },
    lime:      { n: 'Lime',      a: '#c8ff4a', hi: '#d6ff72', lo: '#a6d82a', ink: '#0b1202', rgb: '200,255,74' },
    white:     { n: 'White',     a: '#f2f2f2', hi: '#ffffff', lo: '#d0d0d0', ink: '#0a0a0a', rgb: '242,242,242' }
  };
  const root = document.documentElement.style, box = $('accents');
  function apply(k) {
    const s = SETS[k] || SETS.turquoise;
    root.setProperty('--accent', s.a); root.setProperty('--accent-hi', s.hi); root.setProperty('--accent-lo', s.lo);
    root.setProperty('--accent-ink', s.ink); root.setProperty('--accent-rgb', s.rgb); root.setProperty('--ac', s.a); root.setProperty('--ac2', s.lo);
    if (box) box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === (SETS[k] ? k : 'turquoise')));
  }
  if (box) {
    box.innerHTML = Object.entries(SETS).map(([k, s]) => `<button type="button" class="sw" data-k="${k}" title="${s.n}" aria-label="${s.n}" style="background:${s.a}"></button>`).join('');
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ls.set('accent', b.dataset.k); apply(b.dataset.k); });
  }
  apply(ls.get('accent', 'turquoise'));
})();
