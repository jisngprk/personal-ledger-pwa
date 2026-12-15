// An event-driven stand-in for IDB tests the transaction logic without a browser.
import { strict as assert } from 'node:assert'
import { openLedger } from '../js/store.js'
import { emptyLedger, samples, saveRows } from '../js/model.js'

const sample = samples(new Date(2026, 11, 15))
const ledger = saveRows({ ...emptyLedger(), cards: sample.cards }, sample.entries).next
const data = new Map()
const read = key => data.get(key) ?? null
globalThis.localStorage = {
  getItem: read,
  setItem: (key, value) => data.set(key, value),
  removeItem: key => data.delete(key)
}
function testDatabase() {
  let stored
  const db = {
    close() {},
    createObjectStore(name) { assert.equal(name, 'ledger') },
    transaction(name, mode) {
      assert.equal(name, 'ledger')
      const tx = {
        aborted: false,
        abort() { this.aborted = true },
        objectStore() { return table }
      }
      let pending = stored
      const table = {
        get(key) {
          assert.equal(key, 'data')
          const request = {}
          queueMicrotask(() => {
            request.result = structuredClone(stored)
            request.onsuccess()
            if (!tx.aborted && db.failWrite && mode === 'readwrite') {
              tx.error = new DOMException('test', 'QuotaExceededError')
              tx.abort()
            }
            if (tx.aborted) tx.onabort()
            else {
              stored = pending
              tx.oncomplete()
            }
          })
          return request
        },
        put(value, key) {
          assert.equal(key, 'data')
          assert.equal(mode, 'readwrite')
          pending = structuredClone(value)
        },
        clear() { pending = undefined }
      }
      return tx
    }
  }
  return {
    db,
    open(name, version) {
      assert.equal(version, 1)
      const request = {}
      queueMicrotask(() => {
        request.result = db
        if (!stored) request.onupgradeneeded()
        request.onsuccess()
      })
      return request
    }
  }
}

const fallback = await openLedger()
assert.equal(fallback.engine, 'localStorage')
assert.deepEqual(fallback.initial, emptyLedger())
await fallback.save(ledger)
assert.equal(data.size, 1)
globalThis.indexedDB = testDatabase()
const recovered = await openLedger()
assert.equal(recovered.engine, 'localStorage')
assert.deepEqual(recovered.initial, ledger)
await recovered.save(emptyLedger(), true)
assert.equal(data.size, 0)
console.log('✓ localStorage 대체 저장 · 재접속 · 삭제')

const first = await openLedger()
const second = await openLedger()
assert.equal(first.engine, 'IndexedDB')
await first.save(ledger)
assert.equal(data.size, 0)
await assert.rejects(second.save(emptyLedger(), true), /다른 창/)
const reload = await openLedger()
assert.deepEqual(reload.initial, ledger)
indexedDB.db.failWrite = true
await assert.rejects(reload.save(emptyLedger()), error => error.name === 'QuotaExceededError')
assert.deepEqual((await openLedger()).initial, ledger)
assert.equal(data.size, 0)
indexedDB.db.failWrite = false
await reload.save(emptyLedger(), true)
assert.deepEqual((await openLedger()).initial, emptyLedger())
console.log('✓ IndexedDB 모의 트랜잭션 · 재접속 · 다른 창 충돌 · 저장 실패 후 원본 보존 · 전체 삭제')
