import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { fixtures } from './fixtures/notifications.js'
import { parseMessages } from '../js/parser.js'
import { fileDate, shiftMonth, validDate } from '../js/dates.js'
import { parseCSV, parseAmount, inspectSheet, mapRows, decodeCSV, exportCSV } from '../js/imports.js'
import { openWorkbook, sheetRows, UNZIP_MESSAGE } from '../js/xlsx.js'
import { entryFrom, samples, saveRows, emptyLedger, summarize, monthEntries, cardStats,
  updateCard, replaceEntry, aliasError, draftError, inferCategory } from '../js/model.js'
import { readBackup } from '../js/store.js'

const now = new Date(2026, 11, 15, 9, 0)
const messages = text => parseMessages(text, now)
const fixture = name => readFileSync(new URL('./fixtures/' + name, import.meta.url))
const tests = []
function test(name, fn) { tests.push([name, fn]) }
function fields(actual, expected) {
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map(k => [k, actual[k]])), expected)
}

for (const [name, text, expected] of fixtures) test(name, () => {
  const rows = messages(text)
  assert.equal(rows.length, 1)
  fields(rows[0], expected)
})

test('여러 발신 블록과 빈 줄 구분', () => {
  const text = [0, 3, 4, 6].map(i => fixtures[i][1]).join('\r\n\r\n')
  assert.deepEqual(messages(text).map(r => r.amount), [12500, 12500, 8400, 17000])
  assert.equal(messages(' \n\n').length, 0)
})
test('줄바꿈과 반복 발신사 구분', () => {
  const text = [1, 2, 5].map(i => fixtures[i][1]).join('\n')
  assert.deepEqual(messages(text).map(r => r.amount), [4800, 99000, 2500])
})
test('헤더 없는 연속 거래와 누적액 줄 분리', () => {
  const first = '신한카드 승인 12/01 10:55 가짜상점 12,500원'
  const second = '12/01 10:56 가짜카페 3,500원 누적 20,000원'
  for (const sep of ['\n', '\n\n']) {
    assert.deepEqual(messages(first + sep + second).map(r => r.amount), [12500, 3500])
  }
  assert.equal(messages(first + '\n\n잔여한도 500,000원').length, 1)
})
test('시간 직후 통화 기호와 통화 코드', () => {
  const start = '신한카드 9999 승인 12/01 13:14 '
  const [won] = messages(start + '￦12,500 일시불 샘플식당')
  fields(won, { time: '13:14', amount: 12500, merchant: '샘플식당' })
  const [fx] = messages(start + 'USD 12.50 (KRW 17,000) FAKE SHOP')
  fields(fx, { time: '13:14', amount: 17000, currency: 'USD', foreignAmount: 12.5 })
  const [after] = messages('가짜상점 12,500원 2026.12.15 13:00 신한카드(9999)')
  fields(after, { card: '신한카드', merchant: '가짜상점' })
  const [partial] = messages('신한카드 취소 12/02 01:02 부분취소금액 2,500원 원금액 5,000원 샘플상점')
  fields(partial, { type: 'partial', amount: 2500, merchant: '샘플상점' })
})
test('원화 코드와 원이 함께 표기된 금액', () => {
  for (const value of ['KRW 12,500원', '₩12,500원', '12,500원']) {
    const [row] = messages('신한카드 승인 ' + value + ' 12/01 14:35 가짜카페')
    fields(row, { amount: 12500, date: '2026-12-01', time: '14:35', merchant: '가짜카페' })
  }
  const [row] = messages('현대카드 12/01 14:35 해외승인 USD 14.50 (KRW 17,000원) FAKE SHOP')
  fields(row, { amount: 17000, currency: 'USD', foreignAmount: 14.5, merchant: 'FAKE SHOP' })
})
test('원문과 카드 식별자 미보관', () => {
  const [draft] = messages('신한카드(9999) 승인 가*상님 2,900원 12/01 03:05 가짜마트')
  assert.equal(draft.card, '신한카드')
  assert.equal(draft.merchant, '가짜마트')
  assert.ok(!JSON.stringify(draft).includes('9999'))
  const stored = entryFrom({ ...draft, raw: '가짜 원문', unknown: '미보관' })
  assert.ok(!('raw' in stored || 'unknown' in stored || 'warnings' in stored))
  assert.ok(aliasError('예시카드 9999'))
})
test('외화 앞 카드 뒷자리와 마스킹된 번호를 파싱 전 제거', () => {
  for (const input of [
    '신한카드9999 USD 12.50 해외승인 12/03 12:01 SAMPLE STORE',
    '신한카드 승인 9999 USD 12.50 해외승인 12/03 12:01 SAMPLE STORE',
    '신한카드(9999) 승인 USD 12.50 12/03 12:01 SAMPLE STORE',
    '신한카드 승인 12/03 12:01 SAMPLE STORE\n카드번호 9999 USD 12.50',
    '신한카드 ****-****-****-9999 승인 USD 12.50 12/03 12:01 SAMPLE STORE'
  ]) {
    const [row] = messages(input)
    fields(row, { currency: 'USD', foreignAmount: 12.5, card: '신한카드', merchant: 'SAMPLE STORE' })
    assert.ok(!JSON.stringify(row).includes('9999'))
    assert.ok(!JSON.stringify(entryFrom(row)).includes('9999'))
  }
  const [plain] = messages('신한카드 승인 3500원 12/03 12:01 샘플카페')
  assert.equal(plain.amount, 3500)
  const [korean] = messages('KB국민카드 9999 승인\n가*상님 12월 1일 11시12분\n샘플카페 12,500원')
  fields(korean, { time: '11:12', merchant: '샘플카페', amount: 12500 })
})
test('연말과 날짜 검증', () => {
  const [draft] = parseMessages(fixtures[0][1], new Date(2027, 0, 2))
  assert.equal(draft.date, '2026-12-10')
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.ok(!validDate('2026-02-29'))
  assert.ok(validDate('2024-02-29'))
})
test('가맹점 자동 분류', () => {
  assert.deepEqual(['가짜식당', '샘플커피', '예시버스', '가짜상점', '가상병원', '샘플구독', '예시기타'].map(n => inferCategory(n)),
    ['식비', '카페', '교통', '쇼핑', '의료', '구독', '기타'])
})
test('부호·통화·괄호·콤마', () => {
  for (const s of ['(1,200원)', ' -1,200 원', '−₩1,200', '(₩ 1,200)원', '-1200']) assert.equal(parseAmount(s), -1200)
  assert.equal(parseAmount(' +5,000원'), 5000)
  assert.equal(parseAmount(12.5), 12.5)
  for (const s of ['', ',', '금액 없음', '12,34', '2abc3']) assert.ok(Number.isNaN(parseAmount(s)))
})
test('CSV 기본/인용 줄바꿈과 따옴표', () => {
  const file = decodeCSV(fixture('fake-general.csv'))
  assert.equal(file.encoding, 'utf-8')
  const sheet = inspectSheet(parseCSV(file.text))
  assert.equal(sheet.bank, false)
  const { drafts } = mapRows(sheet.data, sheet.mapping, { now })
  fields(drafts[0], { merchant: '가짜상점, 예시점', amount: 12500, memo: '가짜 "물건"\n샘플 행', date: '2026-12-08', time: '12:03' })
  fields(drafts[1], { merchant: '샘플카페', type: 'cancel', amount: 2500, date: '2026-12-09' })
  assert.deepEqual(parseCSV('예시\t"가짜,항목"\r\n'), [['예시', '가짜,항목']])
  assert.throws(() => parseCSV('"열기만 한 따옴표'))
})
test('EUC-KR 바이트 및 변형 헤더', () => {
  const file = decodeCSV(fixture('fake-legacy.csv'))
  assert.equal(file.encoding, 'euc-kr')
  const { data, mapping } = inspectSheet(parseCSV(file.text))
  const { drafts } = mapRows(data, mapping, { now })
  fields(drafts[0], { date: '2026-12-07', time: '17:05', card: '예시카드', category: '교통', merchant: '가짜교통', amount: 1500 })
  assert.equal(drafts[1].type, 'cancel')
  assert.throws(() => decodeCSV(fixture('fake-legacy.csv'), 'utf-8'))
})
function checkBank(rows) {
  const sheet = inspectSheet(rows)
  assert.ok(sheet.bank)
  const options = { now, bank: true }
  const { drafts, excluded } = mapRows(sheet.data, sheet.mapping, options)
  assert.equal(excluded, 1)
  assert.equal(drafts.length, 3)
  fields(drafts[0], { merchant: '샘플카페', amount: 4500, type: 'expense', category: '식비 > 카페', card: '예시카드',
    memo: '가짜 "아침", 예시\n샘플 메모', date: '2026-12-03', time: '08:30' })
  fields(drafts[1], { type: 'income', amount: 20000, date: '2026-12-04', time: '11:10', category: '용돈' })
  fields(drafts[2], { type: 'expense', amount: 12500, date: '2026-12-06', time: '21:00', memo: '샘플 & 예시' })
  const all = mapRows(sheet.data, sheet.mapping, { ...options, excludeTransfers: false })
  fields(all.drafts[2], { type: 'transfer', amount: 3000, date: '2026-12-05' })
  fields(summarize(all.drafts), { spent: 17000, income: 20000 })
  assert.ok(all.drafts.every(row => !draftError(row)))
  return all.drafts
}
test('뱅크샐러드 프리셋 및 이체 선택', () => checkBank(parseCSV(decodeCSV(fixture('fake-bank.csv')).text)))
test('변형 헤더와 안내행', () => {
  const s = inspectSheet([['가짜 가계부'], ['거래일시', '거래처', '분류', '거래유형', '금액', '결제수단'],
    ['2026/12/01 03:45', '가짜식당', '식비', '지출', '+3000', '예시체크(0000)']])
  assert.equal(s.index, 1)
  assert.ok(s.bank)
  const { drafts } = mapRows(s.data, s.mapping, { now, bank: true })
  fields(drafts[0], { date: '2026-12-01', time: '03:45', card: '예시체크', merchant: '가짜식당', category: '식비', type: 'expense' })
})
test('헤더 없는 파일 수동 매핑과 부호 방향', () => {
  const s = inspectSheet([['가짜상점', '-5000', '12/02'], ['가짜수입', '10000', '12/03']])
  assert.equal(s.index, -1)
  assert.throws(() => mapRows(s.data, s.mapping))
  const mapping = { merchant: 0, amount: 1, date: 2 }
  const { drafts } = mapRows(s.data, mapping, { now, sign: 'negative' })
  assert.deepEqual(drafts.map(d => d.type), ['expense', 'income'])
  assert.throws(() => mapRows(s.data, { ...mapping, card: 1 }))
})
test('날짜 형식·엑셀 일련번호·1904년 기준', () => {
  for (const date of ['2026-12-03', '2026/12/03', '2026.12.03', '12/3', '20261203']) {
    assert.deepEqual(fileDate(date, '12:31:00', { now }), { date: '2026-12-03', time: '12:31' })
  }
  assert.deepEqual(fileDate(1.5), { date: '1900-01-01', time: '12:00' })
  assert.equal(fileDate(60).date, '')
  assert.deepEqual(fileDate(0, 0.25, { date1904: true }), { date: '1904-01-01', time: '06:00' })
})
test('비어 있는 시트와 잘못된 시간', () => {
  assert.equal(inspectSheet([]).data.length, 0)
  const rows = [['2026/12/03 25:30', '가짜카페', 3800], ['2026-12-04', '가짜상점', 12500, '99:30']]
  const { drafts } = mapRows(rows, { date: 0, merchant: 1, amount: 2, time: 3 })
  assert.deepEqual(drafts.map(e => e.date), ['2026-12-03', '2026-12-04'])
  assert.ok(drafts.every(e => draftError(e).includes('시간')))
})
test('XLSX 실제 deflate-raw·공유문자열·시트 선택', async () => {
  const bytes = fixture('fake-bank.xlsx')
  const b = await openWorkbook(bytes)
  assert.deepEqual(b.names, ['자산', '가계부'])
  assert.equal(b.selected, 1)
  assert.equal((await b.read(0))[1][0], '가상계좌')
  const drafts = checkBank(await b.read(b.selected))
  assert.deepEqual(drafts, checkBank(parseCSV(decodeCSV(fixture('fake-bank.csv')).text)))
})
test('XLSX zlib 교차 검증 및 빈 셀·네임스페이스', async () => {
  const b = await openWorkbook(fixture('fake-bank.xlsx'), bytes => inflateRawSync(bytes))
  checkBank(await b.read(1))
  const xml = '<x:row><x:c r="A1"/><x:c r="C1" t="inlineStr"><x:is><x:t>예시 &amp; &#44032;</x:t></x:is></x:c></x:row>'
  assert.deepEqual(sheetRows(xml), [['', '', '예시 & 가']])
})
test('XLSX 손상·암호 파일 거절', async () => {
  await assert.rejects(openWorkbook(new Uint8Array(10)))
  const data = fixture('fake-bank.xlsx')
  const pos = data.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
  data[pos + 8] |= 1
  await assert.rejects(openWorkbook(data), e => e.message === UNZIP_MESSAGE)
  await assert.rejects(openWorkbook(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])), e => e.message === UNZIP_MESSAGE)
})
test('동일 배치·반복 저장 중복, 승인과 취소 구별', () => {
  const [row] = messages(fixtures[0][1])
  const { next, counts } = saveRows(emptyLedger(), [row, { ...row, merchant: '가짜 상점' }, { ...row, type: 'cancel' }])
  fields(counts, { ready: 2, duplicate: 1 })
  assert.equal(saveRows(next, [row]).counts.duplicate, 1)
  assert.equal(summarize(next.entries).spent, 0)
  assert.throws(() => replaceEntry(next, { ...next.entries[1], type: 'expense' }))
})
test('가짜 샘플 월 합계·카테고리·카드·실적·혜택', () => {
  const s = samples(now)
  const { next } = saveRows({ ...emptyLedger(), cards: s.cards }, s.entries)
  const summary = summarize(monthEntries(next.entries, '2026-12'))
  fields(summary, { approved: 60300, refunded: 2500, spent: 57800, income: 100000 })
  assert.equal(summary.categories.find(g => g.name === '쇼핑').amount, 10000)
  fields(cardStats(s.cards[0], summary), { spent: 49800, progress: 49, remaining: 50200, benefit: 498 })
  assert.equal(cardStats({ ...s.cards[0], cap: 100 }, summary).benefit, 100)
  assert.equal(monthEntries(next.entries, '2026-11').length, 0)
  assert.equal(updateCard(next, { ...s.cards[0], name: '샘플신용' }).entries[0].card, '샘플신용')
  assert.throws(() => updateCard(next, { ...s.cards[0], name: s.cards[1].name }))
})
test('미환산 외화와 잘못된 금액 제외', () => {
  const { next, counts } = saveRows(emptyLedger(), messages(fixtures[7][1] + '\n\n' + fixtures[9][1]))
  assert.equal(counts.invalid, 1)
  fields(summarize(next.entries), { unconverted: 1, spent: 0 })
})
test('JSON 백업 왕복, 잘못된 형식과 중복 거절', () => {
  const s = samples(now)
  const { next } = saveRows({ ...emptyLedger(), cards: s.cards }, s.entries)
  assert.deepEqual(readBackup(JSON.stringify(next)), next)
  assert.throws(() => readBackup('잘못된 JSON'))
  assert.throws(() => readBackup('{}'))
  next.entries.push(next.entries[0])
  assert.throws(() => readBackup(JSON.stringify(next)))
})
test('CSV 재가져오기, 외화·메모·샘플 유지 및 수식 이스케이프', () => {
  const original = [...samples(now).entries, ...messages(fixtures[6][1])]
  original[0].memo = '예시 "메모",\n둘째 줄'
  const s = inspectSheet(parseCSV(exportCSV(original)))
  const { drafts } = mapRows(s.data, s.mapping, { excludeTransfers: false, now })
  const strip = row => entryFrom({ ...row, id: '예시' })
  assert.deepEqual(drafts.map(strip), original.map(strip))
  assert.ok(exportCSV([{ ...original[0], memo: '=가짜수식' }]).includes("'=가짜수식"))
})

let failed = 0
for (const [name, run] of tests) {
  try { await run(); console.log('✓', name) }
  catch (error) { failed++; console.error('✗', name, error) }
}
console.log(tests.length + '건 중 ' + (tests.length - failed) + '건 통과')
if (failed) process.exitCode = 1
