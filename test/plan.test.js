'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { buildIndex, planMonitor, splitCsv, viennaTime, isoVienna, zipEntries } = require('../plan.js');

// minimales ZIP (Deflate) ohne Abhängigkeiten
function makeZip(files) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = crcTable[(c ^ b) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const locals = [];
  const central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const comp = zlib.deflateRawSync(data);
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, comp);
    central.push(ch, n);
    off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

const GTFS = {
  'agency.txt': 'agency_id,agency_name,agency_url,agency_timezone\n04,Wiener Linien,https://x.example,Europe/Vienna\n',
  'stops.txt': 'stop_id,stop_name,stop_lat,stop_lon\n' +
    'at:49:1104:0:1,Schlachthausgasse,48.1937,16.3986\nat:49:1104:0:2,Schlachthausgasse,48.1938,16.3987\n' +
    'at:49:9999:0:1,Erdberg,48.1910,16.4140\nat:43:3121:0:1,"Baden, Josefsplatz",48.0059,16.2336\n',
  'routes.txt': 'route_id,agency_id,route_short_name,route_long_name,route_type,route_color\n' +
    '22-U3-j26-1,04,U3,Ottakring - Simmering,1,EE7D00\n11-WLB-j26-1,03,WLB,"Wien Oper - Baden",0,0A295D\n',
  'trips.txt': 'route_id,service_id,trip_id,shape_id,trip_headsign,direction_id,block_id,wheelchair_accessible\n' +
    '22-U3-j26-1,W,1.W.22-U3-j26-1.1.H,s1,Ottakring,0,,1\n' +
    '22-U3-j26-1,W,2.W.22-U3-j26-1.1.R,s2,Simmering,1,,1\n' +
    '22-U3-j26-1,W,3.W.22-U3-j26-1.1.R,s3,Schlachthausgasse,1,,1\n' +
    '22-U3-j26-1,X,4.X.22-U3-j26-1.1.H,s1,Ottakring,0,,1\n' +
    '22-U3-j26-1,W,5.W.22-U3-j26-1.1.H,s1,Ottakring,0,,1\n' +
    '11-WLB-j26-1,W,6.W.11-WLB-j26-1.1.H,s9,Baden Josefsplatz,0,,0\n',
  'stop_times.txt': 'trip_id,arrival_time,departure_time,stop_id,stop_sequence,pickup_type,drop_off_type\n' +
    '1.W.22-U3-j26-1.1.H,08:05:00,08:05:30,at:49:1104:0:1,1,0,0\n1.W.22-U3-j26-1.1.H,08:07:00,08:07:00,at:49:9999:0:1,2,0,0\n' +
    '2.W.22-U3-j26-1.1.R,08:10:00,08:10:00,at:49:1104:0:2,1,0,0\n2.W.22-U3-j26-1.1.R,08:12:00,08:12:00,at:49:9999:0:1,2,0,0\n' +
    // Fahrt endet hier: nicht anzeigen
    '3.W.22-U3-j26-1.1.R,08:02:00,08:02:00,at:49:9999:0:1,1,0,0\n3.W.22-U3-j26-1.1.R,08:04:00,08:04:00,at:49:1104:0:2,2,0,0\n' +
    // Dienst X fährt heute laut calendar_dates nicht
    '4.X.22-U3-j26-1.1.H,08:20:00,08:20:00,at:49:1104:0:1,1,0,0\n4.X.22-U3-j26-1.1.H,08:22:00,08:22:00,at:49:9999:0:1,2,0,0\n' +
    // nach Mitternacht des Vortags gezählt: 31:00 = 07:00 am Folgetag (außerhalb des Fensters)
    '5.W.22-U3-j26-1.1.H,31:00:00,31:00:00,at:49:1104:0:1,1,0,0\n5.W.22-U3-j26-1.1.H,31:02:00,31:02:00,at:49:9999:0:1,2,0,0\n' +
    '6.W.11-WLB-j26-1.1.H,08:30:00,08:30:00,at:43:3121:0:1,1,0,0\n6.W.11-WLB-j26-1.1.H,09:30:00,09:30:00,at:49:9999:0:1,2,0,0\n',
  'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
    'W,1,1,1,1,1,0,0,20261201,20261231\nX,1,1,1,1,1,1,1,20261201,20261231\n',
  'calendar_dates.txt': 'service_id,date,exception_type\nX,20261211,2\n',
};

