const test = require('node:test');
const assert = require('node:assert/strict');
const { areCoordsUsable, isReusableEnrichment, mergeEnrichment } = require('../enrichment');
const { DEFAULT_COORDS } = require('../scraper');

function sampleEnrichment(overrides = {}) {
  return {
    lat: 42.4694,
    lng: 13.5657,
    mountainGroup: 'Gran Sasso',
    region: 'Abruzzo',
    startPlace: 'Fonte Cerreto',
    elevationM: 2422,
    distanceKm: 14,
    durationHours: 7.5,
    coordinatesQuality: 'peak',
    summary: 'Anello sul Gran Sasso fino a Pizzo Confalonieri.',
    activityType: 'escursione',
    terrain: 'anello',
    difficultyNote: 'EE: per escursionisti esperti, tratti esposti.',
    ...overrides
  };
}

function sampleExcursion(overrides = {}) {
  return {
    id: 'roma-aaa',
    title: 'Pizzo Confalonieri — Anello da Fonte Cerreto',
    date: '2026-09-05',
    category: 'EE',
    link: 'https://www.cairoma.it/?p=1',
    organizer: 'CAI Roma',
    location: 'Gran Sasso',
    lat: 42.482,
    lng: 13.565,
    cost: 'Vedi sito',
    time: '7.30 ore',
    ...overrides
  };
}

test('mergeEnrichment never overwrites the CAI category and prefers scraped km', () => {
  const scraped = sampleExcursion({
    category: 'EE',
    distanceKm: 13,
    durationHours: 6,
    region: 'Lazio',
    dateEnd: '2026-09-06',
    days: 2,
    lat: 41.891,
    lng: 12.492
  });
  const merged = mergeEnrichment(scraped, sampleEnrichment({
    category: 'T',
    distanceKm: 99,
    durationHours: 9,
    region: 'Abruzzo',
    summary: 'ok'
  }));

  assert.equal(merged.category, 'EE');
  assert.equal(merged.distanceKm, 13);
  assert.equal(merged.durationHours, 6);
  assert.equal(merged.region, 'Lazio');
  assert.equal(merged.dateEnd, '2026-09-06');
  assert.equal(merged.days, 2);
  assert.equal(merged.summary, 'ok');
  assert.equal(merged.lat, 42.4694);
});

test('areCoordsUsable rejects unknown quality, 0,0 and Rome fallback off-Rome', () => {
  const offRome = sampleExcursion({ location: 'Maiella', title: 'Cima delle Murelle' });
  assert.equal(areCoordsUsable(sampleEnrichment({ coordinatesQuality: 'unknown' }), offRome), false);
  assert.equal(areCoordsUsable(sampleEnrichment({ lat: 0, lng: 0 }), offRome), false);
  assert.equal(areCoordsUsable(sampleEnrichment({
    lat: DEFAULT_COORDS.lat,
    lng: DEFAULT_COORDS.lng,
    coordinatesQuality: 'peak'
  }), offRome), false);
  assert.equal(areCoordsUsable(sampleEnrichment(), offRome), true);
});

test('invalid enrichment coords keep the scraped heuristic', () => {
  const scraped = sampleExcursion({
    location: 'Maiella',
    title: 'Cima delle Murelle',
    lat: DEFAULT_COORDS.lat,
    lng: DEFAULT_COORDS.lng
  });
  const merged = mergeEnrichment(scraped, sampleEnrichment({
    lat: DEFAULT_COORDS.lat,
    lng: DEFAULT_COORDS.lng,
    coordinatesQuality: 'region'
  }));
  assert.equal(merged.lat, scraped.lat);
  assert.equal(merged.lng, scraped.lng);
});

test('reuse requires matching ID, title, date and location', () => {
  const scraped = sampleExcursion();
  const existing = mergeEnrichment(scraped, sampleEnrichment());
  assert.equal(isReusableEnrichment(scraped, existing), true);
  for (const field of ['id', 'title', 'date', 'location']) {
    assert.equal(isReusableEnrichment({ ...scraped, [field]: 'changed' }, existing), false);
  }
  assert.equal(isReusableEnrichment(scraped, { ...existing, summary: '' }), false);
});
