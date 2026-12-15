import { icon, tile, categoryIcon } from './icons.js'
import { TYPES, isRefund, cardStats, normalize } from './model.js'
import { monthOf } from './dates.js'

const format = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 6 })
export const num = n => format.format(n)
export const won = n => num(n) + '원'
export const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c])
export const option = (value, label, selected) =>
  `<option value="${h(value)}"${value === selected ? ' selected' : ''}>${h(label)}</option>`
export const action = (key, label, classes = 'primary', value = '') =>
  `<button type="button" class="btn ${classes}" data-action="${key}" data-value="${h(value)}">${label}</button>`
export const iconButton = (key, glyph, title, value = '', extra = '') =>
  `<button type="button" class="icon-btn ${extra}" aria-label="${h(title)}" title="${h(title)}" data-action="${key}" data-value="${h(value)}">${icon(glyph)}</button>`

export const tabs = { home: ['book', '가계부'], stats: ['chart', '분석'], wallet: ['card', '내 카드'], data: ['database', '데이터'] }
export function navHTML(page) {
  return Object.entries(tabs).map(([key, [name, label]]) =>
    `<button type="button" data-action="nav" data-value="${key}" ${page === key ? 'aria-current="page"' : ''}>${icon(name)}${label}</button>`
  ).join('')
}

export function monthHeader({ month, page }) {
  const [year, m] = month.split('-')
  const current = month === monthOf()
  const title = page !== 'home' ? `<h1>${tabs[page][1]}</h1>` : ''
  return `<div class="page-top">
    <div class="month-group">
      ${title}
      <div class="month-nav">
        ${iconButton('move', 'left', '이전 달', -1)}
        <button type="button" data-action="choose-month" class="month-title" aria-label="${year}년 ${+m}월, 월 선택">${year}년 ${+m}월 ${icon('down', 16)}</button>
        ${iconButton('move', 'right', '다음 달', 1)}
      </div>
      ${!current ? action('today', '이번 달', 'subtle mini') : ''}
    </div>
    ${page === 'wallet' ? action('new-card', icon('plus', 19) + '카드 추가') : action('choices', icon('plus', 19) + '내역 추가')}
  </div>`
}

export function hero(summary, month) {
  const title = month === monthOf() ? '이번 달 지출' : Number(month.slice(-2)) + '월 지출'
  const amount = won(summary.spent)
  const longest = Math.max(...[summary.approved, summary.refunded, summary.income].map(n => won(n).length))
  const density = longest > 13 ? 'stacked' : longest > 10 ? 'compact' : longest >= 10 ? 'narrow' : ''
  return `<section class="hero ${density} ${amount.length > 14 ? 'wide-total' : ''}" aria-label="월간 합계">
    <div class="hero-main">
      <h1>${title}</h1>
      <strong id="total" class="hero-total ${amount.length > 11 ? 'large-number' : ''}">${num(summary.spent)}<span>원</span></strong>
    </div>
    <dl class="hero-metrics">
      ${[['승인', summary.approved], ['취소', summary.refunded], ['수입', summary.income]]
        .map(([label, value]) => `<div><dt>${label}</dt><dd>${won(value)}</dd></div>`).join('')}
    </dl>
    ${document.querySelector('#wallet-art').innerHTML}
  </section>`
}

export function actionRow(key, glyph, color, title, sub, value = '') {
  return `<button class="action-row" type="button" data-action="${key}" data-value="${h(value)}">
    ${tile(glyph, color)}
    <span class="row-text"><strong>${title}</strong><small>${sub}</small></span>
    ${icon('right', 19)}
  </button>`
}
export function shortcuts(compact = true) {
  return `<section class="${compact ? 'panel shortcuts' : 'choices'}" aria-label="내역 추가 방법">
    ${actionRow('paste', 'message', 'green', '문자 붙여넣기', '카드 문자와 앱 알림을 한 번에')}
    ${actionRow('manual', 'pen', 'blue', '직접 입력', '금액과 가맹점을 직접 기록')}
    ${actionRow('file', 'file', 'purple', '파일 가져오기', 'CSV · XLSX · 뱅크샐러드')}
  </section>`
}

function dateHeading(date) {
  const [year, month, day] = date.split('-').map(Number)
  return `${month}월 ${day}일 ${['일', '월', '화', '수', '목', '금', '토'][new Date(year, month - 1, day).getDay()]}요일`
}
export function typeTag(row) {
  return `${row.type !== 'expense' ? `<span class="tag ${row.type}">${TYPES[row.type]}</span>` : ''}${row.sample ? '<span class="tag sample">샘플</span>' : ''}`
}

export function amountLabel(row) {
  const fx = row.currency !== 'KRW' ? h(row.currency) + ' ' + num(row.foreignAmount) : ''
  const primary = row.amount ? won(row.amount) : fx
  const sign = isRefund(row.type) || row.type === 'income' ? '+' : ''
  return `<span class="amount ${row.type}">${primary ? sign + primary : '금액 확인'}
    ${fx ? `<small>${row.amount ? fx : '원화 미입력'}</small>` : ''}
  </span>`
}

