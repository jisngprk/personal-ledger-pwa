import { icon } from './icons.js'
import { h, action, iconButton, option, num } from './views.js'
import { parseAmount } from './imports.js'
import { TYPES, CATEGORIES, draftError, inferCategory, cardError } from './model.js'

const dialog = document.querySelector('#sheet')
export const $ = selector => document.querySelector(selector)
let timer
export function notify(message) {
  const toast = $('#toast')
  toast.textContent = message
  toast.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => { toast.hidden = true }, 3400)
}

export function showError(error) {
  let message = error.message || '작업을 마치지 못했어요. 입력 내용을 확인해 주세요.'
  if (error instanceof DOMException) message = error.name === 'QuotaExceededError'
    ? '저장 공간이 부족해요. 백업한 뒤 여유 공간을 확보해 주세요.'
    : '작업을 마치지 못했어요. 파일이나 저장 공간을 확인해 주세요.'
  const box = $('#sheet-error')
  if (box && dialog.open) {
    box.textContent = message
    box.hidden = false
    box.focus()
  } else notify(message)
}

export function closeSheet() {
  if (dialog.open) dialog.close()
  dialog.replaceChildren()
  document.body.classList.remove('modal-open')
}

export function sheet(title, body, footer = '', { back, wide = false, submit, focus } = {}) {
  dialog.className = wide ? 'wide' : ''
  dialog.innerHTML = `<div class="sheet-inner">
    <div class="sheet-head">
      ${back ? iconButton('back', 'left', '이전 단계') : ''}
      <h2 id="sheet-title" tabindex="-1">${title}</h2>
      ${iconButton('close', 'close', '닫기')}
    </div>
    <form id="dialog-form" autocomplete="off" novalidate>
      <div class="sheet-body">${body}</div>
      <div class="sheet-foot" ${!footer ? 'hidden' : ''}>
        <p id="sheet-error" role="alert" tabindex="-1" hidden></p>
        <div class="buttons">${footer}</div>
      </div>
    </form>
  </div>`
  if (back) dialog.querySelector('[data-action="back"]').onclick = back
  $('#dialog-form').onsubmit = async event => {
    event.preventDefault()
    if (!submit) return
    const button = event.target.querySelector('[type="submit"]')
    if (button?.disabled) return
    if (button) button.disabled = true
    $('#sheet-error').hidden = true
    try { await submit(new FormData(event.target)) }
    catch (error) { showError(error) }
    finally { if (button) button.disabled = false }
  }
  document.body.classList.add('modal-open')
  if (!dialog.open) dialog.showModal()
  dialog.querySelector(focus || '#sheet-title')?.focus({ preventScroll: true })
  $('.sheet-body').scrollTop = 0
}

export const submitButton = (label, extra = '') =>
  `<button class="btn primary" type="submit" ${extra}>${label}</button>`

export function confirmSheet(title, description, label, run, { back, danger = true } = {}) {
  sheet(title, `<p class="description">${description}</p>`,
    action('cancel', '돌아가기', 'neutral') +
      `<button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${label}</button>`,
    { submit: run, back })
  dialog.querySelector('[data-action="cancel"]').onclick = back || closeSheet
}

export function bindMoneyInputs() {
  for (const input of dialog.querySelectorAll('[data-money]')) {
    input.addEventListener('input', () => {
      const value = input.value
      const after = value.slice(input.selectionStart).replace(/[^\d]/g, '').length
      const digits = value.replace(/[^\d]/g, '')
      input.value = digits ? num(Number(digits)) : ''
      let pos = input.value.length, remaining = after
      while (pos > 0 && remaining) {
        pos--
        if (input.value[pos] !== ',') remaining--
      }
      input.setSelectionRange(pos, pos)
    })
  }
}
const field = (label, name, value, other = '') =>
  `<label class="field"><span>${label}</span><input name="${name}" value="${h(value)}" ${other}></label>`
