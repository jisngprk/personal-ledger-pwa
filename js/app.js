import { monthOf, localDate, shiftMonth, pad } from './dates.js'
import { emptyLedger, monthEntries, summarize, saveRows, updateCard, replaceEntry, samples, newDraft, normalize } from './model.js'
import { openLedger, readBackup } from './store.js'
import { exportCSV } from './imports.js'
import { icon } from './icons.js'
import { num, h, action, iconButton, navHTML, monthHeader, hero, listBody, listHTML, shortcuts,
  summaryPanel, groupsHTML, statsPage, walletPage, dataPage } from './views.js'
import { $, sheet, closeSheet, showError, notify, confirmSheet, entryForm, walletForm } from './forms.js'
import { importFile, pasteSheet, readBytes } from './intake.js'

let store, ledger
const state = { page: 'home', month: monthOf(), group: 'categories', filter: 'all', search: false, query: '', limit: 60 }
const main = $('#main')
const dialog = $('#sheet')
const hasSample = () => ledger.entries.some(e => e.sample) || ledger.cards.some(c => c.sample)
const resetFilter = () => Object.assign(state, { filter: 'all', query: '', search: false, limit: 60 })
let busy = false

function render() {
  const { month, page } = state
  $('#nav').innerHTML = navHTML(page)
  const rows = monthEntries(ledger.entries, month)
  const summary = summarize(rows)
  const sample = hasSample() && page !== 'data'
    ? `<aside class="sample-bar">${icon('flask', 17)}<span>가짜 샘플이 포함돼 있어요</span>${action('remove-samples', '샘플만 삭제', 'plain mini')}</aside>` : ''
  const missing = summary.unconverted ? `<aside class="missing-bar">${icon('alert', 18)}
    <span>원화 미입력 ${summary.unconverted}건은 합계에서 제외했어요.</span>${action('show-fx', '확인', 'plain mini')}</aside>` : ''
  let html = page === 'data' ? dataPage(ledger, store.engine, hasSample()) : monthHeader(state) + sample + missing
  if (page === 'home') {
    html += `<div class="dashboard">
      ${hero(summary, month)}${shortcuts()}${listHTML(rows, state)}${summaryPanel(summary, state.group)}
    </div>`
  } else if (page === 'stats') html += statsPage(summary)
  else if (page === 'wallet') html += walletPage(ledger.cards, summary)
  main.innerHTML = html
  if ($('#filter')) $('#filter').onchange = event => {
    state.filter = event.target.value
    state.limit = 60
    render()
    $('#filter').focus({ preventScroll: true })
  }
  if ($('#query')) $('#query').oninput = event => {
    state.query = event.target.value
    state.limit = 60
    $('#list-body').innerHTML = listBody(rows, state)
  }
}

function navigate(page) {
  state.page = page
  resetFilter()
  render()
  window.scrollTo(0, 0)
}

function selectMonth(month) {
  if (month < '1900-01' || month > '9999-12') return
  closeSheet()
  state.month = month
  resetFilter()
  render()
  window.scrollTo(0, 0)
}

function monthPicker(year = Number(state.month.slice(0, 4))) {
  const choices = Array.from({ length: 12 }, (_, i) => {
    const key = year + '-' + pad(i + 1)
    return action('month', (i + 1) + '월', key === state.month ? 'primary' : 'neutral', key)
  }).join('')
  sheet('월 선택', `<div class="month-year">${iconButton('year', 'left', '이전 해', year - 1)}
      <strong>${year}년</strong>${iconButton('year', 'right', '다음 해', year + 1)}</div>
    <div class="month-grid">${choices}</div>`, action('today', '이번 달로 이동', 'subtle'))
}

async function commit(next, message, { erase = false, month, page } = {}) {
  if (busy) return
  busy = true
  try {
    await store.save(next, erase)
    ledger = next
    closeSheet()
    if (month) { state.month = month; resetFilter() }
    if (page) navigate(page)
    else render()
    notify(message)
  } finally { busy = false }
}

