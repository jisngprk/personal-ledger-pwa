import { fileDate } from './dates.js'
import { inferCategory, newDraft, paymentName, TYPES } from './model.js'

export const MAX_BYTES = 16 * 1024 * 1024
export const MAX_ROWS = 20000
export const MAX_COLS = 256

export function decodeCSV(data, encoding = 'auto') {
  if (data.byteLength > MAX_BYTES) throw new Error('16MB 이하의 파일을 선택해 주세요.')
  for (const name of encoding === 'auto' ? ['utf-8', 'euc-kr'] : [encoding]) {
    try {
      const text = new TextDecoder(name, { fatal: true }).decode(data).replace(/^\ufeff/, '')
      if (text.includes('\0')) throw new Error()
      return { text, encoding: name }
    } catch {
      // A legacy Korean CSV commonly fails strict UTF-8 decoding.
    }
  }
  throw new Error('문자를 읽지 못했어요. UTF-8 또는 EUC-KR CSV로 다시 저장해 주세요.')
}

function guessDelimiter(text) {
  const scores = new Map([[',', 0], ['\t', 0], [';', 0]])
  let quoted = false
  for (const ch of text.trimStart()) {
    if (ch === '"') quoted = !quoted
    else if (!quoted && (ch === '\r' || ch === '\n')) break
    else if (!quoted && scores.has(ch)) scores.set(ch, scores.get(ch) + 1)
  }
  return [...scores].sort((a, b) => b[1] - a[1])[0][0]
}

export function parseCSV(input, delimiter = guessDelimiter(input)) {
  const text = input.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  const rows = []
  let row = [], cell = '', quoted = false
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ }
        else quoted = false
      } else if (ch === undefined) throw new Error('닫히지 않은 따옴표가 있어요. CSV 형식을 확인해 주세요.')
      else cell += ch
    } else if (ch === '"' && !cell.trim()) {
      cell = ''
      quoted = true
    } else if (ch === delimiter || ch === '\n' || ch === undefined) {
      row.push(cell)
      cell = ''
      if (row.length > MAX_COLS) throw new Error('파일은 256열까지 읽을 수 있어요.')
      if (ch !== delimiter) {
        if (row.some(v => v.trim())) rows.push(row)
        if (rows.length > MAX_ROWS + 1) throw new Error('파일을 2만 행씩 나누어 가져와 주세요.')
        row = []
      }
    } else cell += ch
  }
  if (!rows.length) throw new Error('비어 있는 CSV예요.')
  return rows
}

export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN
  const s = String(value ?? '').normalize('NFKC').trim().replace(/[−–]/g, '-')
    .replace(/(?:KRW|원|₩|\\|\s)/gi, '')
  const parens = s.startsWith('(') && s.endsWith(')')
  const raw = parens ? s.slice(1, -1) : s
  if (!/^[-+]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw)) return NaN
  const amount = Number(raw.replaceAll(',', ''))
  return parens ? -Math.abs(amount) : amount
}

// Exact header aliases intentionally omit card and account numbers.
export const FIELDS = {
  date: '날짜', amount: '금액', merchant: '가맹점·내용', time: '시간', type: '타입',
  card: '카드·결제수단', category: '카테고리·대분류', subcategory: '소분류',
  currency: '화폐', memo: '메모', foreignAmount: '원통화 금액', months: '할부 개월', sample: '샘플 표시'
}
export const REQUIRED = ['date', 'amount', 'merchant']
const aliases = {
  date: ['날짜', '거래일시', '거래일자', '거래일', '일시', '일자', '승인일시', '결제일시', '결제일', '승인일자', '이용일', '사용일자', '사용일시', '이용일자', '이용일시', 'date', 'datetime', 'transactiondate'],
  time: ['시간', '거래시간', '승인시간', '이용시간', '결제시간', '시각', '거래시각', 'time'],
  type: ['타입', '거래유형', '유형', '구분', '거래구분', '승인구분', '수입지출', '종류', '입출금구분', 'type'],
  merchant: ['내용', '가맹점', '거래처', '가맹점명', '사용처', '거래내용', '거래내역', '이용가맹점', '상호명', '내역', '이용처', '상호', '적요', 'merchant', 'description', 'payee'],
  amount: ['금액', '거래금액', '결제금액', '이용금액', '승인금액', '이용금액원', '사용금액', '원화금액', '원화', '지출금액', '청구금액', '이용액', 'amount', 'price'],
  currency: ['화폐', '통화', '통화코드', '화폐단위', 'currency'],
  card: ['결제수단', '카드', '카드명', '카드별명', '카드사', '계좌', '계좌명', '자산', '자산명', '지불수단', '결제방법', 'paymentmethod', 'account', 'card'],
  category: ['대분류', '카테고리', '분류', '대카테고리', '상위분류', 'category'],
  subcategory: ['소분류', '소카테고리', '세부분류', '하위분류', 'subcategory'],
  memo: ['메모', '비고', '설명', '노트', 'memo', 'note', 'notes'],
  foreignAmount: ['원통화금액', '외화금액', '현지금액', '해외이용금액', 'foreignamount'],
  months: ['할부개월', '할부개월수', '할부기간', '할부', 'installments'],
  sample: ['샘플표시', '샘플']
}
function headerName(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[\s._·/\-[\]]/g, '')
}

