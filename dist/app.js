const COMPETITIONS = [
  { id: 'eng.1', name: 'Premier League', short: 'Premier', accent: '#c8ff3d', provider: 'JioHotstar', providerColor: '#16d8ff', watch: 'https://www.jiohotstar.com/sports' },
  { id: 'esp.1', name: 'La Liga', short: 'La Liga', accent: '#ff4f87', provider: 'FanCode', providerColor: '#ff5a27', watch: 'https://www.fancode.com/football' },
  { id: 'ger.1', name: 'Bundesliga', short: 'Bundesliga', accent: '#ff4242', provider: 'ZEE5', providerColor: '#9a68ff', watch: 'https://www.zee5.com/sports' },
  { id: 'ita.1', name: 'Serie A', short: 'Serie A', accent: '#4e7cff', provider: 'ZEE5', providerColor: '#9a68ff', watch: 'https://www.zee5.com/sports' },
  { id: 'fra.1', name: 'Ligue 1', short: 'Ligue 1', accent: '#7fe7ce', provider: 'JioHotstar', providerColor: '#16d8ff', watch: 'https://www.jiohotstar.com/sports' },
  { id: 'uefa.champions', name: 'UEFA Champions League', short: 'UCL', accent: '#7d8cff', provider: 'Sony LIV', providerColor: '#ffcb3d', watch: 'https://www.sonyliv.com/sports/football' },
  { id: 'uefa.europa', name: 'UEFA Europa League', short: 'Europa', accent: '#ff9f37', provider: 'Sony LIV', providerColor: '#ffcb3d', watch: 'https://www.sonyliv.com/sports/football' }
];

const GERMANY_COMPETITIONS = [
  { id: 'uefa.nations', name: 'Germany · UEFA Nations League' },
  { id: 'fifa.worldq.uefa', name: 'Germany · World Cup Qualifying' },
  { id: 'fifa.friendly', name: 'Germany · International Friendly' }
];

