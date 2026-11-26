const shortOptions = {
  X: 'request', H: 'header', b: 'cookie', d: 'data', F: 'form', u: 'user',
  A: 'user-agent', e: 'referer', G: 'get', I: 'head', T: 'upload-file',
  L: 'location', k: 'insecure', s: 'silent', S: 'show-error',
  o: 'output', i: 'include', v: 'verbose', w: 'write-out', x: 'proxy',
  m: 'max-time', c: 'cookie-jar', O: 'remote-name', f: 'fail',
};

const valueOptions = new Set([
  'request', 'url', 'header', 'cookie', 'data', 'data-ascii', 'data-raw',
  'data-binary', 'data-urlencode', 'json', 'form', 'form-string', 'user',
  'user-agent', 'referer', 'upload-file', 'url-query', 'oauth2-bearer',
  'output', 'write-out', 'proxy', 'proxy-user', 'proxy-header', 'max-time',
  'connect-timeout', 'cookie-jar', 'resolve', 'connect-to', 'retry', 'cacert',
  'cert', 'key', 'request-target', 'range', 'max-redirs',
]);

const dataOptions = new Set(['data', 'data-ascii', 'data-raw', 'data-binary', 'data-urlencode', 'json']);

function ansiEscape(source, index) {
  const rest = source.slice(index);
  const escapes = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '"': '"', "'": "'", '\\': '\\', '?': '?' };
  if (Object.hasOwn(escapes, rest[0])) return [escapes[rest[0]], 1];
  const hex = rest.match(/^(?:x([\da-f]{1,2})|u([\da-f]{1,4})|U([\da-f]{1,8}))/i);
  const octal = rest.match(/^[0-7]{1,3}/);
  if (hex) {
    const value = parseInt(hex[1] ?? hex[2] ?? hex[3], 16);
    return [value <= 0x10ffff ? String.fromCodePoint(value) : '\ufffd', hex[0].length];
  }
  if (octal) return [String.fromCharCode(parseInt(octal[0], 8) % 256), octal[0].length];
  return ['\\', 0];
}

const doubleQuoteEscapes = '\\"$`';

function tokenize(source) {
  const windows = /^\s*curl(?:\.exe)?(?:\s|$)/i.test(source)
    && (/\^(?: *\r?\n|")/.test(source) || /^\s*curl\.exe\b/i.test(source));
  if (windows) source = source.replace(/\^ *\r?\n/g, '').replace(/\^([^\n])/g, '$1');

  const tokens = [];
  let word = '';
  let quote = '';
  let started = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (!quote && /\s/.test(char)) {
      if (started) tokens.push(word);
      started = false;
      word = '';
      continue;
    }

    if (char === '\\' && quote !== "'") {
      if (windows) {
        const slashes = source.slice(i).match(/^\\+/)[0].length;
        if (source[i + slashes] === '"') {
          word += '\\'.repeat(Math.floor(slashes / 2));
          if (slashes % 2) {
            word += '"';
          } else {
            quote = quote ? '' : '"';
          }
          started = true;
          i += slashes;
          continue;
        }
      } else if (next === '\n' && quote !== 'ansi') {
        i += 1;
        continue;
      } else if (quote === 'ansi' && next !== undefined) {
        const [value, consumed] = ansiEscape(source, i + 1);
        word += value;
        i += consumed;
        continue;
      } else if (next && (!quote || doubleQuoteEscapes.includes(next))) {
        word += next;
        started = true;
        i += 1;
        continue;
      }
    }

    started = true;
    if (quote && char === (quote === 'ansi' ? "'" : quote)) {
      quote = '';
    } else if (!quote && (char === '"' || (!windows && char === "'"))) {
      quote = char;
    } else if (!windows && !quote && char === '$' && next === "'") {
      quote = 'ansi';
      i += 1;
    } else {
      word += char;
    }
  }
  if (quote) throw new Error('Проверьте кавычки в команде.');
  if (started) tokens.push(word);
  return tokens;
}

function readOptions(tokens) {
  const options = [];
  const urls = [];
  let positional = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (positional || token === '-' || !token.startsWith('-')) {
      urls.push(token);
      continue;
    }
    if (token === '--') {
      positional = true;
      continue;
    }

    const read = (name, inline) => {
      if (name === 'next' || name === 'config' || name === 'K') {
        throw new Error('Вставьте команду для одного запроса без --next и файлов конфигурации.');
      }
      const takesValue = valueOptions.has(name);
      const value = inline ?? (takesValue ? tokens[++i] : '');
      if (value === undefined) throw new Error('Укажите значение для --' + name + '.');
      if (name === 'url') urls.push(value);
      else options.push([name, value]);
    };

    if (token.startsWith('--')) {
      const equal = token.indexOf('=');
      read(token.slice(2, equal === -1 ? undefined : equal), equal === -1 ? undefined : token.slice(equal + 1));
      continue;
    }
    for (let j = 1; j < token.length; j += 1) {
      const name = shortOptions[token[j]] ?? token[j];
      const takesValue = valueOptions.has(name);
      read(name, takesValue ? token.slice(j + 1) || undefined : undefined);
      if (takesValue) break;
    }
  }
  if (urls.length !== 1) throw new Error('Укажите один URL запроса в команде cURL.');
  return { options, url: urls[0] };
}