export function rowLabel(row, preview = false) {
  const line = [
    preview ? row.date || '날짜 확인' : '', row.time, row.card || (preview ? '' : '미지정'),
    row.category, row.months ? row.months + '개월' : ''
  ].filter(Boolean).map(h).join(' · ')
  return `<span class="row-text"><span class="item-title"><strong>${h(row.merchant) || '가맹점 확인'}</strong>${typeTag(row)}</span>
    <small>${line}</small></span>${amountLabel(row)}`
}

function itemHTML(row) {
  return `<button class="entry" type="button" data-action="edit" data-value="${h(row.id)}">
    ${categoryIcon(row.category, row.type)}${rowLabel(row)}
  </button>`
}

export function listBody(entries, state) {
  const filtered = entries.filter(row => {
    const match = state.filter === 'all' || state.filter === row.type ||
      (state.filter === 'cancel' && isRefund(row.type)) || (state.filter === 'fx' && !row.amount)
    return match && (!state.query || normalize([row.merchant, row.card, row.category, row.memo].join(' ')).includes(normalize(state.query)))
  })
  if (!filtered.length) {
    if (entries.length) return `<div class="empty"><strong>조건에 맞는 내역이 없어요</strong>${action('clear-filter', '필터 초기화', 'subtle')}</div>`
    return `<div class="empty">
      <svg class="empty-receipt" width="92" height="78" viewBox="0 0 92 78" fill="none" aria-hidden="true">
        <ellipse cx="46" cy="67" rx="32" ry="5" fill="currentColor" opacity=".1"/>
        <g transform="rotate(-9 46 40)">
          <path d="M27 14q0-4 4-4h30q4 0 4 4v49l-7-4-6 4-6-4-6 4-6-4-7 4z" fill="var(--tile-bg)" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/>
          <path d="M36 24h19m-19 9h19m-19 9h10" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        </g>
        <path d="M14 22h6m-3-3v6M73 13h8m-4-4v8m-1 29h4m-2-2v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
      <strong>${state.month === monthOf() ? '이번 달' : Number(state.month.slice(-2)) + '월'} 내역이 없어요</strong>
      <p>직접 기록하거나 가짜 샘플로 시작해 보세요.</p>
      ${action('samples', icon('flask', 17) + '샘플 내역 넣기', 'subtle')}
    </div>`
  }
  let result = '', date = ''
  for (const row of filtered.slice(0, state.limit)) {
    if (date !== row.date) {
      date = row.date
      result += `<h3 class="day-title">${dateHeading(date)}</h3>`
    }
    result += itemHTML(row)
  }
  if (filtered.length > state.limit) result += action('more', '내역 더 보기 ' + icon('down', 16), 'plain full')
  return result
}

export function listHTML(entries, state) {
  const filters = { all: '전체', expense: '승인', cancel: '취소', income: '수입', transfer: '이체', fx: '원화 미입력' }
  return `<section class="panel transactions">
    <div class="panel-title">
      <h2>거래 내역 <span class="count">${num(entries.length)}</span></h2>
      <div class="inline-actions">
        ${iconButton('search', state.search ? 'close' : 'search', state.search ? '검색 닫기' : '내역 검색')}
        <label class="select-inline">
          ${h(filters[state.filter])} ${icon('down', 15)}
          <select id="filter" aria-label="거래 유형 필터">${Object.entries(filters).map(([k, label]) => option(k, label, state.filter)).join('')}</select>
        </label>
      </div>
    </div>
    ${state.search ? `<input type="search" id="query" value="${h(state.query)}" aria-label="내역 검색" placeholder="가맹점, 카드, 카테고리, 메모 검색">` : ''}
    <div id="list-body">${listBody(entries, state)}</div>
  </section>`
}

export function groupsHTML(summary, by, compact = false) {
  const groups = summary[by]
  const total = groups.reduce((n, g) => n + Math.max(0, g.amount), 0)
  if (!groups.length) return `<div class="no-groups">
    <div class="empty-donut">${icon('chart', 25)}</div>
    <p>지출이 생기면 ${by === 'cards' ? '카드' : '카테고리'}별로<br>금액과 비율을 보여드려요.</p>
  </div>`
  return `<div class="groups">
    ${groups.slice(0, compact ? 5 : undefined).map((g, i) => {
      const ratio = total ? Math.max(0, 100 * g.amount / total) : 0
      const percent = ratio > 0 && ratio < 1 ? '1% 미만' : Math.round(ratio) + '%'
      return `<div class="group hue-${i % 6}">
        <span class="swatch"></span><div class="group-info">
          <span title="${h(g.name)}">${h(g.name)}</span>
          <span class="ratio">${percent}</span><strong>${won(g.amount)}</strong>
          <progress aria-label="${h(g.name)} 지출 비율" max="100" value="${ratio}"></progress>
        </div>
      </div>`
    }).join('')}
    ${compact && groups.length > 5 ? action('nav', '전체 보기', 'plain full', 'stats') : ''}
  </div>`
}