const GERMANY_CONFIG = { id: 'germany', name: 'Germany Internationals', short: 'Germany', accent: '#f4d03f', provider: 'Sony LIV', providerColor: '#ffcb3d', watch: 'https://www.sonyliv.com/sports/football' };
const TABLE_LEAGUES = COMPETITIONS.slice(0, 5);
const IST = 'Asia/Kolkata';
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const LIVE_REFRESH_INTERVAL_MS = 60 * 1000;
const state = {
  events: [],
  currentDateKey: dateKey(new Date()),
  selectedDate: dateKey(new Date()),
  selectedLeague: 'all',
  favoritesOnly: false,
  favorites: new Set(JSON.parse(localStorage.getItem('footballNowFavorites') || '[]')),
  lastSuccessfulRefreshAt: Number(localStorage.getItem('footballNowLastSuccess') || 0),
  loading: false,
  deferredInstall: null,
  nextRefreshAt: null,
  refreshTimer: null
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

function dateKey(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function addDays(date, days) {
  const copy = new Date(date);
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

function apiDate(date) {
  return dateKey(date).replaceAll('-', '');
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

function competitionById(id) {
  return COMPETITIONS.find(item => item.id === id) || (id === 'germany' ? GERMANY_CONFIG : null);
}

function formatTime(date) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(date)).replace(' am', ' AM').replace(' pm', ' PM');
}

function formatDateLong(key) {
  const date = new Date(`${key}T12:00:00+05:30`);
  return new Intl.DateTimeFormat('en-IN', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
}

function updateTodayLabel() {
  const today = new Intl.DateTimeFormat('en-IN', { timeZone: IST, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  $('#todayLabel').textContent = `${today.toUpperCase()} · INDIA`;
}

function syncCurrentDate() {
  const today = dateKey(new Date());
  if (today === state.currentDateKey) return false;
  const previousToday = state.currentDateKey;
  const wasFollowingToday = state.selectedDate === previousToday;
  state.currentDateKey = today;
  if (wasFollowingToday || state.selectedDate < today) state.selectedDate = today;
  updateTodayLabel();
  buildDates();
  return true;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function updateRefreshCountdown() {
  const status = $('#refreshStatus');
  const countdown = $('#refreshCountdown');
  if (!status || !countdown) return;
  if (state.loading || !state.nextRefreshAt) {
    status.classList.add('updating');
    status.classList.remove('stale');
    countdown.textContent = 'UPDATING';
    status.setAttribute('aria-label', 'Updating scores now');
    return;
  }
  const remaining = Math.max(0, state.nextRefreshAt - Date.now());
  const totalSeconds = Math.ceil(remaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  status.classList.remove('updating');
  const stale = !state.lastSuccessfulRefreshAt || Date.now() - state.lastSuccessfulRefreshAt > 15 * 60 * 1000;
  status.classList.toggle('stale', stale);
  if (stale) {
    countdown.textContent = 'DATA STALE';
    status.setAttribute('aria-label', 'Football data may be stale. Tap refresh to try again.');
    const lastUpdated = $('#lastUpdated');
    if (lastUpdated) lastUpdated.textContent = state.lastSuccessfulRefreshAt
      ? `Data stale · last success ${formatTime(state.lastSuccessfulRefreshAt)}`
      : 'Waiting for live data';
    return;
  }
  countdown.textContent = `NEXT ${minutes}:${seconds}`;
  status.setAttribute('aria-label', `Next score update in ${minutes} minutes and ${Number(seconds)} seconds`);
}

function scheduleNextRefresh() {
  clearTimeout(state.refreshTimer);
  const hasLiveMatches = state.events.some(event => event.state === 'in');
  const interval = hasLiveMatches ? LIVE_REFRESH_INTERVAL_MS : REFRESH_INTERVAL_MS;
  state.nextRefreshAt = Date.now() + interval;
  updateRefreshCountdown();
  state.refreshTimer = setTimeout(() => refreshAndReschedule(false), interval);
}

async function refreshAndReschedule(force = false) {
  const dateChanged = syncCurrentDate();
  clearTimeout(state.refreshTimer);
  state.nextRefreshAt = null;
  updateRefreshCountdown();
  await fetchFixtures(force || dateChanged);
  scheduleNextRefresh();
}

async function cachedFetch(url, maxAgeMs = 5 * 60 * 1000) {
  const key = `fn-cache:${url}`;
  const cached = localStorage.getItem(key);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Date.now() - parsed.time < maxAgeMs) return parsed.data;
    } catch (_) {}
  }
  try {
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Feed returned ${response.status}`);
    const data = await response.json();
    try { localStorage.setItem(key, JSON.stringify({ time: Date.now(), data })); } catch (_) {}
    return data;
  } catch (error) {
    if (cached) return JSON.parse(cached).data;
    throw error;
  }
}

function parseEvent(event, config, sourceId = config.id) {
  const game = event.competitions?.[0] || {};
  const competitors = game.competitors || [];
  const home = competitors.find(c => c.homeAway === 'home') || competitors[0];
  const away = competitors.find(c => c.homeAway === 'away') || competitors[1];
  if (!home || !away) return null;
  const statusType = event.status?.type || game.status?.type || {};
  return {
    id: event.id,
    sourceId,
    leagueId: config.id,
    leagueName: config.name,
    date: event.date,
    dateKey: dateKey(new Date(event.date)),
    home: teamData(home),
    away: teamData(away),
    venue: game.venue?.fullName || event.venue?.fullName || '',
    state: statusType.state || 'pre',
    completed: Boolean(statusType.completed),
    statusShort: statusType.shortDetail || statusType.detail || '',
    clock: event.status?.displayClock || '',
    provider: config.provider,
    providerColor: config.providerColor,
    watch: config.watch,
    accent: config.accent
  };
}

async function scoreboardEvents(leagueId, force = false) {
  const staticRequest = cachedFetch(`./data/scoreboard-${leagueId}.json`, force ? 0 : 4 * 60 * 1000);
  const shouldFetchLive = force || state.events.length === 0 || state.events.some(event => event.sourceId === leagueId && event.state === 'in');
  const requests = [staticRequest];
  if (shouldFetchLive) {
    const today = apiDate(new Date());
    const minute = Math.floor(Date.now() / 60000);
    requests.push(cachedFetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueId}/scoreboard?dates=${today}&limit=100&v=${minute}`, 0));
  }
  const results = await Promise.allSettled(requests);
  const merged = new Map();
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const event of result.value.events || []) merged.set(event.id, event);
  }
  if (!merged.size && results.every(result => result.status === 'rejected')) throw results[0].reason;
  return [...merged.values()];
}

