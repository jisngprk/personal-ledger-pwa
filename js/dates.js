// Calendar dates are local wall-clock values. Never round a local date via UTC.
export const pad = value => String(value).padStart(2, '0')
export const localDate = (now = new Date()) =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
export const localTime = (now = new Date()) => `${pad(now.getHours())}:${pad(now.getMinutes())}`
export const monthOf = (date = localDate()) => date.slice(0, 7)

export function shiftMonth(month, offset) {
  const [year, m] = month.split('-').map(Number)
  return monthOf(localDate(new Date(year, m - 1 + offset, 1)))
}

export function calendarDate(year, month, day) {
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 ||
      day > new Date(year, month, 0).getDate()) return ''
  return `${year}-${pad(month)}-${pad(day)}`
}

export const validDate = value => typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) && calendarDate(...value.split('-').map(Number)) === value
export const validTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)

const datePattern = /(?<!\d)(?:(\d{4}|\d{2})\s*(?:[-./]|년)\s*)?(\d{1,2})\s*(?:[-./]|월)\s*(\d{1,2})(?:\s*일(?!시불))?(?!\d)/
const compactDate = /(?<!\d)((?:19|20)\d{2})(\d\d)(\d\d)(?!\d)/
const timePattern = /(?<!\d)(오전|오후|AM|PM)?\s*(\d{1,2})\s*(?::|시)\s*(\d{1,2})(?:\s*분|:\d{2})?(?!\d)\s*(AM|PM)?/i

export function readDate(text, now = new Date(), recent = false) {
  const match = text.match(datePattern) || text.match(compactDate)
  if (!match) return { date: '', token: '' }
  let year = match[1] ? Number(match[1]) : now.getFullYear()
  if (year < 100) year += 2000
  const month = Number(match[2])
  const day = Number(match[3])
  // For a December notification pasted in January.
  if (recent && !match[1] && month - (now.getMonth() + 1) > 6) year--
  return { date: calendarDate(year, month, day), token: match[0] }
}

function clock(h, m) {
  return h < 24 && h >= 0 && m >= 0 && m < 60 ? `${pad(h)}:${pad(m)}` : ''
}

export function readTime(text) {
  const match = text.match(timePattern)
  if (!match) return { time: '', token: '' }
  const meridiem = (match[1] || match[4] || '').toUpperCase()
  let hour = Number(match[2])
  if (meridiem && hour > 0 && hour <= 12) {
    hour = hour % 12 + (['오후', 'PM'].includes(meridiem) ? 12 : 0)
  }
  return { time: clock(hour, Number(match[3])), token: match[0].trim() }
}

// Excel's 1900 date system counts a fictitious 1900-02-29 as day 60.
function excelDate(serial, date1904) {
  const day = Math.floor(serial)
  if (day < 0 || day > 2958465 || (!date1904 && (day === 0 || day === 60))) return ''
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, day < 60 ? 31 : 30)
  const value = new Date(epoch + day * 86400000)
  return calendarDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate())
}

function excelTime(serial) {
  const minutes = Math.floor(Math.round((serial % 1) * 86400) / 60) % 1440
  return clock(Math.floor(minutes / 60), minutes % 60)
}

export function fileDate(dateValue, timeValue, { now = new Date(), date1904 = false } = {}) {
  const input = String(dateValue ?? '').normalize('NFKC').trim()
  const serial = /^\d{1,7}(?:\.\d+)?$/.test(input) &&
    (typeof dateValue === 'number' || /^\d{5,7}(?:\.\d+)?$/.test(input))
  const date = serial ? excelDate(Number(input), date1904) : readDate(input, now).date
  const parsed = readTime(input)
  let time = serial ? (Number(input) % 1 ? excelTime(Number(input)) : '') : parsed.time
  const explicit = String(timeValue ?? '').trim()
  if (explicit) {
    if (/^(?:0?\.\d+|0)$/.test(explicit)) time = excelTime(Number(explicit))
    else if (/^\d{4}(?:\d\d)?$/.test(explicit)) time = clock(+explicit.slice(0, 2), +explicit.slice(2, 4))
    else time = readTime(explicit).time
  }
  if (!time && (explicit || parsed.token)) return { date, time, invalidTime: true }
  return { date, time }
}
