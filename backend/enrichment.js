const { DEFAULT_COORDS, looksLikeRome } = require('./scraper');

const USABLE_QUALITY = new Set(['peak', 'trailhead', 'massif']);
const ENRICHMENT_KEYS = [
  'mountainGroup',
  'region',
  'startPlace',
  'elevationM',
  'distanceKm',
  'durationHours',
  'coordinatesQuality',
  'summary',
  'activityType',
  'terrain',
  'difficultyNote'
];

function cacheKey(excursion) {
  return `${excursion.id}|${excursion.title}|${excursion.date}|${excursion.location}`;
}

function isEnriched(excursion) {
  return Boolean(excursion && excursion.summary && excursion.coordinatesQuality);
}

function isReusableEnrichment(scraped, existing) {
  return Boolean(
    existing
    && isEnriched(existing)
    && cacheKey(scraped) === cacheKey(existing)
  );
}

function nearlyEqual(a, b, epsilon = 0.0008) {
  return Math.abs(a - b) <= epsilon;
}

function isRomeFallback(lat, lng) {
  return nearlyEqual(lat, DEFAULT_COORDS.lat) && nearlyEqual(lng, DEFAULT_COORDS.lng);
}

function areCoordsUsable(enrichment, excursion) {
  const lat = enrichment?.lat;
  const lng = enrichment?.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  if (!USABLE_QUALITY.has(enrichment.coordinatesQuality)) return false;
  if (isRomeFallback(lat, lng) && !looksLikeRome(excursion)) return false;
  return true;
}

function pickEnrichment(from = {}) {
  const picked = {};
  for (const key of ENRICHMENT_KEYS) {
    if (from[key] !== undefined) picked[key] = from[key];
  }
  return picked;
}

function mergeEnrichment(scraped, enrichment = {}) {
  const merged = {
    ...scraped,
    ...pickEnrichment(enrichment)
  };

  merged.id = scraped.id;
  merged.title = scraped.title;
  merged.date = scraped.date;
  merged.category = scraped.category;
  merged.link = scraped.link;
  merged.organizer = scraped.organizer;
  merged.location = scraped.location;
  merged.cost = scraped.cost;
  merged.time = scraped.time;

  if (areCoordsUsable(enrichment, scraped)) {
    merged.lat = enrichment.lat;
    merged.lng = enrichment.lng;
  } else {
    merged.lat = scraped.lat;
    merged.lng = scraped.lng;
  }

  if (scraped.distanceKm != null) {
    merged.distanceKm = scraped.distanceKm;
  } else if (enrichment.distanceKm != null) {
    merged.distanceKm = enrichment.distanceKm;
  }

  if (scraped.durationHours != null) {
    merged.durationHours = scraped.durationHours;
  } else if (enrichment.durationHours != null) {
    merged.durationHours = enrichment.durationHours;
  }

  if (scraped.region && scraped.region !== 'Altro') {
    merged.region = scraped.region;
  } else if (enrichment.region) {
    merged.region = enrichment.region;
  }

  if (scraped.dateEnd) merged.dateEnd = scraped.dateEnd;
  if (scraped.days != null) merged.days = scraped.days;
  if (scraped.costAmount != null) merged.costAmount = scraped.costAmount;
  if (scraped.transport) merged.transport = scraped.transport;
  if (scraped.privateCar === true || scraped.privateCar === false || scraped.privateCar === null) {
    merged.privateCar = scraped.privateCar;
  }

  return merged;
}

module.exports = { areCoordsUsable, isReusableEnrichment, mergeEnrichment };
