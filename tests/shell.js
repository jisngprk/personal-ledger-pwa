// A loopback HTTP server. --memory drives the same Node HTTP parser over a
// Duplex stream when the host disallows listen(2). No outside URLs are used.
import assert from 'node:assert/strict'
import http from 'node:http'
import { Duplex } from 'node:stream'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { runInNewContext } from 'node:vm'

const prefix = '/personal-ledger-pwa/'
const mime = { js: 'text/javascript', html: 'text/html', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' }
const memory = process.argv.includes('--memory')
const server = http.createServer((req, res) => {
  const path = req.url.slice(prefix.length) || 'index.html'
  if (!req.url.startsWith(prefix) || !/^(?:index\.html|styles\.css|manifest\.webmanifest|sw\.js|js\/[a-z]+\.js|icons\/[\w-]+\.png)$/.test(path)) {
    res.writeHead(404).end()
    return
  }
  try {
    const body = readFileSync(new URL('../' + path, import.meta.url))
    res.writeHead(200, { 'Content-Type': mime[path.split('.').pop()], 'Content-Length': body.length })
    res.end(body)
  } catch { res.writeHead(404).end() }
})

async function request(path) {
  if (!memory) {
    return new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port: server.address().port, path, agent: false }, res => {
        const chunks = []
        res.on('data', chunk => chunks.push(chunk))
        res.on('end', () => resolve({ code: res.statusCode, body: Buffer.concat(chunks), type: res.headers['content-type'] }))
      })
      req.on('error', reject)
    })
  }
  const chunks = []
  const socket = new Duplex({
    read() {},
    write(data, _, done) { chunks.push(data); done() }
  })
  server.emit('connection', socket)
  const done = once(socket, 'finish')
  socket.push('GET ' + path + ' HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n')
  await done
  socket.destroy()
  const data = Buffer.concat(chunks)
  const split = data.indexOf('\r\n\r\n')
  const head = data.subarray(0, split).toString()
  return { code: +head.split(' ')[1], body: data.subarray(split + 4), type: head.match(/Content-Type: ([^\r]+)/i)?.[1] }
}

if (!memory) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
}
try {
  const scope = 'http://127.0.0.1' + (memory ? '' : ':' + server.address().port) + prefix
  const handlers = {}
  const cached = new Map()
  let skipped = false, claimed = false
  const self = {
    registration: { scope },
    addEventListener: (name, fn) => { handlers[name] = fn },
    skipWaiting: () => { skipped = true },
    clients: { claim: () => { claimed = true } }
  }
  const cache = {
    async addAll(requests) {
      for (const req of requests) {
        assert.ok(req.url.startsWith(scope))
        const response = await request(new URL(req.url).pathname)
        assert.equal(response.code, 200, req.url)
        assert.ok(response.body.length > 0)
        if (req.url.endsWith('.js')) assert.equal(response.type, 'text/javascript')
        cached.set(req.url, response)
      }
    },
    match: key => cached.get(key)
  }
  const oldKey = 'park-ledger:' + scope + ':old'
  const deleted = []
  const caches = {
    open: () => cache,
    keys: () => ['other-cache', oldKey],
    delete: key => { deleted.push(key) }
  }
  const sw = await request(prefix + 'sw.js')
  assert.equal(sw.code, 200)
  runInNewContext(sw.body.toString(), {
    self, caches, URL, Request: class { constructor(path) { this.url = new URL(path, scope).href } },
    fetch: () => { throw new Error('unexpected network fallback while offline') }
  })
  let task
  const lifecycle = { waitUntil: promise => { task = promise } }
  handlers.install(lifecycle)
  await task
  handlers.activate(lifecycle)
  await task
  assert.ok(skipped && claimed)
  assert.deepEqual(deleted, [oldKey])
  const absolute = file => new URL(file, scope).href
  assert.ok(cached.has(scope))
  assert.deepEqual(cached.get(scope), cached.get(absolute('index.html')))
  for (const [url, res] of cached) {
    let offline
    handlers.fetch({ request: { method: 'GET', url: url + '?offline=1' }, respondWith: promise => { offline = promise } })
    assert.deepEqual(await offline, res)
    if (res.type === 'text/javascript') {
      for (const [, file] of res.body.toString().matchAll(/from ['"]([^'"]+)['"]/g)) {
        assert.ok(cached.has(new URL(file, url).href), 'missing offline module ' + file)
      }
    }
  }
  const html = cached.get(scope).body.toString()
  for (const [, file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(cached.has(absolute(file)), file)
  const manifest = JSON.parse(cached.get(absolute('manifest.webmanifest')).body)
  assert.equal(absolute(manifest.start_url), scope)
  assert.equal(absolute(manifest.scope), scope)
  assert.equal(manifest.display, 'standalone')
  for (const { src, sizes } of manifest.icons) {
    const png = cached.get(absolute(src)).body
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes)
  }
  assert.ok(![...cached.keys()].some(key => /tests|backup|\.csv|\.xlsx/.test(key)))
  handlers.fetch({ request: { method: 'GET', url: scope + 'private.csv' }, respondWith: () => assert.fail('unlisted file cached') })
  assert.equal((await request(prefix + 'tests/fixtures/fake-general.csv')).code, 404)
  console.log(memory ? '메모리 HTTP 연결' : '로컬 HTTP 연결', '· 앱 셸', cached.size, '경로 · 서비스 워커 모의 설치/갱신/오프라인 · PNG 규격 통과')
} finally {
  if (!memory) server.close()
}
