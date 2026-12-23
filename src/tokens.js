// Read CSS custom properties from an element's computed style, without touching the DOM API
// directly. `names` is a string or array; keys are kept as passed, `--` is added for lookup.

export function readCssTokens(names, root = undefined) {
  const list = Array.isArray(names) ? names : names == null ? [] : [names];
  const doc = root?.ownerDocument ?? globalThis.document;
  const target = root ?? doc?.documentElement ?? null;
  const view = doc?.defaultView ?? globalThis;
  let style = null;
  try {
    if (target && typeof view?.getComputedStyle === 'function') style = view.getComputedStyle(target);
  } catch {
    style = null;
  }
  const values = {};
  for (const name of list) {
    if (typeof name !== 'string' || name === '') continue;
    const property = name.startsWith('--') ? name : `--${name}`;
    let value = '';
    try {
      value = style?.getPropertyValue?.(property) ?? '';
    } catch {
      value = '';
    }
    values[name] = String(value).trim();
  }
  return values;
}
