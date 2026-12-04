'use strict';

const $ = (id) => document.getElementById(id);
const set = (key, value) => overlay.send('ui:toolbar-set', { key, value });
const action = (name, data) => overlay.send('ui:toolbar-action', { name, data });

let state = null;

function render() {
  if (!state) return;
  const base = $('base');
  base.replaceChildren(
    ...state.sites.map((site) => {
      const button = document.createElement('button');
      button.textContent = t(`site.${site.id}`);
      button.title = t(`site.${site.id}.title`);
      button.classList.toggle('active', site.id === state.base);
      button.addEventListener('click', () => set('base', site.id));
      return button;
    }),
  );
  $('top-shown').title = t('toolbar.layer.title').replace('{site}', t(`site.${state.overlay}`));
  $('top-shown').classList.toggle('active', state.topShown);
  $('interact').classList.toggle('active', !state.clickThrough);
  $('interact').disabled = !state.topShown;
  $('map-only').classList.toggle('active', state.hudHidden);
  $('home').disabled = !state.hasPrimary;
  // The sites' own notices (their target data paused and the like) and ours
  // (no internet, data stopped, a Cloudflare check waits).
  const notices = state.siteNotices || [];
  $('site-notice').hidden = notices.length === 0;
  if (notices.length) {
    const label = (n) => {
      const text = n.text || t(`notice.${n.kind}`).replace('{m}', n.minutes ?? '').replace('{since}', n.since ?? '');
      return n.site ? `${t(`site.${n.site}`)}: ${text}` : text;
    };
    const hint = [];
    if (notices.some((n) => n.kind === 'challenge')) hint.push(t('notice.challenge.click'));
    if (notices.some((n) => n.kind === 'stale')) hint.push(t('notice.stale.click'));
    if (notices.some((n) => n.kind === 'sign-in')) hint.push(t('notice.sign-in.click'));
    if (notices.some((n) => n.kind === 'refused')) hint.push(t('notice.refused.click'));
    if (notices.some((n) => n.kind === 'terms')) hint.push(t('notice.terms.click'));
    if (notices.some((n) => n.kind === 'presence')) hint.push(t('notice.presence.click'));
    // Not a click target: said in the tooltip only.
    const info = notices.some((n) => n.kind === 'offline') ? [t('notice.offline.hint')] : [];
    $('site-notice-text').textContent = notices.map(label).join(' · ');
    $('site-notice').title = [t('toolbar.siteNotice.title'), '', ...notices.map(label), ...(hint.length || info.length ? ['', ...info, ...hint] : [])].join('\n');
    $('site-notice').classList.toggle('actionable', hint.length > 0);
  }
  const updateReady = Boolean(state.update?.attention);
  $('menu').classList.toggle('has-update', updateReady);
  $('menu').title = updateReady ? `${t('toolbar.menu.title')} · ${t('update.badge')}` : t('toolbar.menu.title');
  $('home').title = t(state.hasPrimary ? 'toolbar.home.title' : 'toolbar.home.none');
  renderNearby();
  renderDemo();
}

// The follow demonstration: its caption, and a click stops it.
function renderDemo() {
  const demo = state.demo;
  $('demo').hidden = !demo?.caption;
  if (!demo?.caption) return;
  $('demo-text').textContent = demo.caption;
  $('demo').title = demo.running ? `${demo.caption}

${t('demo.stop.title')}` : demo.caption;
  $('demo').querySelector('.stop').hidden = !demo.running;
}

function renderNearby() {
  const nearby = state.nearby || [];
  $('nearby').hidden = nearby.length === 0;
  if (!nearby.length) return;
  $('nearby-count').textContent = String(nearby.length);
  $('nearby').title = nearby
    .slice(0, 8)
    .map((n) => `${n.location}: ${t(`kind.${n.kind}`)} ~${n.km} ${t('menu.km')} (${t(`site.${n.site}`)})`)
    .join('\n');
}

$('top-shown').addEventListener('click', () => set('topShown', !state.topShown));
$('interact').addEventListener('click', () => set('clickThrough', !state.clickThrough));
$('map-only').addEventListener('click', () => set('hudHidden', !state.hudHidden));
$('home').addEventListener('click', () => action('home'));
$('nearby').addEventListener('click', () => action('show-location', state.nearby[0]?.locationId));
$('search').addEventListener('click', () => action('search'));
$('pip').addEventListener('click', () => action('pip'));
$('site-notice').addEventListener('click', () => action('site-notice'));
$('demo').addEventListener('click', () => state.demo?.running && overlay.invoke('ui:demo', false));
$('menu').addEventListener('click', () => {
  const { x, y, width, height } = $('menu').getBoundingClientRect();
  action('menu', { x, y, width, height });
});

overlay.on('ui:state', (next) => {
  state = next;
  render();
});
onLangChange(render);
overlay.send('ui:toolbar-ready');
