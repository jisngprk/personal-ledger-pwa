import { aliasError, cardError, emptyLedger, entryFrom, entryKey, MAX_ENTRIES, uid } from './model.js'

const KEY = 'park-ledger-v1'
const STORE = 'ledger'
const FORMAT_ERROR = 'Park 가계부의 JSON 백업 형식을 확인해 주세요.'
const OUTDATED = '다른 창에서 내역이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요.'

export function validateLedger(input) {
  if (input?.version !== 1 || !Array.isArray(input.entries) || !Array.isArray(input.cards) ||
      input.entries.length > MAX_ENTRIES || input.cards.length > 200) throw new Error(FORMAT_ERROR)
  const ledger = emptyLedger()
  const ids = new Set()
  const keys = new Set()
  function checkId(row) {
    if (!row || typeof row.id !== 'string' || !/^[\w-]{1,100}$/.test(row.id) || ids.has(row.id) ||
        typeof row.sample !== 'boolean') throw new Error(FORMAT_ERROR)
    ids.add(row.id)
  }
  for (const row of input.cards) {
    checkId(row)
    if (typeof row.name !== 'string' || aliasError(row.name) || cardError(row, ledger.cards)) throw new Error(FORMAT_ERROR)
    const { id, name, target, rate, cap, rule, sample } = row
    ledger.cards.push({ id, name, target, rate, cap, rule, sample })
  }
  for (const row of input.entries) {
    checkId(row)
    if (!['date', 'time', 'type', 'merchant', 'category', 'card', 'memo', 'currency']
      .every(key => typeof row[key] === 'string')) throw new Error(FORMAT_ERROR)
    const entry = entryFrom(row)
    const key = entryKey(entry)
    if (keys.has(key)) throw new Error('중복 거래가 있는 백업이에요. 파일을 확인해 주세요.')
    keys.add(key)
    ledger.entries.push(entry)
  }
  return ledger
}

export function readBackup(text) {
  let input
  try { input = JSON.parse(text.replace(/^\ufeff/, '')) }
  catch { throw new Error(FORMAT_ERROR) }
  return validateLedger(input)
}

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEY, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('다른 가계부 창을 닫고 다시 열어 주세요.'))
  })
}

function idbOperation(db, write, change) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, write ? 'readwrite' : 'readonly')
    const table = tx.objectStore(STORE)
    const get = table.get('data')
    let value, error
    get.onsuccess = () => {
      try {
        value = write ? change(get.result) : get.result
        if (write) {
          if (value) table.put(value, 'data')
          else table.clear()
        }
      } catch (e) { error = e; tx.abort() }
    }
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(error || tx.error)
  })
}

function localRead() {
  const raw = localStorage.getItem(KEY)
  return raw ? JSON.parse(raw) : undefined
}

export async function openLedger() {
  let db, record
  try {
    db = await openDB()
    db.onversionchange = () => db.close()
    record = await idbOperation(db, false)
  } catch {
    db?.close()
    db = null
  }
  // Stay on a previously used fallback so recovered IndexedDB access cannot
  // mask those entries or split new edits between the two stores.
  if (!record) {
    let local
    try { local = localRead() } catch (error) { if (!db || error instanceof SyntaxError) throw error }
    if (local) {
      db?.close()
      db = null
      record = local
    }
  }
  const initial = record ? validateLedger(record.ledger) : emptyLedger()
  let revision = record?.revision
  async function save(ledger, erase = false) {
    const change = stored => {
      if (stored?.revision !== revision) throw new Error(OUTDATED)
      return erase ? undefined : { revision: uid(), ledger }
    }
    let saved
    if (db) saved = await idbOperation(db, true, change)
    else {
      saved = change(localRead())
      if (erase) localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, JSON.stringify(saved))
    }
    revision = saved?.revision
  }
  return { initial, save, engine: db ? 'IndexedDB' : 'localStorage' }
}
