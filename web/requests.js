/* Slayarr Requests: a tab in the web client of Jellyfin and Ferrofin. It uses the client's own page, cards, dialogs and
   colours, and asks nobody but the server it came from. What the library knows is shown first, and TMDB is only asked
   for what the library cannot answer. */
(() => {
'use strict'
const API = document.currentScript.dataset.api, ROUTE = '#/requests', FAVORITES = 'a[href="#/home?tab=1"]'
const ICON = 'M14 10H3v2h11zm0-4H3v2h11zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2zM3 16h7v-2H3z'
const LISTS = {trending: 'Trending', movie: 'Popular Movies', tv: 'Popular Shows'}
const STATES = {library: ['In your library', 'good'], available: ['Available', 'good'], partial: ['Partly available', 'busy'], downloading: ['Downloading', 'busy'], approved: ['Wanted', 'busy'], requested: ['Requested', 'wait'], pending: ['Waiting for approval', 'wait'], declined: ['Declined', 'bad'], resolved: ['Resolved', 'good']}
const WISHES = [['video', 'The picture is broken'], ['audio', 'The sound is broken'], ['subtitles', 'The subtitles are wrong or missing'], ['other', 'Something else is wrong'], ['quality', 'I would like better quality']]
/** What happens to something on its way. An older Slayarr only says that there is something. */
const WAYS = {queued: 'Waiting to download', importing: 'Almost ready', paused: 'Paused', held: 'Held up'}
const PROBLEMS = {video: 'Problem with the picture', audio: 'Problem with the sound', subtitles: 'Problem with the subtitles', other: 'Another problem'}

// ── Small tools ──
function h(tag, props, ...children) {
  const n = document.createElement(tag)
  for (const [key, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue
    if (key in n && key !== 'list') n[key] = v
    else n.setAttribute(key, v === true ? '' : v)
  }
  n.append(...children.flat(3).filter(c => c !== null && c !== undefined && c !== false && c !== '' && c !== 0))
  return n
}
const icon = (name, cls = '') => h('span', {className: `material-icons ${name} ${cls}`, ariaHidden: 'true'})
const button = (label, onclick, cls = '', glyph) => h('button', {type: 'button', className: 'raised emby-button ' + cls, onclick}, glyph && icon(glyph), h('span', {}, label))
const seasonName = n => n === 0 ? 'Specials' : 'Season ' + n
const plain = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const toast = text => window.Dashboard?.alert(text)
/** Seconds in words, as roughly as anybody can know them. */
function span(seconds) {
  const minutes = Math.ceil(seconds / 60), hours = Math.floor(minutes / 60)
  if (minutes < 60) return minutes + ' min'
  if (hours < 24) return `${hours} h` + (minutes % 60 ? ` ${minutes % 60} min` : '')
  return count(Math.round(seconds / 86400), 'day')
}
/** The same for small places. */
const brief = seconds => seconds < 60 ? '< 1 min' : seconds < 3600 ? span(seconds) : seconds < 86400 ? Math.round(seconds / 3600) + ' h' : count(Math.round(seconds / 86400), 'day')
/** The time at which so many seconds are over, to five minutes. */
function clock(seconds) {
  const at = new Date(Math.ceil((Date.now() + seconds * 1000) / 3e5) * 3e5), time = {hour: 'numeric', minute: '2-digit'}
  if (at.toDateString() === new Date().toDateString()) return at.toLocaleTimeString([], time)
  return at.toLocaleString([], seconds < 6 * 86400 ? {weekday: 'long', ...time} : {day: 'numeric', month: 'long'})
}
const day = text => new Date(text + 'T12:00').toLocaleDateString([], {day: 'numeric', month: 'long', year: 'numeric'})
/** Slayarr counts its days in UTC. */
const isOut = x => Boolean(x.download && x.download <= new Date().toISOString().slice(0, 10))
const PHASES = {upcoming: 'Not released yet', cinemas: 'In cinemas', new: 'New release', released: 'Released'}
/** Whether a title is out, in a few words for its cover. */
const phase = x => x.phase === 'upcoming' && x.day ? 'Coming ' + new Date(x.day + 'T12:00').toLocaleDateString([], {day: 'numeric', month: 'short', year: 'numeric'}) : PHASES[x.phase] || ''
/** From when a title can be downloaded, and who starts that. Nothing while there is nothing to wait for. */
function plan(x, state) {
  if (!x || !['', 'requested', 'pending', 'approved'].includes(state)) return ''
  if (isOut(x)) return state !== 'approved' ? '' : x.automatic ? 'Slayarr is looking for it' : 'It can be downloaded now. An administrator starts the download'
  const from = x.download ? `Can ${x.estimated ? 'probably ' : ''}be downloaded from ${day(x.download)}` : 'The day it can be downloaded is not known yet'
  if (!state) return from
  return from + (x.automatic ? state === 'approved' ? '. Slayarr downloads it then' : '. If the request is approved, Slayarr downloads it then' : '. An administrator starts the download then')
}
const bytes = n => { const [size, unit] = n >= 1e9 ? [n / 1e9, 'GB'] : [n / 1e6, 'MB']; return [size.toLocaleString([], {maximumFractionDigits: size < 10 ? 1 : 0}), unit] }
const doing = d => WAYS[d.state] || (d.upgrade ? 'Upgrading' : 'Downloading')
const shade = d => ({paused: 'wait', held: 'bad'})[d.state] || 'busy'
const bar = d => h('div', {className: `slayarr-bar slayarr-${shade(d)}`, role: 'progressbar', ariaLabel: doing(d), ariaValueMin: '0', ariaValueMax: '100', ariaValueNow: String(d.progress), style: `--done: ${d.progress}%`}, h('div'))
/** All that is known about a download: how far it is, how long it takes, and how much it is. */
function journey(d, kind) {
  const facts = []
  if (d.size) { const [all, unit] = bytes(d.size); facts.push(d.state === 'importing' || !d.progress ? `${all} ${unit}` : `${(d.size * d.progress / 100 / (unit === 'GB' ? 1e9 : 1e6)).toLocaleString([], {maximumFractionDigits: 1})} of ${all} ${unit}`) }
  if (kind === 'series' && d.count) facts.push(count(d.count, 'episode'))
  if (d.eta >= 300) facts.push('Ready around ' + clock(d.eta))
  if (d.state === 'importing') facts.push('It is being added to the library')
  if (d.state === 'paused') facts.push('Downloads are paused at the moment')
  if (d.state === 'held') facts.push('An administrator has to look at it')
  return h('div', {className: 'slayarr-journey'},
    h('div', {className: 'slayarr-head'}, h('span', {}, doing(d) + (d.state === 'importing' || d.state === 'queued' && !d.progress ? '' : ` ${d.progress}%`)),
      d.eta ? h('span', {}, `${d.eta < 60 ? 'Under a minute' : 'About ' + span(d.eta)} left`) : d.eta === null && d.state === 'downloading' && h('span', {className: 'secondary'}, 'Time left not known yet')),
    bar(d), facts.length ? h('div', {className: 'secondary'}, facts.join(' · ')) : null)
}
/** What to expect of a title or a request beyond its download. `files` and `total` count episodes. */
function outlook({kind, next, files, total, release}, state, download) {
  const facts = [], ahead = !download && plan(release, state)
  if (kind === 'series' && files && files < total) facts.push(`${files} of ${count(total, 'episode')} in the library`)
  if (ahead) facts.push(ahead)
  else if (next && !(release && kind === 'movie')) facts.push((kind === 'series' ? 'Next episode on ' : 'Expected on ') + day(next) + (release?.automatic === false && ['approved', 'partial'].includes(state) ? '. An administrator starts the download then' : ''))
  // An older Slayarr does not say when something comes out, so nobody knows whether it can be found yet.
  else if (!release && next === null && state === 'approved' && !download) facts.push('Slayarr is looking for it')
  return facts.length ? h('div', {className: 'secondary slayarr-outlook'}, facts.join(' · ')) : null
}
/** A state in words. While something is on its way, it says how far that is instead. */
function pill(state, words, download) {
  if (download) return h('span', {className: `slayarr-pill slayarr-${shade(download)} slayarr-moving`, style: `--done: ${download.progress}%`}, download.eta ? `${download.progress}% · ${brief(download.eta)}` : WAYS[download.state] || `${doing(download)} ${download.progress}%`)
  const [text, tone] = STATES[state] || [state, 'wait']
  return h('span', {className: `slayarr-pill slayarr-${tone}`}, words || text)
}
/** A pill that `refresh` draws again. `make` may give nothing while there is nothing to say. */
function live(make) {
  const n = make() || h('span', {hidden: true})
  n.classList.add('slayarr-live')
  n.make = make
  return n
}
function refresh() {
  for (const n of document.querySelectorAll('.slayarr-live')) { const now = live(n.make); if (!now.isEqualNode(n)) n.replaceWith(now) }
}

class Refused extends Error {
  constructor(status, text, wait) { super(text); this.status = status; this.wait = wait }
}
async function request(path, {method = 'GET', body} = {}) {
  const c = window.ApiClient, part = (name, v) => `${name}="${encodeURIComponent(v || '')}"`
  const headers = {Authorization: 'MediaBrowser ' + [part('Client', c.appName()), part('Device', c.deviceName()), part('DeviceId', c.deviceId()), part('Version', c.appVersion()), part('Token', c.accessToken())].join(', ')}
  if (body) headers['Content-Type'] = 'application/json'
  let res
  try { res = await fetch(c.getUrl(`${API}/${path}`), {method, headers, body: body && JSON.stringify(body)}) } catch { throw new Refused(0, 'The server does not answer.') }
  if (res.ok) return res
  let text
  try { text = (await res.json()).error } catch { /* not from this plugin */ }
  const wait = Number(res.headers.get('Retry-After')) || 0
  // Slayarr keeps to TMDB's limits, and says for how long. An older one says it in seconds.
  if (res.status === 503 && wait && !/try again in/i.test(text)) text = /budget|rate limit/i.test(text) ? `The limit for lookups at TMDB has been reached. Please wait and try again in ${count(Math.ceil(wait / 60), 'minute')}.` : `New titles cannot be looked up right now. Try again in ${count(Math.ceil(wait / 60), 'minute')}.`
  throw new Refused(res.status, text || `The request failed (HTTP ${res.status}).`, wait)
}
/** Pictures wait while somebody waits for an answer. */
let waiting = 0
async function api(path, options) {
  waiting++
  try { return await (await request(path, options)).json() } finally { if (!--waiting) setTimeout(load) }
}
const query = fields => new URLSearchParams(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()

// ── What is known about the person and the library ──
let user = '', me = null, asked = 0
let shelf = null, shelfAt = 0
let mine = [], mineAt = 0, mining = null
/** What the person may ask for, and has. An older Slayarr has no limits. */
let limits = null
/** What is on its way, by title. An older Slayarr cannot say it. */
let coming = new Map(), followed = 0, following = false, silent = false
const cards = new Map()

function reset(id) {
  user = id; me = null; asked = 0; shelf = null; mine = []; mineAt = 0; limits = null; cards.clear(); coming = new Map(); followed = 0; silent = false
  shutDialog(); leave()
  document.querySelectorAll('.slayarr-entry').forEach(n => n.remove())
}
async function meet() {
  asked = Date.now()
  const who = user
  try {
    const v = await api('me')
    if (who === user) me = v
  } catch (e) {
    if (who === user) me = {failed: e.message}
  }
  tick()
}
const usable = () => me && !me.failed && me.setup !== false && me.enabled !== false
/** Every film and series that this person may see here, with its IDs elsewhere. Read from this server alone. */
function library() {
  if (shelf && Date.now() - shelfAt < 600000) return shelf
  const shelve = items => {
    const by = new Map(), named = new Map(), name = i => { const [, title, year] = /^(.*?)(?:\s*\((\d{4})\))?$/.exec(plain(i.title).trim()) || []; return (i.year || year) && [i.kind, title, i.year || year].join('\n') }
    for (const i of items) if (i.tmdb) by.set(i.kind + i.tmdb, i); else if (name(i)) named.set(name(i), i)
    // A title that the server has no TMDB number for is known by its name and year.
    return {items, find: i => by.get(i.kind + i.tmdb) || named.get(name(i))}
  }
  shelfAt = Date.now()
  const who = user, load = async () => {
    const items = [], STEP = 2000
    for (let start = 0; ; start += STEP) {
      const c = window.ApiClient, v = await c.getJSON(c.getUrl('Items', {userId: who, recursive: true, includeItemTypes: 'Movie,Series', fields: 'ProviderIds', enableUserData: false, enableImageTypes: 'Primary', imageTypeLimit: 1, sortBy: 'SortName', startIndex: start, limit: STEP, enableTotalRecordCount: false}))
      for (const i of v.Items) {
        const ids = Object.fromEntries(Object.entries(i.ProviderIds || {}).map(([k, id]) => [k.toLowerCase(), id]))
        const item = {local: i.Id, kind: i.Type === 'Series' ? 'series' : 'movie', title: i.Name, year: i.ProductionYear ? String(i.ProductionYear) : '', tmdb: Number(ids.tmdb) || null, imdb: ids.imdb, tvdb: ids.tvdb, tag: i.ImageTags?.Primary, words: plain(i.Name + ' ' + (i.OriginalTitle || ''))}
        items.push(item)
      }
      if (v.Items.length < STEP) return shelve(items)
    }
  }
  shelf = load().catch(() => { shelfAt = 0; shelf = null; return shelve([]) })
  return shelf
}
/** The library for these titles. It is read again when Slayarr has just finished one that is not in it yet. */
async function shelfFor(items) {
  const v = await library()
  if (Date.now() - shelfAt < 60000 || !items.some(i => i.state === 'available' && !v.find(i))) return v
  shelf = null
  return library()
}
function requests() {
  const who = user
  mineAt = Date.now()
  return mining = api('mine').then(v => { if (who === user) { mine = v.items; limits = v.limits }; return v.items })
}
/** Lists can be an hour old, but what somebody asked for is known to the minute. */
const recent = () => (Date.now() - mineAt < 60000 ? mining : requests()).catch(() => {})
/** How far the download of a title is, if there is one. */
const way = i => coming.get(i.kind + (i.tmdb || 's' + i.id))
/** Asks again what is on its way, and shows it wherever its title is. */
async function follow() {
  const who = user, before = coming
  followed = Date.now()
  following = true
  try {
    const {items} = await api('downloads')
    if (who !== user) return
    coming = new Map(items.map(i => [i.kind + (i.tmdb || 's' + i.id), {...i.download, title: i}]))
    if (before.size || coming.size) await requests()
    // What is no longer on its way has arrived or failed. Slayarr's database knows which.
    for (const [key, {title: i}] of before) if (!coming.has(key)) restate(i, (await api('title?' + query({kind: i.kind, id: i.id}))).state)
    const t = drawn
    if (t?.id && (t.download || way(t))) {
      const v = await api('title?' + query({kind: t.kind, id: t.id})), take = (to, {state, download, files, quality, next, release}) => Object.assign(to, {state, download, files, quality, next, release})
      take(t, v)
      for (const s of t.seasons || []) { const now = v.seasons?.find(n => n.season === s.season); if (now) take(s, now) }
    }
  } catch (e) {
    if (e.status === 404 && !coming.size) silent = true
  } finally { following = false }
  if (who === user) refresh()
}
const refOf = i => i.tmdb ? `${i.kind}-t${i.tmdb}` : i.local ? `${i.kind}-j${i.local}` : `${i.kind}-s${i.id}`
/** How far a title is, by Slayarr's word and by what stands in the library here. */
function standing(i, here) {
  const own = here || i.here
  if (own && (i.kind === 'movie' ? i.state !== 'downloading' : !i.state)) return 'library'
  const r = mine.find(r => r.action === 'add' && r.kind === i.kind && r.tmdb === i.tmdb)
  // A request for a show is about some of its seasons only, so it does not outdo what is known about the whole.
  if (r && (!i.state || !i.fresh && (i.kind === 'movie' || i.state === 'requested'))) {
    if (r.state === 'pending') return i.state || 'requested'
    if (['approved', 'downloading', 'partial', 'available'].includes(r.state)) return r.state
  }
  return i.state || ''
}
/** How far a request is. A film that has arrived here is here, whatever became of the request. */
const reached = (r, own) => own && r.action === 'add' && r.kind === 'movie' && r.state !== 'downloading' ? 'library' : r.state
const place = own => `#/details?id=${own.local}&serverId=${window.ApiClient.serverId()}`

// ── Pictures ──
const pictures = new Map(), queue = []
let loading = false, resume = 0
const eye = new IntersectionObserver(seen => {
  for (const {isIntersecting, target} of seen) if (isIntersecting) { eye.unobserve(target); queue.push(target) }
  load()
}, {rootMargin: '200px'})
/** One picture at a time, because the server takes a plugin's calls one after another. */
async function load() {
  if (loading) return
  loading = true
  while (queue.length && !waiting) {
    if (Date.now() < resume) { setTimeout(load, resume - Date.now()); break }
    const frame = queue.shift(), leaf = frame.dataset.poster
    if (!frame.isConnected) continue
    try {
      if (!pictures.has(leaf)) pictures.set(leaf, URL.createObjectURL(await (await request('poster/' + leaf)).blob()))
      paint(frame, pictures.get(leaf))
    } catch (e) {
      if (e.status === 503 || e.status === 429) { resume = Date.now() + 1000 * (e.wait || 60); queue.unshift(frame) }
    }
  }
  loading = false
}
function paint(frame, url) {
  frame.style.backgroundImage = `url("${url}")`
  frame.classList.add('slayarr-painted')
}
function poster(frame, i, here) {
  if (here?.tag) paint(frame, window.ApiClient.getUrl(`Items/${here.local}/Images/Primary`, {fillHeight: 480, fillWidth: 320, quality: 90, tag: here.tag}))
  else if (pictures.has(i.poster)) paint(frame, pictures.get(i.poster))
  else if (i.poster) { frame.dataset.poster = i.poster; eye.observe(frame) }
  return frame
}

// ── Cards ──
function card(i, here, shape = 'portrait') {
  const ref = refOf(i), href = address({title: ref})
  if (!i.ask) cards.set(ref, {...i, here})
  const asked = () => mine.find(r => r.id === i.request) || i, stands = () => i.ask ? reached(asked(), here).replace('pending', 'requested') : standing(cards.get(ref) || i, here), state = stands()
  const coming = () => i.ask ? asked().download : way(i), mark = () => { const now = stands(), download = coming(); return (now || download) && pill(now, '', download) }
  // What is in this library is out, whatever is known about it.
  // The request for a film knows more of its days than a list does. That for a show is about some seasons only.
  const wished = () => mine.find(r => r.action === 'add' && r.release && r.kind === i.kind && r.tmdb === i.tmdb)?.release
  const release = () => here ? {phase: 'released'} : i.ask ? asked().release : i.kind === 'movie' && wished() || (cards.get(ref) || i).release
  const note = () => { const x = release(); return x && phase(x) && h('span', {className: 'slayarr-phase' + (x.phase === 'released' ? '' : ' slayarr-ahead')}, phase(x)) }
  const wait = () => {
    const now = stands(), x = !i.ask && wished() || release()
    if (here || coming() || !x || !['requested', 'approved'].includes(now)) return null
    return isOut(x) ? null : h('div', {className: 'cardText cardTextCentered cardText-secondary slayarr-when'}, x.download ? `Download from ${x.estimated ? 'about ' : ''}${new Date(x.download + 'T12:00').toLocaleDateString([], {day: 'numeric', month: 'short', year: 'numeric'})}` : 'Download date not known')
  }
  const name = shape === 'portrait' ? 'portrait' : 'overflowPortrait'
  const frame = poster(h('a', {href, className: 'cardImageContainer coveredImage cardContent slayarr-picture', ariaLabel: [i.title, i.year, release() && phase(release()), STATES[state]?.[0]].filter(Boolean).join(', ')}), i, here)
  return h('div', {className: `card ${name}Card card-hoverable`, 'data-slayarr': i.ask ? null : ref},
    h('div', {className: 'cardBox cardBox-bottompadded'},
      h('div', {className: 'cardScalable'}, h('div', {className: `cardPadder cardPadder-${name}`}, icon(i.kind === 'series' ? 'tv' : 'movie', 'cardImageIcon')), frame, live(note), live(mark), live(() => coming() && bar(coming())),
        here && h('a', {href: place(here), className: 'paper-icon-button-light emby-button slayarr-open', title: 'Open in library', ariaLabel: `Open ${i.title} in library`}, icon('play_arrow'))),
      h('div', {className: 'cardText cardTextCentered cardText-first'}, h('bdi', {}, h('a', {href, className: 'textActionButton', title: i.title, tabIndex: -1}, i.title))),
      h('div', {className: 'cardText cardTextCentered cardText-secondary'}, h('bdi', {}, [i.year, i.kind === 'series' ? 'Show' : 'Movie'].filter(Boolean).join(' · '))), live(wait)))
}
const cardsFor = async (items, shape) => { const [{find}] = await Promise.all([shelfFor(items), recent()]); return items.map(i => card(i, find(i), shape)) }
/** Shows a title's new state wherever its card is. */
function restate(i, state) {
  const known = cards.get(refOf(i))
  if (known) Object.assign(known, {state, fresh: true})
  refresh()
}

// ── The page ──
let page = null, shown = null, turn = 0, typing = 0
const here = () => { const [path, rest] = location.hash.split('?'); return path === ROUTE ? new URLSearchParams(rest) : null }
/** An address of this page. Fields that are not named keep their value. */
function address(changes) {
  const p = here() || new URLSearchParams()
  for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k)
  const text = p.toString()
  return ROUTE + (text ? '?' + text : '')
}
const go = changes => { location.hash = address(changes) }

function enter(host) {
  const field = h('input', {type: 'text', className: 'emby-input searchfields-txtSearch', placeholder: 'Find a movie or show', ariaLabel: 'Find a movie or show', autocomplete: 'off', spellcheck: false, value: here().get('q') || ''})
  field.addEventListener('input', () => {
    clearTimeout(typing)
    typing = setTimeout(() => {
      const q = field.value.trim(), now = here()
      if (!now || q === (now.get('q') || '')) return
      // The first letter opens the search, so that Back leads to the lists. Further letters stay in it.
      if (q && now.get('q')) { history.replaceState(history.state, '', address({q})); show() } else go({q, view: '', kind: ''})
    }, 250)
  })
  page = h('div', {id: 'requestsPage', className: 'page mainAnimatedPage libraryPage slayarr-page'},
    h('div', {className: 'padded-left padded-right searchFields'}, h('div', {className: 'searchFieldsInner flex align-items-center justify-content-center'},
      icon('search', 'searchfields-icon'), h('div', {className: 'inputContainer flex-grow slayarr-field'}, field))),
    h('div', {className: 'slayarr-content'}),
    h('div', {className: 'padded-left padded-right slayarr-credit'}, h('img', {src: window.ApiClient.getUrl(API + '/tmdb.svg'), alt: 'TMDB'}),
      h('span', {}, 'This product uses ', h('a', {href: 'https://www.themoviedb.org', target: '_blank', rel: 'noopener noreferrer', className: 'button-link'}, 'TMDB'), ' and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.')))
  page.field = field
  host.after(page)
  shown = null
}
function leave() {
  clearTimeout(typing)
  page?.remove()
  page = shown = null
  turn++
}
const content = () => page.querySelector('.slayarr-content')
const message = (title, text, ...more) => h('div', {className: 'padded-left padded-right slayarr-message'}, h('h2', {}, title), text && h('p', {}, text), ...more)
const failed = e => e.wait ? 'Please wait' : 'This did not work'
const spinner = () => h('div', {className: 'slayarr-spinner', role: 'progressbar', ariaLabel: 'Loading'})
/** Fills a part of the page and says there what went wrong. */
async function fill(box, act) {
  const now = turn
  box.replaceChildren(spinner())
  try {
    const nodes = [await act()].flat()
    if (now === turn) box.replaceChildren(...nodes.filter(Boolean))
  } catch (e) {
    if (now === turn) box.replaceChildren(message(failed(e), e.message, button('Try again', () => fill(box, act))))
  }
}
const heading = (text, href) => h('div', {className: 'sectionTitleContainer sectionTitleContainer-cards padded-left padded-right'},
  href ? h('a', {href, className: 'button-flat button-flat-mini sectionTitleTextButton emby-button'}, h('h2', {className: 'sectionTitle sectionTitle-cards'}, text), icon('chevron_right')) : h('h2', {className: 'sectionTitle sectionTitle-cards'}, text))
/** A row of cards that is only asked for when it comes into view. */
function row(title, href, items) {
  const strip = h('div', {className: 'itemsContainer slayarr-strip padded-left padded-right'}), move = way => strip.scrollBy({left: way * strip.clientWidth * .85, behavior: 'smooth'})
  const arrows = h('div', {className: 'slayarr-arrows'}, [['chevron_left', 'Back', -1], ['chevron_right', 'Further', 1]].map(([glyph, label, way]) => h('button', {type: 'button', className: 'paper-icon-button-light emby-button', title: label, onclick: () => move(way)}, icon(glyph))))
  const head = heading(title, href), section = h('div', {className: 'verticalSection slayarr-row'}, head, strip)
  head.append(arrows)
  const near = new IntersectionObserver(([{isIntersecting}]) => {
    if (!isIntersecting) return
    near.disconnect()
    fill(strip, async () => { const all = await items(); if (!all.length) section.remove(); return all })
  }, {rootMargin: '100px'})
  near.observe(section)
  return section
}
const grid = () => h('div', {className: 'itemsContainer vertical-wrap padded-left padded-right slayarr-grid'})
/** Cards with a button for the next page, so that nothing is asked for that nobody looks at. */
async function pages(read, none) {
  const box = grid(), more = h('div', {className: 'slayarr-more'})
  let n = 0
  const next = async () => {
    const now = turn, v = await read(++n), nodes = await cardsFor(v.items, 'portrait')
    if (now !== turn) return
    box.append(...nodes)
    const b = v.more && button('Show more', async () => { b.disabled = true; try { await next() } catch (e) { n--; b.disabled = false; toast(e.message) } })
    more.replaceChildren(...b ? [b] : [])
  }
  await next()
  return box.children.length ? [box, more] : [message(...none)]
}
const lacking = () => message('New titles cannot be looked up yet', 'An administrator still has to connect Slayarr to TMDB. Titles in the library can be found.')

const views = {
  home() {
    const nodes = [row('Your Requests', address({view: 'mine'}), async () => {
      const seen = new Set()
      return cardsFor((await requests()).filter(r => { const k = r.kind + r.tmdb; return !seen.has(k) && seen.add(k) }).slice(0, 20).map(r => ({...r, id: r.item, request: r.id, ask: true})))
    })]
    if (!me.lookup) nodes.push(lacking())
    else for (const [mode, title] of Object.entries(LISTS)) nodes.push(row(title, address({view: mode}), async () => cardsFor((await api('discover?' + query({mode, page: 1}))).items)))
    nodes.push(row('Followed by Slayarr', address({view: 'library'}), async () => cardsFor((await api('library?page=1')).items.slice(0, 30))))
    return nodes
  },
  list(mode) {
    return pages(page => api('discover?' + query({mode, page})), ['Nothing here', 'TMDB lists no titles at the moment.'])
  },
  library() {
    const kind = here().get('kind') || '', tabs = h('div', {className: 'slayarr-choice padded-left padded-right', role: 'group'}, [['', 'All'], ['movie', 'Movies'], ['series', 'Shows']].map(([value, label]) => h('a', {href: address({kind: value}), className: 'emby-button button-flat' + (value === kind ? ' slayarr-chosen' : ''), ariaCurrent: value === kind ? 'page' : null}, label)))
    return pages(page => api('library?' + query({kind, page})), ['Nothing here', 'Slayarr follows no titles of this kind.']).then(nodes => [tabs, ...nodes])
  },
  async mine() {
    const items = await requests(), {find} = await shelfFor(items)
    const used = ['movies', 'seasons'].filter(k => limits?.[k]).map(k => `${limits[k].used} of ${limits[k].limit} ${k}`)
    const spent = used.length ? h('p', {className: 'padded-left padded-right secondary'}, `Asked for in the last ${limits.days === 1 ? 'day' : limits.days + ' days'}: ${used.join(', ')}`) : null
    if (!items.length) return [spent, message('No requests yet', 'Find a movie or show above and ask for it.')]
    return [spent, h('div', {className: 'padded-left padded-right slayarr-list'}, items.map(r => entry(r, find(r))))]
  },
  /** First what is here, from this server and from Slayarr's own database. TMDB answers only when that finds nothing, or when asked to. */
  async search(q) {
    const now = turn, words = plain(q).split(/\s+/).filter(Boolean), [{items, find}] = await Promise.all([library(), recent()])
    const starts = i => i.words.startsWith(words[0]) ? 0 : 1
    const found = items.filter(i => words.every(w => i.words.includes(w))).sort((a, b) => starts(a) - starts(b)).slice(0, 60)
    const has = new Set(found.map(refOf)), at = i => refOf(find(i) || i)
    let followed = []
    try { followed = (await api('library?' + query({q, page: 1}))).items } catch { /* this server's library is still there */ }
    if (now !== turn) return
    const states = new Map(followed.map(i => [at(i), i]))
    const local = [...found.map(i => card({...i, ...states.get(refOf(i)), title: i.title}, i, 'portrait')), ...followed.filter(i => !has.has(at(i))).map(i => card(i, find(i), 'portrait'))]
    followed.forEach(i => has.add(at(i)))
    const rest = h('div', {className: 'slayarr-rest'}), further = () => fill(rest, async () => {
      const all = (await api('search?' + query({q}))).items.filter(i => !has.has(at(i)))
      if (!all.length) return message(local.length ? 'No other titles' : 'No matches', 'Check the spelling, or try the original title.')
      const box = grid()
      box.append(...await cardsFor(all, 'portrait'))
      return [heading(local.length ? 'More Movies and Shows' : 'Movies and Shows'), box]
    })
    if (!me.lookup) rest.append(local.length ? '' : lacking())
    else if (local.length) rest.append(h('div', {className: 'slayarr-more'}, h('p', {}, 'Not what you are looking for?'), button('Search all movies and shows', further, 'button-submit', 'search')))
    else { rest.append(spinner()); setTimeout(() => { if (now === turn && page) further() }, 600) }
    if (!local.length) return rest
    const box = grid()
    box.append(...local)
    return [heading('In Your Library'), box, rest]
  }
}
function wish(r) {
  const part = r.season !== null ? seasonName(r.season) + (r.episode !== null ? `, episode ${r.episode}` : '') : r.seasons.map(seasonName).join(', ')
  const what = r.action === 'add' ? (r.kind === 'series' ? 'Show' : 'Movie') : r.action === 'fix' ? PROBLEMS[r.problem] : 'Better quality'
  return [what, part, new Date(r.created * 1000).toLocaleDateString()].filter(Boolean).join(' · ')
}
function entry(r, own) {
  const href = address({title: refOf({...r, id: r.item})}), current = () => mine.find(m => m.id === r.id) || r
  const side = h('div', {className: 'slayarr-side'}, live(() => { const now = current(), state = reached(now, own); return !now.download && pill(state, state === 'approved' ? 'Approved' : '') }))
  if (own) side.append(h('a', {href: place(own), className: 'raised emby-button'}, icon('play_arrow'), h('span', {}, 'Open in library')))
  if (r.state === 'pending') side.append(button('Withdraw', () => window.Dashboard.confirm(`Withdraw the request for “${r.title}”?`, 'Withdraw Request', async yes => {
    if (!yes) return
    try {
      await api('ask/' + r.id, {method: 'DELETE'})
      if (r.action === 'add') { mine = mine.filter(m => m.id !== r.id); restate(r, '') }
      toast('Request withdrawn')
    } catch (e) { toast(e.message) }
    again()
  })))
  return h('div', {className: 'listItem listItem-border slayarr-entry-row'},
    poster(h('a', {href, className: 'slayarr-thumb', tabIndex: -1, ariaHidden: 'true'}), r, own),
    h('div', {className: 'listItemBody'}, h('a', {href, className: 'listItemBodyText textActionButton'}, r.title + (r.year ? ` (${r.year})` : '')), h('div', {className: 'secondary listItemBodyText'}, wish(r)),
      r.note && h('div', {className: 'secondary listItemBodyText'}, `“${r.note}”`), r.reply && h('div', {className: 'listItemBodyText'}, 'Reply: ' + r.reply),
      live(() => outlook(current(), reached(current(), own), current().download)), live(() => current().download && journey(current().download, r.kind))),
    side)
}
/** Draws what the address says, unless it is there already. */
function show() {
  const p = here()
  if (!page || !p) return
  const q = p.get('q') || '', view = p.get('view') || '', key = me ? [q, view, p.get('kind'), me.failed, me.setup, me.enabled].join('\n') : null
  if (document.activeElement !== page.field) page.field.value = q
  if (key !== shown) {
    shown = key
    turn++
    draw(q, view)
  }
  if (usable()) showTitle(p.get('title'))
}
const TITLES = {...LISTS, mine: 'Your Requests', library: 'Followed by Slayarr'}
function draw(q, view) {
  const box = content()
  window.scrollTo(0, 0)
  page.field.closest('.searchFields').hidden = Boolean(me && !usable())
  if (!me) return box.replaceChildren(spinner())
  if (me.setup === false) return box.replaceChildren(message('Requests are not set up yet', 'Enter Slayarr’s address and request key in the settings of the Slayarr Requests plugin. Until then, only administrators see this tab.', me.admin && button('Open settings', () => { location.hash = '#/configurationpage?name=SlayarrRequests' })))
  if (me.enabled === false) return box.replaceChildren(message('Your account for requests is closed', 'An administrator can open it again in Slayarr.'))
  if (me.failed) return box.replaceChildren(message('Requests are not available', me.failed, button('Try again', meet)))
  if (q) return fill(box, () => views.search(q))
  if (!TITLES[view]) return box.replaceChildren(...views.home())
  const inner = h('div')
  box.replaceChildren(h('div', {className: 'slayarr-title padded-left padded-right'}, h('a', {href: ROUTE, className: 'paper-icon-button-light emby-button', title: 'All requests'}, icon('arrow_back')), h('h1', {}, TITLES[view])), inner)
  return fill(inner, () => LISTS[view] ? views.list(view) : views[view]())
}
const again = () => { shown = null; if (page && here()) show() }

// ── Dialogs ──
let dialog = null, open = null, drawn = null
function popup(title, ...nodes) {
  if (!dialog) {
    dialog = h('dialog', {className: 'slayarr-dialog dialog formDialog'})
    dialog.addEventListener('cancel', e => { e.preventDefault(); closeDialog() })
    dialog.addEventListener('mousedown', e => { if (e.target === dialog) closeDialog() })
    dialog.addEventListener('keydown', e => e.stopPropagation())
    document.body.append(dialog)
  }
  dialog.setAttribute('aria-label', title)
  nodes = nodes.filter(Boolean)
  dialog.replaceChildren(h('div', {className: 'formDialogHeader'}, h('h3', {className: 'formDialogHeaderTitle'}, title), h('button', {type: 'button', className: 'paper-icon-button-light emby-button slayarr-close', title: 'Close', onclick: closeDialog}, icon('close'))),
    h('div', {className: 'slayarr-body'}, h('div', {className: 'slayarr-problem', role: 'alert'}), ...nodes))
  if (!dialog.open) dialog.showModal()
}
function shutDialog() {
  open = drawn = null
  dialog?.remove()
  dialog = null
}
/** A title has an address of its own, so closing it is going back to the list. */
function closeDialog() {
  const p = here()
  shutDialog()
  if (p?.get('title')) history.replaceState(history.state, '', address({title: ''}))
}
const problem = text => { const n = dialog?.querySelector('.slayarr-problem'); if (n) { n.textContent = text || ''; if (text) n.scrollIntoView({block: 'nearest'}) } }

const kindName = ref => ref.startsWith('series') ? 'Show' : 'Movie'
const parse = ref => { const m = /^(movie|series)-([tsj])(\w+)$/.exec(ref || ''); return m && {kind: m[1], by: m[2], id: m[3]} }
/** Everything about one title, from the nearest source that has it. */
async function look(ref) {
  const {kind, by, id} = parse(ref), {items, find} = await library()
  let known = cards.get(ref), own = by === 'j' ? items.find(i => i.local === id) : by === 't' ? find({...known, kind, tmdb: Number(id)}) : known?.here
  const tmdb = by === 't' ? Number(id) : own?.tmdb, name = known?.title || own?.title
  // Slayarr may have taken it up since the list was made. This asks its database, not TMDB.
  if (name && !known?.id) known = (await api('library?' + query({kind, q: name, page: 1}))).items.find(i => i.tmdb && i.tmdb === tmdb) || known
  const number = by === 's' ? id : known?.id
  let t
  if (number) t = await api('title?' + query({kind, id: number}))
  // A list only knows the first day of a film. When it can be downloaded is looked up once that matters.
  else if (kind === 'movie' && known?.summary) t = !own && known.release && known.release.phase !== 'released' ? await api('title?' + query({kind, tmdb})).catch(() => known) : known
  else if (kind === 'movie' && own) t = {...own, tmdb, id: null, state: ''}
  else if (by === 't' || own?.tmdb || own?.imdb || own?.tvdb) t = await api('title?' + query(own ? {kind, tmdb, imdb: own.imdb, tvdb: own.tvdb} : {kind, tmdb: id}))
  else t = {...own, seasons: []}
  // A show in Slayarr says of its seasons alone that somebody asked for them.
  if (!t.state && t.seasons?.some(s => s.state === 'requested')) t = {...t, state: 'requested'}
  if (number) t = {...t, fresh: true}
  own ||= find(t)
  if (!own) return {...t, here: null}
  const c = window.ApiClient, item = await c.getItem(user, own.local)
  const seasons = kind === 'series' ? (await c.getSeasons(own.local, {userId: user})).Items.filter(s => s.LocationType !== 'Virtual').map(s => s.IndexNumber) : []
  return {...t, title: own.title, summary: item.Overview || t.summary, genres: item.Genres?.length ? item.Genres : t.genres, runtime: item.RunTimeTicks ? Math.max(1, Math.round(item.RunTimeTicks / 6e8)) : t.runtime, here: own, held: new Set(seasons)}
}
function showTitle(ref) {
  if (!parse(ref)) { if (open) shutDialog(); return }
  if (open === ref) return
  open = ref
  openTitle(ref)
}
async function openTitle(ref) {
  const known = cards.get(ref)
  popup(known?.title || kindName(ref), spinner())
  try {
    const t = await look(ref)
    if (open !== ref) return
    drawTitle(t)
    if (t.fresh && t.state) restate(t, t.state)
  } catch (e) {
    if (open === ref) popup(known?.title || kindName(ref), message(failed(e), e.message, button('Try again', () => openTitle(ref))))
  }
}
function about(t) {
  const coming = () => way(t) || t.download, sum = key => (t.seasons || []).reduce((n, s) => n + (s.season ? s[key] || 0 : 0), 0)
  const mark = () => { const state = standing(t, t.here), download = coming(); return download ? journey(download, t.kind) : state && pill(state, ['available', 'library'].includes(state) && t.quality ? `Available in ${t.quality}` : '') }
  const ahead = () => outlook({...t, files: sum('files'), total: sum('total')}, standing(t, t.here), coming())
  const facts = [t.year, t.kind === 'series' ? 'Show' : 'Movie', t.runtime && t.runtime + ' min', (t.genres || []).join(', ')].filter(Boolean).join(' · ')
  return h('div', {className: 'slayarr-about'}, poster(h('div', {className: 'slayarr-poster'}, icon(t.kind === 'series' ? 'tv' : 'movie')), t, t.here),
    h('div', {}, h('div', {className: 'secondary'}, facts), !t.here && t.release && h('div', {className: 'secondary'}, phase(t.release) + (t.release.phase !== 'upcoming' && t.release.day ? ` since ${day(t.release.day)}` : '')), live(mark), live(ahead), h('p', {}, t.summary || 'There is no description.')))
}
/** Whether there are files of a season, by Slayarr's word, or by this library's for a show that Slayarr does not have. */
const filed = (t, s) => s.files || !t.id && t.held?.has(s.season)
function drawTitle(t) {
  const state = standing(t, t.here), films = t.kind === 'movie', files = films ? Boolean(t.id ? t.quality : t.here && (t.tmdb || t.imdb)) : (t.seasons || []).some(s => filed(t, s))
  const does = h('div', {className: 'slayarr-does'})
  if (t.here && open !== 'detail') does.append(h('a', {href: place(t.here), className: 'raised button-submit emby-button', onclick: shutDialog}, icon('play_arrow'), h('span', {}, 'Open in library')))
  if (files) does.append(button('Report a problem', () => report(t, 'video'), '', 'flag'), button('Ask for better quality', () => report(t, 'quality'), '', 'high_quality'))
  drawn = t
  const nodes = [about(t), does.children.length ? does : null]
  if (films) { if (!state && t.tmdb) nodes.push(askForm(t, () => ({action: 'add', kind: 'movie', tmdb: t.tmdb}))) } else nodes.push(seasonsForm(t))
  popup(t.title, ...nodes)
}
const note = () => h('textarea', {className: 'emby-textarea', rows: 2, maxLength: 500, name: 'note'})
const field = (label, input) => h('label', {className: 'slayarr-label'}, h('span', {className: 'inputLabel'}, label), input)
const select = (choices, chosen) => h('select', {className: 'emby-select emby-select-withcolor'}, choices.map(([value, text]) => h('option', {value, selected: String(value) === String(chosen)}, text)))
/** A form with a note and one button. `wanted` gives the request, or null while something is missing. */
function askForm(t, wanted, label = 'Request', ...before) {
  const text = note(), send = h('button', {type: 'submit', className: 'raised button-submit emby-button'}, h('span', {}, label))
  const form = h('form', {onsubmit: async e => {
    e.preventDefault()
    problem()
    send.disabled = true
    try {
      const r = await api('ask', {method: 'POST', body: {...wanted(), note: text.value.trim()}})
      if (r.action === 'add') { mine.unshift(r); restate(r, r.state === 'pending' ? 'requested' : r.state) }
      closeDialog()
      toast(r.state === 'pending' ? 'Request sent. It is waiting for approval.' : r.action === 'fix' ? 'Report sent. Slayarr is looking for another file.' : r.release && !isOut(r.release) ? `Request approved. ${plan(r.release, 'approved')}.` : 'Request approved. Slayarr is looking for it.')
      if (here() && !here().get('q') && [null, 'mine'].includes(here().get('view'))) again()
    } catch (e) {
      problem(e.message)
      send.disabled = false
    }
  }}, ...before, field('Note for the administrator (optional)', text), h('div', {className: 'slayarr-send'}, send))
  form.update = () => { send.disabled = !wanted(); return form }
  form.label = words => { send.firstChild.textContent = words }
  return form
}
function seasonsForm(t) {
  const free = s => t.id ? s.open : !s.state, all = t.seasons || [], boxes = new Map()
  const rows = all.map(s => {
    const mark = () => { const state = s.state || (t.held?.has(s.season) ? 'library' : ''); return (state || s.download) && pill(state, s.files && s.files < s.total ? `${s.files} of ${s.total}` : '', s.download) }
    const facts = [h('span', {className: 'slayarr-season'}, seasonName(s.season)), h('span', {className: 'secondary'}, count(s.total, 'episode') + (s.air && s.air.slice(0, 10) > new Date().toISOString().slice(0, 10) ? ' · from ' + day(s.air.slice(0, 10)) : '')), live(mark)]
    let line
    if (free(s) && t.tmdb) {
      const box = h('input', {type: 'checkbox', onchange: () => update()})
      boxes.set(s.season, box)
      line = h('label', {}, box, facts)
    } else line = h('div', {}, h('span', {className: 'slayarr-nobox'}, icon('check')), facts)
    if (!s.episodes?.length) return h('li', {}, line)
    const list = h('ol', {hidden: true}, s.episodes.map(e => h('li', {value: e.episode}, e.title || 'Episode ' + e.episode, h('span', {className: 'secondary'}, e.quality || (e.air ? new Date(e.air + 'T12:00').toLocaleDateString() : '')))))
    const more = h('button', {type: 'button', className: 'paper-icon-button-light emby-button', title: 'Episodes', ariaExpanded: 'false', onclick: () => { list.hidden = !list.hidden; more.ariaExpanded = String(!list.hidden) }}, icon('expand_more'))
    return h('li', {}, h('div', {className: 'slayarr-line'}, line, more), list)
  })
  const list = h('ul', {className: 'slayarr-seasons'}, rows)
  if (!boxes.size) return all.length ? list : null
  const chosen = () => [...boxes].filter(([, b]) => b.checked).map(([n]) => n)
  const every = h('button', {type: 'button', className: 'button-flat emby-button slayarr-every', onclick: () => { const on = chosen().length < boxes.size; boxes.forEach(b => { b.checked = on }); update() }}, 'Select all')
  const form = askForm(t, () => chosen().length ? {action: 'add', kind: 'series', tmdb: t.tmdb, seasons: chosen()} : null, 'Request', h('div', {className: 'slayarr-head'}, h('h3', {}, 'Seasons'), boxes.size > 1 && every), list)
  const update = () => { const n = chosen().length; form.update().label(n ? 'Request ' + count(n, 'season') : 'Request'); every.textContent = n === boxes.size ? 'Select none' : 'Select all' }
  if (boxes.size === 1) boxes.values().next().value.checked = true
  update()
  return form
}
/** Something is wrong with a file, or it could be better. `at` names the season and episode when they are known. */
function report(t, chosen, at) {
  const what = select(WISHES, chosen), quality = select([['', 'Let the administrator choose'], ...me.profiles.map(p => [p.id, p.name])])
  const places = (t.seasons || []).flatMap(s => {
    const has = s.episodes.filter(e => e.quality)
    return has.length || filed(t, s) ? [[`${s.season}/`, `${seasonName(s.season)}, all episodes`], ...has.map(e => [`${s.season}/${e.episode}`, `${seasonName(s.season)}, episode ${e.episode}${e.title ? ' – ' + e.title : ''}`])] : []
  })
  const where = !at && t.kind === 'series' && select(places), whole = h('option', {value: ''}, 'The whole show'), wanted = field('Quality', quality)
  const form = askForm(t, () => {
    const [season, episode] = at ? [at.season, at.episode] : where ? where.value.split('/').map(n => n === '' || n === undefined ? null : Number(n)) : []
    const ids = t.id ? {id: t.id} : {tmdb: t.tmdb, imdb: t.imdb, tvdb: t.tvdb}, part = {season: season ?? null, episode: episode ?? null}
    return what.value === 'quality' ? {action: 'upgrade', kind: t.kind, ...ids, ...part, profile: quality.value || null} : {action: 'fix', kind: t.kind, ...ids, ...part, problem: what.value}
  }, 'Send', field('What is it about?', what), where && field('Where?', where), wanted)
  const update = () => {
    const better = what.value === 'quality'
    wanted.hidden = !better
    if (where) { if (better) where.prepend(whole); else whole.remove() }
  }
  what.onchange = update
  if (where && chosen === 'quality') { where.prepend(whole); where.value = '' }
  update()
  popup(t.title, at?.name ? h('p', {className: 'secondary'}, at.name) : null, form)
}

// ── A button on the pages of titles ──
let visited = ''
async function detail() {
  const bar = document.querySelector('#itemDetailPage:not(.hide) .mainDetailButtons'), id = new URLSearchParams(location.hash.split('?')[1]).get('id')
  if (!bar || !id || !location.hash.startsWith('#/details')) { visited = ''; return }
  const old = bar.querySelector('.btnSlayarr')
  if (visited === id && (!old || old.dataset.item === id)) return
  visited = id
  old?.remove()
  let item
  try { item = await window.ApiClient.getItem(user, id) } catch { return }
  if (visited !== id || !bar.isConnected || !['Movie', 'Series', 'Season', 'Episode'].includes(item.Type) || item.LocationType === 'Virtual') return
  bar.querySelector('.btnSlayarr')?.remove()
  const b = h('button', {type: 'button', className: 'button-flat btnSlayarr detailButton emby-button slayarr-entry', title: item.Type === 'Series' ? 'Requests' : 'Report a problem', 'data-item': id, onclick: () => fromDetail(item)}, h('div', {className: 'detailButton-content'}, icon(item.Type === 'Series' ? 'playlist_add' : 'flag', 'detailButton-icon')))
  bar.insertBefore(b, bar.querySelector('.btnMoreCommands'))
}
async function fromDetail(item) {
  const tv = item.Type !== 'Movie', id = item.Type === 'Series' || !tv ? item.Id : item.SeriesId
  popup(item.SeriesName || item.Name, spinner())
  open = 'detail'
  try {
    const {items} = await library(), own = items.find(i => i.local === id)
    if (open !== 'detail') return
    if (!own) throw Error('This title was not found in your library.')
    if (item.Type === 'Series') return drawTitle(await look(refOf(own)))
    const season = item.Type === 'Season' ? item.IndexNumber : item.ParentIndexNumber, episode = item.Type === 'Episode' ? item.IndexNumber : null
    if (tv && season === undefined) throw Error('The season of this episode is not known.')
    // Without any number, the title is looked up by its name and year.
    if (!own.tmdb && !own.imdb && !(tv && own.tvdb)) {
      const [, name, named] = /^(.*?)(?:\s*\((\d{4})\))?$/.exec(own.title.trim()), year = own.year || named
      own.tmdb = (await api('search?' + query({q: name}))).items.find(i => i.kind === own.kind && plain(i.title) === plain(name) && (!year || i.year === year))?.tmdb
    }
    if (open !== 'detail') return
    if (!own.tmdb && !own.imdb && !own.tvdb) throw Error('TMDB has no title with this name and year. An administrator can identify it in the library.')
    report({...own, id: null, here: own}, 'video', tv ? {season, episode, name: seasonName(season) + (episode ? `, episode ${episode} – ${item.Name}` : '')} : {})
  } catch (e) {
    if (open === 'detail') popup(item.SeriesName || item.Name, message('This did not work', e.message))
  }
}

// ── The way in ──
function links() {
  const active = Boolean(here()), glyph = n => { const svg = n.querySelector('svg'); if (svg) { svg.setAttribute('data-testid', 'SlayarrIcon'); svg.innerHTML = `<path d="${ICON}"></path>` } }
  // The bar on top, and the menu of small screens.
  for (const like of document.querySelectorAll(`header ${FAVORITES}, .MuiDrawer-root ${FAVORITES}`)) {
    const drawer = like.closest('li'), spot = drawer || like
    let mark = spot.nextElementSibling
    if (!mark?.classList.contains('slayarr-entry')) {
      mark = spot.cloneNode(true)
      mark.classList.add('slayarr-entry')
      const a = drawer ? mark.querySelector('a') : mark
      a.href = ROUTE
      a.classList.remove('Mui-selected')
      glyph(a)
      const words = drawer ? a.querySelector('.MuiListItemText-primary') : [...a.childNodes].find(n => n.nodeType === Node.TEXT_NODE)
      if (words) words.textContent = 'Requests'
      spot.after(mark)
    }
    const a = drawer ? mark.querySelector('a') : mark
    if (drawer) a.classList.toggle('Mui-selected', active)
    else a.style.color = active ? 'var(--jf-palette-primary-main)' : 'inherit'
    if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current')
  }
  // The older layout has tabs on its home page and a menu at the side.
  const tabs = document.querySelector('.skinHeader .headerTabs .emby-tabs-slider')
  if (tabs && location.hash.startsWith('#/home') && !tabs.querySelector('.slayarr-entry')) {
    const tab = h('button', {type: 'button', className: 'emby-tab-button emby-button slayarr-entry'}, h('div', {className: 'emby-button-foreground'}, 'Requests'))
    // The client would take it for a third tab of its own.
    for (const kind of ['click', 'mousedown', 'pointerdown']) tab.addEventListener(kind, e => { e.stopPropagation(); if (kind === 'click') location.hash = ROUTE })
    tabs.append(tab)
  }
  const home = document.querySelector('.mainDrawer a.lnkMediaFolder[href="#/home"], .mainDrawer a.navMenuOption[href="#/home"]')
  if (home && !home.parentElement.querySelector('.slayarr-entry')) {
    const link = home.cloneNode(true)
    link.classList.add('slayarr-entry')
    link.classList.remove('navMenuOption-selected')
    link.href = ROUTE
    link.querySelector('.material-icons').className = 'material-icons navMenuOptionIcon playlist_add'
    link.querySelector('.navMenuOptionText').textContent = 'Requests'
    home.after(link)
  }
}

let due = 0, outside = 0
function tick() {
  due = 0
  const c = window.ApiClient, now = c?.isLoggedIn?.() ? c.getCurrentUserId() : ''
  if (now !== user) reset(now)
  if (!user) {
    // Right after loading, the client is still signing in. Somebody who stays signed out is sent to where that is asked.
    outside ||= Date.now()
    if (here() && !due) due = Date.now() - outside > 5000 ? (location.hash = '#/home', 0) : setTimeout(tick, 250)
    return
  }
  outside = 0
  if (!me ? !asked : (me.failed || me.setup === false) && Date.now() - asked > 60000) return void meet()
  // Somebody who cannot ask for anything gets no tab. An administrator sees what is missing.
  if (usable() || me?.failed || me?.setup === false && me.admin) { links(); if (usable()) detail() }
  if (here()) {
    const host = document.getElementById('fallbackPage')
    if (host && page?.isConnected !== true) enter(host)
    if (document.title !== 'Requests') document.title = 'Requests'
    // The older layout names the page in its bar.
    const name = document.querySelector('.skinHeader .pageTitle')
    if (name && name.textContent !== 'Requests') name.textContent = 'Requests'
    show()
  } else {
    if (page) leave()
    if (dialog && open !== 'detail') shutDialog()
    if (dialog && !location.hash.startsWith('#/details')) shutDialog()
  }
}
/** The client's own page for unknown addresses stays hidden behind this one. */
const veil = () => { document.documentElement.classList.toggle('slayarr-on', Boolean(here())); if (!due) due = setTimeout(tick, 30) }
document.head.append(h('link', {rel: 'stylesheet', href: new URL('requests.css' + new URL(document.currentScript.src).search, document.currentScript.src).href}))
new MutationObserver(veil).observe(document.documentElement, {childList: true, subtree: true})
for (const kind of ['hashchange', 'popstate']) window.addEventListener(kind, veil)
// Requests move on without this page. It looks now and then while somebody has their list open.
setInterval(() => { if (page && usable() && !document.hidden && !dialog && here()?.get('view') === 'mine') views.mine().then(v => content().lastChild?.replaceChildren(...v.filter(Boolean))).catch(() => {}) }, 60000)
// Progress is asked for more often while there is some, and not at all while nobody looks.
setInterval(() => { if ((page || drawn) && usable() && !silent && !following && !document.hidden && Date.now() - followed > (coming.size ? 5000 : 20000)) follow() }, 1000)
veil()
})()