const money = (label, name, value, placeholder = '0') =>
  field(label, name, value ? num(value) : '', `data-money inputmode="numeric" maxlength="14" placeholder="${h(placeholder)}"`)
const choices = (label, name, values, selected) =>
  `<label class="field"><span>${label}</span><select name="${name}">${values.map(([key, text]) => option(key, text, selected)).join('')}</select></label>`
const list = (id, values) =>
  `<datalist id="${id}">${[...new Set(values)].filter(Boolean).map(v => `<option value="${h(v)}"></option>`).join('')}</datalist>`
const value = (form, name) => String(form.get(name) ?? '').trim()

export function entryForm(row, ledger, { back, save, remove, preview = false }) {
  const editing = Boolean(row.id)
  const headline = preview ? '미리보기 수정' : editing ? '내역 수정' : '직접 입력'
  const categories = [...new Set([...CATEGORIES, '수입', '이체', row.category, ...ledger.entries.slice(-500).map(e => e.category)])]
    .filter(Boolean)
  const cards = ledger.cards.map(c => c.name)
  const aliases = [...cards, ...ledger.entries.slice(-500).map(e => e.card)]
  const body = `<fieldset class="types">
      <legend class="sr">거래 유형</legend>
      ${Object.entries(TYPES).map(([type, name]) =>
        `<label><input type="radio" name="type" value="${type}" ${row.type === type ? 'checked' : ''}><span>${name}</span></label>`).join('')}
    </fieldset>
    ${row.sample ? '<p class="hint">샘플 내역이에요. 샘플 삭제 시 함께 지워져요.</p>' : ''}
    <div class="form-grid">
      ${money('금액 (원)', 'amount', row.amount, row.currency === 'KRW' ? '0' : '미환산 시 비워 두기')}
      ${field('가맹점·내용', 'merchant', row.merchant, 'placeholder="샘플카페" maxlength="100"')}
      ${field('날짜', 'date', row.date, 'type="date" min="1900-01-01" max="9999-12-31"')}
      ${field('시간', 'time', row.time, 'type="time"')}
      ${choices('카테고리', 'category', [...categories.map(c => [c, c]), ['', '직접 입력…']], row.category)}
      ${field('결제수단 별명', 'card', row.card, 'list="aliases" placeholder="번호 없이 별명만" maxlength="40"')}
      ${list('aliases', aliases)}
      <div id="new-category" class="span-all" hidden>
        ${field('새 카테고리', 'custom', '', 'maxlength="80" placeholder="카테고리 이름"')}
      </div>
    </div>
    ${cards.length ? `<div class="card-chips" aria-label="내 카드 선택">${cards.map(name =>
      action('use-card', h(name), 'chip', name)).join('')}</div>` : ''}
    <details ${row.months || row.currency !== 'KRW' || row.memo ? 'open' : ''}>
      <summary>할부 · 해외 결제 · 메모 ${icon('down', 18)}</summary>
      <div class="form-grid">
        ${field('할부 개월', 'months', row.months || '', 'inputmode="numeric" maxlength="3" placeholder="일시불"')}
        ${field('통화', 'currency', row.currency, 'maxlength="3" list="currencies" autocapitalize="characters"')}
        ${list('currencies', ['KRW', 'USD', 'EUR', 'JPY', 'CNY', 'GBP', 'HKD', 'AUD', 'CAD', 'SGD', 'THB', 'VND'])}
        <div class="span-all" id="fx-field" ${row.currency === 'KRW' ? 'hidden' : ''}>
          ${field('원통화 금액', 'foreignAmount', row.foreignAmount || '', 'inputmode="decimal" placeholder="12.50"')}
          <p class="hint">원화 금액을 비우면 합계와 카드 실적에서 제외해요.</p>
        </div>
        <label class="field span-all"><span>메모</span><textarea name="memo" maxlength="500" rows="2" placeholder="필요한 내용만 남겨 주세요.">${h(row.memo)}</textarea></label>
      </div>
    </details>`
  const footer = (editing ? action('delete-entry', icon('trash', 18) + '삭제', 'danger-text') : '') +
    submitButton(preview ? '수정 적용' : editing ? '수정 저장' : '저장하기')
  sheet(headline, body, footer, {
    back, focus: !editing && !preview ? '[name="amount"]' : undefined,
    submit: async form => {
      const currency = value(form, 'currency').toUpperCase() || 'KRW'
      const updated = {
        ...row, type: value(form, 'type'), merchant: value(form, 'merchant'), card: value(form, 'card'),
        category: value(form, 'category') || value(form, 'custom'), currency,
        date: value(form, 'date'), time: value(form, 'time'), amount: parseAmount(value(form, 'amount') || 0),
        months: Number(value(form, 'months')), memo: value(form, 'memo'),
        foreignAmount: currency === 'KRW' ? 0 : parseAmount(value(form, 'foreignAmount')),
        invalidTime: false, warnings: []
      }
      const error = draftError(updated)
      if (error) throw new Error(error)
      await save(updated)
    }
  })
  const controls = $('#dialog-form').elements
  if (editing) dialog.querySelector('[data-action="delete-entry"]').onclick = remove
  bindMoneyInputs()
  const category = controls.namedItem('category')
  let automatic = !editing && row.category === inferCategory(row.merchant, row.type)
  const predict = () => {
    if (automatic) category.value = inferCategory(controls.namedItem('merchant').value, controls.namedItem('type').value)
  }
  controls.namedItem('merchant').oninput = predict
  category.onchange = () => {
    automatic = false
    $('#new-category').hidden = Boolean(category.value)
    if (!category.value) controls.namedItem('custom').focus()
  }
  controls.namedItem('currency').oninput = event => {
    $('#fx-field').hidden = ['', 'KRW'].includes(event.target.value.trim().toUpperCase())
  }
  for (const item of dialog.querySelectorAll('[name="type"]')) item.onchange = predict
  for (const item of dialog.querySelectorAll('[data-action="use-card"]')) item.onclick = () => {
    controls.namedItem('card').value = item.dataset.value
  }
}

