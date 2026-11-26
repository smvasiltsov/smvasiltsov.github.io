const segmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

function characters(value) {
  return segmenter
    ? Array.from(segmenter.segment(value), item => item.segment)
    : Array.from(value);
}

// Myers' shortest edit script. Limit the trace so unrelated long values
// cannot use quadratic time and memory on the browser's main thread.
function middleDiff(left, right) {
  const maxDistance = Math.min(left.length + right.length, 1024);
  const offset = maxDistance + 1;
  const furthest = new Int32Array(2 * offset + 1);
  const trace = [];

  for (let distance = 0; distance <= maxDistance; distance += 1) {
    for (let diagonal = -distance; diagonal <= distance; diagonal += 2) {
      const index = offset + diagonal;
      let x = comesFromInsertion(furthest, offset, diagonal, distance)
        ? furthest[index + 1] : furthest[index - 1] + 1;
      let y = x - diagonal;
      while (x < left.length && y < right.length && left[x] === right[y]) {
        x += 1;
        y += 1;
      }
      furthest[index] = x;
      if (x >= left.length && y >= right.length) {
        return backtrack(left, right, trace, offset);
      }
    }
    trace.push(furthest.slice());
  }
  return null;
}

function comesFromInsertion(furthest, offset, diagonal, distance) {
  const index = offset + diagonal;
  return diagonal === -distance || (diagonal !== distance && furthest[index - 1] < furthest[index + 1]);
}

function backtrack(left, right, trace, offset) {
  const reversed = [];
  let x = left.length;
  let y = right.length;

  for (let distance = trace.length; distance > 0; distance -= 1) {
    const previous = trace[distance - 1];
    const diagonal = x - y;
    const inserted = comesFromInsertion(previous, offset, diagonal, distance);
    const previousDiagonal = diagonal + (inserted ? 1 : -1);
    const previousX = previous[offset + previousDiagonal];
    const previousY = previousX - previousDiagonal;
    const equalLength = Math.min(x - previousX, y - previousY);

    if (equalLength) reversed.push({ kind: 'equal', text: left.slice(x - equalLength, x).join('') });
    reversed.push(inserted
      ? { kind: 'added', text: right[previousY] }
      : { kind: 'removed', text: left[previousX] });
    x = previousX;
    y = previousY;
  }
  if (x) reversed.push({ kind: 'equal', text: left.slice(0, x).join('') });
  return reversed.reverse();
}

export function diffCharacters(before, after) {
  if (before === after) return { parts: [{ kind: 'equal', text: before }], exact: true };

  const left = characters(before);
  const right = characters(after);
  let start = 0;
  let leftEnd = left.length;
  let rightEnd = right.length;
  while (start < leftEnd && start < rightEnd && left[start] === right[start]) start += 1;
  while (start < leftEnd && start < rightEnd && left[leftEnd - 1] === right[rightEnd - 1]) {
    leftEnd -= 1;
    rightEnd -= 1;
  }

  const oldMiddle = left.slice(start, leftEnd);
  const newMiddle = right.slice(start, rightEnd);
  const bothChanged = oldMiddle.length > 0 && newMiddle.length > 0;
  const middle = bothChanged ? middleDiff(oldMiddle, newMiddle) : null;
  const parts = [];
  const append = (kind, text) => {
    if (!text) return;
    const previous = parts.at(-1);
    if (previous?.kind === kind) previous.text += text;
    else parts.push({ kind, text });
  };

  append('equal', left.slice(0, start).join(''));
  if (middle) {
    for (const { kind, text } of middle) append(kind, text);
  } else {
    append('removed', oldMiddle.join(''));
    append('added', newMiddle.join(''));
  }
  append('equal', left.slice(leftEnd).join(''));
  return { parts, exact: !bothChanged || middle !== null };
}
