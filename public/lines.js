/* Linienfarben angelehnt an das Farbschema des Wiener Öffi-Netzes. */
(function () {
  'use strict';

  const METRO = {
    U1: '#E3000F',
    U2: '#A862A4',
    U3: '#EF7D00',
    U4: '#00963F',
    U5: '#00A1A6',
    U6: '#9D6830',
  };

  const TYPE_ORDER = { metro: 0, train: 1, tram: 2, bus: 3, night: 4, other: 5 };

  function kind(name, type) {
    const n = String(name || '').toUpperCase();
    if (METRO[n] || type === 'ptMetro') return 'metro';
    if (/^N\d/.test(n) || type === 'ptBusNight') return 'night';
    if (n === 'WLB' || /^S\d/.test(n) || /^R/.test(n) || /^pt(Train|TrainS|Train)/.test(type || '')) return 'train';
    if (type === 'ptTram' || /^(\d{1,2}|D|O)$/.test(n)) return 'tram';
    if (/Bus/.test(type || '') || /^\d{1,3}[A-Z]$/.test(n)) return 'bus';
    return 'other';
  }

  function style(name, type) {
    const n = String(name || '').toUpperCase();
    const k = kind(n, type);
    if (k === 'metro') return { kind: k, bg: METRO[n] || '#E3000F', fg: '#fff', shape: 'square' };
    if (k === 'tram') return { kind: k, bg: '#D7141A', fg: '#fff', shape: 'square' };
    if (k === 'bus') return { kind: k, bg: '#0A2D5E', fg: '#fff', shape: 'square' };
    if (k === 'night') return { kind: k, bg: '#16123A', fg: '#FFD33D', shape: 'square' };
    if (k === 'train') return { kind: k, bg: n === 'WLB' ? '#0062A3' : '#0098D8', fg: '#fff', shape: 'square' };
    return { kind: k, bg: '#5B6270', fg: '#fff', shape: 'square' };
  }

  // Natürliche Sortierung: U1 < U2 … < 1 < 2 < 10 < 13A
  function sortKey(name, type) {
    const n = String(name || '').toUpperCase();
    const k = kind(n, type);
    const num = parseInt(n.replace(/^\D+/, ''), 10);
    return [TYPE_ORDER[k], Number.isFinite(num) ? num : 999, n];
  }

  function compare(a, b) {
    const ka = sortKey(a.name, a.type);
    const kb = sortKey(b.name, b.type);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  }

  window.Lines = { style, kind, compare };
})();
