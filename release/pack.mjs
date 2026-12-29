// Used by the release workflow.
//   node release/pack.mjs check v1.2.3                  fails unless every version in the repository is this one
//   node release/pack.mjs add v1.2.3 <files> <catalogues>   adds the packed files to ferrofin.json and jellyfin.json, and writes dist/notes.md
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
const [what, tag, files, catalogues] = process.argv.slice(2), read = f => fs.readFileSync(f, 'utf8')
const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1], meta = JSON.parse(read('jellyfin/meta.json'))
if (!version) throw Error(`${tag} is not a version like v1.2.3`)
const repo = process.env.GITHUB_REPOSITORY || 'JacobHepworth/Slayarr-Request'

if (what === 'check') {
  const found = {
    'ferrofin/Cargo.toml': /^version = "(.+)"/m.exec(read('ferrofin/Cargo.toml'))?.[1],
    'ferrofin/Cargo.lock': /name = "slayarr-requests"\nversion = "(.+)"/.exec(read('ferrofin/Cargo.lock'))?.[1],
    'jellyfin/SlayarrRequests.csproj': /<Version>(.+)\.0<\/Version>/.exec(read('jellyfin/SlayarrRequests.csproj'))?.[1],
    'jellyfin/meta.json': meta.version.replace(/\.0$/, ''),
  }
  for (const [file, v] of Object.entries(found)) if (v !== version) throw Error(`${file} says ${v}, but the tag says ${version}`)
} else if (what === 'add') {
  const add = (server, ending, version, targetAbi) => {
    const name = fs.readdirSync(files).find(f => f.endsWith(ending)), bytes = fs.readFileSync(path.join(files, name))
    const hash = kind => crypto.createHash(kind).update(bytes).digest('hex'), file = path.join(catalogues, server + '.json')
    const before = fs.existsSync(file) ? JSON.parse(read(file))[0].versions : []
    const now = {
      version, changelog: meta.changelog, targetAbi, sourceUrl: `https://github.com/${repo}/releases/download/${tag}/${name}`,
      checksum: hash('md5'), ...server === 'ferrofin' && {sha256: hash('sha256')}, timestamp: new Date().toISOString().replace(/\.\d+Z/, 'Z'),
    }
    const {guid, name: title, description, overview, owner, category} = meta
    fs.writeFileSync(file, JSON.stringify([{guid, name: title, description, overview, owner, category, versions: [now, ...before.filter(v => v.version !== version)]}], null, 2) + '\n')
  }
  add('ferrofin', '.wasm', version, /^package (ferrofin:plugin@[\d.]+);/m.exec(read('ferrofin/wit/ferrofin-plugin.wit'))[1])
  add('jellyfin', '.zip', meta.version, meta.targetAbi)
  const raw = `https://raw.githubusercontent.com/${repo}/manifests`
  fs.writeFileSync('dist/notes.md', `${meta.changelog}

## Install

In the dashboard, open **Plugins → Repositories**, add the address for your server, install **Slayarr Requests** from the catalogue and restart.

- Ferrofin 1.6.0 or 1.6.3: \`${raw}/ferrofin.json\`
- Jellyfin 12.4: \`${raw}/jellyfin.json\`

Ferrofin also needs the environment variable \`FERROFIN_WASM_PRIVATE_HTTP_ALLOW=${meta.guid}\` to let the plugin reach Slayarr. The [README](https://github.com/${repo}#install) has the settings and how to install by hand.
`)
} else throw Error('Say check or add')