async function saveDrafts(drafts) {
  const { next, counts, added } = saveRows(ledger, drafts)
  if (!counts.ready) throw new Error(counts.duplicate ? '같은 거래가 이미 저장돼 있어요.' : '저장할 내역을 확인해 주세요.')
  const latest = added.reduce((v, e) => v > e.date ? v : e.date, '')
  const skipped = counts.duplicate ? ' 중복 ' + num(counts.duplicate) + '건은 건너뛰었어요.' : ''
  await commit(next, num(counts.ready) + '건을 저장했어요.' + skipped, { month: monthOf(latest), page: 'home' })
}

function editEntry(existing) {
  const row = existing || newDraft()
  if (!existing && state.month !== monthOf()) row.date = state.month + '-01'
  entryForm(row, ledger, {
    save: async updated => {
      if (!existing) return saveDrafts([updated])
      await commit(replaceEntry(ledger, updated), '내역을 수정했어요.', { month: monthOf(updated.date) })
    },
    remove: () => confirmSheet('내역을 삭제할까요?', h(row.merchant) + ' 내역 한 건을 지워요.', '삭제하기',
      () => commit({ ...ledger, entries: ledger.entries.filter(e => e.id !== row.id) }, '내역을 삭제했어요.'),
      { back: () => editEntry(row) })
  })
}

function editCard(card = { name: '', target: 0, rate: 0, cap: 0, rule: 'point', sample: false }) {
  walletForm(card, ledger, {
    save: updated => commit(updateCard(ledger, updated), '카드를 저장했어요.'),
    remove: () => confirmSheet('카드를 삭제할까요?', h(card.name) + '의 목표와 혜택 규칙을 지워요. 거래 내역과 별명은 그대로 남아요.',
      '카드 삭제', () => commit({ ...ledger, cards: ledger.cards.filter(c => c.id !== card.id) }, '카드를 삭제했어요.'),
      { back: () => editCard(card) })
  })
}

async function addSamples() {
  const selected = state.page === 'data' ? monthOf() : state.month
  if (ledger.entries.some(e => e.sample && monthOf(e.date) === selected)) {
    state.month = selected
    navigate('home')
    notify('이 달에는 이미 샘플이 있어요.')
    return
  }
  const date = selected === monthOf() ? new Date() : new Date(selected + '-15T12:00')
  const fake = samples(date)
  const cards = [...ledger.cards]
  for (const card of fake.cards) {
    if (cards.length < 200 && !cards.some(c => normalize(c.name) === normalize(card.name))) cards.push(card)
  }
  const { next, counts } = saveRows({ ...ledger, cards }, fake.entries)
  await commit(next, counts.ready ? '가짜 샘플 ' + counts.ready + '건을 넣었어요.' : '이미 이번 달 샘플이 있어요.',
    { month: selected, page: 'home' })
}

function download(extension) {
  const json = extension === 'json'
  const content = json ? JSON.stringify(ledger, null, 2) : exportCSV(ledger.entries)
  const type = json ? 'application/json' : 'text/csv;charset=utf-8'
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'park-ledger-' + localDate() + '.' + extension
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  notify(extension.toUpperCase() + ' 파일을 만들었어요.')
}

async function restoreFile(file) {
  const data = await readBytes(file, 128 * 1024 * 1024)
  const next = readBackup(new TextDecoder('utf-8', { fatal: true }).decode(data))
  const latest = next.entries.reduce((m, e) => m > e.date ? m : e.date, '')
  confirmSheet('백업을 복원할까요?',
    `현재 데이터를 모두 지우고 백업의 내역 ${num(next.entries.length)}건과 카드 ${num(next.cards.length)}개로 교체해요. 되돌릴 수 없어요.`,
    '교체하고 복원', () => commit(next, '백업을 복원했어요.', { month: latest ? monthOf(latest) : monthOf(), page: 'home' }))
}

