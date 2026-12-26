import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';
const { server, port } = await startServer(0);
const b = await launch({ width: 1440, height: 900, dpr: 1.75 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await b.navigate(`http://127.0.0.1:${port}/interval/two`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(3000);
  await b.cdp.evaluate(`(() => {
    const s = document.createElement('style');
    s.textContent = '*{transition:none!important}';
    document.head.appendChild(s);
  })()`);
  await b.cdp.evaluate(`(() => { window.__PERF__ = { events: [] }; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__PERF__.events.push({ name: e.name, duration: e.duration, start: e.startTime, target: e.target?.tagName }); }).observe({ type: 'event', durationThreshold: 0, buffered: true }); })()`);
  for (let i = 0; i < 8; i++) {
    await b.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await b.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(120);
    console.log(i, await b.cdp.evaluate('document.activeElement?.tagName + " " + (document.activeElement?.className || "")'));
  }
  await sleep(300);
  console.log(JSON.stringify(await b.cdp.evaluate('window.__PERF__.events')));
  console.log(JSON.stringify(await b.cdp.evaluate(`(() => {
    const a = document.querySelector('[data-nav="previous"]');
    const t0 = performance.now();
    a.focus();
    const t1 = performance.now();
    const h = document.documentElement.offsetHeight;
    const t2 = performance.now();
    return { focus: t1 - t0, layout: t2 - t1, height: h };
  })()`)));
  await sleep(200);
  console.log(JSON.stringify(await b.cdp.evaluate('window.__PERF__.events.slice(-2)')));
} finally { await b.close(); server.close(); }
