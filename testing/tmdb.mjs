// Answers for TMDB inside the closed test network, with open films and plain made-up ones. Port 80 tells the tests what was asked.
// Port 81 is an indexer that offers two releases, and an aria2 whose downloads are as far as POST /part/42 on port 80 says.
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import zlib from 'node:zlib'

const names = ['Sintel', 'Spring', 'Charge', 'Big Buck Bunny', 'Elephants Dream', 'Tears of Steel', 'Cosmos Laundromat', 'Agent 327', 'Coffee Run', 'Sprite Fright', 'Hero', 'Glass Half', 'The Daily Dweebs', 'Wing It!']
const years = [2010, 2019, 2022, 2008, 2006, 2012, 2015, 2017, 2020, 2021, 2018, 2015, 2017, 2023]
const films = names.map((title, i) => ({id: 101 + i, title, release_date: `${years[i]}-05-04`}))
for (let i = 1; i <= 26; i++) films.push({id: 300 + i, title: `Synthetic Film ${i}`, release_date: `${1990 + i}-02-03`})
// Two that are not to be had yet: one in cinemas without another date, and one with all its dates to come.
const on = days => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10), dates = {401: [[3, on(-10)]], 402: [[3, on(200)], [4, on(240)]]}
films.push({id: 401, title: 'Synthetic Premiere', release_date: on(-10)}, {id: 402, title: 'Synthetic Sequel', release_date: on(200)})
const series = [['Caminandes', 2013, 3], ['Synthetic Lake', 2019, 4], ['A Series With a Name Too Long for One Line', 2021, 9]].map(([name, year, seasons], i) => ({id: 201 + i, name, first_air_date: year + '-01-01', seasons: Array.from({length: seasons}, (_, n) => ({season_number: n, episode_count: 2, name: n ? 'Season ' + n : 'Specials'}))}))
const plot = 'This made-up description is as long as those of real titles usually are, so that the page can be judged with it. Somebody sets out, meets someone, and comes back changed.'
const film = f => ({...f, overview: `${f.title}. ${plot}`, poster_path: `/p${f.id}.png`, media_type: 'movie'})
const show = ({seasons, ...s}) => ({...s, overview: `${s.name}. ${plot}`, poster_path: `/s${s.id}.png`, media_type: 'tv'})

const crc = b => { const n = Buffer.alloc(4); n.writeUInt32BE(zlib.crc32(b)); return n }
const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), n = Buffer.alloc(4); n.writeUInt32BE(data.length); return Buffer.concat([n, body, crc(body)]) }
function picture(id) {
  const [w, h] = [240, 360], raw = Buffer.alloc((w * 3 + 1) * h), hue = id * 47 % 360
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) raw[y * (w * 3 + 1) + 1 + x * 3 + c] = 90 + 70 * Math.sin((hue + c * 120 + x / 4 + y / 3) * Math.PI / 180)
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2], 8)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const paged = (rows, page) => ({page, total_pages: Math.ceil(rows.length / 20) || 1, total_results: rows.length, results: rows.slice(page * 20 - 20, page * 20)})
function answer(url) {
  const q = (url.searchParams.get('query') || '').toLowerCase(), page = Number(url.searchParams.get('page')) || 1
  const [, , kind, id, part, number] = url.pathname.split('/')
  if (url.pathname === '/3/search/movie') return paged(films.filter(f => f.title.toLowerCase().includes(q)).map(film), page)
  if (url.pathname === '/3/search/tv') return paged(series.filter(s => s.name.toLowerCase().includes(q)).map(show), page)
  if (kind === 'trending' && id === 'movie') return paged(films.map(film), page)
  if (kind === 'trending') return paged([...films.slice(4, 9).map(film), ...series.map(show), ...films.slice(9).map(film)], page)
  if (kind === 'movie' && id === 'popular') return paged([...films].reverse().map(film), page)
  if (kind === 'tv' && id === 'popular') return paged(series.map(show), page)
  const f = kind === 'movie' && films.find(f => f.id === +id), s = kind === 'tv' && series.find(s => s.id === +id)
  if (f && !part) return {...film(f), original_language: 'en', genres: [{id: 1, name: 'Fantasy'}], runtime: 15, status: 'Released', release_dates: {results: dates[f.id] ? [{iso_3166_1: 'US', release_dates: dates[f.id].map(([type, day]) => ({type, release_date: day + 'T00:00:00.000Z'}))}] : []}, credits: {cast: []}, alternative_titles: {titles: []}, external_ids: {}}
  if (s && !part) return {...show(s), seasons: s.seasons, original_language: 'en', genres: [{id: 2, name: 'Comedy'}], status: 'Ended', credits: {cast: []}, content_ratings: {results: []}, external_ids: {tvdb_id: 90000 + s.id}}
  if (s && part === 'season') return {id: s.id * 10 + +number, season_number: +number, episodes: [1, 2].map(n => ({id: s.id * 1000 + number * 10 + n, season_number: +number, episode_number: n, name: 'Part ' + n, overview: '', air_date: '2020-01-0' + n}))}
}
let calls = [], down = false, full = false, part = 0, added = 0
const SIZE = 4e8
const offers = ['Spring.2019.1080p.WEB-DL-GRP', 'Sintel.2010.2160p.WEB-DL-GRP'].map((name, i) => `<item><title>${name}</title><enclosure length="${SIZE}" type="application/x-bittorrent" url="magnet:?xt=urn:btih:${String(i + 1).repeat(40)}&amp;dn=${name}"/></item>`)
http.createServer(async (req, res) => {
  if (req.method === 'GET') return res.end(`<rss><channel>${offers.join('')}</channel></rss>`)
  let body = ''
  for await (const c of req) body += c
  const {method} = JSON.parse(body)
  res.end(JSON.stringify({result: /^aria2\.add/.test(method) ? 'gid' + ++added : {version: '1', status: 'active', totalLength: String(SIZE), completedLength: String(SIZE * part / 100), downloadSpeed: String(SIZE / 1000), files: []}}))
}).listen(81)
https.createServer({key: fs.readFileSync('/tls/key.pem'), cert: fs.readFileSync('/tls/cert.pem')}, (req, res) => {
  const url = new URL(req.url, 'https://' + req.headers.host)
  calls.push(url.host + url.pathname + (url.searchParams.get('query') ? '?' + url.searchParams.get('query') : ''))
  if (down) return res.writeHead(500).end('{}')
  if (full) return res.writeHead(429, {'Retry-After': '1200'}).end('{}')
  const image = url.pathname.match(/\/[ps](\d+)\.png$/)
  if (image) return res.writeHead(200, {'Content-Type': 'image/png'}).end(picture(Number(image[1])))
  const v = answer(url)
  res.writeHead(v ? 200 : 404, {'Content-Type': 'application/json'}).end(JSON.stringify(v ?? {status_message: 'not found'}))
}).listen(443)
http.createServer((req, res) => {
  if (req.method === 'DELETE') calls = []
  if (req.url.startsWith('/part/')) part = Number(req.url.slice(6))
  else if (req.method === 'POST') { down = req.url === '/down'; full = req.url === '/full' }
  res.end(JSON.stringify(calls))
}).listen(80)
