// A local, read-only subset of ZIP/OOXML. Only the selected worksheet and
// the string table it uses are inflated. Links and formulas are never executed.
import { MAX_BYTES, MAX_ROWS, MAX_COLS } from './imports.js'

export const UNZIP_MESSAGE = '먼저 압축을 풀어 xlsx 파일을 선택하세요'
const INVALID = '올바른 XLSX 파일을 선택하거나 CSV로 저장한 뒤 다시 시도해 주세요.'
const TOO_BIG = '시트가 너무 커요. 필요한 열과 행만 CSV로 나눠 가져와 주세요.'
const MAX_XML = 24 * 1024 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i
  for (let b = 0; b < 8; b++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes) {
  let crc = 0xffffffff
  for (const n of bytes) crc = crcTable[(crc ^ n) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

async function inflateRaw(bytes, size) {
  let stream
  try { stream = new DecompressionStream('deflate-raw') }
  catch { throw new Error('이 브라우저에서는 XLSX 압축을 풀 수 없어요. CSV로 저장한 뒤 선택해 주세요.') }
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader()
  const out = new Uint8Array(size)
  let offset = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (offset + value.length > size) {
      await reader.cancel()
      throw new Error(TOO_BIG)
    }
    out.set(value, offset)
    offset += value.length
  }
  if (offset !== size) throw new Error(INVALID)
  return out
}

function zip(data, inflate) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  if (bytes.length > MAX_BYTES) throw new Error('16MB 이하의 파일을 선택해 주세요.')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = pos => view.getUint16(pos, true)
  const u32 = pos => view.getUint32(pos, true)
  if (bytes.length >= 4 && u32(0) === 0xe011cfd0) throw new Error(UNZIP_MESSAGE)
  let end = bytes.length - 22
  const limit = Math.max(end - 65535, 0)
  for (; end >= limit; end--) {
    if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break
  }
  if (end < limit || u16(end + 4) || u16(end + 6)) throw new Error(INVALID)
  const count = u16(end + 10)
  if (count > 4096) throw new Error(TOO_BIG)
  let pos = u32(end + 16)
  const files = new Map()
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) throw new Error(INVALID)
    if (u16(pos + 8) & 1) throw new Error(UNZIP_MESSAGE)
    const length = u16(pos + 28)
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + length)).replace(/^\/+/, '')
    files.set(name, { offset: u32(pos + 42), method: u16(pos + 10), crc: u32(pos + 16),
      compressed: u32(pos + 20), size: u32(pos + 24) })
    pos += 46 + length + u16(pos + 30) + u16(pos + 32)
  }
  async function xml(name) {
    const file = files.get(name)
    if (!file) throw new Error(INVALID)
    const { offset, method, crc, compressed, size } = file
    if (size > MAX_XML) throw new Error(TOO_BIG)
    if (offset + 30 > end || u32(offset) !== 0x04034b50) throw new Error(INVALID)
    if (u16(offset + 6) & 1) throw new Error(UNZIP_MESSAGE)
    const start = offset + 30 + u16(offset + 26) + u16(offset + 28)
    if (start + compressed > end) throw new Error(INVALID)
    const blob = bytes.subarray(start, start + compressed)
    if (![0, 8].includes(method)) throw new Error(INVALID)
    const raw = method === 8 ? await inflate(blob, size) : blob
    if (raw.length !== size || crc32(raw) !== crc) throw new Error(INVALID)
    const text = decoder.decode(raw).replace(/<!--[\s\S]*?-->/g, '')
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(INVALID)
    return text
  }
  return { xml, has: name => files.has(name) }
}

