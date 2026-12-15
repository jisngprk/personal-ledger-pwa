import { icon } from './icons.js'
import { $, sheet, submitButton, entryForm, showError } from './forms.js'
import { h, num, action, option, rowLabel } from './views.js'
import { parseMessages } from './parser.js'
import { decodeCSV, parseCSV, inspectSheet, mapRows, FIELDS, REQUIRED, MAX_BYTES } from './imports.js'
import { openWorkbook, UNZIP_MESSAGE } from './xlsx.js'
import { reviewRows } from './model.js'

export function readBytes(file, limit = MAX_BYTES) {
  if (file.size > limit) throw new Error(Math.floor(limit / 1024 / 1024) + 'MB 이하의 파일을 선택해 주세요.')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('파일을 읽지 못했어요. 다시 선택해 주세요.'))
    reader.onabort = () => reject(new Error('파일 읽기를 취소했어요.'))
    reader.readAsArrayBuffer(file)
  })
}

export function pasteSheet(context, text = '') {
  sheet('문자 붙여넣기', `<label class="field">
    <span>카드 문자 또는 앱 알림</span>
    <textarea name="message" rows="7" spellcheck="false" autocorrect="off" autocomplete="off"
      maxlength="60000" placeholder="[Web발신]&#10;예시카드 승인 12,500원 일시불&#10;12/03 13:20 가짜상점">${h(text)}</textarea>
    </label>
    <p class="hint">여러 건은 빈 줄이나 [Web발신]으로 구분해 주세요.</p>
    <div class="notice">${icon('lock', 18)}<span>이 기기에서만 분석해요. 문자 원문과 카드 뒷자리는 저장하지 않아요.</span></div>`,
    submitButton('분석하고 미리보기'), {
      focus: '[name="message"]',
      submit: form => {
        const input = String(form.get('message')).trim()
        if (!input) throw new Error('문자나 알림 내용을 붙여넣어 주세요.')
        const drafts = parseMessages(input)
        if (!drafts.length) throw new Error('분석할 문자가 없어요.')
        preview(context, drafts, { back: () => pasteSheet(context, input) })
      }
    })
}

const PAGE_SIZE = 30
function preview(context, drafts, options) {
  const { back, excluded = 0 } = options
  let page = 0
  function render(focusIndex) {
    const { rows, counts } = reviewRows(context.ledger.entries, drafts)
    const totalPages = Math.ceil(rows.length / PAGE_SIZE)
    const summary = [
      ['저장', counts.ready], ['중복', counts.duplicate], ['수정 필요', counts.invalid],
      ['선택 해제', counts.skipped], ['이체 제외', excluded]
    ].filter(([, n], i) => i === 0 || n).map(([label, n]) => label + ' ' + num(n) + '건').join(' · ')
    const entries = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
    const html = entries.map(({ row, status, error }, i) => {
      const index = page * PAGE_SIZE + i
      const warnings = [...(row.warnings || [])]
      const source = row.sourceRow ? row.sourceRow + '행 · ' : ''
      if (!row.amount && row.foreignAmount) warnings.push('원화 입력 전까지 합계에서 제외해요.')
      if (status === 'duplicate') warnings.unshift('이미 있는 거래예요. 저장에서 제외해요.')
      if (status === 'invalid') warnings.unshift(error)
      return `<div class="review-item ${status}">
        <label class="check-target">
          <input type="checkbox" data-include="${index}" aria-label="${index + 1}번째 내역 포함" ${row.skip ? '' : 'checked'}>
        </label>
        <button type="button" class="review-row" data-index="${index}">
          <span class="review-info">${rowLabel(row, true)}</span>
          ${warnings.length ? `<small class="warning">${source}${h(warnings.join(' '))}</small>` : ''}
        </button>
        ${icon('right', 18)}
      </div>`
    }).join('')
    const pager = totalPages > 1 ? `<div class="pager">
      <button type="button" data-page="-1" class="btn neutral" ${page ? '' : 'disabled'}>이전</button>
      <span>${page + 1} / ${totalPages}</span>
      <button type="button" data-page="1" class="btn neutral" ${page + 1 < totalPages ? '' : 'disabled'}>다음</button>
    </div>` : ''
    sheet('저장 전 확인', `<p class="review-summary">${summary}</p>
      <p class="hint">내역을 눌러 수정할 수 있어요. 중복과 선택 해제한 내역은 저장하지 않아요.</p>
      ${counts.invalid ? action('omit-invalid', '수정 필요한 ' + num(counts.invalid) + '건만 선택 해제', 'plain full') : ''}
      ${html || '<p class="description">저장할 행이 없어요. 이전 단계에서 이체 제외 설정을 확인해 주세요.</p>'}
      ${pager}`, submitButton(counts.invalid ? '수정하거나 선택을 해제해 주세요' : num(counts.ready) + '건 저장하기',
        counts.invalid || !counts.ready ? 'disabled' : ''), {
        back, wide: true, submit: () => context.save(drafts)
      })
    const omit = document.querySelector('[data-action="omit-invalid"]')
    if (omit) omit.onclick = () => {
      for (const { status, row } of rows) if (status === 'invalid') row.skip = true
      render()
    }
    for (const checkbox of document.querySelectorAll('[data-include]')) {
      checkbox.onchange = () => {
        const index = Number(checkbox.dataset.include)
        drafts[index].skip = !checkbox.checked
        render(index)
      }
    }
    for (const button of document.querySelectorAll('[data-index]')) {
      button.onclick = () => {
        const index = Number(button.dataset.index)
        entryForm(drafts[index], context.ledger, {
          preview: true, back: () => render(index),
          save: updated => { drafts[index] = { ...updated, skip: false }; render(index) }
        })
      }
    }
    for (const button of document.querySelectorAll('[data-page]')) {
      button.onclick = () => { page += Number(button.dataset.page); render() }
    }
    if (focusIndex !== undefined) {
      const item = document.querySelector(`[data-index="${focusIndex}"]`)
      item?.scrollIntoView({ block: 'nearest' })
      item?.focus({ preventScroll: true })
    }
  }
  render()
}

