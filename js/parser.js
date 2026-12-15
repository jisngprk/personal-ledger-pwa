import { readDate, readTime, localDate } from './dates.js'
import { inferCategory, newDraft, paymentName } from './model.js'

const issuers = [
  ['예시카드', /예시카드/],
  ['카카오뱅크', /카카오\s*뱅크|카뱅/i],
  ['신한카드', /신한(?:\s*(?:카드|체크|은행|신용))?/],
  ['KB국민카드', /(?:KB\s*)?국민(?:\s*(?:카드|체크|은행|신용))?|KB(?:\s*(?:카드|체크|신용))?/i],
  ['현대카드', /현대(?:\s*카드)?/],
  ['삼성카드', /삼성(?:\s*카드)?/],
  ['하나카드', /하나(?:\s*(?:카드|체크|은행))?/],
  ['우리카드', /우리(?:\s*(?:카드|체크|은행))?/],
  ['롯데카드', /롯데(?:\s*카드)?/],
  ['NH농협카드', /(?:NH\s*)?농협(?:\s*(?:카드|체크|은행))?|NH카드/i],
  ['BC카드', /(?:비씨|BC)\s*카드/i],
  ['토스뱅크', /토스\s*뱅크/],
  ['IBK기업은행', /(?:IBK\s*)?기업은행/i]
]
const boundary = /\[\s*(?:web\s*발신|웹발신|알림톡|카카오톡)\s*\]/ig
const statusPattern = /승인|취소|결제|체크|출금|이용알림|사용알림|일시불|입금/
const monthlyLabel = /(?:이번\s*달|금월|당월|월간|\d{1,2}\s*월)\s*(?:총\s*)?(?:누적|이용액|이용\s*금액|사용액|사용\s*금액|결제\s*금액|합계|실적)/
const balanceLabel = /누적|누계|합계|합산|총\s*(?:이용|사용|한도)|이용\s*총액|잔[액고]|잔여|남은|한도|(?:이용|사용|출금)\s*가능|가능\s*금액|예정\s*(?:금액|액)|결제\s*예정/
const otherLabel = /실적|적립|포인트|할인\s*(?:금액|액)|캐시백|원금액|원\s*(?:거래|승인|결제|이용)\s*(?:금액|액)|취소\s*후|수수료/
const ignoredLabel = new RegExp([monthlyLabel, balanceLabel, otherLabel].map(re => re.source).join('|'))
const merchantLabel = /(?:이용\s*가맹점(?:명)?|가맹점(?:명)?|이용처|사용처|결제처|거래처|상호(?:명)?|사용\s*매장|거래\s*내용)\s*[:：=\-·]?\s*/i
const number = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`
const moneyUnit = 'KRW|원|₩|USD|US\\$|EUR|JPY|CNY|GBP|HKD|SGD|TWD|AUD|CAD|CHF|THB|VND|PHP|NZD|IDR|MYR|INR|AED|달러|엔|유로|위안|[$€¥£]'
// Do not accept minutes/days as a suffix amount in "13:14 ₩12,500".
const prefixUnit = moneyUnit.replace('|원|', '|')
const moneyPattern = new RegExp('(?:(' + prefixUnit + ')\\s*[:=]?\\s*[-+]?\\s*(' + number +
  ')(?:\\s*원(?![가-힣]))?|(?<![\\d,])(?<!\\d[:/.])[-+]?\\s*(' + number + ')\\s*(' + moneyUnit + '))', 'gi')
const currencyNames = { 원: 'KRW', '₩': 'KRW', '$': 'USD', 'US$': 'USD', '€': 'EUR', '¥': 'JPY', '£': 'GBP',
  달러: 'USD', 엔: 'JPY', 유로: 'EUR', 위안: 'CNY' }

function issuerIn(line) {
  const item = issuers.map(([brand, pattern]) => ({ brand, match: line.match(pattern) }))
    .filter(i => i.match).sort((a, b) => a.match.index - b.match.index)[0]
  return item && (item.match.index < 18 || /카드|뱅크/.test(item.match[0])) ? item : null
}

// Remove identifiers before scanning for dates, amounts or merchant names.
// "카드9999 USD 12.50" otherwise also looks like a suffix amount of 9999 USD.
const unitAtStart = new RegExp('^(?:' + moneyUnit + ')\\s*', 'i')
function withoutIdentifiers(line) {
  const cleaned = line
    .replace(/(?:카드\s*번호|(?:카드\s*)?(?:뒷\s*자리|끝\s*자리|말미)|승인\s*번호)\s*[:=]?\s*[(\[]?[\d*#xX•●○-]{4,}[)\]]?/gi, ' ')
    .replace(/[(\[]\s*[\d*#xX•●○]{4}\s*[)\]]/g, ' ')
    .replace(/[\d*#xX•●○]{4}(?:[-\s][\d*#xX•●○]{4}){3}(?!\d)/g, ' ')
    .replace(/[\d*#xX•●○]{2,}[*#•●○]+-?[\d*#xX•●○]{1,4}/g, ' ')
  const issuer = issuerIn(cleaned)
  if (!issuer) return cleaned
  const offset = issuer.match.index + issuer.match[0].length
  const tail = cleaned.slice(offset)
  const suffix = tail.match(/^\s*(?:(?:신용|체크|카드|국내|해외|승인|취소)\s*)*([\d*#xX•●○]{4})(?!\d)/)
  if (!suffix) return cleaned
  const after = tail.slice(suffix[0].length).trimStart()
  if (/^(?:[.,/:년-]\d?|개월|원(?!화))/.test(after)) return cleaned
  const unit = after.match(unitAtStart)
  if (unit) {
    const rest = after.slice(unit[0].length)
    // An unseparated four-digit amount with an explicit suffix is still money.
    if (!/^\d/.test(rest) || /^\d{1,4}[-/:]/.test(rest)) return cleaned
  }
  const start = offset + suffix[0].length - 4
  return cleaned.slice(0, start) + ' ' + cleaned.slice(start + 4)
}

export function splitMessages(input) {
  const text = input.normalize('NFKC').replace(/\r\n?/g, '\n').replace(/[\u200b-\u200d\ufeff]/g, '')
  const result = []
  for (const chunk of text.split(boundary)) {
    let current = [], separated = false, complete = false, hasTimestamp = false
    for (const original of chunk.split('\n')) {
      const line = original.trim()
      if (!line) { separated = true; continue }
      const issuer = issuerIn(line)
      const startsHeader = issuer && !merchantLabel.test(line) &&
        (statusPattern.test(line) || /카드|뱅크/.test(line)) && issuer.match.index < 5
      const firstMoney = line.search(moneyPattern)
      const primary = firstMoney >= 0 && !ignoredLabel.test(line.slice(0, firstMoney))
      const timed = /\d{1,2}[/월.-]\s*\d{1,2}/.test(line) && /\d{1,2}[:시]\s*\d{1,2}/.test(line)
      const nextBlock = separated && (primary || issuer ||
        (statusPattern.test(line) && !ignoredLabel.test(line) && !merchantLabel.test(line)))
      if (complete && (startsHeader || nextBlock || (hasTimestamp && timed && primary))) {
        result.push(current.join('\n'))
        current = []
        complete = hasTimestamp = false
      }
      current.push(line)
      complete ||= firstMoney >= 0 || /금액\s*[:=]?\s*[\d,]+/.test(line)
      hasTimestamp ||= timed
      separated = false
    }
    if (current.length) result.push(current.join('\n'))
  }
  return result
}

function getMoney(lines) {
  const found = []
  let context = ''
  const clean = lines.map(line => {
    let cursor = 0
    const matches = [...line.matchAll(moneyPattern)]
    let stripped = ''
    for (const match of matches) {
      const before = line.slice(cursor, match.index)
      const after = line.slice(match.index + match[0].length)
      const label = (before.trim() || (cursor ? '' : context)).replace(/[()[\]]/g, '')
      const unit = (match[1] || match[4]).toUpperCase()
      const currency = currencyNames[unit] || unit
      const value = Number((match[2] || match[3]).replaceAll(',', ''))
      const ignored = ignoredLabel.test(label) ||
        /^\s*[(\[]\s*(?:누적|누계|잔액|한도)\s*[)\]]\s*(?:$|잔액|한도|누적|[|·,;])/.test(after)
      if (!ignored && value > 0) {
        const priority = /(?:부분\s*)?취소\s*(?:금액|액)?\s*[:=\-]?\s*$/.test(label) ? 3 :
          /승인|금액|결제|출금|입금|환산|청구/.test(label) ? 2 : 1
        found.push({ currency, value, priority })
      }
      // A summary amount can precede the actual purchase on the same line.
      stripped += (ignored ? before.split(ignoredLabel)[0] : before) + ' '
      cursor = match.index + match[0].length
    }
    stripped += line.slice(cursor)
    if (!matches.length && !ignoredLabel.test(line)) {
      stripped = stripped.replace(/(?:승인|결제|취소|이용|출금|입금)?\s*금액\s*[:=]?\s*([+\-]?[\d,]+)(?![\d,./:])/,
        (_, raw) => {
          const value = Math.abs(Number(raw.replaceAll(',', '')))
          if (value) found.push({ currency: 'KRW', value, priority: 2 })
          return ' '
        })
    }
    context = matches.length ? '' : line
    return stripped
  })
  found.sort((a, b) => b.priority - a.priority)
  const won = found.find(m => m.currency === 'KRW')
  const fx = found.find(m => m.currency !== 'KRW')
  return { clean, amount: won?.value || 0, currency: fx?.currency || 'KRW', foreignAmount: fx?.value || 0 }
}

const monthsPattern = /(?:(?:무이자\s*)?할부\s*[:=]?\s*(\d{1,3})(?:\s*개?월)?|(\d{1,3})\s*개월(?:\s*(?:무이자|할부))?)/
function merchantFrom(lines, issuer, dateToken, timeToken) {
  const options = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^(?:문의|고객센터|상담|유의사항|바로가기|대표번호|※)|https?:|www\./i.test(line)) continue
    const label = line.match(merchantLabel)
    const prevLabel = i > 0 && lines[i - 1].replace(merchantLabel, '').trim() === '' &&
      merchantLabel.test(lines[i - 1])
    let candidate = label ? line.slice(label.index + label[0].length) : line
    if (!label && !prevLabel && issuer && i === issuer.line) candidate = candidate.replace(issuer.match[0], ' ')
    candidate = candidate.replace(dateToken, ' ').replace(timeToken, ' ').replace(monthsPattern, ' ')
      .split(ignoredLabel)[0]
      .replace(/(?:카드|승인|접수|참조|거래|고객|문의)\s*번호\s*[:=]?\s*[\d*#-]+/g, ' ')
      .replace(/(?:[가-힣A-Za-z*○●]{1,6}\s*님|[가-힣][*○●xX]+[가-힣])/g, ' ')
      .replace(/(?:카드\s*뒷자리|끝자리|말미|본인|가족|개인|법인|국내|해외|체크|신용|직불|카드|체크카드|이용대금|계좌|에서|으로)\s*/g, ' ')
      .replace(/(?:(?:부분|일부)\s*)?(?:승인|거래|결제|사용|이용|취소|출금|입금)?\s*(?:일시불|무이자|일시|금액|시간|일자|알림톡|알림|안내|통보|내역|통지|문자|정보|할부)/g, ' ')
      .replace(/(?:(?:정상|매출|일부|부분|원|가)?\s*(?:승인|취소|출금|입금|이용|사용|결제|환불))+(?:되었습니다|됐습니다|하셨습니다|하였습니다|완료)?/g, ' ')
      .replace(/(?:현지|환산|(?:원화|한화)\s*(?:약)?|청구|예상|포함|결제일|거래일|해외원화|거래|매출|이체|일시|[월화수목금토일]요일|USD|KRW)/gi, ' ')
      .replace(/[(\[]\s*[월화수목금토일]\s*[)\]]/g, ' ')
      .replace(/[(\[]\s*[주]\s*[)\]]/g, ' ')
      .replace(/[()[\]<>【】|:;=•·◆▶■,~※]/g, ' ')
      .replace(/\b\d+\b(?:\s*[*#.-])+/g, ' ')
      .replace(/(^|\s)[\d*#xX●○-]{1,}(?=\s|$)/g, ' ')
      .replace(/^[\s\-.*/_]+|[\s\-.*/_]+$/g, '').replace(/\s+/g, ' ')
    candidate = paymentName(candidate)
    if (!/[가-힣a-z]/i.test(candidate) || /^(?:월|일|시|분|님|건|원|잔|총|등|년|계|의|콜센터)$/.test(candidate)) continue
    const score = label || prevLabel ? 10 : (i === issuer?.line ? 0 : 2) +
      (dateToken && line.includes(dateToken) ? 2 : 0) + (timeToken && line.includes(timeToken) ? 2 : 0)
    options.push({ candidate, score })
  }
  return options.sort((a, b) => b.score - a.score)[0]?.candidate || ''
}

export function parseMessage(text, now = new Date()) {
  const lines = text.normalize('NFKC').split(/\r?\n/).map(v => withoutIdentifiers(v).trim()).filter(Boolean)
  let issuer = null
  for (const [i, line] of lines.entries()) {
    if (merchantLabel.test(line)) continue
    const item = issuerIn(line)
    if (item && (i === 0 || statusPattern.test(line) || /카드|뱅크/.test(line))) {
      issuer = { ...item, line: i }
      break
    }
  }
  const status = lines.map(l => l.replace(/취소\s*(?:문의|방법|가능|시)|고객센터.*/g, '')).join(' ')
  const type = /(?:부분|일부)\s*(?:승인\s*)?취소/.test(status) ? 'partial' :
    /취소|환불/.test(status) ? 'cancel' : /이체|송금/.test(status) ? 'transfer' :
      /입금/.test(status) && !/출금/.test(status) ? 'income' : 'expense'
  const installment = status.match(monthsPattern)
  const months = Number(installment?.[1] || installment?.[2] || 0)
  const { clean, amount, currency, foreignAmount } = getMoney(lines)
  const body = clean.join(' ')
  const { date, token: dateToken } = readDate(body, now, true)
  const { time, token: timeToken } = readTime(body)
  const merchant = merchantFrom(clean, issuer, dateToken, timeToken)
  const warnings = []
  if (!dateToken) warnings.push('날짜가 없어 오늘로 표시했어요.')
  if (!time) warnings.push('거래 시간을 확인해 주세요.')
  if (/승인\s*거절|승인\s*실패|거절\s*안내/.test(status)) warnings.push('승인 거절 알림은 저장에서 제외했어요.')
  return {
    ...newDraft(now), merchant, date: dateToken ? date : localDate(now), time, type, months, amount,
    category: inferCategory(merchant, type), currency, foreignAmount, card: issuer?.brand || '',
    skip: /승인\s*거절|승인\s*실패|거절\s*안내/.test(status), warnings
  }
}

export function parseMessages(text, now = new Date()) {
  return splitMessages(text).map(message => parseMessage(message, now))
}
