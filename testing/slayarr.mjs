// Fills a fresh Slayarr: Sintel and a season of Caminandes with files, Spring wanted, and a new request key.
import fs from 'node:fs'
const base = 'http://slayarr:7879', key = 'fixture-key-000001'
// The first call creates the administrator with the access token as its code. A Slayarr from before there were accounts takes the token itself.
const admin = {username: 'keeper', password: 'open film fixture'}, token = 'fixture-token-0001'
let identity
const post = (route, data, headers = {}) => fetch(base + '/' + route, {method: 'POST', headers: {'X-Slayarr': '1', ...headers}, body: new URLSearchParams(data)})
async function enter() {
  for (const [route, data] of [['login', admin], ['setup', {...admin, again: admin.password, code: token}]]) {
    const res = await post(route, data), cookie = res.headers.getSetCookie().find(c => c.startsWith('SlayarrAuth='))
    if (res.ok && cookie) return {Cookie: cookie.split(';')[0]}
  }
  return {'X-Slayarr-Token': token}
}
export async function slayarr(route, data = {}) {
  const res = await post(route, data, identity ??= await enter()), v = await res.json()
  if (!res.ok) throw Error(route + ': ' + v.error)
  return v
}
async function add(route, body) {
  const res = await fetch(base + route, {method: 'POST', headers: {'X-Api-Key': key, 'Content-Type': 'application/json'}, body: JSON.stringify(body)})
  if (res.status !== 201 && !/exist|already/i.test(await res.clone().text())) throw Error(route + ' ' + res.status + ' ' + await res.text())
}
/** Lets Slayarr fetch what the made-up indexer offers, and learn how far that is. */
export async function fetching(part) {
  await fetch('http://tmdb/part/' + part, {method: 'POST'})
  if (!(await slayarr('jobs')).length) {
    await slayarr('configure', {aria: 'http://tmdb:81/jsonrpc', dispatch: 1, auto: 1, send_limit: 20})
    await slayarr('provider', {title: 'fixture', url: 'http://tmdb:81/feed'})
    await slayarr('route', {title: 'fixture', client: 'aria'})
    await slayarr('save-preferences', {section: 'mediamanagement', body: JSON.stringify({skipFreeSpaceCheckWhenGrabbing: true})})
    const at = base + '/radarr/api/v3/qualityprofile/2160', headers = {'X-Api-Key': key, 'Content-Type': 'application/json'}, profile = await (await fetch(at, {headers})).json()
    await fetch(at, {method: 'PUT', headers, body: JSON.stringify({...profile, upgradeAllowed: true})})
    await slayarr('run')
  }
  for (const {id} of await slayarr('jobs')) await slayarr('progress', {id})
}
export async function fill() {
  for (let i = 0; ; i++) try { await slayarr('people'); break } catch (e) { if (i > 40) throw e; await new Promise(r => setTimeout(r, 500)) }
  for (const v of [{tmdb: 'fixture'}, {api_key: key}, {api_write: 1}]) await slayarr('configure', v)
  await add('/radarr/api/v3/movie', {tmdbId: 101, qualityProfileId: 1080, monitored: true})
  await add('/radarr/api/v3/movie', {tmdbId: 102, qualityProfileId: 1080, monitored: true})
  await add('/sonarr/api/v3/series', {tmdbId: 201, qualityProfileId: 1080, monitored: false})
  const drop = (folder, name) => { fs.mkdirSync('/library/' + folder, {recursive: true}); fs.writeFileSync(`/library/${folder}/${name}`, 'synthetic fixture') }
  drop('Movies/Sintel (2010)', 'Sintel.2010.1080p.WEB-DL-GRP.mkv')
  for (const n of [1, 2]) drop('Series/Caminandes/Season 1', `Caminandes.S01E0${n}.720p.WEB-DL-GRP.mkv`)
  await slayarr('scan')
  return (await slayarr('request-key', {action: 'new'})).key
}
if (import.meta.main && process.argv[2] === 'fill') console.log(await fill())
if (import.meta.main && process.argv[2] === 'part') await fetching(process.argv[3])
