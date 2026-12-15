import { localDate, localTime, monthOf, validDate, validTime } from './dates.js'

export const TYPES = {
  expense: '승인', cancel: '취소', partial: '부분취소', income: '수입', transfer: '이체'
}
const keywords = [
  ['카페', /카페|커피|찻집|다방|라떼|디저트|베이커리|도넛|coffee|cafe/i],
  ['교통', /교통|지하철|버스|택시|철도|기차|주유|충전소|주차|통행료|하이패스|렌터카|열차/],
  ['의료', /병원|의원|약국|치과|안과|의료|건강검진|한의원|동물병원/],
  ['구독', /정기결제|정기구독|구독|스트리밍|멤버십|뮤직|음원|클라우드|월정액|OTT/i],
  ['식비', /식당|음식|분식|식품|밥|김치|국수|냉면|도시락|한식|치킨|피자|버거|레스토랑|맛집|배달|고깃집|중화|김밥|떡볶이|초밥|푸드|빵집/],
  ['쇼핑', /쇼핑|상점|매장|백화점|의류|패션|잡화|스토어|문구|온라인몰|마켓|택배|아울렛|shop|mall/i],
  ['생활', /편의점|마트|슈퍼|세탁|미용|생필품|생활용품|시장|잡화점/],
  ['주거·통신', /통신|관리비|전기료|수도요금|월세|도시가스|인터넷|휴대폰/],
  ['문화·여가', /영화|서점|공연|극장|도서|박물관|전시|스포츠|헬스|수영장|요가|게임/],
  ['여행', /호텔|숙박|펜션|항공|게스트하우스|여행|리조트/],
  ['교육', /학원|강의|교재|수강|등록금|교육/]
]
export const CATEGORIES = [...keywords.map(([name]) => name), '기타']
export function inferCategory(merchant, type = 'expense') {
  if (type === 'income' || type === 'transfer') return TYPES[type]
  return keywords.find(([, re]) => re.test(merchant))?.[0] || '기타'
}
export const isRefund = type => type === 'cancel' || type === 'partial'
export const uid = () => crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')
export const emptyLedger = () => ({ version: 1, entries: [], cards: [] })
export function newDraft(now = new Date()) {
  return {
    date: localDate(now), time: localTime(now), type: 'expense', merchant: '',
    amount: 0, card: '', category: '기타', months: 0, currency: 'KRW', foreignAmount: 0,
    memo: '', sample: false
  }
}

export const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, '')
export const MAX_AMOUNT = 99999999999
export const MAX_ENTRIES = 50000
const MAX_CARDS = 200

