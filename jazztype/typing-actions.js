// Translate browser editing events into musical intentions without stealing
// navigation shortcuts such as Tab, arrows, or Command/Control combinations.
function insertedText(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  return after.slice(start, newEnd);
}

export function classifyInput(event, before = '', after = '') {
  const inputType = event.inputType || '';
  const text = typeof event.data === 'string' && event.data ? event.data : insertedText(before, after);

  if (inputType === 'historyUndo') return { kind: 'undo', text: '' };
  if (inputType === 'historyRedo') return { kind: 'redo', text: '' };
  if (inputType.startsWith('delete')) return { kind: 'delete', text: '' };
  if (after.length < before.length && !text) return { kind: 'delete', text: '' };
  if (/^insertFrom(Paste|Drop|Yank)/u.test(inputType)) return { kind: 'paste', text };
  if (inputType === 'insertLineBreak' || inputType === 'insertParagraph' || /[\r\n]/u.test(text)) return { kind: 'enter', text };
  if (/\s/u.test(text)) return { kind: 'space', text };
  if (/\p{Lu}|\p{Lt}/u.test(text)) return { kind: 'uppercase', text };
  if (/\p{N}/u.test(text)) return { kind: 'number', text };
  if (/[.!?…]/u.test(text)) return { kind: 'stop', text };
  if (/[,;:]/u.test(text)) return { kind: 'comma', text };
  if (/\p{P}|\p{S}/u.test(text)) return { kind: 'symbol', text };
  return { kind: 'letter', text };
}