test('CSV mit Anführungszeichen', () => {
  assert.deepStrictEqual(splitCsv('a,"b, c",d'), ['a', 'b, c', 'd']);
  assert.deepStrictEqual(splitCsv('"x ""y""",1'), ['x "y"', '1']);
});

test('Wiener Ortszeit inkl. Sommerzeit', () => {
  assert.strictEqual(isoVienna(viennaTime(2026, 12, 11, 8 * 3600 + 5 * 60)), '2026-12-11T08:05:00.000+0100');
  assert.strictEqual(isoVienna(viennaTime(2026, 7, 1, 8 * 3600)), '2026-07-01T08:00:00.000+0200');
});

test('Fahrplan-Index aus GTFS und Abfahrten im WL-Format', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfs-'));
  const file = path.join(dir, 'gtfs.zip');
  fs.writeFileSync(file, makeZip(GTFS));
  assert.ok((await zipEntries(file)).has('stop_times.txt'));
  const index = await buildIndex(file, [
    { diva: '60201104', name: 'Schlachthausgasse', lat: 48.1937, lon: 16.3986 },
    { diva: '1234567', name: 'Baden Josefsplatz', lat: 48.006, lon: 16.2337 },
  ]);
  assert.strictEqual(index.divas['60201104'].how, 'dhid');
  assert.strictEqual(index.divas['1234567'].how, 'name');

  const now = viennaTime(2026, 12, 11, 8 * 3600); // Freitag, 08:00
  const r = planMonitor(index, ['60201104', '1234567'], now);
  assert.strictEqual(r.message.planned, true);
  const m = r.data.monitors.find((x) => x.locationStop.properties.name === '60201104');
  assert.strictEqual(m.locationStop.properties.title, 'Schlachthausgasse');
  const byDir = Object.fromEntries(m.lines.map((l) => [l.towards, l]));
  assert.deepStrictEqual(Object.keys(byDir).sort(), ['Ottakring', 'Simmering']); // Endfahrt und Dienst X fehlen
  const h = byDir.Ottakring;
  assert.strictEqual(h.name, 'U3');
  assert.strictEqual(h.type, 'ptMetro');
  assert.strictEqual(h.richtungsId, '1');
  assert.strictEqual(h.realtimeSupported, false);
  assert.deepStrictEqual(h.departures.departure, [{ departureTime: { timePlanned: '2026-12-11T08:05:30.000+0100', countdown: 6 } }]);
  assert.strictEqual(byDir.Simmering.richtungsId, '2');
  assert.ok(r.data.monitors.some((x) => x.locationStop.properties.name === '1234567'));

  // Samstag: Dienst W fährt nicht, Dienst X schon (Ausnahme galt nur Freitag)
  const sat = planMonitor(index, ['60201104'], viennaTime(2026, 12, 12, 8 * 3600));
  assert.deepStrictEqual(sat.data.monitors[0].lines.map((l) => l.departures.departure[0].departureTime.timePlanned), ['2026-12-12T08:20:00.000+0100']);
  assert.strictEqual(planMonitor(index, ['60201104'], viennaTime(2026, 12, 13, 3 * 3600)), null);
  // 06:50 am Samstag: Fahrt 5 vom Freitag (31:00 = 07:00) erscheint
  const night = planMonitor(index, ['60201104'], viennaTime(2026, 12, 12, 6 * 3600 + 50 * 60));
  assert.strictEqual(night.data.monitors[0].lines[0].departures.departure[0].departureTime.timePlanned, '2026-12-12T07:00:00.000+0100');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Fahrplan für den Browser: kompakte Zeiten für 48 h', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfs-'));
  const file = path.join(dir, 'gtfs.zip');
  fs.writeFileSync(file, makeZip(GTFS));
  const index = await buildIndex(file, [{ diva: '60201104', name: 'Schlachthausgasse', lat: 48.1937, lon: 16.3986 }]);
  const { planTimetable } = require('../plan.js');
  const now = viennaTime(2026, 12, 11, 7 * 3600); // Freitag 07:00
  const tt = planTimetable(index, ['60201104'], now, 48);
  assert.strictEqual(tt.until - tt.base, 48 * 3600);
  const st = tt.stations[0];
  assert.strictEqual(st.title, 'Schlachthausgasse');
  const ott = st.lines.find((l) => l.towards === 'Ottakring');
  // Fr 07:00 (W vom Donnerstag, 31:00), Fr 08:05:30 (W), Sa 07:00 (W vom Freitag), Sa 08:20 (X); So 08:20 liegt außerhalb
  const abs = ott.t.map((x) => isoVienna((tt.base + x) * 1000));
  assert.deepStrictEqual(abs, ['2026-12-11T07:00:00.000+0100', '2026-12-11T08:05:30.000+0100', '2026-12-12T07:00:00.000+0100', '2026-12-12T08:20:00.000+0100']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Abgelaufener Feed: gleicher Wochentag aus der letzten gültigen Woche', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtfs-'));
  const file = path.join(dir, 'gtfs.zip');
  fs.writeFileSync(file, makeZip({
    ...GTFS,
    // Feed endet Samstag, 12.12.; Dienstag, 8.12. ist ein Feiertag (W fährt nicht, X schon)
    'calendar.txt': 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n' +
      'W,1,1,1,1,1,0,0,20261101,20261212\nX,0,0,0,0,0,0,1,20261101,20261212\n',
    'calendar_dates.txt': 'service_id,date,exception_type\nW,20261208,2\nX,20261208,1\n',
  }));
  const index = await buildIndex(file, [{ diva: '60201104', name: 'Schlachthausgasse', lat: 48.1937, lon: 16.3986 }]);
  const { serviceDay, status, validUntil } = require('../plan.js');
  assert.strictEqual(validUntil(index), '20261212');
  assert.strictEqual(serviceDay(index, '20261211'), '20261211'); // noch gültig
  assert.strictEqual(serviceDay(index, '20261214'), '20261207'); // Montag -> Montag davor
  assert.strictEqual(serviceDay(index, '20261215'), '20261201'); // Feiertag 8.12. wird übersprungen
  assert.strictEqual(serviceDay(index, '20261222'), '20261201');
  assert.strictEqual(serviceDay(index, '20270201'), null); // zu lange abgelaufen
  assert.ok('validUntil' in status());

  // Montag, 14.12., 08:00: Werktagsfahrten aus dem Montag davor
  const mon = planMonitor(index, ['60201104'], viennaTime(2026, 12, 14, 8 * 3600));
  const times = mon.data.monitors[0].lines.map((l) => l.departures.departure[0].departureTime.timePlanned).sort();
  assert.deepStrictEqual(times, ['2026-12-14T08:05:30.000+0100', '2026-12-14T08:10:00.000+0100']);
  // Dienstag, 15.12.: normaler Werktag, nicht der Feiertagsfahrplan
  const tue = planMonitor(index, ['60201104'], viennaTime(2026, 12, 15, 8 * 3600));
  assert.ok(!tue.data.monitors[0].lines.some((l) => l.departures.departure[0].departureTime.timePlanned.includes('08:20')));
  fs.rmSync(dir, { recursive: true, force: true });
});