function teamData(competitor) {
  const team = competitor.team || {};
  return {
    id: team.id || team.uid || team.displayName,
    name: team.shortDisplayName || team.displayName || team.name || 'TBC',
    fullName: team.displayName || team.name || 'TBC',
    abbreviation: team.abbreviation || '',
    logo: team.logo || team.logos?.[0]?.href || '',
    score: competitor.score ?? '',
    winner: Boolean(competitor.winner)
  };
}

function isGermanyEvent(event) {
  const competitors = event.competitions?.[0]?.competitors || [];
  return competitors.some(c => {
    const name = `${c.team?.displayName || ''} ${c.team?.name || ''} ${c.team?.abbreviation || ''}`.toLowerCase();
    return name.includes('germany') || name.includes('deutschland') || /\bger\b/.test(name);
  });
}

async function fetchFixtures(force = false) {
  if (state.loading) return;
  state.loading = true;
  $('#refreshButton').classList.add('loading');
  if (force) {
    Object.keys(localStorage).filter(k => k.startsWith('fn-cache:')).forEach(k => localStorage.removeItem(k));
  }
  const requests = COMPETITIONS.map(async config => {
    const events = await scoreboardEvents(config.id, force);
    return events.map(e => parseEvent(e, config, config.id)).filter(Boolean);
  });
  requests.push(...GERMANY_COMPETITIONS.map(async source => {
    const events = await scoreboardEvents(source.id, force);
    return events.filter(isGermanyEvent).map(e => parseEvent(e, GERMANY_CONFIG, source.id)).filter(Boolean);
  }));

  const results = await Promise.allSettled(requests);
  const successful = results.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
  const unique = new Map(successful.map(event => [event.id, event]));
  state.events = [...unique.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
  const totalFailure = results.every(r => r.status === 'rejected');
  state.loading = false;
  $('#refreshButton').classList.remove('loading');
  if (!totalFailure) {
    state.lastSuccessfulRefreshAt = Date.now();
    localStorage.setItem('footballNowLastSuccess', String(state.lastSuccessfulRefreshAt));
    $('#lastUpdated').textContent = `Checked ${formatTime(state.lastSuccessfulRefreshAt)}`;
  }
  renderMatches(totalFailure);
  updateLiveCount();
  if (force) showToast('Fixtures refreshed');
}

function buildDates() {
  const strip = $('#dateStrip');
  const now = new Date();
  const dates = Array.from({ length: 14 }, (_, i) => addDays(now, i));
  strip.innerHTML = dates.map((date, index) => {
    const key = dateKey(date);
    const day = index === 0 ? 'Today' : new Intl.DateTimeFormat('en-IN', { timeZone: IST, weekday: 'short' }).format(date);
    const num = new Intl.DateTimeFormat('en-IN', { timeZone: IST, day: 'numeric' }).format(date);
    return `<button class="date-button ${key === state.selectedDate ? 'active' : ''}" data-date="${key}" role="tab" aria-selected="${key === state.selectedDate}"><span>${day}</span><strong>${num}</strong></button>`;
  }).join('');
  strip.onclick = event => {
    const button = event.target.closest('[data-date]');
    if (!button) return;
    state.selectedDate = button.dataset.date;
    $$('.date-button').forEach(b => {
      b.classList.toggle('active', b === button);
      b.setAttribute('aria-selected', String(b === button));
    });
    renderMatches();
  };
}

function buildFilters() {
  $('#leagueFilters').innerHTML = [
    { id: 'all', short: 'All matches' },
    ...COMPETITIONS,
    GERMANY_CONFIG
  ].map(item => `<button class="filter-chip ${item.id === 'all' ? 'active' : ''}" data-league="${item.id}">${escapeHtml(item.short)}</button>`).join('');
  $('#leagueFilters').addEventListener('click', event => {
    const chip = event.target.closest('[data-league]');
    if (!chip) return;
    state.selectedLeague = chip.dataset.league;
    $$('.filter-chip').forEach(c => c.classList.toggle('active', c === chip));
    renderMatches();
  });
}

function matchState(event) {
  if (event.state === 'in') return { main: event.clock || 'LIVE', sub: event.statusShort || 'LIVE', live: true };
  if (event.completed || event.state === 'post') return { main: 'score', sub: event.statusShort || 'Full time' };
  return { main: formatTime(event.date), sub: event.statusShort || 'Scheduled' };
}

function teamLogo(team) {
  if (!team.logo) return `<span class="team-logo-fallback">${escapeHtml(team.abbreviation || team.name.slice(0, 2).toUpperCase())}</span>`;
  return `<img class="team-logo" src="${escapeHtml(team.logo)}" alt="" loading="lazy" onerror="this.outerHTML='<span class=&quot;team-logo-fallback&quot;>${escapeHtml(team.abbreviation || team.name.slice(0, 2).toUpperCase())}</span>'">`;
}

function teamFavoriteButton(team) {
  const active = state.favorites.has(String(team.id));
  return `<button type="button" class="team-name team-favorite" data-favorite-team="${escapeHtml(team.id)}" aria-pressed="${active}" aria-label="Follow ${escapeHtml(team.name)}">${escapeHtml(team.name)} <span aria-hidden="true">${active ? '★' : '☆'}</span></button>`;
}

function renderMatchCard(event) {
  const status = matchState(event);
  const scoreContent = status.main === 'score' || status.live
    ? `<div class="score"><span>${escapeHtml(event.home.score)}</span><span>–</span><span>${escapeHtml(event.away.score)}</span></div>`
    : `<div class="kickoff">${escapeHtml(status.main)}</div>`;
  return `<article class="match-card" style="--accent:${event.accent}">
    <span class="match-accent"></span>
    <div class="match-meta">
      <span class="${status.live ? 'live' : ''}">${status.live ? '● ' : ''}${escapeHtml(status.live ? status.main : formatDateLong(event.dateKey))}</span>
    </div>
    <div class="teams-score">
      <div class="team">${teamLogo(event.home)}${teamFavoriteButton(event.home)}</div>
      <div class="score-block">${scoreContent}<span class="match-status">${escapeHtml(status.sub)}</span></div>
      <div class="team away">${teamLogo(event.away)}${teamFavoriteButton(event.away)}</div>
    </div>
    <div class="stream-bar">
      <span class="venue">${escapeHtml(event.venue || 'Venue TBC')}</span>
      <a class="stream-link" href="${event.watch}" target="_self"><span class="provider-dot" style="--provider:${event.providerColor}"></span>Open ${escapeHtml(event.provider)}</a>
    </div>
  </article>`;
}

function renderMatches(totalFailure = false) {
  let matches = state.events.filter(event => event.dateKey === state.selectedDate);
  if (state.selectedLeague !== 'all') matches = matches.filter(event => event.leagueId === state.selectedLeague);
  if (state.favoritesOnly) matches = matches.filter(event => state.favorites.has(event.home.id) || state.favorites.has(event.away.id));
  $('#matchSummary').textContent = `${formatDateLong(state.selectedDate)} · ${matches.length} ${matches.length === 1 ? 'match' : 'matches'}`;
  if (totalFailure) {
    $('#matchesList').innerHTML = `<div class="error-state"><div><strong>Live feed is unavailable</strong>Check your connection and try again.<br><button class="retry-button" id="inlineRetry">Try again</button></div></div>`;
    $('#inlineRetry')?.addEventListener('click', () => refreshAndReschedule(true));
    return;
  }
  if (!matches.length) {
    const favoriteText = state.favoritesOnly && state.favorites.size === 0 ? 'Choose a team using Manage teams.' : 'Try another date or competition.';
    $('#matchesList').innerHTML = `<div class="empty-state"><div><strong>No matching fixtures</strong>${favoriteText}</div></div>`;
    return;
  }
  const groups = new Map();
  for (const match of matches) {
    if (!groups.has(match.leagueId)) groups.set(match.leagueId, []);
    groups.get(match.leagueId).push(match);
  }
  $('#matchesList').innerHTML = [...groups.entries()].map(([leagueId, group]) => {
    const config = competitionById(leagueId);
    return `<section class="league-group" style="--accent:${config.accent}">
      <div class="league-heading"><span class="league-mark"></span><strong>${escapeHtml(config.name)}</strong><span>${group.length} ${group.length === 1 ? 'match' : 'matches'}</span></div>
      ${group.map(renderMatchCard).join('')}
    </section>`;
  }).join('');
}

const directory = new Map();

function renderTeamPicker() {
  const teams = new Map(directory);
  for (const {home, away} of state.events) {
    for (const team of [home, away]) teams.set(String(team.id), team);
  }
  const query = $('#teamSearch').value.trim().toLowerCase();
  const choices = [...teams.values()].filter(team => team.name.toLowerCase().includes(query));
  choices.sort((a, b) => Number(state.favorites.has(String(b.id))) - Number(state.favorites.has(String(a.id))) || a.name.localeCompare(b.name));
  $('#teamChoices').innerHTML = choices.length
    ? choices.map(team => `<li>${teamFavoriteButton(team)}</li>`).join('')
    : '<li>No teams found.</li>';
}

async function openTeamPicker() {
  $('#teamSearch').value = '';
  renderTeamPicker();
  $('#teamPicker').showModal();
  const status = $('#teamDirectoryStatus');
  status.textContent = 'Loading league teams…';
  const results = await Promise.allSettled(TABLE_LEAGUES.map(async ({id}) => {
    const data = await cachedFetch(`./data/standings-${id}.json`, 30 * 60 * 1000);
    for (const {team} of flattenStandings(data)) {
      if (!team?.id) continue;
      const name = team.displayName || team.shortDisplayName || team.name;
      if (name) directory.set(String(team.id), {id: String(team.id), name});
    }
  }));
  status.textContent = results.some(result => result.status === 'rejected')
    ? 'Some league teams are unavailable. Fixture teams are still searchable.' : '';
  renderTeamPicker();
}

function toggleFavorite(button) {
  const id = button.dataset.favoriteTeam;
  const adding = !state.favorites.has(id);
  if (adding) state.favorites.add(id);
  else state.favorites.delete(id);
  localStorage.setItem('footballNowFavorites', JSON.stringify([...state.favorites]));
  const region = button.closest('#teamPicker, #livePanel, #matchesList');
  renderMatches();
  if (!$('#livePanel').hidden) renderLivePanel();
  if ($('#teamPicker').open) renderTeamPicker();
  [...(region?.querySelectorAll('[data-favorite-team]') || [])]
    .find(choice => choice.dataset.favoriteTeam === id)?.focus();
  showToast(adding ? 'Team added to My teams' : 'Team removed from My teams');
}

function updateLiveCount() {
  const count = state.events.filter(event => event.state === 'in').length;
  $('#liveCount').innerHTML = `LIVE<br>${count}`;
  if (!$('#livePanel').hidden) renderLivePanel();
}

function renderLivePanel() {
  const liveMatches = state.events
    .filter(event => event.state === 'in')
    .sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!liveMatches.length) {
    $('#livePanelList').innerHTML = `<div class="live-empty"><span class="live-empty-ball">●</span><strong>No matches live right now</strong><p>This panel will collect every live fixture across all competitions as soon as play starts.</p></div>`;
    return;
  }
  const groups = new Map();
  liveMatches.forEach(match => {
    if (!groups.has(match.leagueId)) groups.set(match.leagueId, []);
    groups.get(match.leagueId).push(match);
  });
  $('#livePanelList').innerHTML = [...groups.entries()].map(([leagueId, matches]) => {
    const config = competitionById(leagueId);
    return `<section class="league-group" style="--accent:${config.accent}">
      <div class="league-heading"><span class="league-mark"></span><strong>${escapeHtml(config.name)}</strong><span>${matches.length} live</span></div>
      ${matches.map(renderMatchCard).join('')}
    </section>`;
  }).join('');
}