// Only labels belong in the payment-method field. Drop masked and grouped identifiers.
export function paymentName(text) {
  return String(text ?? '').normalize('NFKC')
    .replace(/[(\[（]?\s*(?:[\d*#xX•●○-][\s-]*){4,}[)\]）]?/g, ' ')
    .replace(/\s+/g, ' ').trim()
}
export function aliasError(name) {
  if (typeof name !== 'string' || name.trim().length > 40) return '별명은 40자 이내로 입력해 주세요.'
  if (paymentName(name) !== name.trim().replace(/\s+/g, ' ').normalize('NFKC') || /^\d+$/.test(name.trim())) {
    return '번호를 빼고 별명만 입력해 주세요.'
  }
  return ''
}

export function draftError(row) {
  if (!Object.hasOwn(TYPES, row.type)) return '거래 유형을 확인해 주세요.'
  if (!validDate(row.date)) return '날짜를 확인해 주세요.'
  if (row.invalidTime || (row.time !== '' && !validTime(row.time))) return '시간을 확인해 주세요.'
  if (!row.merchant?.trim() || row.merchant.trim().length > 100) return '가맹점이나 내용을 100자 이내로 입력해 주세요.'
  if (!Number.isSafeInteger(row.amount) || row.amount < 0 || row.amount > MAX_AMOUNT ||
      (row.amount === 0 && row.currency === 'KRW')) return '원화 금액을 1원 이상 11자리 이내로 입력해 주세요.'
  if (!/^[A-Z]{3}$/.test(row.currency)) return '통화는 영문 코드 3자로 입력해 주세요.'
  if (row.currency !== 'KRW' && (!Number.isFinite(row.foreignAmount) || row.foreignAmount <= 0 ||
      row.foreignAmount > MAX_AMOUNT)) return '원통화 금액을 확인해 주세요.'
  if (!Number.isInteger(row.months) || row.months < 0 || row.months > 120) return '할부 개월 수를 확인해 주세요.'
  if (!row.category?.trim() || row.category.trim().length > 80) return '카테고리를 80자 이내로 입력해 주세요.'
  if (row.memo.length > 500) return '메모는 500자 이내로 입력해 주세요.'
  return aliasError(row.card)
}

export function cardError(card, cards = []) {
  if (!card.name?.trim()) return '카드 별명을 입력해 주세요.'
  if (aliasError(card.name)) return aliasError(card.name)
  if (cards.some(c => c.id !== card.id && normalize(c.name) === normalize(card.name))) return '같은 별명의 카드가 있어요.'
  if (!Number.isSafeInteger(card.target) || card.target < 0 || card.target > MAX_AMOUNT) return '월 실적 목표를 확인해 주세요.'
  if (!Number.isFinite(card.rate) || card.rate < 0 || card.rate > 100 ||
      Number(card.rate.toFixed(2)) !== card.rate) return '혜택률은 0~100% 사이, 소수 둘째 자리까지 입력해 주세요.'
  if (!Number.isSafeInteger(card.cap) || card.cap < 0 || card.cap > MAX_AMOUNT) return '월 혜택 한도를 확인해 주세요.'
  if (!['point', 'discount'].includes(card.rule)) return '혜택 종류를 선택해 주세요.'
  if (!card.id && cards.length >= MAX_CARDS) return '카드는 200개까지 등록할 수 있어요.'
  return ''
}

// Use an allowlist so drafts, pasted messages, import cells and warnings never enter storage.
export function entryFrom(row) {
  const error = draftError(row)
  if (error) throw new Error(error)
  return {
    id: row.id || uid(), type: row.type, date: row.date, time: row.time,
    merchant: row.merchant.trim(), amount: row.amount, card: row.card.trim(),
    category: row.category.trim(), months: row.months, currency: row.currency,
    foreignAmount: row.currency === 'KRW' ? 0 : row.foreignAmount,
    memo: row.memo.trim(), sample: row.sample === true
  }
}

export function entryKey(row) {
  return JSON.stringify([row.date, row.time, normalize(row.merchant), row.type,
    row.amount || [row.currency, row.foreignAmount]])
}

export function reviewRows(existing, drafts) {
  const keys = new Set(existing.map(entryKey))
  const counts = { ready: 0, duplicate: 0, invalid: 0, skipped: 0 }
  const rows = drafts.map(row => {
    const error = draftError(row)
    const key = entryKey(row)
    const status = row.skip ? 'skipped' : error ? 'invalid' : keys.has(key) ? 'duplicate' : 'ready'
    if (status === 'ready') keys.add(key)
    counts[status]++
    return { row, error, status }
  })
  return { counts, rows }
}

export function saveRows(ledger, drafts) {
  const { rows, counts } = reviewRows(ledger.entries, drafts)
  if (ledger.entries.length + counts.ready > MAX_ENTRIES) throw new Error('저장 가능한 내역은 최대 5만 건이에요.')
  const added = rows.filter(r => r.status === 'ready').map(({ row }) => entryFrom(row))
  return { next: { ...ledger, entries: [...ledger.entries, ...added] }, counts, added }
}

export function replaceEntry(ledger, draft) {
  const entry = entryFrom(draft)
  if (ledger.entries.some(e => e.id !== entry.id && entryKey(e) === entryKey(entry))) {
    throw new Error('같은 거래가 이미 저장돼 있어요.')
  }
  return { ...ledger, entries: ledger.entries.map(e => e.id === entry.id ? entry : e) }
}

export function updateCard(ledger, card) {
  const error = cardError(card, ledger.cards)
  if (error) throw new Error(error)
  const original = ledger.cards.find(c => c.id === card.id)
  const saved = { ...card, id: card.id || uid(), name: card.name.trim() }
  if (!original) return { ...ledger, cards: [...ledger.cards, saved] }
  return {
    ...ledger, cards: ledger.cards.map(c => c.id === saved.id ? saved : c),
    entries: ledger.entries.map(e => normalize(e.card) === normalize(original.name) ? { ...e, card: saved.name } : e)
  }
}

export function monthEntries(entries, month) {
  return entries.filter(row => monthOf(row.date) === month)
    .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
}

export function summarize(entries) {
  let approved = 0, refunded = 0, income = 0, unconverted = 0
  const categories = new Map()
  const cards = new Map()
  function increment(map, label, amount) {
    const key = normalize(label)
    const group = map.get(key) || { name: label, amount: 0 }
    group.amount += amount
    map.set(key, group)
  }
  for (const row of entries) {
    if (row.type === 'transfer') continue
    if (!row.amount) { unconverted++; continue }
    if (row.type === 'income') { income += row.amount; continue }
    const refund = isRefund(row.type)
    if (refund) refunded += row.amount
    else approved += row.amount
    const signed = refund ? -row.amount : row.amount
    increment(categories, row.category, signed)
    increment(cards, row.card || '미지정', signed)
  }
  const groups = map => Array.from(map.values()).sort((a, b) => b.amount - a.amount)
  return { approved, refunded, income, spent: approved - refunded, unconverted,
    categories: groups(categories), cards: groups(cards) }
}

export function cardStats(card, summary) {
  const spent = summary.cards.find(group => normalize(group.name) === normalize(card.name))?.amount || 0
  const progress = card.target ? Math.max(0, Math.floor(100 * spent / card.target)) : 0
  const raw = Math.floor(Math.max(spent, 0) * Math.round(card.rate * 100) / 10000)
  return { spent, progress, remaining: Math.max(0, card.target - spent), benefit: Math.min(raw, card.cap || Infinity) }
}

export function samples(now = new Date()) {
  const names = ['예시카드', '샘플체크']
  const rows = [
    [0, '13:20', '가짜상점', 12500, 0],
    [0, '08:45', '샘플카페', 4800, 1],
    [1, '19:10', '가상식당', 23500, 0],
    [0, '14:40', '가짜상점', 2500, 0, 'partial'],
    [2, '09:00', '샘플교통', 3200, 1],
    [3, '16:30', '예시약국', 8400, 0],
    [4, '10:12', '샘플뮤직 구독', 7900, 0],
    [4, '09:00', '가상용돈', 100000, 1, 'income']
  ]
  const entries = rows.map(([ago, time, merchant, amount, index, type = 'expense']) => ({
    ...newDraft(now), date: localDate(new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - ago))),
    time, merchant, amount, type, card: names[index], category: inferCategory(merchant, type), sample: true
  }))
  const cards = names.map((name, i) => ({
    id: uid(), name, target: i ? 50000 : 100000, rule: i ? 'discount' : 'point',
    rate: i ? 2 : 1, cap: i ? 2000 : 5000, sample: true
  }))
  return { entries, cards }
}