function identify(headers) {
  const keys = Array.from(headers, headerName)
  const mapping = {}
  for (const [field, names] of Object.entries(aliases)) {
    mapping[field] = names.map(name => keys.indexOf(name)).find(index => index >= 0) ?? -1
  }
  const required = REQUIRED.filter(key => mapping[key] >= 0).length
  const score = required * 5 + Object.values(mapping).filter(index => index >= 0).length
  const bank = required === 3 && mapping.type >= 0 && mapping.category >= 0 &&
    mapping.card >= 0 && (mapping.subcategory >= 0 || keys.includes('분류') || keys.includes('대분류')) &&
    (mapping.memo >= 0 || mapping.currency >= 0 || mapping.time >= 0 || keys.includes('거래일시'))
  return { mapping, bank, score }
}

export function inspectSheet(rows, header = 'auto') {
  if (!rows.length) return { headers: [], ...identify([]), index: -1, data: [] }
  let index = header === 'auto' ? -1 : Number(header)
  if (header === 'auto') {
    let best = 0
    rows.slice(0, 20).forEach((row, i) => {
      const { score } = identify(row)
      if (score > best) { best = score; index = i }
    })
  }
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0)
  const headers = Array.from({ length: width }, (_, col) =>
    String(rows[index]?.[col] ?? '').trim() || (col + 1) + '열')
  const { mapping, bank } = identify(headers)
  return { headers, mapping, bank, index, data: rows.slice(index + 1) }
}

function entryType(value, amount, sign) {
  const type = value.replace(/\s+/g, '')
  if (/이체|송금|계좌이동|transfer/i.test(type)) return 'transfer'
  if (/부분취소|일부취소/.test(type)) return 'partial'
  if (/취소|환불|반환|refund|cancel/i.test(type)) return 'cancel'
  if (/수입|입금|소득|income/i.test(type)) return 'income'
  if (/지출|출금|결제|승인|사용|구매|expense/i.test(type)) return 'expense'
  if (sign === 'negative') return amount > 0 ? 'income' : 'expense'
  if (sign === 'all') return 'expense'
  return amount < 0 ? 'cancel' : 'expense'
}

export function mapRows(rows, mapping, options = {}) {
  if (!REQUIRED.every(field => mapping[field] >= 0)) throw new Error('날짜, 금액, 가맹점 열을 모두 선택해 주세요.')
  const selected = Object.values(mapping).filter(v => v >= 0)
  if (new Set(selected).size !== selected.length) throw new Error('한 열은 하나의 항목에만 연결할 수 있어요.')
  const drafts = []
  let excluded = 0
  const now = options.now || new Date()
  const sign = options.sign || (options.bank ? 'negative' : 'positive')
  const defaults = newDraft(now)
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]
    const cell = field => row[mapping[field]] ?? ''
    const string = field => String(cell(field)).trim()
    const raw = parseAmount(cell('amount'))
    const type = entryType(string('type'), raw, sign)
    if (type === 'transfer' && options.excludeTransfers !== false) { excluded++; continue }
    const { date, time, invalidTime } = fileDate(cell('date'), cell('time'), { now, date1904: options.date1904 })
    const merchant = string('merchant').replace(/\s+/g, ' ')
    const unit = string('currency').toUpperCase()
    const currency = !unit || /^(?:원|원화|₩|￦|KRW)$/.test(unit) ? 'KRW' : unit
    const isForeign = currency !== 'KRW'
    const split = Boolean(string('foreignAmount'))
    const foreignAmount = isForeign ? Math.abs(split ? parseAmount(cell('foreignAmount')) : raw) || 0 : 0
    const amount = isForeign && !split ? 0 : Math.abs(raw) || 0
    const category = [string('category'), string('subcategory')].filter(Boolean).join(' > ') ||
      inferCategory(merchant, type)
    const card = paymentName(string('card'))
    const warnings = []
    if (card !== string('card')) warnings.push('결제수단에서 번호를 제외했어요.')
    if (string('type') && !/이체|송금|계좌이동|취소|환불|반환|수입|입금|소득|지출|출금|결제|승인|사용|구매|transfer|refund|cancel|income|expense/i.test(string('type'))) {
      warnings.push('유형을 알 수 없어 부호 규칙을 적용했어요.')
    }
    drafts.push({
      ...defaults, date, time, invalidTime, type, merchant, amount, currency, foreignAmount, category,
      months: Number(string('months').match(/\d+/)?.[0] || 0), card, memo: string('memo'),
      sample: /^(?:샘플|true|1)$/i.test(string('sample')), warnings, sourceRow: (options.offset || 0) + index + 1
    })
  }
  return { drafts, excluded }
}

function csvCell(value) {
  const text = String(value ?? '')
  // Spreadsheet programs may interpret formula-like strings even inside quotes.
  const safe = typeof value === 'string' && /^\s*[=+@\-\t\r]/.test(text) ? "'" + text : text
  return '"' + safe.replaceAll('"', '""') + '"'
}
export function exportCSV(entries) {
  const rows = [['날짜', '시간', '타입', '내용', '금액', '화폐', '원통화금액', '결제수단', '카테고리', '할부개월', '메모', '샘플']]
  for (const e of entries) rows.push([
    e.date, e.time, TYPES[e.type], e.merchant, e.amount, e.currency, e.foreignAmount || '',
    e.card, e.category, e.months || '', e.memo, e.sample ? '샘플' : ''
  ])
  return '\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n')
}