export function walletForm(card, ledger, { save, remove }) {
  const editing = Boolean(card.id)
  const aliases = ledger.entries.map(e => e.card)
  sheet(editing ? '카드 수정' : '카드 추가', `<div class="form-grid">
    <div class="span-all">
      ${field('카드 별명', 'name', card.name, 'maxlength="40" list="aliases" placeholder="예시카드"')}
      ${list('aliases', aliases)}
      <p class="hint">결제수단과 같은 별명을 쓰면 실적이 연결돼요. 번호는 입력하지 마세요.</p>
    </div>
    <div class="span-all">${money('월 실적 목표 (원)', 'target', card.target, '목표 없음')}</div>
    ${choices('혜택 종류', 'rule', [['point', '적립'], ['discount', '할인']], card.rule)}
    ${field('혜택률 (%)', 'rate', card.rate || '', 'inputmode="decimal" maxlength="6" placeholder="1"')}
    <div class="span-all">${money('월 혜택 한도 (원)', 'cap', card.cap, '한도 없음')}</div>
    </div>
    ${editing ? '<p class="hint">별명을 바꾸면 연결된 거래의 결제수단도 함께 바뀌어요.</p>' : ''}`,
    (editing ? action('delete-card', icon('trash', 18) + '삭제', 'danger-text') : '') + submitButton('저장하기'),
    { submit: async form => {
      const updated = {
        ...card, name: value(form, 'name'), rule: value(form, 'rule'), rate: Number(value(form, 'rate')),
        target: parseAmount(value(form, 'target') || 0), cap: parseAmount(value(form, 'cap') || 0)
      }
      const error = cardError(updated, ledger.cards)
      if (error) throw new Error(error)
      await save(updated)
    } })
  if (editing) dialog.querySelector('[data-action="delete-card"]').onclick = remove
  bindMoneyInputs()
}
