// 24-unit line icons, rendered inline to keep the interface offline.
const paths = {
  book: 'M6 3h13v18H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3m-3 15a3 3 0 0 1 3-3h13M8 7h7M8 10h4',
  chart: 'M10 3a9 9 0 1 0 11 11H10ZM14 2v8h8a9 9 0 0 0-8-8Z',
  card: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 10h20M6 15h4',
  database: 'M4 6a8 3.4 0 1 0 16 0 8 3.4 0 1 0-16 0Zm0 0v12a8 3.4 0 0 0 16 0V6M4 12a8 3.4 0 0 0 16 0',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm1 0V7a5 5 0 1 1 10 0v3m-5 4v3',
  left: 'm15 6-6 6 6 6', right: 'm9 6 6 6-6 6', down: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12M18 6 6 18', plus: 'M5 12h14M12 5v14', check: 'm4 12 5 5L20 6',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  filter: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  message: 'M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H9l-5 3v-3.8A3 3 0 0 1 3 15V7a3 3 0 0 1 3-3ZM7.5 9h9m-9 4h5',
  pen: 'm4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1Zm10-10 4 4M4 16l4 4',
  file: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 13h8m-8 4h8m-5-4v4',
  up: 'M12 16V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  download: 'M12 3v13m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 14q0 1 1 1h10q1 0 1-1l1-14m-9 5v5m4-5v5',
  flask: 'M8 3h8M10 3v6L4 19a1.4 1.4 0 0 0 1 2h14a1.4 1.4 0 0 0 1-2L14 9V3M7 14h10',
  receipt: 'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2ZM9 9h6m-6 4h4',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm2-2v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2',
  coffee: 'M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6Zm13 1h1a3 3 0 0 1 0 6h-1M3 21h16M8 3v2m5-2v2',
  food: 'M4 3v5a3 3 0 0 0 6 0V3M7 3v18M18 3q-5 4-4 11h4m0-11v18',
  bus: 'M5 6q0-3 7-3t7 3v11q0 2-2 2H7q-2 0-2-2ZM5 12h14M5 7h14M8 15.5h.5m7 0h.5M7 19v2m10-2v2',
  bag: 'M5 7h14l2 14H3ZM9 9V6a3 3 0 0 1 6 0v3',
  health: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  music: 'M9 17a3 3 0 1 1-3-3h3m0 3V6l11-3v12a3 3 0 1 1-3-3h3M9 10l11-3',
  home: 'M3 11l9-8 9 8v9H3Zm7 9v-6h4v6',
  plane: 'm3 12 7-2 7-7q5-2 4 3l-6 7 1 7-2 1-4-6-5 2-1-1 2-3Z',
  gift: 'M3 8h18v5H3Zm2 5v8h14v-8m-7-5v13m0-13Q4 8 6 4t6 4q4-8 6-4t-6 4',
  arrows: 'M3 7h17l-4-4m5 14H4l4 4',
  income: 'M12 3v14m-6-6 6 6 6-6M5 21h14',
  alert: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.1',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm3 17h2'
}

export function icon(name, size = 22) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.receipt}"/></svg>`
}

const categories = {
  '카페': ['coffee', 'brown'], '식비': ['food', 'orange'], '교통': ['bus', 'blue'],
  '쇼핑': ['bag', 'purple'], '의료': ['health', 'red'], '구독': ['music', 'pink'],
  '생활': ['home', 'green'], '주거·통신': ['phone', 'blue'], '교육': ['book', 'green'],
  '문화·여가': ['gift', 'purple'], '여행': ['plane', 'blue'], '수입': ['income', 'green'], '이체': ['arrows', 'gray']
}

export function categoryIcon(category, type) {
  let key = ['income', 'transfer'].includes(type) ? (type === 'income' ? '수입' : '이체') : category
  if (!Object.hasOwn(categories, key)) key = key.split(' > ')[0]
  const [name, color] = Object.hasOwn(categories, key) ? categories[key] : ['receipt', 'gray']
  return tile(name, color)
}

export function tile(name, color) {
  return `<span class="tile ${color}">${icon(name)}</span>`
}
