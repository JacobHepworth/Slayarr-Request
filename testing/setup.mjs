// Runs inside the test network: fills Slayarr, prepares the media server and connects the two.
import {call, prepare} from './household.mjs'
import {fill} from './slayarr.mjs'
import {PLUGIN} from './ids.mjs'
const base = process.argv[2]
// Jellyfin answers simple questions before it is ready, but not these.
for (let i = 0; i < 90; i++) { try { if ((await Promise.all(['/web/index.html', '/Branding/Configuration'].map(p => fetch(base + p)))).every(r => r.ok)) break } catch {} await new Promise(r => setTimeout(r, 500)) }
const [{admin}, key] = await Promise.all([prepare(base), fill()])
const {status} = await call(base, 'POST', `/Plugins/${PLUGIN}/Configuration`, {SlayarrUrl: 'http://slayarr:7879', RequestKey: key}, admin.token)
if (status !== 204) throw Error('The settings were not saved: ' + status)
console.log('ready')