export function summaryPanel(summary, selected) {
  return `<section class="panel breakdown">
    <div class="panel-title"><h2>지출 분석</h2>${iconButton('nav', 'right', '전체 분석 보기', 'stats')}</div>
    <div class="segmented">
      ${[['categories', '카테고리별'], ['cards', '카드별']].map(([name, label]) =>
        `<button type="button" data-action="group" data-value="${name}" aria-pressed="${selected === name}">${label}</button>`
      ).join('')}
    </div>
    <div id="groups">${groupsHTML(summary, selected, true)}</div>
  </section>`
}

export function statsPage(summary) {
  return `<section class="panel stats-totals">
    ${[['총지출', summary.spent], ['승인', summary.approved], ['취소', summary.refunded], ['수입', summary.income]]
      .map(([label, value]) => `<div><small>${label}</small><strong>${won(value)}</strong></div>`).join('')}
  </section>
  <div class="two-col">
    ${[['categories', '카테고리별 지출'], ['cards', '카드별 지출']].map(([key, label]) =>
      `<section class="panel"><h2>${label}</h2>${groupsHTML(summary, key)}</section>`).join('')}
  </div>
  <p class="footnote">승인에서 취소와 부분취소를 뺀 금액이에요. 비율은 지출이 양수인 항목의 합을 기준으로 계산해요. 수입과 이체는 지출에 포함하지 않아요.</p>`
}

export function walletPage(cards, summary) {
  if (!cards.length) return `<section class="panel empty wallet-empty">
    ${tile('card', 'green')}
    <h2>첫 카드를 등록해 보세요</h2>
    <p>별명과 월 실적 목표를 입력하면<br>달성률과 예상 혜택을 확인할 수 있어요.</p>
    ${action('new-card', icon('plus', 19) + '카드 추가')}
  </section>`
  return `<div class="two-col">
    ${cards.map(card => {
      const stats = cardStats(card, summary)
      return `<section class="panel wallet-card">
        <div class="panel-title"><h2>${tile('card', 'green')}${h(card.name)}${typeTag({ ...card, type: 'expense' })}</h2>
          ${iconButton('card', 'pen', '카드 수정', card.id)}</div>
        <div class="wallet-amount"><strong>${won(stats.spent)}</strong><span>${card.target ? '목표 ' + won(card.target) : '목표 없음'}</span></div>
        <progress aria-label="${h(card.name)} 실적 달성률" max="100" value="${Math.min(stats.progress, 100)}"></progress>
        <div class="between"><strong>${card.target ? num(stats.progress) + '%' : '목표 미설정'}</strong><span>${card.target ? (stats.remaining ? won(stats.remaining) + ' 남음' : '목표 달성') : ''}</span></div>
        <div class="benefits">
          <div class="between"><span>예상 ${card.rule === 'point' ? '적립' : '할인'}</span><strong>${won(stats.benefit)}</strong></div>
          <small>${num(card.rate)}% ${card.rule === 'point' ? '적립' : '할인'} · ${card.cap ? '월 한도 ' + won(card.cap) : '한도 없음'}</small>
        </div>
      </section>`
    }).join('')}
  </div>
  <p class="footnote">결제수단의 별명이 같은 내역을 합산해요. 실적은 승인에서 취소를 뺀 금액이며, 혜택은 목표 달성과 관계없이 입력한 비율과 한도로 계산한 예상치예요.</p>`
}

export function dataPage(ledger, engine, hasSample) {
  return `<div class="page-top"><h1>데이터 관리</h1></div>
    <section class="panel storage-note">
      ${tile('lock', 'green')}
      <div><h2>이 기기에만 저장돼요</h2>
        <p>내역 ${num(ledger.entries.length)}건 · 카드 ${ledger.cards.length}개 · ${engine}</p>
        <p>브라우저 데이터를 지우거나 기기를 바꾸기 전에 JSON으로 백업해 주세요.</p>
      </div>
    </section>
    <div class="two-col">
      <section class="panel menu-panel"><h2>가져오기 · 내보내기</h2>
        ${actionRow('file', 'file', 'purple', '파일 가져오기', 'CSV · XLSX · 뱅크샐러드')}
        ${actionRow('export-json', 'download', 'green', 'JSON 백업 저장', '전체 내역과 카드, 혜택 규칙 다운로드')}
        ${actionRow('restore', 'up', 'blue', 'JSON 백업 복원', '백업 파일로 현재 데이터 교체')}
        ${actionRow('export-csv', 'file', 'green', 'CSV 내보내기', '전체 거래 내역 다운로드')}
      </section>
      <section class="panel menu-panel"><h2>샘플 · 초기화</h2>
        ${actionRow('samples', 'flask', 'blue', '샘플 내역 넣기', '가짜 거래 8건과 예시 카드 2개')}
        ${hasSample ? actionRow('remove-samples', 'trash', 'orange', '샘플만 삭제', '샘플로 표시된 내역과 카드 삭제') : ''}
        ${actionRow('erase', 'trash', 'red', '전체 삭제', '이 기기에 저장한 내역과 카드 모두 삭제')}
      </section>
    </div>`
}
