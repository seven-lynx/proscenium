import { readFileSync } from 'node:fs';
import path from 'node:path';
import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';
const { server, port } = await startServer(0);
const b = await launch({ width: 1440, height: 900, dpr: 1.75 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await b.navigate(`http://127.0.0.1:${port}/interval/one`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2600);
  const axeSource = readFileSync(path.join(process.cwd(), 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
  await b.cdp.evaluate(axeSource, { awaitPromise: false });
  const axe = await b.cdp.evaluate(`axe.run(document).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0,3).map((n) => ({ target: n.target, html: n.html.slice(0,120), summary: n.failureSummary })) })))`);
  console.log(JSON.stringify(axe, null, 1));
  await b.cdp.evaluate('document.activeElement.blur(); document.body.tabIndex = -1; document.body.focus();');
  for (let i = 0; i < 12; i++) {
    await b.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await b.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(40);
    console.log(i, await b.cdp.evaluate(`(() => { const e = document.activeElement; return [e.tagName, e.className, (e.getAttribute('aria-label')||e.textContent||'').trim().slice(0,30), getComputedStyle(e).outlineStyle, getComputedStyle(e).outlineWidth]; })()`));
  }
} finally { await b.close(); server.close(); }