function openLivePanel() {
  renderLivePanel();
  $('#livePanel').hidden = false;
  $('#liveButton').setAttribute('aria-expanded', 'true');
  document.body.classList.add('panel-open');
  $('#liveClose').focus();
}

function closeLivePanel() {
  $('#livePanel').hidden = true;
  $('#liveButton').setAttribute('aria-expanded', 'false');
  document.body.classList.remove('panel-open');
  $('#liveButton').focus();
}

function flattenStandings(data) {
  const results = [];
  const visit = node => {
    if (Array.isArray(node?.standings?.entries)) results.push(...node.standings.entries);
    if (Array.isArray(node?.entries)) results.push(...node.entries);
    if (Array.isArray(node?.children)) node.children.forEach(visit);
  };
  visit(data);
  const unique = new Map();
  results.forEach(entry => {
    const key = entry.team?.id || entry.team?.uid || entry.team?.displayName;
    if (key && !unique.has(key)) unique.set(key, entry);
  });
  return [...unique.values()];
}

function stat(entry, names, fallback = '–') {
  const item = (entry.stats || []).find(s => names.includes(s.name) || names.includes(s.abbreviation));
  return item?.displayValue ?? item?.value ?? fallback;
}

function clubAbbreviation(team) {
  const supplied = String(team.abbreviation || '').trim();
  if (supplied) return supplied.toUpperCase();
  const name = String(team.shortDisplayName || team.displayName || team.name || 'TBC').trim();
  return name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase() || 'TBC';
}

