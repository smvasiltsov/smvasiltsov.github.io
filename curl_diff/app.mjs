import { compareEntries, parseCurl } from './curl.mjs';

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
const example = document.getElementById('example');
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

function cell(entry, status, side) {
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
  list.append(element('dt', '', entry.name || '""'), element('dd', '', value));
  node.append(list);
  return node;
}

function refresh() {
  const [left, right] = inputs.map(read);
  const active = Boolean(left && right);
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
      for (const side of sides) pair.append(cell(row[side], row.status, side));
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