function addPairs(text, separator, add, decode = value => value, keepBare = false) {
  for (const part of text.split(separator)) {
    if (!part || !part.trim()) continue;
    const equal = part.indexOf('=');
    const key = decode(equal < 0 ? part : part.slice(0, equal));
    const value = equal < 0 ? '' : decode(part.slice(equal + 1));
    add(key, value, key, keepBare && equal < 0 ? 'bare' : 'text');
  }
}

function jsonEntries(value, add, path = '$') {
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value);
    if (fields.length) {
      for (const [key, field] of fields) {
        const suffix = Array.isArray(value) ? '[' + key + ']'
          : /^[a-z_$][\w$]*$/i.test(key) ? '.' + key : '[' + JSON.stringify(key) + ']';
        jsonEntries(field, add, path + suffix);
      }
      return;
    }
  }
  add(path, JSON.stringify(value), path, 'json');
}

function dataPart(option, value) {
  if (option !== 'data-urlencode') {
    return { value, file: option !== 'data-raw' && value.startsWith('@') };
  }
  const equal = value.indexOf('=');
  if (equal < 0 && value.includes('@')) return { value, file: true };
  const prefix = equal > 0 ? value.slice(0, equal + 1) : '';
  return { value: prefix + encodeURIComponent(value.slice(equal + 1)), file: false };
}

