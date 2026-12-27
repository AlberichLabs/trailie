/**
 * Extracts a JSON literal assigned to a variable in an inline script, eg. `window.Foo = {...};`
 *
 * Use it instead of evaluating the script: resort pages are untrusted, and `node:vm` is not a sandbox.
 *
 * @param {string} script text of the script
 * @param {string} prefix text that immediately precedes the literal, eg. `window.Foo = `
 * @returns parsed value or undefined if there is no such assignment
 */
export default function embeddedJson(script, prefix) {
  const at = script?.indexOf(prefix) ?? -1;
  if (at === -1) {
    return;
  }
  const start = at + prefix.length;
  const end = findEnd(script, start);
  return end === undefined ? undefined : JSON.parse(script.slice(start, end));
}

function findEnd(str, start) {
  let depth = 0;
  let inString = false;
  for (let i = start; i < str.length; i++) {
    const c = str[i];
    if (inString) {
      if (c === '\\') {
        i++;
      } else if (c === '"') {
        inString = false;
      }
    } else if (c === '"') {
      inString = true;
    } else if (c === '{' || c === '[') {
      depth++;
    } else if (c === '}' || c === ']') {
      depth--;
      if (depth === 0) {
        return i + 1;
      }
    }
  }
}
