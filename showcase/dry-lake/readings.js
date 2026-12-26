// Dry Lake readings: the table is the record, not a picture of one. Seven rows,
// seven markers on the horizon. Focusing a row lifts its marker and its label;
// the table reads the same with the canvas off because nothing here draws text.

export const READINGS = Object.freeze([
  { id: 'elevation', label: 'Surface elevation', value: '1184.2', unit: 'm', note: 'Against the basin datum' },
  { id: 'crust', label: 'Crust thickness', value: '3.6', unit: 'cm', note: 'Plate lifted by a blade' },
  { id: 'pan', label: 'Surface temperature', value: '41.8', unit: 'C', note: 'At 09:40' },
  { id: 'wind', label: 'Wind, ten minute mean', value: '2.4', unit: 'm/s', note: 'At 0.5 m' },
  { id: 'evaporation', label: 'Evaporation, 24 hours', value: '1.9', unit: 'mm', note: 'From the marked pan' },
  { id: 'visibility', label: 'Horizon visibility', value: '11.2', unit: 'km', note: 'At 06:20' },
  { id: 'water', label: 'Water present', value: '0', unit: 'mm', note: 'In every reading' },
]);

export const HORIZON_Y = 0.52;

/** One marker per row, spread along the horizon in the canvas margin. */
export function markerFor(index, options = {}) {
  const row = READINGS[index];
  if (!row) throw new RangeError(`readings: no row ${index}`);
  const count = READINGS.length;
  const left = options.left === undefined ? 0.56 : Number(options.left);
  const right = options.right === undefined ? 0.90 : Number(options.right);
  const span = count === 1 ? 0 : (right - left) / (count - 1);
  return {
    index,
    id: row.id,
    x: Number((left + span * index).toFixed(4)),
    y: HORIZON_Y,
    lift: 0,
    label: markerLabel(row),
  };
}

export function markerLabel(row) {
  return `${row.label}: ${row.value} ${row.unit}`;
}

/** Only the focused row lifts a marker; every other row leaves the horizon bare. */
export function liftFor(focusedIndex, index) {
  return Number(focusedIndex) === Number(index) ? 1 : 0;
}

/** Attributes the page puts on a row, so the renderer and the test agree. */
export function rowAttributes(row) {
  return {
    'data-reading': row.id,
    'data-value': row.value,
    'data-unit': row.unit,
    'data-note': row.note,
    tabindex: '0',
  };
}

/** The table as plain text: the whole record, with no canvas in it. */
export function tableText(rows = READINGS) {
  const lines = ['Reading | Value | Unit | Note'];
  for (const row of rows) lines.push(`${row.label} | ${row.value} | ${row.unit} | ${row.note}`);
  return lines.join('\n');
}

export function readingsText() {
  return tableText(READINGS);
}