function fieldSelect(field, s) {
  const label = FIELDS[field]
  const selected = s.mapping[field]
  const options = s.headers.map((name, i) =>
    option(i, (i + 1) + '. ' + name.slice(0, 50), selected)).join('')
  const example = String(s.data[0]?.[selected] ?? '').slice(0, 60)
  return `<label class="field">
    <span>${label}${REQUIRED.includes(field) ? ' *' : ''}</span>
    <select name="${field}" data-column="${field}">${option(-1, '선택 안 함', selected)}${options}</select>
    <small data-example="${field}">${h(example)}</small>
  </label>`
}
function mapSheet(context, file, sheetIndex, table, spec = inspectSheet(table)) {
  const workbook = file.workbook
  const detected = spec.bank
  const sheetOptions = workbook?.names.map((name, index) => option(index, name, sheetIndex)).join('')
  const headerOptions = table.slice(0, 20).map((row, i) =>
    option(i, (i + 1) + '행 · ' + row.slice(0, 3).join(' / ').slice(0, 45), spec.index)).join('')
  const mainFields = ['date', 'amount', 'merchant', 'card', 'category', 'type']
  const otherFields = Object.keys(FIELDS).filter(field => !mainFields.includes(field))
  const sign = spec.sign || (detected ? 'negative' : 'positive')
  sheet('파일 가져오기', `<div class="file-status">
      ${icon('file', 20)}<strong>${detected ? '뱅크샐러드 형식' : '일반 ' + (workbook ? 'XLSX' : 'CSV')}</strong>
      <span>${num(spec.data.length)}행</span></div>
    <div class="form-grid">
      ${workbook ? `<label class="field"><span>시트 선택</span><select id="worksheet">${sheetOptions}</select></label>` :
      `<label class="field"><span>인코딩</span><select id="encoding">
        ${option('utf-8', 'UTF-8', file.encoding)}${option('euc-kr', 'EUC-KR', file.encoding)}
      </select></label>`}
      <label class="field"><span>제목 행</span><select id="header-row">
        ${option(-1, '제목 행 없음', spec.index)}${headerOptions}</select></label>
    </div>
    ${!spec.data.length ? '<p class="warning">읽을 행이 없어요. 시트와 제목 행을 확인해 주세요.</p>' : ''}
    <h3 class="section-heading">열 연결</h3>
    <p class="hint">각 열의 첫 값을 보고 연결을 확인해 주세요. * 표시는 필수예요.</p>
    <div class="form-grid columns">${mainFields.map(field => fieldSelect(field, spec)).join('')}</div>
    <details><summary>시간 · 소분류 · 화폐 · 메모 등 ${icon('down', 18)}</summary>
      <div class="form-grid columns">${otherFields.map(field => fieldSelect(field, spec)).join('')}</div>
    </details>
    <label class="field sign-field"><span>타입이 없을 때 금액 부호</span><select name="sign">
      ${option('negative', '음수는 지출, 양수는 수입', sign)}
      ${option('positive', '양수는 지출, 음수는 취소', sign)}
      ${option('all', '부호와 관계없이 모두 지출', sign)}
    </select></label>
    <label class="check-row"><input type="checkbox" name="exclude" ${spec.excludeTransfers === false ? '' : 'checked'}>이체 내역 제외</label>
    <p class="hint">연도가 없으면 올해로, 원화 금액이 없는 외화는 원통화로 표시해요.</p>`,
    submitButton('미리보기', spec.data.length ? '' : 'disabled'), { wide: true, submit: form => {
      spec.sign = form.get('sign')
      spec.excludeTransfers = form.has('exclude')
      const { drafts, excluded } = mapRows(spec.data, spec.mapping, {
        bank: detected, sign: spec.sign, excludeTransfers: spec.excludeTransfers,
        date1904: workbook?.date1904, offset: spec.index + 1
      })
      preview(context, drafts, { excluded, back: () => mapSheet(context, file, sheetIndex, table, spec) })
    } })
  for (const select of document.querySelectorAll('[data-column]')) select.onchange = () => {
    const field = select.dataset.column
    spec.mapping[field] = Number(select.value)
    $(`[data-example="${field}"]`).textContent = String(spec.data[0]?.[select.value] ?? '').slice(0, 60)
  }
  $('#header-row').onchange = event => mapSheet(context, file, sheetIndex, table, inspectSheet(table, event.target.value))
  if (workbook) {
    $('#worksheet').onchange = async event => {
      const select = event.target
      const submit = $('#dialog-form [type="submit"]')
      const newIndex = Number(select.value)
      select.disabled = submit.disabled = true
      try {
        const rows = await workbook.read(newIndex)
        if (select.isConnected) mapSheet(context, file, newIndex, rows)
      } catch (error) {
        if (!select.isConnected) return
        select.value = sheetIndex
        select.disabled = false
        submit.disabled = !spec.data.length
        showError(error)
      }
    }
  } else {
    $('#encoding').onchange = event => {
      try {
        const { text, encoding } = decodeCSV(file.buffer, event.target.value)
        mapSheet(context, { ...file, encoding }, -1, parseCSV(text))
      } catch (error) {
        event.target.value = file.encoding
        showError(error)
      }
    }
  }
}

export async function importFile(context, selected) {
  sheet('파일 가져오기', '<p class="description" id="reading">기기에서 파일을 읽고 있어요…</p>', action('close', '취소', 'neutral'))
  const marker = $('#reading')
  try {
    if (/\.zip$/i.test(selected.name)) throw new Error(UNZIP_MESSAGE)
    if (!/\.(?:csv|tsv|xlsx)$/i.test(selected.name)) throw new Error('CSV 또는 XLSX 형식으로 저장한 뒤 선택해 주세요.')
    const buffer = await readBytes(selected)
    if (!marker.isConnected) return
    if (/\.xlsx$/i.test(selected.name)) {
      const workbook = await openWorkbook(buffer)
      const table = await workbook.read(workbook.selected)
      if (marker.isConnected) mapSheet(context, { workbook }, workbook.selected, table)
    } else {
      const { text, encoding } = decodeCSV(buffer)
      mapSheet(context, { buffer, encoding }, -1, parseCSV(text))
    }
  } catch (error) {
    if (marker.isConnected) {
      marker.textContent = '파일을 열 수 없어요.'
      showError(error)
    }
  }
}
