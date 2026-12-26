// Interval routing, as data and pure functions: five paths, one base, and the words the strip
// prints. The DOM half lives in main.js; nothing here touches a document.

export const TOTAL_STATIONS = 4;

/** The base is where the site is mounted: /interval at the site root, /showcase/interval in this
 * repository's static server, or the directory the document was opened from. */
export function baseFor(pathname) {
  const clean = String(pathname || '/').replace(/\/+$/, '');
  const interval = clean.indexOf('/interval');
  if (interval >= 0) return clean.slice(0, interval + '/interval'.length);
  const showcase = clean.indexOf('/showcase/interval');
  if (showcase >= 0) return clean.slice(0, showcase + '/showcase/interval'.length);
  return clean === '' ? '' : clean;
}

export const ROUTE_IDS = Object.freeze(['log', 'one', 'two', 'three', 'four']);

export function routeFromPath(pathname, base = baseFor(pathname)) {
  const rest = String(pathname || '/').slice(base.length).replace(/\/+$/, '');
  if (rest === '' || rest === '/index.html') return 'log';
  const match = rest.match(/^\/(one|two|three|four)$/);
  return match ? match[1] : 'unknown';
}

export function pathFor(base, id) {
  if (id === 'log') return `${base}/`;
  if (ROUTE_IDS.includes(id)) return `${base}/${id}`;
  return `${base}/`;
}

export function isStation(id) {
  return ROUTE_IDS.includes(id) && id !== 'log';
}

export function stationFor(readings, id) {
  return readings.stations.find((station) => station.id === id) ?? null;
}

/** The adjacent station for Previous and Next; the log is the neighbour at both ends. */
export function neighbour(id, direction, base) {
  const index = ROUTE_IDS.indexOf(id);
  if (index < 0) return { id: 'log', path: pathFor(base, 'log') };
  const next = direction === 'next' ? index + 1 : index - 1;
  const target = ROUTE_IDS[next] ?? 'log';
  return { id: target, path: pathFor(base, target) };
}

export function statusText(readings, id) {
  const chrome = readings.chrome;
  if (id === 'log' || !isStation(id)) return chrome.statusLeftLog;
  const station = stationFor(readings, id);
  const index = String(station.index).padStart(2, '0');
  const total = String(TOTAL_STATIONS).padStart(2, '0');
  return chrome.statusLeft.replace('{index}', index).replace('{total}', total);
}

/** One polite announcement per route, the same words as the kicker plus the station's name. */
export function liveText(readings, id) {
  if (id === 'log' || !isStation(id)) return readings.log.live;
  return stationFor(readings, id).live;
}

/** The log table: station name, frequency, hour and signature, copied from the cards. The
 * signatures are the rendered ones, so the table cannot print a value a card does not. */
export function logRows(readings, rendered = new Map()) {
  return readings.stations.map((station) => ({
    id: station.id,
    path: station.route,
    name: `Station ${station.index}`,
    frequency: `${station.f.toFixed(3)} MHz`,
    hour: station.startLabel,
    signature: rendered.get(station.id)?.signature ?? null,
  }));
}

/** The first arrival at a station in a session is the only one that plays the moment. */
export function createVisitLog() {
  const seen = new Set();
  return {
    has(id) {
      return seen.has(id);
    },
    mark(id) {
      seen.add(id);
    },
    clear() {
      seen.clear();
    },
    get size() {
      return seen.size;
    },
  };
}
