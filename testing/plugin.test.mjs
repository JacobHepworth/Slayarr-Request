// The plugin's own addresses, with a real media server and a real Slayarr. TMDB is tmdb.mjs, which counts what it is asked.
import test from 'node:test'
import assert from 'node:assert/strict'
import {call, signIn} from './household.mjs'
import {fetching, slayarr} from './slayarr.mjs'
import {PLUGIN} from './ids.mjs'

const base = process.env.SERVER, at = `/Plugins/${PLUGIN}/web/`
const [admin, anna, ben] = await Promise.all(['admin', 'anna', 'ben'].map(name => signIn(base, name)))
await new Promise(r => setTimeout(r, 1000))
const ask = async (who, method, path, body, status = 200) => {
  const r = await call(base, method, at + path, body, who?.token)
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body)}`)
  return r.body
}
const tmdb = {calls: async () => (await fetch('http://localhost')).json(), clear: () => fetch('http://localhost', {method: 'DELETE'}), down: () => fetch('http://localhost/down', {method: 'POST'}), full: () => fetch('http://localhost/full', {method: 'POST'}), up: () => fetch('http://localhost/up', {method: 'POST'})}
/** What TMDB was asked while `act` ran. */
async function traffic(act) { await tmdb.clear(); await act(); return tmdb.calls() }

test('the page is part of the web client, and its files need no sign-in', async () => {
  const html = await (await fetch(base + '/web/index.html')).text(), [, src, api] = html.match(/<script defer src="\.\.([^"]+)" data-api="([^"]+)"><\/script>/)
  assert.equal(api, `Plugins/${PLUGIN}/web`)
  assert.equal(html.match(/requests\.js/g).length, 1)
  for (const [path, mime] of [[src, 'text/javascript'], [src.replace('.js', '.css'), 'text/css'], ['/' + api + '/tmdb.svg', 'image/svg+xml']]) {
    const res = await fetch(base + path)
    assert.deepEqual([res.status, res.headers.get('content-type').split(';')[0]], [200, mime])
  }
})

test('nobody gets further without a sign-in, and only administrators reach the settings', async () => {
  for (const path of ['me', 'mine', 'library', 'search?q=x', 'poster/p101.png']) await ask(null, 'GET', path, undefined, 401)
  await ask(null, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 105}, 401)
  await ask(anna, 'POST', 'test', {address: 'http://slayarr:7879', key: 'x'}, 403)
  await ask(anna, 'POST', 'names', {users: []}, 403)
  assert.match((await ask(admin, 'POST', 'test', {address: 'http://slayarr:7879', key: 'wrong'}, 502)).error, /request key/)
  assert.match((await ask(admin, 'POST', 'test', {address: 'http://nowhere.invalid', key: 'x'}, 502)).error, /not reached|does not answer/)
  assert.match((await ask(admin, 'POST', 'test', {address: 'slayarr', key: 'x'}, 400)).error, /http/)
  const saved = await call(base, 'GET', `/Plugins/${PLUGIN}/Configuration`, undefined, anna.token)
  assert.equal(saved.status, 403, 'the key stays with administrators')
  const page = await call(base, 'GET', '/web/ConfigurationPage?name=SlayarrRequests', undefined, admin.token)
  assert.ok(page.body.includes(PLUGIN) && !page.body.includes('{{'))
})

test('people are who the server says they are, whatever a browser claims', async () => {
  const me = await ask(anna, 'GET', 'me')
  assert.deepEqual([me.name, me.enabled, me.autoApprove, me.lookup], ['anna', true, false, true])
  assert.ok(me.profiles.some(p => p.id === 1080))
  const r = await ask(ben, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 106, user: anna.id, person: 'anna', note: 'For <b>Friday</b>'}, 201)
  assert.deepEqual([r.title, r.state, r.note], ['Tears of Steel', 'pending', 'For <b>Friday</b>'])
  assert.deepEqual((await ask(anna, 'GET', 'mine')).items, [])
  assert.deepEqual((await ask(ben, 'GET', 'mine')).items.map(i => i.title), ['Tears of Steel'])
  assert.equal((await slayarr('requests')).items[0].person, 'ben')
})

test('the library, its titles and requests are answered without TMDB, and lists only once', async () => {
  const titles = async () => {
    const all = (await ask(anna, 'GET', 'library')).items
    assert.deepEqual(all.map(i => i.title), ['Caminandes', 'Sintel', 'Spring'])
    for (const i of all) await ask(anna, 'GET', `title?kind=${i.kind}&id=${i.id}`)
    for (const [kind, id] of [['movie', 101], ['series', 201]]) assert.ok((await ask(anna, 'GET', `title?kind=${kind}&tmdb=${id}`)).id)
    await ask(anna, 'GET', 'mine')
  }
  assert.deepEqual(await traffic(titles), [])
  await ask(anna, 'GET', 'discover?mode=trending&page=1'); await ask(anna, 'GET', 'search?q=hero'); await ask(anna, 'GET', 'poster/p110.png')
  assert.deepEqual(await traffic(async () => {
    const list = await ask(ben, 'GET', 'discover?mode=trending&page=1')
    assert.ok(list.items.length >= 20 && list.more && list.items.every(i => /^[ps]\d+\.png$/.test(i.poster)))
    assert.equal((await ask(ben, 'GET', 'search?q=hero')).items[0].title, 'Hero')
    await ask(ben, 'GET', 'poster/p110.png')
  }), [])
})

test('remembered lists follow what was asked for and withdrawn', async () => {
  const state = async who => (await ask(who, 'GET', 'discover?mode=trending&page=1')).items.find(i => i.tmdb === 107).state
  assert.equal(await state(anna), '')
  const r = await ask(anna, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 107}, 201)
  assert.equal(await state(ben), 'requested')
  assert.match((await ask(ben, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 107}, 409)).error, /already/)
  await ask(ben, 'DELETE', 'ask/' + r.id, undefined, 404)
  await ask(anna, 'DELETE', 'ask/' + r.id)
  assert.equal(await state(ben), '')
})

test('seasons, repairs and better quality reach Slayarr', async () => {
  const show = await ask(anna, 'GET', 'title?kind=series&tmdb=202')
  assert.deepEqual(show.seasons.map(s => [s.season, s.state]), [[0, ''], [1, ''], [2, ''], [3, '']])
  assert.deepEqual((await ask(anna, 'POST', 'ask', {action: 'add', kind: 'series', tmdb: 202, seasons: [1, 3]}, 201)).seasons, [1, 3])
  assert.deepEqual((await ask(anna, 'GET', 'title?kind=series&tmdb=202')).seasons.map(s => s.state), ['', 'requested', '', 'requested'])
  const fix = await ask(anna, 'POST', 'ask', {action: 'fix', kind: 'series', tmdb: 201, season: 1, episode: 2, problem: 'audio', note: 'Silent'}, 201)
  assert.deepEqual([fix.season, fix.episode, fix.problem], [1, 2, 'audio'])
  const better = await ask(anna, 'POST', 'ask', {action: 'upgrade', kind: 'movie', tmdb: 101, profile: 2160}, 201)
  assert.deepEqual([better.action, better.profile], ['upgrade', 2160])
  // Slayarr does not have this one yet. The request brings it.
  const foreign = await ask(anna, 'POST', 'ask', {action: 'fix', kind: 'movie', tmdb: 104, problem: 'video'}, 201)
  assert.deepEqual([foreign.title, foreign.item, foreign.state], ['Big Buck Bunny', null, 'pending'])
  await ask(anna, 'POST', 'ask', undefined, 400)
})

test('downloads and upgrades say how far they are, at once and without TMDB', async () => {
  await ask(null, 'GET', 'downloads', undefined, 401)
  assert.deepEqual(await ask(anna, 'GET', 'downloads'), {items: []})
  const upgrade = (await ask(anna, 'GET', 'mine')).items.find(r => r.action === 'upgrade')
  assert.equal(upgrade.download, null)
  await slayarr('decide-request', {id: upgrade.id, decision: 'approve'})
  for (const part of [42, 77]) {
    await fetching(part)
    // The stand-in for aria2 needs ten seconds for each percent.
    const now = upgrade => ({progress: part, upgrade, state: 'downloading', eta: (100 - part) * 10, size: 4e8, count: 1})
    assert.deepEqual(await traffic(async () => {
      assert.deepEqual((await ask(anna, 'GET', 'downloads')).items.map(i => [i.kind, i.tmdb, i.download]).toSorted((a, b) => a[1] - b[1]),
        [['movie', 101, now(true)], ['movie', 102, now(false)]])
      assert.deepEqual((await ask(anna, 'GET', 'mine')).items.find(r => r.id === upgrade.id).download, now(true))
      assert.deepEqual((await ask(ben, 'GET', 'title?kind=movie&tmdb=102')).download, now(false))
    }), [])
  }
})

test('titles say whether they are out, and requests when they can be downloaded and who starts that', async () => {
  const on = days => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10)
  const found = {}
  for (const q of ['film 1', 'premiere', 'sequel']) for (const i of (await ask(anna, 'GET', 'search?q=synthetic%20' + encodeURIComponent(q))).items) found[i.tmdb] = i.release
  assert.deepEqual([found[301].phase, found[401].phase, found[402].phase, found[402].day], ['released', 'new', 'upcoming', on(200)])
  // TMDB gives the seasons of this show no days of their own.
  assert.equal((await ask(anna, 'GET', 'mine')).items.find(i => i.tmdb === 202).release.phase, 'released')
  const cinema = {phase: 'cinemas', day: on(-10), download: on(80), estimated: true, automatic: true}
  assert.deepEqual((await ask(anna, 'GET', 'title?kind=movie&tmdb=401')).release, cinema)
  assert.deepEqual((await ask(anna, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 401}, 201)).release, cinema)
  await slayarr('save-request-defaults', {movie_release: 0})
  try {
    const r = await ask(anna, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 402}, 201), wait = {phase: 'upcoming', day: on(200), download: on(240), estimated: false, automatic: false}
    await slayarr('decide-request', {id: r.id, decision: 'approve'})
    const now = (await ask(anna, 'GET', 'mine')).items.find(i => i.id === r.id)
    assert.deepEqual([now.state, now.release], ['approved', wait])
  } finally { await slayarr('save-request-defaults', {movie_release: 1}) }
})

test('approval, a reply and a closed account show at once', async () => {
  const r = await ask(ben, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 108}, 201)
  await slayarr('decide-request', {id: r.id, decision: 'decline', reply: 'Not this one'})
  const now = (await ask(ben, 'GET', 'mine')).items.find(i => i.id === r.id)
  assert.deepEqual([now.state, now.reply], ['declined', 'Not this one'])
  const account = (await slayarr('people')).find(p => p.name === 'ben')
  await slayarr('save-person', {id: account.id, name: 'ben', auto: 0, enabled: 0})
  await ask(ben, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 109}, 403)
  await slayarr('save-person', {id: account.id, name: 'ben', auto: 1, enabled: 1})
  assert.notEqual((await ask(ben, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 109}, 201)).state, 'pending', 'trusted people do not wait')
  await slayarr('delete-person', {id: account.id})
  await ask(ben, 'GET', 'mine')
})

test('each person has limits of their own, set in Slayarr', async () => {
  const send = (who, method, path, body) => call(base, method, at + path, body, who.token)
  await slayarr('save-request-defaults', {limit_lookups: 1})
  try {
    // One search needs two lookups.
    const refused = await send(anna, 'GET', 'search?q=coffee')
    assert.equal(refused.status, 429)
    assert.match(refused.body.error, /used all your lookups.*wait/)
    await ask(anna, 'GET', 'library')
    await slayarr('save-request-defaults', {limit_lookups: '', limit_movies: 1})
    const mine = await ask(anna, 'GET', 'mine')
    assert.deepEqual([mine.limits.days, mine.limits.movies.limit], [7, 1])
    if (!mine.limits.movies.used) await ask(anna, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 112}, 201)
    assert.match((await ask(anna, 'POST', 'ask', {action: 'add', kind: 'movie', tmdb: 113}, 429)).error, /1 movie in 7 days.*try again in 7 days/)
    assert.equal((await send(anna, 'GET', 'search?q=coffee')).status, 200)
  } finally { await slayarr('save-request-defaults', {limit_lookups: '', limit_movies: ''}) }
})

test('strange addresses lead nowhere', async () => {
  for (const path of ['poster/..%2Fmine', 'poster/x.svg', 'poster/a%2Fb.png', 'users', 'status']) await ask(anna, 'GET', path, undefined, 404)
  await ask(anna, 'DELETE', 'ask/1x', undefined, 404)
})

test('without TMDB the library still works', async () => {
  await tmdb.down()
  try {
    const failed = await call(base, 'GET', at + 'search?q=never', undefined, anna.token)
    assert.ok([502, 503].includes(failed.status), String(failed.status))
    assert.ok(failed.body.error)
    assert.equal((await ask(anna, 'GET', 'library?q=sintel')).items.length, 1)
  } finally { await tmdb.up() }
})

test('without settings, an administrator hears what is missing', async () => {
  const save = v => call(base, 'POST', `/Plugins/${PLUGIN}/Configuration`, v, admin.token), {body: kept} = await call(base, 'GET', `/Plugins/${PLUGIN}/Configuration`, undefined, admin.token)
  await save({SlayarrUrl: '', RequestKey: ''})
  try {
    assert.deepEqual([await ask(admin, 'GET', 'me'), await ask(anna, 'GET', 'me')], [{setup: false, admin: true}, {setup: false, admin: false}])
    await ask(anna, 'GET', 'mine', undefined, 503)
  } finally { await save(kept) }
  assert.equal((await ask(anna, 'GET', 'me')).enabled, true)
})

// Slayarr leaves TMDB alone for a while afterwards, so this comes last.
test('when TMDB has had enough, people hear how long to wait', async () => {
  await new Promise(r => setTimeout(r, 62000))
  await tmdb.full()
  try {
    for (const who of [anna, ben]) {
      const res = await fetch(base + at + 'search?q=enough', {headers: {Authorization: `MediaBrowser Client="Test", Device="Test", DeviceId="limits", Version="1", Token="${who.token}"`}})
      assert.equal(res.status, 503)
      assert.match((await res.json()).error, /^The limit for lookups at TMDB has been reached. Please wait and try again in (20|21) minutes.$/)
      assert.ok(Number(res.headers.get('Retry-After')) > 1100)
    }
    assert.equal((await ask(anna, 'GET', 'library?q=sintel')).items.length, 1)
  } finally { await tmdb.up() }
})