function unescapeXML(value) {
  const named = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' }
  return value.replace(/&(amp|lt|gt|apos|quot|#x[\da-fA-F]+|#\d+);/g, (_, entity) => {
    if (Object.hasOwn(named, entity)) return named[entity]
    const point = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
    return point <= 0x10ffff ? String.fromCodePoint(point) : ''
  }).replace(/_x([0-9a-fA-F]{4})_/g, (_, code) => String.fromCharCode(parseInt(code, 16)))
}
function attributes(raw) {
  const attrs = Object.create(null)
  for (const [, name, , value] of raw.matchAll(/([\w:.-]+)\s*=\s*(["'])(.*?)\2/gs)) {
    attrs[name] = unescapeXML(value)
  }
  return attrs
}

// The tag names are fixed by the OOXML schema, not file input. Namespace
// prefixes, empty elements and rich text runs are valid in both Excel and Numbers.
const tag = '(?:[\\w.-]+:)?'
function starts(xml, name) {
  return xml.matchAll(new RegExp('<' + tag + name + '(?=[\\s/>])([^>]*)>', 'g'))
}
function elements(xml, name) {
  const token = tag + name
  return xml.matchAll(new RegExp('<' + token + '(?=[\\s/>])([^>]*?)(?:/\\s*>|>([\\s\\S]*?)</' + token + '\\s*>)', 'g'))
}
function richText(xml) {
  let text = ''
  for (const [, , part] of elements(xml, 't')) text += unescapeXML(part || '')
  return text
}
function colIndex(ref) {
  const letters = /^[A-Z]+/.exec(ref.toUpperCase())?.[0] || ''
  let col = 0
  for (const char of letters) col = col * 26 + char.charCodeAt(0) - 64
  return col - 1
}

export function sheetRows(xml, strings = []) {
  const rows = []
  let totalChars = 0
  for (const [, , inside] of elements(xml, 'row')) {
    if (!inside) continue
    const row = []
    let next = 0
    for (const [, raw, cell] of elements(inside, 'c')) {
      const { r, t } = attributes(raw)
      const col = r ? colIndex(r) : next
      next = col + 1
      if (!cell || col < 0) continue
      const value = elements(cell, 'v').next().value?.[2] ?? ''
      let parsed = ''
      if (t === 'inlineStr') parsed = richText(cell)
      else if (t === 's' && value !== '') parsed = strings[Number(value)] ?? ''
      else if (t === 'e') continue
      else if (!t || t === 'n') parsed = value.trim() === '' ? '' : Number(value)
      else parsed = unescapeXML(value)
      if (parsed === '') continue
      totalChars += String(parsed).length
      if (col >= MAX_COLS || totalChars > MAX_XML) throw new Error(TOO_BIG)
      row[col] = parsed
    }
    if (row.length) rows.push(Array.from(row, v => v ?? ''))
    if (rows.length > MAX_ROWS + 1) throw new Error(TOO_BIG)
  }
  return rows
}

function resolvePart(target) {
  if (!target || /:|\\/.test(target)) return ''
  const parts = target.startsWith('/') ? [] : ['xl']
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export async function openWorkbook(data, inflate = inflateRaw) {
  const archive = zip(data, inflate)
  if (!archive.has('xl/workbook.xml')) throw new Error(UNZIP_MESSAGE)
  const book = await archive.xml('xl/workbook.xml')
  const rels = await archive.xml('xl/_rels/workbook.xml.rels')
  const paths = new Map()
  let stringPath = 'xl/sharedStrings.xml'
  for (const [, attrs] of starts(rels, 'Relationship')) {
    const { Id, Target, TargetMode, Type } = attributes(attrs)
    if (TargetMode === 'External') continue
    const file = resolvePart(Target)
    if (!archive.has(file)) continue
    if (Type?.endsWith('/sharedStrings')) stringPath = file
    if (!Type || Type.endsWith('/worksheet')) paths.set(Id, file)
  }
  const sheets = []
  for (const [, attrs] of starts(book, 'sheet')) {
    const info = attributes(attrs)
    const ref = Object.keys(info).find(key => key === 'id' || key.endsWith(':id'))
    const file = paths.get(info[ref])
    if (file) sheets.push({ name: info.name, file })
  }
  if (!sheets.length) throw new Error('읽을 수 있는 시트가 없어요.')
  const preferred = sheets.findIndex(s => s.name.replace(/[\s[\]]/g, '') === '가계부')
  const settings = starts(book, 'workbookPr').next().value
  const date1904 = /^(?:true|1)$/i.test(attributes(settings?.[1] || '').date1904)
  let strings
  async function read(index) {
    if (!sheets[index]) throw new Error('시트를 선택해 주세요.')
    const xml = await archive.xml(sheets[index].file)
    if (!strings && archive.has(stringPath) && /\bt=["']s["']/.test(xml)) {
      const table = await archive.xml(stringPath)
      strings = Array.from(elements(table, 'si'), ([, , value]) => richText(value || ''))
    }
    return sheetRows(xml, strings)
  }
  return { names: sheets.map(s => s.name), selected: Math.max(0, preferred), date1904, read }
}