async function loadStandings(leagueId) {
  const config = TABLE_LEAGUES.find(l => l.id === leagueId);
  $('#standingsTitle').textContent = config.name;
  $('#standingsContainer').innerHTML = '<div class="table-loader">Loading live table…</div>';
  try {
    const current = new Date();
    const seasonYear = current.getUTCMonth() >= 6 ? current.getUTCFullYear() : current.getUTCFullYear() - 1;
    const url = `./data/standings-${leagueId}.json`;
    const data = await cachedFetch(url, 30 * 60 * 1000);
    let entries = flattenStandings(data);
    entries.sort((a, b) => Number(stat(a, ['rank'], 999)) - Number(stat(b, ['rank'], 999)));
    if (!entries.length) throw new Error('No table data returned');
    $('#standingsContainer').innerHTML = `<table class="standings-table">
      <thead><tr><th>#</th><th class="team-col">Club</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>PTS</th></tr></thead>
      <tbody>${entries.map((entry, index) => {
        const team = entry.team || {};
        const logo = team.logos?.[0]?.href || team.logo || '';
        const fullName = team.shortDisplayName || team.displayName || team.name || 'TBC';
        const abbreviation = clubAbbreviation(team);
        return `<tr><td class="position">${escapeHtml(stat(entry, ['rank'], index + 1))}</td><td class="club-column"><div class="club-cell" title="${escapeHtml(fullName)}" aria-label="${escapeHtml(fullName)}">${logo ? `<img src="${escapeHtml(logo)}" alt="">` : ''}<span class="club-full">${escapeHtml(fullName)}</span><span class="club-abbr" aria-hidden="true">${escapeHtml(abbreviation)}</span></div></td><td>${escapeHtml(stat(entry, ['gamesPlayed','GP']))}</td><td>${escapeHtml(stat(entry, ['wins','W']))}</td><td>${escapeHtml(stat(entry, ['ties','draws','D']))}</td><td>${escapeHtml(stat(entry, ['losses','L']))}</td><td>${escapeHtml(stat(entry, ['pointDifferential','goalDifference','GD']))}</td><td class="points">${escapeHtml(stat(entry, ['points','PTS']))}</td></tr>`;
      }).join('')}</tbody>
    </table>`;
  } catch (error) {
    $('#standingsContainer').innerHTML = `<div class="table-loader"><div><strong>Table unavailable</strong><br><span>Pull to refresh or try again shortly.</span></div></div>`;
  }
}

