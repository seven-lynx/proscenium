import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';
const { server, port } = await startServer(0);
const b = await launch({ width: 1440, height: 900, dpr: 1 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await b.navigate(`http://127.0.0.1:${port}/interval/one`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2600);
  await b.cdp.evaluate('window.__IV__.visit("one"); window.__IV__.visit("two"); window.__IV__.navigate("two")');
  await sleep(1000);
  console.log(await b.cdp.evaluate(`(() => {
    const h = document.querySelector('h1');
    const s = getComputedStyle(h);
    return {
      focus: document.activeElement === h,
      active: document.activeElement.id,
      matchesFocus: h.matches(':focus'),
      matchesVisible: h.matches(':focus-visible'),
      outline: s.outlineStyle + ' ' + s.outlineWidth + ' ' + s.outlineColor,
      sheetRules: [...document.styleSheets[0].cssRules].map((r) => r.selectorText).filter((t) => t && t.includes('h1')).slice(0, 5),
      css: [...document.styleSheets[0].cssRules].filter((r) => r.selectorText === 'h1:focus').map((r) => r.cssText),
    };
  })()`));
} finally { await b.close(); server.close(); }