async function handle(key, value) {
  switch (key) {
    case 'nav': navigate(value); break
    case 'close': closeSheet(); break
    case 'move': selectMonth(shiftMonth(state.month, Number(value))); break
    case 'today': selectMonth(monthOf()); break
    case 'choose-month': monthPicker(); break
    case 'year': if (+value >= 1900 && +value <= 9999) monthPicker(+value); break
    case 'month': selectMonth(value); break
    case 'choices': sheet('내역 추가', shortcuts(false)); break
    case 'paste': pasteSheet({ ledger, save: saveDrafts }); break
    case 'manual': editEntry(); break
    case 'edit': editEntry(ledger.entries.find(e => e.id === value)); break
    case 'new-card': editCard(); break
    case 'card': editCard(ledger.cards.find(c => c.id === value)); break
    case 'file':
      if (dialog.open) closeSheet()
      $('#file').click()
      break
    case 'restore': $('#backup').click(); break
    case 'export-json': download('json'); break
    case 'export-csv': download('csv'); break
    case 'samples': await addSamples(); break
    case 'remove-samples':
      confirmSheet('샘플만 삭제할까요?', '모든 달에서 샘플로 표시된 내역과 예시 카드만 지워요. 직접 추가한 내역은 남아요.', '샘플 삭제',
        () => commit({ ...ledger, entries: ledger.entries.filter(e => !e.sample), cards: ledger.cards.filter(c => !c.sample) },
          '샘플만 삭제했어요.'))
      break
    case 'erase':
      confirmSheet('전체 데이터를 삭제할까요?',
        `이 기기의 내역 ${num(ledger.entries.length)}건과 카드 ${num(ledger.cards.length)}개를 모두 지워요. 백업이 없으면 복구할 수 없어요.`,
        '전체 삭제', () => commit(emptyLedger(), '모든 데이터를 삭제했어요.', { erase: true, month: monthOf() }))
      break
    case 'search':
      state.search = !state.search
      state.query = ''
      render()
      $('#query')?.focus()
      break
    case 'show-fx':
      resetFilter()
      state.filter = 'fx'
      state.page = 'home'
      render()
      $('.transactions').scrollIntoView({ block: 'start' })
      break
    case 'clear-filter': resetFilter(); render(); break
    case 'more':
      state.limit += 60
      $('#list-body').innerHTML = listBody(monthEntries(ledger.entries, state.month), state)
      break
    case 'group':
      state.group = value
      for (const btn of document.querySelectorAll('[data-action="group"]')) {
        btn.setAttribute('aria-pressed', btn.dataset.value === value)
      }
      $('#groups').innerHTML = groupsHTML(summarize(monthEntries(ledger.entries, state.month)), value, true)
      break
  }
}

async function start() {
  $('#local').innerHTML = icon('lock', 16) + '이 기기에만 저장'
  try {
    store = await openLedger()
    ledger = store.initial
  } catch {
    main.innerHTML = '<section class="panel load-error"><h2>저장소를 열 수 없어요</h2><p>기존 데이터를 보호하기 위해 입력을 멈췄어요. 브라우저의 저장 공간과 사이트 데이터 허용 설정을 확인한 뒤 다시 열어 주세요.</p></section>'
    return
  }
  render()
  document.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]')
    if (button && !button.onclick && !busy) handle(button.dataset.action, button.dataset.value).catch(showError)
  })
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    if (!busy) closeSheet()
  })
  for (const input of [$('#file'), $('#backup')]) input.onchange = async () => {
    const file = input.files[0]
    input.value = ''
    if (!file) return
    try {
      if (input.id === 'backup') await restoreFile(file)
      else await importFile({ ledger, save: saveDrafts }, file)
    } catch (error) { showError(error) }
  }
}
start()
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch(() => notify('오프라인 준비를 마치지 못했어요. 연결 상태를 확인해 주세요.'))
}