function decodeQuery(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

export function parseCurl(source) {
  const tokens = tokenize(source.replace(/\r\n/g, '\n'));
  if (!/^(?:.*[/\\])?curl(?:\.exe)?$/i.test(tokens.shift() ?? '')) {
    throw new Error('Вставьте команду, которая начинается с curl.');
  }
  const { options, url } = readOptions(tokens);
  const target = /^([\w+.-]+:\/\/)?([^/?#]+)([^?#]*)(?:\?([^#]*))?(?:#.*)?$/.exec(url);
  if (!target || /\s/.test(url)) throw new Error('Проверьте URL запроса.');
  const [, scheme, authority, path, query] = target;
  const protocol = scheme ?? (authority.startsWith('ftp.') ? 'ftp://' : 'http://');

  const sections = { request: [], query: [], headers: [], cookies: [], body: [], options: [] };
  const add = section => (name, value, key = name, type = 'text') => sections[section].push({ key, name, value, type });
  const header = add('headers');
  const cookie = add('cookies');
  const body = add('body');
  const queryParam = add('query');
  const other = add('options');
  const parts = [];
  const forms = [];
  let method;
  let get = false;
  let head = false;
  let upload;
  let contentType = '';
  let json = false;

  addPairs(query ?? '', '&', queryParam, decodeQuery, true);
  const addCookies = value => addPairs(value, ';', (name, entry) => cookie(name.trim(), entry), value => value);
  const addHeader = (name, value, type = 'text') => {
    const key = name.toLowerCase();
    if (key === 'cookie' && value && type === 'text') {
      addCookies(value);
    } else {
      if (key === 'content-type') contentType = value;
      header(name, value, key, type);
    }
  };

  for (const [name, value] of options) {
    if (dataOptions.has(name)) {
      parts.push(dataPart(name, value));
      if (name === 'json') json = true;
      continue;
    }
    switch (name) {
      case 'request': method = value; break;
      case 'get': get = true; break;
      case 'head': head = true; break;
      case 'header': {
        const colon = value.indexOf(':');
        if (value.startsWith('@')) header('Файл заголовков', value);
        else if (colon < 0 && value.endsWith(';')) addHeader(value.slice(0, -1), '');
        else if (colon < 0) throw new Error('Заголовок должен содержать двоеточие.');
        else {
          const field = value.slice(0, colon).trim();
          const entry = value.slice(colon + 1).trim();
          addHeader(field, entry, entry ? 'text' : 'suppressed');
        }
        break;
      }
      case 'cookie':
        if (value.includes('=')) addCookies(value);
        else if (value) cookie('Файл cookies', value);
        break;
      case 'user-agent': addHeader('User-Agent', value); break;
      case 'referer': addHeader('Referer', value); break;
      case 'form':
      case 'form-string': forms.push({ value, literal: name === 'form-string' }); break;
      case 'upload-file': upload = value; break;
      case 'url-query': {
        const part = value.startsWith('+') ? { value: value.slice(1) } : dataPart('data-urlencode', value);
        if (part.file) queryParam('Файл', part.value, 'Файл', 'file');
        else addPairs(part.value, '&', queryParam, decodeQuery, true);
        break;
      }
      default: other('--' + name, value);
    }
  }

  const request = add('request');
  request('Метод', method ?? (head ? 'HEAD' : get ? 'GET' : upload !== undefined ? 'PUT' : parts.length || forms.length ? 'POST' : 'GET'));
  request('URL', protocol.toLowerCase() + authority + (path || '/'));

  if (json) {
    if (!sections.headers.some(entry => entry.key === 'content-type')) addHeader('Content-Type', 'application/json');
    if (!sections.headers.some(entry => entry.key === 'accept')) addHeader('Accept', 'application/json');
  }

  if (upload !== undefined) body('Файл загрузки', upload);
  for (const field of forms) {
    const equal = field.value.indexOf('=');
    const name = equal < 0 ? 'Поле формы' : field.value.slice(0, equal);
    const value = equal < 0 ? field.value : field.value.slice(equal + 1);
    body(name, value, name, !field.literal && /^[@<]/.test(value) ? 'file' : 'text');
  }
  if (parts.length) {
    const hasFiles = parts.some(part => part.file);
    const text = parts.map(part => part.value).join(json ? '' : '&');
    if (hasFiles) {
      for (const part of parts) {
        const addPart = get ? queryParam : body;
        if (get && !part.file) addPairs(part.value, '&', addPart, decodeQuery, true);
        else addPart(part.file ? 'Файл' : 'Данные', part.value, part.file ? 'Файл' : 'Данные', part.file ? 'file' : 'text');
      }
    } else if (get) {
      addPairs(text, '&', queryParam, decodeQuery, true);
    } else {
      let parsedJson;
      if (json || /(?:\/|\+)json\b/i.test(contentType) || /^\s*[[{]/.test(text)) {
        try { parsedJson = JSON.parse(text); } catch { /* Keep the literal body. */ }
      }
      if (parsedJson !== undefined) jsonEntries(parsedJson, body);
      else if (/^application\/x-www-form-urlencoded\b/i.test(contentType)
        || (!contentType && options.some(([name]) => ['data', 'data-ascii', 'data-urlencode', 'data-raw'].includes(name)) && /^[^=&\s]+=/u.test(text))) {
        addPairs(text, '&', body, decodeQuery, true);
      } else body('Данные', text);
    }
  }
  return sections;
}

export function compareEntries(left, right, active) {
  const groups = new Map();
  for (const [side, entries] of [['left', left], ['right', right]]) {
    for (const entry of entries) {
      if (!groups.has(entry.key)) groups.set(entry.key, { left: [], right: [] });
      groups.get(entry.key)[side].push(entry);
    }
  }
  const rows = [];
  for (const group of groups.values()) {
    const matches = new Map();
    for (const [index, entry] of group.right.entries()) {
      const signature = JSON.stringify([entry.type, entry.value]);
      if (!matches.has(signature)) matches.set(signature, []);
      matches.get(signature).push(index);
    }
    const used = new Set();
    const paired = group.left.map(entry => {
      const signature = JSON.stringify([entry.type, entry.value]);
      const indices = matches.get(signature);
      const index = indices?.pop();
      if (index !== undefined) used.add(index);
      return [entry, index];
    });
    const remaining = group.right.filter((_, index) => !used.has(index));
    let next = 0;
    for (const [entry, index] of paired) {
      if (index !== undefined) {
        rows.push({ left: entry, right: group.right[index], status: '' });
      } else {
        const counterpart = remaining[next++];
        rows.push({ left: entry, right: counterpart, status: !active ? '' : counterpart ? 'changed' : 'removed' });
      }
    }
    for (const entry of remaining.slice(next)) {
      rows.push({ right: entry, status: active ? 'added' : '' });
    }
  }
  return rows;
}
