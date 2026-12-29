// Prepares a fresh Ferrofin or Jellyfin for the tests: an administrator, the user anna and two libraries.
export const PASSWORD = 'fixture-password'
const client = 'MediaBrowser Client="Test", Device="Test", DeviceId="test", Version="1"'
export async function call(base, method, path, body, token) {
  const res = await fetch(base + path, {method, headers: {Authorization: client + (token ? `, Token="${token}"` : ''), 'Content-Type': 'application/json'}, body: body === undefined ? undefined : JSON.stringify(body)})
  const text = await res.text()
  let v = text; try { v = JSON.parse(text) } catch {}
  return {status: res.status, body: v, headers: res.headers}
}
export async function signIn(base, name) {
  const r = await call(base, 'POST', '/Users/AuthenticateByName', {Username: name, Pw: PASSWORD})
  if (r.status !== 200) throw Error(`${name} cannot sign in: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`)
  return {token: r.body.AccessToken, id: r.body.User.Id, name}
}
export async function prepare(base) {
  const info = await call(base, 'GET', '/System/Info/Public')
  if (!info.body.StartupWizardCompleted) {
    await call(base, 'POST', '/Startup/Configuration', {UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en'})
    await call(base, 'GET', '/Startup/User')
    await call(base, 'POST', '/Startup/User', {Name: 'admin', Password: PASSWORD})
    await call(base, 'POST', '/Startup/RemoteAccess', {EnableRemoteAccess: true, EnableAutomaticPortMapping: false})
    await call(base, 'POST', '/Startup/Complete')
  }
  const admin = await signIn(base, 'admin')
  const users = (await call(base, 'GET', '/Users', undefined, admin.token)).body
  for (const name of ['anna', 'ben']) if (!users.some(u => u.Name === name)) await call(base, 'POST', '/Users/New', {Name: name, Password: PASSWORD}, admin.token)
  const folders = (await call(base, 'GET', '/Library/VirtualFolders', undefined, admin.token)).body
  for (const [name, type, path] of [['Movies', 'movies', '/media/films/movies'], ['Shows', 'tvshows', '/media/films/shows']]) {
    if (folders.some(f => f.Name === name)) continue
    const r = await call(base, 'POST', `/Library/VirtualFolders?name=${name}&collectionType=${type}&refreshLibrary=true`, {LibraryOptions: {EnableInternetProviders: false, PathInfos: [{Path: path}], TypeOptions: ['Movie', 'Series', 'Season', 'Episode'].map(Type => ({Type, MetadataFetchers: [], ImageFetchers: []}))}}, admin.token)
    if (r.status >= 300) throw Error('library: ' + r.status + JSON.stringify(r.body))
  }
  for (let i = 0; i < 40; i++) {
    // A library that was added during another scan can be passed over.
    if (i % 8 === 7) await call(base, 'POST', '/Library/Refresh', undefined, admin.token)
    const r = await call(base, 'GET', `/Items?userId=${admin.id}&recursive=true&includeItemTypes=Movie,Series,Episode&fields=ProviderIds`, undefined, admin.token)
    if (r.body.TotalRecordCount >= 5) return {admin, items: r.body.Items}
    await new Promise(r => setTimeout(r, 1000))
  }
  throw Error('the library stayed empty')
}
if (import.meta.main && process.argv[2]) console.log(JSON.stringify((await prepare(process.argv[2])).items.map(i => [i.Type, i.Name, i.ProviderIds, i.ImageTags])))