function buildWatchGuide() {
  const providers = [
    { name: 'JioHotstar', color: '#16d8ff', url: 'https://www.jiohotstar.com/sports', text: 'The home of English and French top-flight football in India.', leagues: ['Premier League', 'Ligue 1'] },
    { name: 'ZEE5', color: '#9a68ff', url: 'https://www.zee5.com/sports', text: 'German and Italian league football, streamed across India.', leagues: ['Bundesliga', 'Serie A', 'Coppa Italia'] },
    { name: 'FanCode', color: '#ff5a27', url: 'https://www.fancode.com/football', text: 'Exclusive digital coverage of Spanish league football.', leagues: ['La Liga', 'La Liga 2'] },
    { name: 'Sony LIV', color: '#ffcb3d', url: 'https://www.sonyliv.com/sports/football', text: 'European nights and Germany’s UEFA international fixtures.', leagues: ['Champions League', 'Europa League', 'Germany'] }
  ];
  $('#watchGrid').innerHTML = providers.map(p => `<a class="watch-card" href="${p.url}" target="_self" style="--provider:${p.color}">
    <span class="provider-name">${p.name}</span><p>${p.text}</p><div class="watch-leagues">${p.leagues.map(l => `<span>${l}</span>`).join('')}</div><span class="open-provider">OPEN ${p.name.toUpperCase()}</span>
  </a>`).join('');
}

