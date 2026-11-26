import { compareEntries, parseCurl } from './curl.mjs';
import { diffCharacters } from './character-diff.mjs';

const sections = [
  ['request', 'Запрос'],
  ['query', 'Параметры URL'],
  ['headers', 'Заголовки'],
  ['cookies', 'Cookies'],
  ['body', 'Тело запроса'],
  ['options', 'Параметры cURL'],
];

const sides = ['left', 'right'];
const inputs = sides.map(side => ({
  input: document.getElementById(side + '-input'),
  error: document.getElementById(side + '-error'),
  clear: document.querySelector('[data-clear="' + side + '"]'),
}));
const output = document.getElementById('comparison');
const summary = document.getElementById('summary');
const fieldHint = document.getElementById('field-hint');
const example = document.getElementById('example');
const fieldDialog = document.getElementById('field-diff');
const fieldName = document.getElementById('field-diff-name');
const fieldNote = document.getElementById('field-diff-note');
const fieldValues = sides.map(side => document.getElementById('field-' + side));
const marks = {
  changed: ['~', 'Изменено'],
  removed: ['−', 'Только в A'],
  added: ['+', 'Только в B'],
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function read({ input, error, clear }) {
  const text = input.value.trim();
  let result;
  let message = '';
  if (text) {
    try {
      result = parseCurl(text);
    } catch (problem) {
      message = problem.message;
    }
  }
  clear.hidden = !input.value;
  error.hidden = !message;
  error.textContent = message;
  input.setAttribute('aria-invalid', String(Boolean(message)));
  return result;
}

function renderFieldValue(entry, parts, change, container) {
  const special = entry?.type === 'suppressed' ? 'Заголовок отключён'
    : entry?.type === 'bare' ? 'Параметр без значения' : '';
  if (!entry || special || !entry.value) {
    container.replaceChildren(element('p', 'field-empty', special || (entry ? 'Пустое значение' : 'Нет параметра')));
    return;
  }

  const value = element('pre', 'field-value');
  value.dir = 'auto';
  for (const { kind, text } of parts) {
    if (kind === 'equal') value.append(text);
    if (kind !== change) continue;

    const highlight = element(kind === 'removed' ? 'del' : 'ins', kind);
    // Give whitespace-only changes a visible marker and preserve the value when copied.
    if (/^[ \t\r\n]{1,64}$/.test(text)) {
      for (const whitespace of text.match(/\r\n|[ \t\r\n]/g)) {
        const marker = element('span', 'diff-whitespace', whitespace);
        marker.dataset.symbol = whitespace === ' ' ? '·' : whitespace === '\t' ? '⇥' : '↵';
        highlight.append(marker);
      }
    } else {
      highlight.textContent = text;
    }
    value.append(highlight);
  }
  container.replaceChildren(value);
}

function openField(row, section) {
  const { left, right, status } = row;
  const before = left?.value ?? '';
  const after = right?.value ?? '';
  const { parts, exact } = diffCharacters(before, after);
  fieldName.textContent = section + ' / ' + ((left ?? right).name || '""');
  fieldNote.textContent = !exact ? 'Значения сильно различаются. Средняя часть показана как один изменённый фрагмент.'
    : !status ? 'Значения совпадают.'
    : left && right && before === after ? 'Текст совпадает. Отличается тип значения.' : '';
  fieldNote.hidden = !fieldNote.textContent;
  renderFieldValue(left, parts, 'removed', fieldValues[0]);
  renderFieldValue(right, parts, 'added', fieldValues[1]);
  fieldDialog.showModal();
}

function cell(entry, status, side, select) {
  const node = element('div', 'result-cell');
  node.append(element('span', 'visually-hidden', side === 'left' ? 'Запрос A. ' : 'Запрос B. '));
  if (!entry) {
    if (status) node.append(element('span', 'missing', 'Нет параметра'));
    return node;
  }
  if (status) {
    node.classList.add(status);
    const [symbol, label] = marks[status];
    const mark = element('span', 'row-mark', symbol);
    mark.setAttribute('aria-hidden', 'true');
    node.append(mark, element('span', 'visually-hidden', label + '. '));
  }
  const list = element('dl', 'entry');
  const value = entry.type === 'suppressed' ? '(отключён)'
    : entry.type === 'bare' ? '(без значения)' : entry.value || '""';
  const name = entry.name || '""';
  const term = element('dt');
  if (select) {
    const button = element('button', 'field-button', name);
    button.type = 'button';
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', select);
    term.append(button);
  } else {
    term.textContent = name;
  }
  list.append(term, element('dd', '', value));
  node.append(list);
  return node;
}

function refresh() {
  const [left, right] = inputs.map(read);
  const active = Boolean(left && right);
  fieldHint.hidden = !active;
  example.disabled = inputs.some(({ input }) => input.value.trim());
  const content = document.createDocumentFragment();
  const counts = { changed: 0, removed: 0, added: 0 };

  for (const [id, title] of sections) {
    const rows = compareEntries(left?.[id] ?? [], right?.[id] ?? [], active);
    if (!rows.length) continue;

    const section = element('section', 'result-section');
    section.append(element('h3', 'section-heading', title));
    for (const row of rows) {
      if (row.status) counts[row.status] += 1;
      const pair = element('div', 'pair result-pair');
      const select = active ? () => openField(row, title) : null;
      for (const side of sides) pair.append(cell(row[side], row.status, side, select));
      section.append(pair);
    }
    content.append(section);
  }
  output.replaceChildren(content);

  const total = counts.changed + counts.removed + counts.added;
  summary.textContent = active
    ? total
      ? 'Изменено: ' + counts.changed + ' · Только в A: ' + counts.removed + ' · Только в B: ' + counts.added
      : 'Различий в разобранных параметрах нет.'
    : left || right
      ? 'Вставьте второй корректный cURL, чтобы подсветить различия.'
      : 'Вставьте cURL в одно из полей, чтобы увидеть параметры.';
}

document.getElementById('close-field-diff').addEventListener('click', () => fieldDialog.close());

for (const { input, clear } of inputs) {
  input.addEventListener('input', refresh);
  clear.addEventListener('click', () => {
    input.value = '';
    refresh();
    input.focus();
  });
}

example.addEventListener('click', () => {
  inputs[0].input.value = [
    "curl 'https://api.example.com/items?limit=10&sort=recent'",
    "  -H 'Accept: application/json'",
    "  -H 'Content-Type: application/json'",
    "  -b 'theme=light'",
    "  --data-raw '{\"filters\":{\"available\":true},\"locale\":\"ru\"}'",
  ].join(' \\\n');
  inputs[1].input.value = [
    "curl 'https://api.example.com/items?limit=25&page=2'",
    "  -H 'Accept: application/json'",
    "  -H 'Content-Type: application/json'",
    "  -H 'X-Client: web'",
    "  -b 'theme=dark'",
    "  --data-raw '{\"locale\":\"ru\",\"filters\":{\"available\":false}}'",
  ].join(' \\\n');
  refresh();
  inputs[0].input.focus();
});

refresh();