function setupNavigation() {
  $('.section-tabs').addEventListener('click', event => {
    const tab = event.target.closest('[data-view]');
    if (!tab) return;
    $$('.section-tab').forEach(t => t.classList.toggle('active', t === tab));
    $$('.view').forEach(view => view.classList.toggle('active', view.id === `${tab.dataset.view}View`));
    if (tab.dataset.view === 'tables') loadStandings($('#tableLeague').value);
  });
  $('#datePrev').addEventListener('click', () => $('#dateStrip').scrollBy({ left: -230, behavior: 'smooth' }));
  $('#dateNext').addEventListener('click', () => $('#dateStrip').scrollBy({ left: 230, behavior: 'smooth' }));
  $('#tableLeague').addEventListener('change', event => loadStandings(event.target.value));
  $('#refreshButton').addEventListener('click', () => refreshAndReschedule(true));
  $('#liveButton').addEventListener('click', openLivePanel);
  $('#livePanel').addEventListener('click', event => {
    if (event.target.closest('[data-live-close]') || event.target.closest('#liveClose')) closeLivePanel();
    const favorite = event.target.closest('[data-favorite-team]');
    if (favorite) {
      toggleFavorite(favorite);
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('#livePanel').hidden) closeLivePanel();
  });
  $('#manageTeams').addEventListener('click', openTeamPicker);
  $('#teamSearch').addEventListener('input', renderTeamPicker);
  $('#teamChoices').addEventListener('click', event => {
    const button = event.target.closest('[data-favorite-team]');
    if (button) toggleFavorite(button);
  });
  $('#favoritesToggle').addEventListener('click', event => {
    state.favoritesOnly = !state.favoritesOnly;
    event.currentTarget.classList.toggle('active', state.favoritesOnly);
    event.currentTarget.setAttribute('aria-pressed', String(state.favoritesOnly));
    renderMatches();
  });
  $('#matchesList').addEventListener('click', event => {
    const button = event.target.closest('[data-favorite-team]');
    if (button) toggleFavorite(button);
  });
}

function setupPwa() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then(registration => registration.update())
      .catch(() => {});
  }
  const refreshOnResume = () => {
    if (document.visibilityState === 'hidden') return;
    const dateChanged = syncCurrentDate();
    const needsFreshData = !state.lastSuccessfulRefreshAt || Date.now() - state.lastSuccessfulRefreshAt > 60 * 1000;
    if (dateChanged || needsFreshData) refreshAndReschedule(true);
  };
  document.addEventListener('visibilitychange', refreshOnResume);
  window.addEventListener('focus', refreshOnResume);
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (isIos && !isStandalone) $('#installButton').hidden = false;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    state.deferredInstall = event;
    $('#installButton').hidden = false;
  });
  $('#installButton').addEventListener('click', async () => {
    if (!state.deferredInstall) {
      if (isIos) showToast('Tap Share, then Add to Home Screen');
      return;
    }
    state.deferredInstall.prompt();
    await state.deferredInstall.userChoice;
    state.deferredInstall = null;
    $('#installButton').hidden = true;
  });
  window.addEventListener('appinstalled', () => showToast('Football Now installed'));
}

function init() {
  const now = new Date();
  const seasonStart = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  $('#seasonLabel').textContent = `${seasonStart}/${String(seasonStart + 1).slice(-2)} SEASON`;
  updateTodayLabel();
  buildDates();
  buildFilters();
  buildWatchGuide();
  setupNavigation();
  setupPwa();
  if (location.hash === '#tables') document.querySelector('[data-view="tables"]').click();
  refreshAndReschedule();
  setInterval(updateRefreshCountdown, 1000);
}

init();
