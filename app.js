import * as maplibregl from 'https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.mjs';
import {
  defaultDerivationRules,
  defaultOmProtocolSettings,
  deltaTimeHoursAt,
  getColor,
  getColorScale,
  getValueFromLatLong,
  omProtocol,
  updateCurrentBounds,
  variableAvailable,
} from 'https://unpkg.com/@openmeteo/weather-map-layer@0.3.5/dist/index.mjs';
import {
  WeatherGpuLayer,
  detectGpuSupport,
} from 'https://unpkg.com/@openmeteo/weather-map-layer@0.3.5/dist/gpu.mjs';

const S3 = 'https://openmeteo.s3.amazonaws.com/data_spatial';
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const META_TTL_MS = 15 * 60 * 1000;

const SURFACE_TEMP_SCALE = {
  type: 'breakpoint',
  unit: '°C',
  breakpoints: [-30, -20, -10, -5, 0, 4, 8, 12, 16, 20, 25, 30, 35, 42],
  colors: [
    [91, 33, 182, 0.95], [67, 56, 202, 0.95], [37, 99, 235, 0.95], [14, 165, 233, 0.95],
    [6, 182, 212, 0.95], [20, 184, 166, 0.95], [34, 197, 94, 0.95], [132, 204, 22, 0.95],
    [234, 179, 8, 0.95], [249, 115, 22, 0.95], [239, 68, 68, 0.95], [220, 38, 38, 0.95],
    [190, 24, 93, 0.95], [131, 24, 67, 0.95],
  ],
};
const AQI_COLORS = [
  [52, 211, 153, 0.72], [163, 230, 53, 0.84], [250, 204, 21, 0.90],
  [251, 146, 60, 0.94], [239, 68, 68, 0.95], [168, 85, 247, 0.95], [127, 29, 29, 0.98],
];
const EXTRA_SCALES = {
  temperature_2m: SURFACE_TEMP_SCALE,
  temperature_100m: SURFACE_TEMP_SCALE,
  apparent_temperature: SURFACE_TEMP_SCALE,
  dew_point_2m: SURFACE_TEMP_SCALE,
  pm2_5: { type: 'breakpoint', unit: 'µg/m³', breakpoints: [0, 10, 20, 25, 50, 75, 150], colors: AQI_COLORS },
  pm10: { type: 'breakpoint', unit: 'µg/m³', breakpoints: [0, 20, 40, 50, 100, 150, 250], colors: AQI_COLORS },
  ozone: { type: 'breakpoint', unit: 'µg/m³', breakpoints: [0, 50, 100, 130, 180, 240, 320], colors: AQI_COLORS },
  nitrogen_dioxide: { type: 'breakpoint', unit: 'µg/m³', breakpoints: [0, 20, 40, 90, 120, 230, 340], colors: AQI_COLORS },
  dust: { type: 'breakpoint', unit: 'µg/m³', breakpoints: [0, 20, 50, 100, 200, 500, 1000], colors: AQI_COLORS },
  birch_pollen: { type: 'breakpoint', unit: 'gr/m³', breakpoints: [0, 10, 30, 60, 120, 250, 500], colors: AQI_COLORS },
  grass_pollen: { type: 'breakpoint', unit: 'gr/m³', breakpoints: [0, 10, 25, 50, 100, 200, 400], colors: AQI_COLORS },
  alder_pollen: { type: 'breakpoint', unit: 'gr/m³', breakpoints: [0, 10, 30, 60, 120, 250, 500], colors: AQI_COLORS },
  olive_pollen: { type: 'breakpoint', unit: 'gr/m³', breakpoints: [0, 10, 30, 60, 120, 250, 500], colors: AQI_COLORS },
  ragweed_pollen: { type: 'breakpoint', unit: 'gr/m³', breakpoints: [0, 5, 15, 30, 60, 120, 250], colors: AQI_COLORS },
  sea_surface_temperature: {
    type: 'breakpoint', unit: '°C', breakpoints: [-2, 2, 6, 10, 14, 18, 22, 26, 30, 34],
    colors: [
      [30, 58, 138, 0.95], [37, 99, 235, 0.95], [14, 165, 233, 0.95], [6, 182, 212, 0.95], [16, 185, 129, 0.95],
      [132, 204, 22, 0.95], [250, 204, 21, 0.95], [249, 115, 22, 0.95], [239, 68, 68, 0.95], [153, 27, 27, 0.95],
    ],
  },
};

const WEATHER_MODELS = [
  { id: 'ecmwf_ifs', meta: 'ecmwf_ifs', label: 'ECMWF IFS (9 km)' },
  { id: 'meteofrance_seamless', meta: 'meteofrance_arpege_world025', label: 'Météo-France (2.5 km)' },
  { id: 'ukmo_seamless', meta: 'ukmo_global_deterministic_10km', label: 'UKMO (2 km)' },
  { id: 'ecmwf_aifs025_single', meta: 'ecmwf_aifs025_single', label: 'ECMWF AIFS (AI)' },
  { id: 'meteofrance_arpege_world025', meta: 'meteofrance_arpege_world025', label: 'ARPEGE Upper-Air' },
  { id: 'ncep_gfs013', meta: 'ncep_gfs013', label: 'NOAA GFS (13 km)' },
  { id: 'ncep_gfs025', meta: 'ncep_gfs025', label: 'NOAA GFS Upper-Air' },
  { id: 'ncep_hrrr_conus', meta: 'ncep_hrrr_conus', label: 'NOAA HRRR (US 3 km)' },
  { id: 'meteoswiss_icon_ch1', meta: 'meteoswiss_icon_ch1', label: 'MeteoSwiss ICON-CH1' },
  { id: 'metno_nordic_pp', meta: 'metno_nordic_pp', label: 'MET Norway Nordic' },
];

const CATEGORIES = [
  { id: 'weather', label: 'Weather' },
  { id: 'wind', label: 'Wind' },
  { id: 'clouds', label: 'Clouds' },
  { id: 'radar', label: 'Radar' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'air', label: 'Air' },
];

const LAYERS = [
  { id: 'temperature_2m', cat: 'weather', label: 'Temperature', kind: 'temp', contours: '2', alts: ['sfc', '100m', '925hPa', '850hPa', '700hPa', '500hPa', '300hPa', '200hPa'] },
  { id: 'apparent_temperature', cat: 'weather', label: 'Feels Like', kind: 'temp', contours: '2' },
  { id: 'dew_point_2m', cat: 'weather', label: 'Dew Point', kind: 'temp', contours: '2' },
  { id: 'precipitation', cat: 'weather', label: 'Precipitation', kind: 'rain' },
  { id: 'rain', cat: 'weather', label: 'Rain', kind: 'rain' },
  { id: 'snowfall', cat: 'weather', label: 'Snowfall', kind: 'snow' },
  { id: 'snow_depth', cat: 'weather', label: 'Snow Depth', kind: 'm' },
  { id: 'cape', cat: 'weather', label: 'Thunderstorm (CAPE)', kind: 'raw' },
  { id: 'freezing_level_height', cat: 'weather', label: 'Freezing Level', kind: 'm', contours: '500' },

  { id: 'wind_speed_10m', cat: 'wind', label: 'Wind Speed', kind: 'wind', contours: '5', alts: ['sfc', '100m', '925hPa', '850hPa', '700hPa', '500hPa', '300hPa', '200hPa'] },
  { id: 'wind_gusts_10m', cat: 'wind', label: 'Wind Gusts', kind: 'wind', contours: '5' },

  { id: 'cloud_cover', cat: 'clouds', label: 'Cloud Cover', kind: 'pct' },
  { id: 'cloud_cover_low', cat: 'clouds', label: 'Low Clouds', kind: 'pct' },
  { id: 'cloud_cover_mid', cat: 'clouds', label: 'Mid Clouds', kind: 'pct' },
  { id: 'cloud_cover_high', cat: 'clouds', label: 'High Clouds', kind: 'pct' },
  { id: 'relative_humidity_2m', cat: 'clouds', label: 'Humidity', kind: 'pct', alts: ['sfc', '925hPa', '850hPa', '700hPa', '500hPa', '300hPa'] },
  { id: 'pressure_msl', cat: 'clouds', label: 'Air Pressure', kind: 'pres', contours: '4' },
  { id: 'visibility', cat: 'clouds', label: 'Visibility', kind: 'vis' },
  { id: 'shortwave_radiation', cat: 'clouds', label: 'Solar Radiation', kind: 'raw' },

  { id: 'radar', cat: 'radar', label: 'Live Weather Radar', kind: 'radar', special: 'radar' },

  { id: 'wave_height', cat: 'ocean', label: 'Wave Height', kind: 'm', domain: 'ecmwf_wam', particles: 'dash' },
  { id: 'swell_wave_height', cat: 'ocean', label: 'Swell Height', kind: 'm', domain: 'meteofrance_wave', particles: 'dash' },
  { id: 'wave_period', cat: 'ocean', label: 'Wave Period', kind: 'raw', domain: 'ecmwf_wam' },
  { id: 'sea_surface_temperature', cat: 'ocean', label: 'Sea Temp', kind: 'temp', domain: 'meteofrance_sea_surface_temperature', contours: '2' },
  { id: 'ocean_u_current', cat: 'ocean', label: 'Ocean Currents', kind: 'current', domain: 'meteofrance_currents', particles: 'current' },

  { id: 'pm2_5', cat: 'air', label: 'PM2.5', kind: 'raw', domain: 'cams_global' },
  { id: 'pm10', cat: 'air', label: 'PM10', kind: 'raw', domain: 'cams_global' },
  { id: 'ozone', cat: 'air', label: 'Ozone (O₃)', kind: 'raw', domain: 'cams_global' },
  { id: 'nitrogen_dioxide', cat: 'air', label: 'NO₂', kind: 'raw', domain: 'cams_global' },
  { id: 'dust', cat: 'air', label: 'Dust', kind: 'raw', domain: 'cams_global' },
  { id: 'uv_index', cat: 'air', label: 'UV Index', kind: 'raw', domain: 'cams_global' },
  { id: 'birch_pollen', cat: 'air', label: 'Birch Pollen (EU)', kind: 'raw', domain: 'cams_europe' },
  { id: 'grass_pollen', cat: 'air', label: 'Grass Pollen (EU)', kind: 'raw', domain: 'cams_europe' },
  { id: 'alder_pollen', cat: 'air', label: 'Alder Pollen (EU)', kind: 'raw', domain: 'cams_europe' },
  { id: 'olive_pollen', cat: 'air', label: 'Olive Pollen (EU)', kind: 'raw', domain: 'cams_europe' },
  { id: 'ragweed_pollen', cat: 'air', label: 'Ragweed Pollen (EU)', kind: 'raw', domain: 'cams_europe' },
];

const ALT_LABELS = { sfc: 'Surface', '100m': '100 m', '925hPa': '925 hPa · 750m', '850hPa': '850 hPa · 1.5km', '700hPa': '700 hPa · 3km', '500hPa': '500 hPa · 5.5km', '300hPa': '300 hPa · 9km', '200hPa': '200 hPa · 12km' };
const SOUNDING_LEVELS = [
  { p: 1000, km: 0.1 }, { p: 925, km: 0.75 }, { p: 850, km: 1.5 },
  { p: 700, km: 3.0 }, { p: 500, km: 5.5 }, { p: 300, km: 9.2 }, { p: 200, km: 11.8 },
];
const SPEEDS = [1, 2, 0.5];
const COMPARE_MODELS = [
  { id: 'ecmwf_ifs025', label: 'ECMWF', color: '#38bdf8' },
  { id: 'icon_seamless', label: 'ICON', color: '#34d399' },
  { id: 'gfs_seamless', label: 'GFS', color: '#f97316' },
  { id: 'meteofrance_seamless', label: 'Météo-FR', color: '#a78bfa' },
  { id: 'ukmo_seamless', label: 'UKMO', color: 'var(--ukmo-line)' },
];

const settings = {
  ...defaultOmProtocolSettings,
  colorScales: { ...defaultOmProtocolSettings.colorScales, ...EXTRA_SCALES },
  maxStatesWithData: 8,
  maxStateBytes: 256 * 1024 * 1024,
};
maplibregl.addProtocol('om', (params, ctrl) => omProtocol(params, ctrl, settings));

const gpu = detectGpuSupport();
const useGpu = gpu.webgl2 && !gpu.software;

const loadJson = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const prefs = { temp: 'c', wind: 'kmh', rain: 'mm', pres: 'hpa', clock: '24', theme: 'dark', opacity: 0.78, ...loadJson('vq_prefs', {}) };
let favorites = loadJson('vq_favs', [{ name: 'Paris', lat: 48.853, lon: 2.349 }]);

const state = {
  cat: 'weather',
  layerId: 'temperature_2m',
  alt: 'sfc',
  weatherModelId: 'ecmwf_ifs',
  surfaceModelId: 'ecmwf_ifs',
  activeDomain: 'ecmwf_ifs',
  isRadar: false,
  hasWind: true,
  windMode: useGpu && gpu.particles ? 'streamlines' : 'arrows',
  contours: false,
  showValues: true,
  globe: false,
  step: 0,
  playing: false,
  speedIdx: 0,
  meta: null,
  radarFrames: [],
  radarHost: '',
  radarSlot: 0,
  rasterSlot: 0,
  fieldUrl: '',
  windUrl: '',
  selectedLoc: null,
  drawerTab: 'meteogram',
  locData: null,
};

const metaCache = new Map();
let fieldLayer = null;
let windLayer = null;
let marker = null;
let activeAbort = null;
let locAbort = null;
let searchAbort = null;
let layerSeq = 0;
let locSeq = 0;
let heroSeq = 0;
let labelSeq = 0;
let playTimer = null;
let searchTimer = null;
let sliderTimer = null;
let probeRaf = 0;
let styleHandler = null;
let deferredInstall = null;

const $ = (id) => document.getElementById(id);
const getLayer = () => LAYERS.find((l) => l.id === state.layerId) ?? LAYERS[0];
const resolveVariable = (layer, alt) => (layer.alts && alt !== 'sfc' ? layer.id.replace(/_(2m|10m)$/, `_${alt}`) : layer.id);
const resolveWindVariable = (alt) => (alt === 'sfc' ? 'wind_speed_10m' : `wind_speed_${alt}`);
const pad = (n) => String(n).padStart(2, '0');
const inkRgb = () => (prefs.theme === 'dark' ? [1, 1, 1] : [0.06, 0.1, 0.18]);
const inkCss = () => (prefs.theme === 'dark' ? 'rgba(255,255,255,0.82)' : 'rgba(15,23,42,0.78)');

function toBeaufort(ms) {
  const b = [0.3, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];
  const i = b.findIndex((t) => ms < t);
  return i < 0 ? 12 : i;
}

function convertVal(val, kind, baseUnit = '') {
  if (!Number.isFinite(val)) return { v: NaN, u: baseUnit };
  if (kind === 'temp') return prefs.temp === 'f' ? { v: val * 9 / 5 + 32, u: '°F' } : { v: val, u: '°C' };
  if (kind === 'wind') {
    if (prefs.wind === 'kmh') return { v: val * 3.6, u: 'km/h' };
    if (prefs.wind === 'kt') return { v: val * 1.94384, u: 'kt' };
    if (prefs.wind === 'mph') return { v: val * 2.23694, u: 'mph' };
    if (prefs.wind === 'bft') return { v: toBeaufort(val), u: 'Bft' };
    return { v: val, u: 'm/s' };
  }
  if (kind === 'current') return prefs.wind === 'kt' || prefs.wind === 'mph' ? { v: val * 1.94384, u: 'kt' } : { v: val, u: 'm/s' };
  if (kind === 'rain') return prefs.rain === 'in' ? { v: val / 25.4, u: 'in/h' } : { v: val, u: 'mm/h' };
  if (kind === 'rain_sum') return prefs.rain === 'in' ? { v: val / 25.4, u: 'in' } : { v: val, u: 'mm' };
  if (kind === 'snow') return prefs.rain === 'in' ? { v: val / 2.54, u: 'in/h' } : { v: val, u: 'cm/h' };
  if (kind === 'm') return prefs.rain === 'in' ? { v: val * 3.28084, u: 'ft' } : { v: val, u: 'm' };
  if (kind === 'vis') return prefs.rain === 'in' ? { v: val / 1609.34, u: 'mi' } : { v: val / 1000, u: 'km' };
  if (kind === 'pres') return prefs.pres === 'inhg' ? { v: val * 0.02953, u: 'inHg' } : { v: val, u: 'hPa' };
  return { v: val, u: baseUnit };
}

function fmtTimelineTime(isoOrMs) {
  const narrow = window.innerWidth <= 780;
  return new Date(isoOrMs).toLocaleString(undefined, narrow
    ? { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: prefs.clock === '12' }
    : { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: prefs.clock === '12' });
}

function fmtLocalClock(utcMs, offsetSec, withMin = false) {
  const d = new Date(utcMs + offsetSec * 1000);
  const h = d.getUTCHours();
  const m = pad(d.getUTCMinutes());
  if (prefs.clock === '12') return withMin ? `${h % 12 || 12}:${m}${h < 12 ? 'a' : 'p'}` : `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;
  return withMin ? `${pad(h)}:${m}` : `${pad(h)}h`;
}

function activeTimeMs() {
  if (state.isRadar) return (state.radarFrames[state.step]?.time ?? Date.now() / 1000) * 1000;
  return Date.parse(state.meta?.valid_times?.[state.step] ?? new Date().toISOString());
}

function moonPhase(date) {
  const synodic = 29.53058867;
  const knownNew = Date.UTC(2000, 0, 6, 18, 14);
  const p = (((date.getTime() - knownNew) / 86400000) % synodic + synodic) % synodic / synodic;
  return ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'][Math.round(p * 8) % 8];
}

function wmoIcon(code) {
  if (code === 0) return '☀️';
  if (code <= 2) return '⛅';
  if (code === 3) return '☁️';
  if (code <= 48) return '🌫️';
  if (code <= 57) return '🌦️';
  if (code <= 67) return '🌧️';
  if (code <= 77) return '❄️';
  if (code <= 82) return '🌧️';
  if (code <= 86) return '🌨️';
  return '⛈️';
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.id);
  toast.id = setTimeout(() => t.classList.remove('show'), 2600);
}

function setStatus(kind, text) {
  $('status-dot').className = `dot ${kind}`;
  $('status-text').textContent = text;
}

function applyThemeAttr() {
  document.documentElement.dataset.theme = prefs.theme;
  document.querySelector('meta[name="theme-color"]').content = prefs.theme === 'light' ? '#f8fafc' : '#0b111a';
}
applyThemeAttr();

function parseHash() {
  const parts = location.hash.slice(1).split(',');
  if (parts.length < 3) return { center: [2.35, 48.85], zoom: 4.5 };
  const [lat, lon, zoom, layerId, modelId, alt] = parts;
  if (layerId && LAYERS.some((l) => l.id === layerId)) {
    state.layerId = layerId;
    state.cat = getLayer().cat;
  }
  if (modelId && WEATHER_MODELS.some((m) => m.id === modelId)) {
    state.weatherModelId = modelId;
    state.surfaceModelId = modelId;
  }
  const layer = getLayer();
  state.alt = alt && layer.alts?.includes(alt) ? alt : 'sfc';
  return Number.isFinite(+lat) && Number.isFinite(+lon) && Number.isFinite(+zoom)
    ? { center: [+lon, +lat], zoom: +zoom }
    : { center: [2.35, 48.85], zoom: 4.5 };
}

function syncHash() {
  const c = map.getCenter();
  history.replaceState(null, '', `#${c.lat.toFixed(3)},${c.lng.toFixed(3)},${map.getZoom().toFixed(2)},${state.layerId},${state.weatherModelId},${state.alt}`);
}

const initView = parseHash();
const styleUrl = () => `https://tiles.openfreemap.org/styles/${prefs.theme === 'light' ? 'positron' : 'dark'}`;

const map = new maplibregl.Map({
  container: 'map',
  center: initView.center,
  zoom: initView.zoom,
  attributionControl: false,
  style: styleUrl(),
});
map.addControl(new maplibregl.NavigationControl(), 'bottom-left');
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

function buildOmUrl(domainId, meta, stepIdx, variable, extra = {}) {
  const ref = new Date(meta.reference_time);
  const vt = new Date(meta.valid_times[stepIdx]);
  const path = `${ref.getUTCFullYear()}/${pad(ref.getUTCMonth() + 1)}/${pad(ref.getUTCDate())}/${pad(ref.getUTCHours())}00Z/${vt.getUTCFullYear()}-${pad(vt.getUTCMonth() + 1)}-${pad(vt.getUTCDate())}T${pad(vt.getUTCHours())}${pad(vt.getUTCMinutes())}.om`;
  const params = new URLSearchParams({
    variable, dark: String(prefs.theme === 'dark'), interpolation: 'linear', color_blend: 'true', ...extra,
  });
  const dt = deltaTimeHoursAt(vt, meta.valid_times);
  if (dt) params.set('delta_time_hours', String(dt));
  return `om://${S3}/${domainId}/${path}?${params}`;
}

function syncBounds() {
  const b = map.getBounds();
  const w = b.getWest();
  const e = b.getEast();
  const s = Math.max(-85, b.getSouth());
  const n = Math.min(85, b.getNorth());
  updateCurrentBounds(e - w >= 360 ? [-180, s, 180, n] : [w, s, e, n]);
}

function attachMapLayers() {
  const anchor = map.getLayer('boundary_state') ? 'boundary_state' : map.getLayer('boundary_3') ? 'boundary_3' : undefined;
  const isDark = prefs.theme === 'dark';
  const lineCol = isDark ? 'rgba(255, 255, 255, 0.38)' : 'rgba(15, 23, 42, 0.42)';
  if (!map.getLayer('coastline')) {
    map.addLayer({
      id: 'coastline', type: 'line', source: 'openmaptiles', 'source-layer': 'water',
      filter: ['all', ['!=', ['get', 'brunnel'], 'tunnel'], ['in', ['get', 'class'], ['literal', ['ocean', 'sea', 'lake']]]],
      paint: { 'line-color': lineCol, 'line-width': 1 },
    }, anchor);
  }
  for (const id of ['boundary_country_z0-4', 'boundary_country_z5-', 'boundary_2']) {
    if (map.getLayer(id)) map.setPaintProperty(id, 'line-color', lineCol);
  }
  for (const l of map.getStyle().layers) {
    if (l.type === 'symbol' && (l.id.startsWith('place_') || l.id.startsWith('label_'))) {
      map.setPaintProperty(l.id, 'text-color', isDark ? '#f8fafc' : '#0f172a');
      map.setPaintProperty(l.id, 'text-halo-color', isDark ? 'rgba(6, 10, 18, 0.88)' : 'rgba(255, 255, 255, 0.90)');
      map.setPaintProperty(l.id, 'text-halo-width', 1.6);
    }
  }
  if (useGpu) {
    if (map.getLayer('weather-field')) map.removeLayer('weather-field');
    if (map.getLayer('weather-wind')) map.removeLayer('weather-wind');
    fieldLayer = new WeatherGpuLayer({ id: 'weather-field', settings, opacity: prefs.opacity, fadeMs: 220 });
    map.addLayer(fieldLayer, 'coastline');
    windLayer = new WeatherGpuLayer({ id: 'weather-wind', settings, drawRaster: false, opacity: 0.9, fadeMs: 220 });
    map.addLayer(windLayer, 'coastline');
  }
  if (!map.getSource('value-labels')) {
    map.addSource('value-labels', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({
      id: 'value-labels',
      type: 'symbol',
      source: 'value-labels',
      layout: {
        'text-field': ['get', 'v'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 12,
      },
      paint: {
        'text-color': isDark ? '#ffffff' : '#0f172a',
        'text-halo-color': isDark ? 'rgba(6, 10, 18, 0.92)' : 'rgba(255, 255, 255, 0.94)',
        'text-halo-width': 1.8,
      },
    });
  }
  if (state.globe) map.setProjection({ type: 'globe' });
}

function formatMapValue(raw, layer, unit) {
  if ((layer.kind === 'rain' || layer.kind === 'snow') && raw < 0.1) return null;
  const c = convertVal(raw, layer.kind, unit);
  if (!Number.isFinite(c.v)) return null;
  if (layer.kind === 'temp') return `${Math.round(c.v)}°`;
  if (layer.kind === 'm') return `${c.v < 10 ? c.v.toFixed(1) : Math.round(c.v)}${c.u}`;
  if (layer.kind === 'rain' || layer.kind === 'snow') return c.v < 10 ? c.v.toFixed(1) : String(Math.round(c.v));
  if (layer.kind === 'current') return c.v.toFixed(1);
  if (layer.kind === 'pres') return prefs.pres === 'inhg' ? c.v.toFixed(1) : String(Math.round(c.v));
  if (layer.kind === 'pct') return `${Math.round(c.v)}%`;
  if (layer.kind === 'vis') return `${c.v < 10 ? c.v.toFixed(1) : Math.round(c.v)}${c.u}`;
  if (layer.kind === 'wind') return String(Math.round(c.v));
  return `${Math.abs(c.v) < 10 ? c.v.toFixed(1) : Math.round(c.v)}${unit === 's' ? 's' : ''}`;
}

async function updateValueLabels() {
  const src = map.getSource('value-labels');
  if (!src) return;
  const seq = ++labelSeq;
  if (!state.showValues || state.isRadar || !state.fieldUrl) {
    src.setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  const layer = getLayer();
  const scale = getColorScale(resolveVariable(layer, state.alt), prefs.theme === 'dark', settings.colorScales);
  const w = map.getCanvas().clientWidth;
  const h = map.getCanvas().clientHeight;
  const step = w <= 780 ? 94 : 132;
  const xStart = w <= 780 ? 44 : 256;
  const xEnd = Math.max(xStart + 40, w - (document.body.classList.contains('drawer-open') && w > 780 ? 410 : 48));
  const yStart = w <= 780 ? 128 : 82;
  const yEnd = Math.max(yStart + 40, h - 120);
  const zoom = map.getZoom();
  const pts = [];
  for (let y = yStart, row = 0; y <= yEnd; y += step, row++) {
    for (let x = xStart + (row % 2 ? step * 0.45 : 0); x <= xEnd; x += step) {
      const ll = map.unproject([x, y]);
      if (ll.lat >= -85 && ll.lat <= 85) pts.push(ll);
    }
  }
  const vals = await Promise.all(pts.map((ll) => getValueFromLatLong(ll.lat, ll.lng, state.fieldUrl, zoom).catch(() => null)));
  if (seq !== labelSeq) return;
  const features = [];
  for (let i = 0; i < pts.length; i++) {
    const val = vals[i];
    if (!val || !Number.isFinite(val.value)) continue;
    const text = formatMapValue(val.value, layer, scale?.unit ?? '');
    if (!text) continue;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [pts[i].lng, pts[i].lat] }, properties: { v: text } });
  }
  src.setData({ type: 'FeatureCollection', features });
}

function renderCategories() {
  const host = $('cat-tabs');
  host.innerHTML = '';
  for (const c of CATEGORIES) {
    const btn = document.createElement('button');
    btn.className = `btn${state.cat === c.id ? ' active' : ''}`;
    btn.textContent = c.label;
    btn.onclick = () => {
      state.cat = c.id;
      const first = LAYERS.find((l) => l.cat === c.id);
      if (first && getLayer().cat !== c.id) selectLayer(first.id);
      else { renderCategories(); renderLayerList(); }
    };
    host.append(btn);
  }
}

function renderLayerList() {
  const host = $('layer-list');
  host.innerHTML = '';
  const stored = new Set(state.meta?.variables ?? []);
  const isWeatherCat = !['radar', 'ocean', 'air'].includes(state.cat);
  for (const l of LAYERS.filter((x) => x.cat === state.cat)) {
    const btn = document.createElement('button');
    const available = !isWeatherCat || !state.meta || variableAvailable(l.id, stored, defaultDerivationRules);
    btn.className = `btn${state.layerId === l.id ? ' active' : ''}`;
    btn.disabled = !available;
    if (!available) btn.title = `Not provided by ${state.activeDomain}`;
    const scale = l.special ? null : getColorScale(l.id, prefs.theme === 'dark', settings.colorScales);
    const unit = l.special === 'radar' ? 'dBZ' : convertVal(0, l.kind, scale?.unit ?? '').u;
    const lbl = document.createElement('span');
    lbl.textContent = l.label;
    const u = document.createElement('span');
    u.className = 'layer-unit';
    u.textContent = unit;
    btn.append(lbl, u);
    btn.onclick = () => {
      selectLayer(l.id);
      $('layer-dock').classList.remove('mobile-open');
    };
    host.append(btn);
  }
}

function renderAltSelect() {
  const sel = $('alt-select');
  const layer = getLayer();
  if (!layer.alts) {
    sel.classList.remove('open');
    return;
  }
  sel.innerHTML = '';
  for (const a of layer.alts) {
    const opt = document.createElement('option');
    opt.value = a;
    opt.textContent = ALT_LABELS[a] ?? a;
    sel.append(opt);
  }
  sel.value = state.alt;
  sel.classList.add('open');
}

function renderLegend() {
  const layer = getLayer();
  if (layer.special === 'radar') {
    $('legend-name').textContent = 'Precipitation Radar';
    $('legend-unit').textContent = 'dBZ';
    $('legend-bar').style.background = 'linear-gradient(to right, #00ecec, #01a0f6, #00ff00, #ffff00, #ff9000, #ff0000, #ff00ff)';
    $('legend-ticks').innerHTML = '<span style="left:0%">Light</span><span style="left:35%">Mod</span><span style="left:70%">Heavy</span><span style="left:100%">Hail</span>';
    return;
  }
  const variable = resolveVariable(layer, state.alt);
  const scale = getColorScale(variable, prefs.theme === 'dark', settings.colorScales);
  if (!scale) {
    $('legend-name').textContent = layer.label;
    $('legend-unit').textContent = '';
    $('legend-bar').style.background = 'var(--btn-bg)';
    $('legend-ticks').innerHTML = '';
    return;
  }
  const stops = scale.type === 'breakpoint' ? scale.breakpoints : [scale.min, scale.max];
  const min = stops[0];
  const max = stops[stops.length - 1];
  const samples = 24;
  const cssStops = [];
  for (let i = 0; i <= samples; i++) {
    const pct = (i / samples) * 100;
    const raw = min + (max - min) * (i / samples);
    const [r, g, b, a] = getColor(scale, raw, true);
    const alpha = a > 1 ? a / 255 : a;
    cssStops.push(`rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha.toFixed(2)}) ${pct.toFixed(1)}%`);
  }
  $('legend-bar').style.background = `linear-gradient(to right, ${cssStops.join(', ')})`;
  const unitInfo = convertVal(min, layer.kind, scale.unit);
  $('legend-name').textContent = state.alt !== 'sfc' && layer.alts ? `${layer.label} · ${state.alt}` : layer.label;
  $('legend-unit').textContent = unitInfo.u;

  const tickVals = scale.type === 'breakpoint' && stops.length >= 5
    ? [0, 0.25, 0.5, 0.75, 1].map((f) => {
      const raw = stops[Math.round(f * (stops.length - 1))];
      return { raw, pct: ((raw - min) / (max - min || 1)) * 100 };
    })
    : [0, 25, 50, 75, 100].map((pct) => ({ raw: min + (max - min) * (pct / 100), pct }));

  const seen = [];
  for (const t of tickVals) {
    if (!seen.length || t.pct - seen.at(-1).pct >= 14 || t.pct === 100) seen.push(t);
  }
  const convSpan = Math.abs(convertVal(max, layer.kind, scale.unit).v - convertVal(min, layer.kind, scale.unit).v);
  $('legend-ticks').innerHTML = seen.map(({ raw, pct }) => {
    const c = convertVal(raw, layer.kind, scale.unit).v;
    const txt = convSpan <= 15 && layer.kind !== 'temp' ? c.toFixed(1) : Math.round(c);
    return `<span style="left:${pct.toFixed(1)}%">${txt}</span>`;
  }).join('');
}

function renderDayTabs() {
  const host = $('day-tabs');
  host.innerHTML = '';
  if (state.isRadar) {
    const span = document.createElement('span');
    span.className = 'radar-note';
    span.textContent = 'Live composite radar · 10-min intervals (RainViewer · z≤7 overzoom)';
    host.append(span);
    return;
  }
  if (!state.meta) return;
  const seen = new Map();
  state.meta.valid_times.forEach((t, i) => {
    const d = new Date(t);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (!seen.has(key)) seen.set(key, { i, label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) });
  });
  const ad = new Date(state.meta.valid_times[state.step]);
  const activeKey = `${ad.getFullYear()}-${ad.getMonth()}-${ad.getDate()}`;
  let idx = 0;
  for (const [key, info] of seen) {
    if (idx++ > 9) break;
    const btn = document.createElement('button');
    btn.className = `btn${key === activeKey ? ' active' : ''}`;
    btn.textContent = info.label;
    btn.onclick = () => { stopPlay(); setStep(info.i); };
    host.append(btn);
  }
}

async function fetchMeta(metaDomain) {
  const hit = metaCache.get(metaDomain);
  if (hit && Date.now() - hit.at < META_TTL_MS) return hit.data;
  const res = await fetch(`${S3}/${metaDomain}/latest.json`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  metaCache.set(metaDomain, { data, at: Date.now() });
  return data;
}

function clearRadarLayers() {
  for (const s of ['radar-0', 'radar-1']) {
    if (map.getLayer(s)) map.removeLayer(s);
    if (map.getSource(s)) map.removeSource(s);
  }
}

function clearFallbackLayers() {
  for (const id of ['weather-raster-0', 'weather-raster-1', 'weather-contours', 'weather-arrows']) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  for (const id of ['weather-raster-0', 'weather-raster-1', 'weather-vec', 'weather-wind-vec']) {
    if (map.getSource(id)) map.removeSource(id);
  }
}

function setStep(idx, immediate = true) {
  const max = Number($('slider').max);
  state.step = Math.max(0, Math.min(max, idx));
  $('slider').value = String(state.step);
  renderDayTabs();
  if (immediate) renderMapData();
  else {
    clearTimeout(sliderTimer);
    sliderTimer = setTimeout(renderMapData, 80);
  }
}

function jumpToNow() {
  stopPlay();
  if (state.isRadar) {
    setStep(Math.max(0, state.radarFrames.length - 1));
    return;
  }
  if (!state.meta) return;
  const now = Date.now();
  const best = state.meta.valid_times.reduce((b, t, i) =>
    Math.abs(Date.parse(t) - now) < Math.abs(Date.parse(state.meta.valid_times[b]) - now) ? i : b, 0);
  setStep(best);
}

function stopPlay() {
  if (!state.playing) return;
  state.playing = false;
  $('play-btn').textContent = '▶ Play';
  $('play-btn').classList.remove('active');
  clearTimeout(playTimer);
}

async function selectLayer(layerId) {
  stopPlay();
  state.layerId = layerId;
  const layer = getLayer();
  state.cat = layer.cat;
  if (!layer.alts) state.alt = 'sfc';
  await activateCurrentLayer();
}

async function activateCurrentLayer() {
  const seq = ++layerSeq;
  const layer = getLayer();
  const wasRadar = state.isRadar;
  state.isRadar = layer.special === 'radar';
  renderCategories();
  renderLayerList();
  renderAltSelect();
  updateToolbarUI();
  syncHash();

  if (state.isRadar) {
    setStatus('loading', 'Radar…');
    $('model-select').disabled = true;
    try {
      const res = await fetch('https://api.rainviewer.com/public/weather-maps.json');
      if (!res.ok) throw new Error(`Radar HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== layerSeq) return;
      state.radarHost = data.host;
      const past = data.radar?.past ?? [];
      state.radarFrames = [...past, ...(data.radar?.nowcast ?? [])];
      if (!state.radarFrames.length) throw new Error('No radar frames');
      state.step = Math.max(0, (past.length || state.radarFrames.length) - 1);
      $('slider').max = String(state.radarFrames.length - 1);
      $('slider').value = String(state.step);
      $('run-label').textContent = 'RainViewer Live';
      renderLegend();
      renderDayTabs();
      await renderMapData();
    } catch (err) {
      console.error('Radar load failed:', err);
      if (seq === layerSeq) setStatus('error', 'Radar error');
    }
    return;
  }

  clearRadarLayers();
  $('model-select').disabled = Boolean(layer.domain);

  let domainId = layer.domain ?? state.weatherModelId;
  let metaDomain = layer.domain ?? WEATHER_MODELS.find((m) => m.id === domainId)?.meta ?? domainId;
  if (!layer.domain && state.alt === 'sfc' && state.surfaceModelId && state.weatherModelId !== state.surfaceModelId) {
    domainId = state.surfaceModelId;
    metaDomain = WEATHER_MODELS.find((m) => m.id === domainId)?.meta ?? domainId;
    state.weatherModelId = domainId;
    $('model-select').value = domainId;
  }

  const targetVar = resolveVariable(layer, state.alt);
  setStatus('loading', 'Model…');
  try {
    let meta = await fetchMeta(metaDomain);
    if (seq !== layerSeq) return;
    if (!layer.domain && !variableAvailable(targetVar, new Set(meta.variables), defaultDerivationRules)) {
      const fallback = state.alt !== 'sfc' ? 'meteofrance_arpege_world025' : 'ecmwf_ifs';
      const fbModel = WEATHER_MODELS.find((m) => m.id === fallback);
      const fbMeta = await fetchMeta(fbModel.meta);
      if (seq !== layerSeq) return;
      if (variableAvailable(targetVar, new Set(fbMeta.variables), defaultDerivationRules)) {
        domainId = fbModel.id;
        metaDomain = fbModel.meta;
        state.weatherModelId = fbModel.id;
        $('model-select').value = fbModel.id;
        meta = fbMeta;
        toast(`Switched to ${fbModel.label} for ${state.alt}`);
      } else {
        state.layerId = 'temperature_2m';
        state.alt = 'sfc';
        renderAltSelect();
        syncHash();
        toast('Layer unavailable in this model');
      }
    }

    const prevTime = !wasRadar ? state.meta?.valid_times?.[state.step] : null;
    state.activeDomain = domainId;
    state.meta = meta;
    const anchorMs = prevTime ? Date.parse(prevTime) : Date.now();
    state.step = meta.valid_times.reduce((best, t, i) =>
      Math.abs(Date.parse(t) - anchorMs) < Math.abs(Date.parse(meta.valid_times[best]) - anchorMs) ? i : best, 0);
    $('slider').max = String(meta.valid_times.length - 1);
    $('slider').value = String(state.step);
    $('run-label').textContent = `${domainId.replace(/_/g, ' ')} · ${meta.reference_time.slice(11, 16)}Z`;
    renderLayerList();
    renderLegend();
    renderDayTabs();
    await renderMapData();
  } catch (err) {
    console.error('Model load failed:', err);
    if (seq === layerSeq) setStatus('error', navigator.onLine ? 'Model error' : 'Offline');
  }
}

async function renderMapData() {
  const layer = getLayer();
  activeAbort?.abort();
  const ctrl = new AbortController();
  activeAbort = ctrl;

  if (state.isRadar) {
    const frame = state.radarFrames[state.step];
    if (!frame) return;
    state.hasWind = false;
    updateToolbarUI();
    if (useGpu) {
      fieldLayer?.setOpacity(0);
      windLayer?.setParticles(undefined);
      windLayer?.setArrows(undefined);
    }
    clearFallbackLayers();
    const nextSlot = 1 - state.radarSlot;
    const nextId = `radar-${nextSlot}`;
    const prevId = `radar-${state.radarSlot}`;
    if (map.getLayer(nextId)) map.removeLayer(nextId);
    if (map.getSource(nextId)) map.removeSource(nextId);
    map.addSource(nextId, {
      type: 'raster',
      tiles: [`${state.radarHost}${frame.path}/256/{z}/{x}/{y}/6/1_1.png`],
      tileSize: 256,
      maxzoom: 7,
    });
    map.addLayer({ id: nextId, type: 'raster', source: nextId, paint: { 'raster-opacity': prefs.opacity } }, 'coastline');
    state.radarSlot = nextSlot;
    map.once('idle', () => {
      if (state.radarSlot === nextSlot) {
        if (map.getLayer(prevId)) map.removeLayer(prevId);
        if (map.getSource(prevId)) map.removeSource(prevId);
      }
    });
    $('time-label').textContent = fmtTimelineTime(frame.time * 1000);
    setStatus('', 'Live Radar');
    updateValueLabels();
    if (state.selectedLoc) updateDrawerHero();
    return;
  }

  if (!state.meta) return;
  const variable = resolveVariable(layer, state.alt);
  const extra = state.contours && layer.contours ? { contours: 'true', intervals: layer.contours } : {};
  state.fieldUrl = buildOmUrl(state.activeDomain, state.meta, state.step, variable, extra);

  const stored = new Set(state.meta.variables);
  const windVar = layer.particles ? variable : resolveWindVariable(state.alt);
  state.hasWind = variableAvailable(windVar, stored, defaultDerivationRules);
  state.windUrl = state.hasWind ? buildOmUrl(state.activeDomain, state.meta, state.step, windVar) : '';
  updateToolbarUI();

  $('time-label').textContent = fmtTimelineTime(state.meta.valid_times[state.step]);
  setStatus('loading', 'Rendering');

  const color = inkRgb();
  const contourStyle = { color, classAlphas: [0.35, 0.55, 0.75, 0.9], classWidths: [1, 1.3, 1.6, 2], moduli: [4, 12, 20] };
  const arrowCfg = {
    spacingPx: 44, sizePx: 22, color,
    levels: [{ minSpeed: 0.5, alpha: 0.4, width: 1.2 }, { minSpeed: 5, alpha: 0.7, width: 1.6 }, { minSpeed: 12, alpha: 0.95, width: 2.1 }],
  };
  const particleCfg = layer.particles === 'dash'
    ? { count: 2500, sizePx: 2.2, color, opacity: 0.8, speedPxPerSec: 1.1, fadeOpacity: 0.92, maxAgeSec: 3.5, shape: 'dash', dashLengthPx: 9, calmThreshold: 0.3 }
    : layer.particles === 'current'
      ? { count: 3600, sizePx: 1.9, color, opacity: 0.8, speedPxPerSec: 18, fadeOpacity: 0.95, maxAgeSec: 4.5, calmThreshold: 0.05 }
      : { count: 4096, sizePx: 1.8, color, opacity: 0.74, speedPxPerSec: 1.6, zoomSpeedGain: 0.25, fadeOpacity: 0.95, maxAgeSec: 4.5, calmThreshold: 1.5 };

  try {
    if (useGpu) {
      fieldLayer.setOpacity(prefs.opacity);
      fieldLayer.setContours(state.contours && layer.contours ? contourStyle : undefined);
      const tasks = [fieldLayer.setUrl(state.fieldUrl, ctrl.signal)];
      if (windLayer && state.hasWind && state.windMode !== 'off') {
        const useParticles = state.windMode === 'streamlines' && gpu.particles;
        windLayer.setParticles(useParticles ? particleCfg : undefined);
        windLayer.setArrows(!useParticles ? arrowCfg : undefined);
        tasks.push(windLayer.setUrl(state.windUrl, ctrl.signal));
      } else {
        windLayer?.setParticles(undefined);
        windLayer?.setArrows(undefined);
      }
      await Promise.all(tasks);
    } else {
      const nextSlot = 1 - state.rasterSlot;
      const nextId = `weather-raster-${nextSlot}`;
      const prevId = `weather-raster-${state.rasterSlot}`;
      if (map.getLayer(nextId)) map.removeLayer(nextId);
      if (map.getSource(nextId)) map.removeSource(nextId);
      map.addSource(nextId, { type: 'raster', url: state.fieldUrl });
      map.addLayer({ id: nextId, type: 'raster', source: nextId, paint: { 'raster-opacity': prefs.opacity } }, 'coastline');
      state.rasterSlot = nextSlot;
      map.once('idle', () => {
        if (state.rasterSlot === nextSlot) {
          if (map.getLayer(prevId)) map.removeLayer(prevId);
          if (map.getSource(prevId)) map.removeSource(prevId);
          updateValueLabels();
        }
      });
      for (const id of ['weather-contours', 'weather-arrows']) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of ['weather-vec', 'weather-wind-vec']) if (map.getSource(id)) map.removeSource(id);
      if (state.contours && layer.contours) {
        map.addSource('weather-vec', { type: 'vector', url: state.fieldUrl });
        map.addLayer({ id: 'weather-contours', type: 'line', source: 'weather-vec', 'source-layer': 'contours', paint: { 'line-color': inkCss(), 'line-width': 1.2, 'line-opacity': 0.7 } }, 'coastline');
      }
      if (state.hasWind && state.windMode !== 'off') {
        map.addSource('weather-wind-vec', { type: 'vector', url: `${state.windUrl}&arrows=true` });
        map.addLayer({ id: 'weather-arrows', type: 'line', source: 'weather-wind-vec', 'source-layer': 'wind-arrows', paint: { 'line-color': inkCss(), 'line-width': 1.4, 'line-opacity': 0.8 } }, 'coastline');
      }
    }
    if (!ctrl.signal.aborted) {
      setStatus('', useGpu ? 'WebGL2' : 'Tiles');
      updateValueLabels();
      if (state.selectedLoc) {
        updateDrawerHero();
        if (state.drawerTab === 'meteogram' || state.drawerTab === 'sounding') renderDrawerTab();
      }
    }
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.error('Render failed:', err);
      setStatus('error', 'Load error');
    }
  }
}

async function tickPlay() {
  if (!state.playing) return;
  const max = Number($('slider').max);
  if (max <= 0) return;
  state.step = (state.step + 1) % (max + 1);
  $('slider').value = String(state.step);
  renderDayTabs();
  await renderMapData();
  if (!useGpu || state.isRadar) {
    await new Promise((r) => { const t = setTimeout(r, 900); map.once('idle', () => { clearTimeout(t); r(); }); });
  }
  if (state.playing) playTimer = setTimeout(tickPlay, Math.round(650 / SPEEDS[state.speedIdx]));
}

function togglePlay() {
  state.playing = !state.playing;
  $('play-btn').textContent = state.playing ? '❚❚ Pause' : '▶ Play';
  $('play-btn').classList.toggle('active', state.playing);
  clearTimeout(playTimer);
  if (state.playing) tickPlay();
}

function cycleWindMode() {
  const order = useGpu && gpu.particles ? ['streamlines', 'arrows', 'off'] : ['arrows', 'off'];
  state.windMode = order[(order.indexOf(state.windMode) + 1) % order.length];
  updateToolbarUI();
  renderMapData();
}

function updateToolbarUI() {
  const layer = getLayer();
  const canWind = !state.isRadar && state.hasWind;
  const canIso = !state.isRadar && Boolean(layer.contours);
  const canVal = !state.isRadar;
  const labels = { streamlines: '≈ Wind', arrows: '↗ Arrows', off: '✕ Wind' };
  $('wind-btn').textContent = labels[state.windMode];
  $('wind-btn').disabled = !canWind;
  $('wind-btn').classList.toggle('active', canWind && state.windMode !== 'off');
  $('contour-btn').disabled = !canIso;
  $('contour-btn').classList.toggle('active', canIso && state.contours);
  $('values-btn').disabled = !canVal;
  $('values-btn').classList.toggle('active', canVal && state.showValues);
  $('globe-btn').classList.toggle('active', state.globe);
}

function renderFavorites() {
  const host = $('fav-chips');
  host.innerHTML = '';
  for (const f of favorites) {
    const chip = document.createElement('button');
    chip.className = 'chip';
    chip.textContent = `★ ${f.name}`;
    chip.onclick = () => openLocation(f.lat, f.lon, f.name, true);
    host.append(chip);
  }
  if (state.selectedLoc) {
    const isFav = favorites.some((f) => Math.hypot(f.lat - state.selectedLoc.lat, f.lon - state.selectedLoc.lon) < 0.08);
    $('fav-btn').textContent = isFav ? '★' : '☆';
    $('fav-btn').classList.toggle('active', isFav);
  }
}

function closeDrawer() {
  $('drawer').classList.remove('open');
  document.body.classList.remove('drawer-open');
  marker?.remove();
  marker = null;
  state.selectedLoc = null;
  locAbort?.abort();
}

function updateDrawerSub() {
  if (!state.selectedLoc || !state.locData?.fc) return;
  const { lat, lon } = state.selectedLoc;
  const { fc, tzOffsetSec } = state.locData;
  const sr = fc.daily?.sunrise?.[0] ? fmtLocalClock(Date.parse(fc.daily.sunrise[0] + 'Z') - tzOffsetSec * 1000, tzOffsetSec, true) : '—';
  const ss = fc.daily?.sunset?.[0] ? fmtLocalClock(Date.parse(fc.daily.sunset[0] + 'Z') - tzOffsetSec * 1000, tzOffsetSec, true) : '—';
  const elev = convertVal(fc.elevation ?? 0, 'm');
  $('drawer-sub').textContent = `${lat.toFixed(2)}°, ${lon.toFixed(2)}° · ${Math.round(elev.v)} ${elev.u} · ☀ ${sr}–${ss} · ${moonPhase(new Date())}`;
}

async function fetchJsonChecked(url, signal) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function placeNameNear(point) {
  if (!point) return null;
  const box = [[point.x - 28, point.y - 28], [point.x + 28, point.y + 28]];
  const layers = map.getStyle().layers.filter((l) => l.type === 'symbol' && (l.id.startsWith('place_') || l.id.startsWith('label_'))).map((l) => l.id);
  const feats = map.queryRenderedFeatures(box, { layers });
  const name = feats.find((f) => f.properties?.name)?.properties?.name;
  return name ? `Near ${name}` : null;
}

async function openLocation(lat, lon, name, fly = false, screenPoint = null) {
  locAbort?.abort();
  locAbort = new AbortController();
  const seq = ++locSeq;
  const sig = locAbort.signal;

  const resolvedName = name || placeNameNear(screenPoint) || `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
  state.selectedLoc = { lat, lon, name: resolvedName };
  if (fly) map.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 7.5), duration: 850 });
  marker?.remove();
  marker = new maplibregl.Marker({ color: prefs.theme === 'light' ? '#0284c7' : '#38bdf8' }).setLngLat([lon, lat]).addTo(map);
  $('drawer').classList.add('open');
  document.body.classList.add('drawer-open');
  $('drawer-title').textContent = state.selectedLoc.name;
  $('drawer-sub').textContent = `${lat.toFixed(3)}°, ${lon.toFixed(3)}° · Loading forecast…`;
  $('drawer-body').innerHTML = '<div class="chart-card">Loading 48h meteogram, 14-day, models & sounding…</div>';
  renderFavorites();
  updateDrawerHero();

  const pVars = SOUNDING_LEVELS.flatMap((l) => [`temperature_${l.p}hPa`, `wind_speed_${l.p}hPa`, `relative_humidity_${l.p}hPa`]).join(',');
  const [fcRes, aqRes, mmRes, marRes, profRes] = await Promise.allSettled([
    fetchJsonChecked(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,sunrise,sunset,uv_index_max&forecast_days=14&timezone=auto&wind_speed_unit=ms`, sig),
    fetchJsonChecked(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=european_aqi,pm2_5,uv_index`, sig),
    fetchJsonChecked(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,precipitation&models=${COMPARE_MODELS.map((m) => m.id).join(',')}&forecast_days=4&timezone=UTC`, sig),
    fetchJsonChecked(`https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lon}&current=wave_height,wave_period,swell_wave_height,sea_surface_temperature`, sig),
    fetchJsonChecked(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${pVars}&forecast_days=4&timezone=UTC&wind_speed_unit=ms`, sig),
  ]);
  if (seq !== locSeq || sig.aborted) return;

  if (fcRes.status !== 'fulfilled') {
    console.error('Forecast load failed:', fcRes.reason);
    $('drawer-body').innerHTML = '<div class="chart-card">Could not fetch forecast data.</div>';
    return;
  }

  const fc = fcRes.value;
  const tzOffsetSec = fc.utc_offset_seconds ?? 0;
  const fcUtcMs = fc.hourly.time.map((t) => Date.parse(t + 'Z') - tzOffsetSec * 1000);
  state.locData = {
    fc,
    fcUtcMs,
    tzOffsetSec,
    aq: aqRes.status === 'fulfilled' ? aqRes.value : null,
    mm: mmRes.status === 'fulfilled' ? mmRes.value : null,
    mar: marRes.status === 'fulfilled' ? marRes.value : null,
    prof: profRes.status === 'fulfilled' ? profRes.value : null,
  };
  updateDrawerSub();
  updateDrawerHero();
  renderDrawerTab();
}

function hourlyFallbackAt(targetMs) {
  const ld = state.locData;
  if (!ld?.fcUtcMs?.length) return null;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < ld.fcUtcMs.length; i++) {
    const diff = Math.abs(ld.fcUtcMs[i] - targetMs);
    if (diff < bestDiff) { bestDiff = diff; best = i; }
  }
  const h = ld.fc.hourly;
  return { temp: h.temperature_2m?.[best], rain: h.precipitation?.[best], wind: h.wind_speed_10m?.[best], dir: h.wind_direction_10m?.[best] };
}

async function updateDrawerHero() {
  if (!state.selectedLoc) return;
  const seq = ++heroSeq;
  const { lat, lon } = state.selectedLoc;
  const layer = getLayer();
  const zoom = map.getZoom();
  const scale = state.isRadar ? null : getColorScale(resolveVariable(layer, state.alt), prefs.theme === 'dark', settings.colorScales);
  const sampleWindFromMap = !state.isRadar && !layer.particles && state.windUrl;
  const [val, wind] = await Promise.all([
    state.fieldUrl && !state.isRadar ? getValueFromLatLong(lat, lon, state.fieldUrl, zoom).catch(() => null) : null,
    sampleWindFromMap ? getValueFromLatLong(lat, lon, state.windUrl, zoom).catch(() => null) : null,
  ]);
  if (seq !== heroSeq || !state.selectedLoc) return;

  const fb = hourlyFallbackAt(activeTimeMs());
  let mainRaw = val && Number.isFinite(val.value) ? val.value : NaN;
  if (!Number.isFinite(mainRaw) && fb) {
    if (layer.id === 'temperature_2m') mainRaw = fb.temp;
    else if (layer.id === 'precipitation' || layer.id === 'rain') mainRaw = fb.rain;
    else if (layer.id === 'wind_speed_10m') mainRaw = fb.wind;
  }
  const windRaw = wind && Number.isFinite(wind.value) ? wind.value : fb?.wind;
  const windDir = wind && Number.isFinite(wind.direction) ? wind.direction : fb?.dir;

  const mainConv = Number.isFinite(mainRaw) ? convertVal(mainRaw, layer.kind, scale?.unit ?? '') : null;
  const windConv = Number.isFinite(windRaw) ? convertVal(windRaw, 'wind', 'm/s') : null;
  const dir = Number.isFinite(windDir) ? ` ${DIRS[Math.round(windDir / 45) % 8]}` : '';
  const aqi = state.locData?.aq?.current?.european_aqi;
  const pm25 = state.locData?.aq?.current?.pm2_5;
  const uv = state.locData?.aq?.current?.uv_index;

  $('drawer-hero').innerHTML = `
    <div class="stat"><span class="stat-k">${layer.label}</span><span class="stat-v">${mainConv ? `${mainConv.v.toFixed(1)} ${mainConv.u}` : '—'}</span></div>
    <div class="stat"><span class="stat-k">Wind</span><span class="stat-v">${windConv ? `${Math.round(windConv.v)} ${windConv.u}${dir}` : '—'}</span></div>
    <div class="stat"><span class="stat-k">AQI · PM2.5 (now)</span><span class="stat-v">${aqi != null ? `${aqi} · ${(pm25 ?? 0).toFixed(0)}µg · UV ${(uv ?? 0).toFixed(0)}` : '—'}</span></div>
  `;
}

function svgChartAxes(W, H, padL, padR, padT, padB, yMin, yMax, ySuffix = '') {
  const yMid = (yMin + yMax) / 2;
  const y1 = padT;
  const y2 = (padT + H - padB) / 2;
  const y3 = H - padB;
  return `
    <line x1="${padL}" y1="${y1}" x2="${W - padR}" y2="${y1}" stroke="var(--grid-line)" stroke-dasharray="2 3"/>
    <line x1="${padL}" y1="${y2}" x2="${W - padR}" y2="${y2}" stroke="var(--grid-line)" stroke-dasharray="2 3"/>
    <line x1="${padL}" y1="${y3}" x2="${W - padR}" y2="${y3}" stroke="var(--grid-line)"/>
    <text x="2" y="${y1 + 4}" fill="var(--muted)" font-size="9">${Math.round(yMax)}${ySuffix}</text>
    <text x="2" y="${y2 + 3}" fill="var(--muted)" font-size="9">${Math.round(yMid)}${ySuffix}</text>
    <text x="2" y="${y3}" fill="var(--muted)" font-size="9">${Math.round(yMin)}${ySuffix}</text>
  `;
}

function buildSegmentedPath(values, xOf, yOf) {
  let d = '';
  let open = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isFinite(v)) {
      d += `${open ? 'L' : 'M'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)} `;
      open = true;
    } else {
      open = false;
    }
  }
  return d;
}

function renderDrawerTab() {
  if (!state.locData) return;
  for (const b of document.querySelectorAll('.drawer-tabs .btn')) b.classList.toggle('active', b.dataset.tab === state.drawerTab);
  const { fc, fcUtcMs, mm, mar, prof, tzOffsetSec } = state.locData;
  const body = $('drawer-body');
  const activeMs = activeTimeMs();

  if (state.drawerTab === 'meteogram') {
    const h = fc.hourly;
    const nowIdx = Math.max(0, fcUtcMs.findIndex((ms) => ms >= Date.now() - 3600000));
    const n = Math.min(48, fcUtcMs.length - nowIdx);
    const times = fcUtcMs.slice(nowIdx, nowIdx + n);
    const temps = h.temperature_2m.slice(nowIdx, nowIdx + n).map((v) => convertVal(v, 'temp').v);
    const rains = h.precipitation.slice(nowIdx, nowIdx + n).map((v) => convertVal(v, 'rain').v);
    const winds = h.wind_speed_10m.slice(nowIdx, nowIdx + n).map((v) => convertVal(v, 'wind').v);
    const dirs = h.wind_direction_10m.slice(nowIdx, nowIdx + n);
    const codes = h.weather_code.slice(nowIdx, nowIdx + n);
    const tUnit = convertVal(0, 'temp').u;
    const rUnit = convertVal(0, 'rain').u;
    const wUnit = convertVal(0, 'wind').u;

    const W = 344, H = 166, padL = 30, padR = 14, padT = 26, padB = 22;
    const tMin = Math.floor(Math.min(...temps) - 1);
    const tMax = Math.ceil(Math.max(...temps) + 1);
    const rMax = Math.max(2, ...rains);
    const xOf = (i) => padL + (i / (n - 1)) * (W - padL - padR);
    const yT = (v) => padT + (1 - (v - tMin) / (tMax - tMin || 1)) * (H - padT - padB);
    const pts = temps.map((v, i) => `${xOf(i).toFixed(1)},${yT(v).toFixed(1)}`).join(' ');
    const bars = rains.map((v, i) => {
      const bh = (v / rMax) * 44;
      return bh > 0.5 ? `<rect x="${(xOf(i) - 2.2).toFixed(1)}" y="${(H - padB - bh).toFixed(1)}" width="4.4" height="${bh.toFixed(1)}" rx="1.5" fill="rgba(56,189,248,0.6)"/>` : '';
    }).join('');
    const icons = [0, 8, 16, 24, 32, 40, n - 1].map((i) =>
      `<text x="${xOf(i)}" y="14" text-anchor="middle" font-size="11">${wmoIcon(codes[i])}</text>`
    ).join('');
    const xTicks = [0, 12, 24, 36, n - 1].map((i, k) => {
      const anchor = k === 0 ? 'start' : k === 4 ? 'end' : 'middle';
      return `<text x="${xOf(i)}" y="${H - 5}" text-anchor="${anchor}" fill="var(--muted)" font-size="9">${fmtLocalClock(times[i], tzOffsetSec)}</text>`;
    }).join('');
    const curFrac = (activeMs - times[0]) / (times[n - 1] - times[0] || 1);
    const cursorLine = curFrac >= 0 && curFrac <= 1
      ? `<line x1="${(padL + curFrac * (W - padL - padR)).toFixed(1)}" y1="${padT - 4}" x2="${(padL + curFrac * (W - padL - padR)).toFixed(1)}" y2="${H - padB}" stroke="var(--accent)" stroke-width="1.4" opacity="0.85"/>`
      : '';

    const wH = 104;
    const wMax = Math.max(10, ...winds);
    const wPts = winds.map((v, i) => `${xOf(i).toFixed(1)},${(20 + (1 - v / wMax) * 58).toFixed(1)}`).join(' ');
    const wArrows = [0, 8, 16, 24, 32, 40, n - 1].map((i) =>
      `<text x="${xOf(i)}" y="12" text-anchor="middle" fill="var(--muted)" font-size="9">${DIRS[Math.round(dirs[i] / 45) % 8]}</text>`
    ).join('');
    const wTicks = [0, 12, 24, 36, n - 1].map((i, k) => {
      const anchor = k === 0 ? 'start' : k === 4 ? 'end' : 'middle';
      return `<text x="${xOf(i)}" y="${wH - 4}" text-anchor="${anchor}" fill="var(--muted)" font-size="9">${fmtLocalClock(times[i], tzOffsetSec)}</text>`;
    }).join('');

    const marineCard = mar?.current?.wave_height != null ? `
      <div class="chart-card">
        <div class="chart-head"><span>Marine Conditions</span><span>Open-Meteo Marine</span></div>
        <div class="marine-grid">
          <div>Wave: <strong>${convertVal(mar.current.wave_height, 'm').v.toFixed(1)} ${convertVal(0, 'm').u}</strong></div>
          <div>Swell: <strong>${convertVal(mar.current.swell_wave_height ?? 0, 'm').v.toFixed(1)} ${convertVal(0, 'm').u}</strong></div>
          <div>Period: <strong>${(mar.current.wave_period ?? 0).toFixed(1)} s</strong></div>
          <div>Sea Temp: <strong>${mar.current.sea_surface_temperature != null ? `${convertVal(mar.current.sea_surface_temperature, 'temp').v.toFixed(1)} ${tUnit}` : '—'}</strong></div>
        </div>
      </div>` : '';

    body.innerHTML = `
      <div class="chart-card">
        <div class="chart-head"><span>48h Temp (${tUnit}) & Rain (${rUnit}, max ${rMax.toFixed(1)})</span><span>${Math.min(...temps).toFixed(0)}° / ${Math.max(...temps).toFixed(0)}°</span></div>
        <svg id="meteo-svg" viewBox="0 0 ${W} ${H}" style="cursor:pointer">
          <defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f97316" stop-opacity="0.30"/><stop offset="100%" stop-color="#38bdf8" stop-opacity="0.02"/></linearGradient></defs>
          ${svgChartAxes(W, H, padL, padR, padT, padB, tMin, tMax, '°')}
          ${icons}
          ${bars}
          <polygon points="${xOf(0)},${H - padB} ${pts} ${xOf(n - 1)},${H - padB}" fill="url(#tg)"/>
          <polyline points="${pts}" fill="none" stroke="var(--temp-line)" stroke-width="2" stroke-linejoin="round"/>
          ${cursorLine}
          ${xTicks}
        </svg>
      </div>
      <div class="chart-card">
        <div class="chart-head"><span>48h Wind (${wUnit}) & Direction</span><span>Peak ${Math.round(Math.max(...winds))} ${wUnit}</span></div>
        <svg viewBox="0 0 ${W} ${wH}">
          ${svgChartAxes(W, wH, padL, padR, 20, 20, 0, wMax)}
          ${wArrows}
          <polyline points="${wPts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
          ${wTicks}
        </svg>
      </div>
      ${marineCard}
    `;

    $('meteo-svg').onclick = (ev) => {
      if (!state.meta || state.isRadar) return;
      const rect = ev.currentTarget.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, ((ev.clientX - rect.left) / rect.width * W - padL) / (W - padL - padR)));
      const targetMs = times[Math.round(frac * (n - 1))];
      const best = state.meta.valid_times.reduce((b, t, i) =>
        Math.abs(Date.parse(t) - targetMs) < Math.abs(Date.parse(state.meta.valid_times[b]) - targetMs) ? i : b, 0);
      stopPlay();
      setStep(best);
    };
    return;
  }

  if (state.drawerTab === 'daily') {
    const d = fc.daily;
    const mins = d.temperature_2m_min.map((v) => convertVal(v, 'temp').v);
    const maxs = d.temperature_2m_max.map((v) => convertVal(v, 'temp').v);
    const lo = Math.min(...mins);
    const hi = Math.max(...maxs);
    const rU = convertVal(0, 'rain_sum').u;
    const wU = convertVal(0, 'wind').u;
    body.innerHTML = `<div class="chart-card">
      <div class="day-head"><span>Day</span><span></span><span>${rU}</span><span>Low – High</span><span style="text-align:right">${wU}</span><span style="text-align:right">UV</span></div>
      ${d.time.map((t, i) => {
        const day = i === 0 ? 'Today' : new Date(t + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
        const rain = convertVal(d.precipitation_sum[i], 'rain_sum').v;
        const left = ((mins[i] - lo) / (hi - lo || 1)) * 100;
        const width = Math.max(8, ((maxs[i] - mins[i]) / (hi - lo || 1)) * 100);
        return `<div class="day-row">
          <span>${day}</span>
          <span>${wmoIcon(d.weather_code[i])}</span>
          <span class="day-rain">${rain > 0.05 ? rain.toFixed(1) : ''}</span>
          <div class="temp-bar-wrap">
            <span class="temp-num lo">${Math.round(mins[i])}°</span>
            <div class="temp-track"><div class="temp-fill" style="left:${left.toFixed(1)}%;width:${width.toFixed(1)}%"></div></div>
            <span class="temp-num">${Math.round(maxs[i])}°</span>
          </div>
          <span class="day-muted">${Math.round(convertVal(d.wind_speed_10m_max[i], 'wind').v)}</span>
          <span class="day-muted">${Math.round(d.uv_index_max?.[i] ?? 0)}</span>
        </div>`;
      }).join('')}
    </div>`;
    return;
  }

  if (state.drawerTab === 'models') {
    if (!mm?.hourly?.time?.length) { body.innerHTML = '<div class="chart-card">Multi-model comparison unavailable.</div>'; return; }
    const h = mm.hourly;
    const startIdx = Math.max(0, h.time.findIndex((t) => Date.parse(t + 'Z') >= Date.now() - 3600000));
    const n = Math.min(72, h.time.length - startIdx);
    const times = h.time.slice(startIdx, startIdx + n).map((t) => Date.parse(t + 'Z'));
    const series = COMPARE_MODELS.map((m) => ({
      ...m,
      temps: (h[`temperature_2m_${m.id}`] ?? []).slice(startIdx, startIdx + n).map((v) => (v == null ? NaN : convertVal(v, 'temp').v)),
      rains: (h[`precipitation_${m.id}`] ?? []).slice(startIdx, startIdx + n).map((v) => (v == null ? 0 : convertVal(v, 'rain_sum').v)),
    })).filter((s) => s.temps.some(Number.isFinite));

    const allT = series.flatMap((s) => s.temps.filter(Number.isFinite));
    if (!allT.length) { body.innerHTML = '<div class="chart-card">Multi-model comparison unavailable.</div>'; return; }
    const tMin = Math.floor(Math.min(...allT) - 1);
    const tMax = Math.ceil(Math.max(...allT) + 1);
    const W = 344, H = 158, padL = 30, padR = 16, padT = 12, padB = 22;
    const xOf = (i) => padL + (i / (n - 1)) * (W - padL - padR);
    const yT = (v) => padT + (1 - (v - tMin) / (tMax - tMin || 1)) * (H - padT - padB);

    const paths = series.map((s) =>
      `<path d="${buildSegmentedPath(s.temps, xOf, yT)}" fill="none" stroke="${s.color}" stroke-width="1.8" opacity="0.92"/>`
    ).join('');
    const xLabels = [0, 24, 48, n - 1].map((i, k) => {
      const anchor = k === 0 ? 'start' : k === 3 ? 'end' : 'middle';
      const lbl = new Date(times[i] + tzOffsetSec * 1000).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
      return `<text x="${xOf(i)}" y="${H - 5}" text-anchor="${anchor}" fill="var(--muted)" font-size="9">${lbl}</text>`;
    }).join('');

    const rU = convertVal(0, 'rain_sum').u;
    const rainTotals = series.map((s) => {
      const sum = s.rains.reduce((a, b) => a + b, 0);
      return `<div class="set-row"><span><i class="swatch" style="background:${s.color}"></i> ${s.label}</span><strong>${sum.toFixed(1)} ${rU}</strong></div>`;
    }).join('');

    body.innerHTML = `
      <div class="chart-card">
        <div class="chart-head"><span>Next 72h Multi-Model Temp (${convertVal(0, 'temp').u})</span><span>${series.length} models</span></div>
        <div class="model-legend">${series.map((s) => `<span><i class="swatch" style="background:${s.color}"></i>${s.label}</span>`).join('')}</div>
        <svg viewBox="0 0 ${W} ${H}">
          ${svgChartAxes(W, H, padL, padR, padT, padB, tMin, tMax, '°')}
          ${paths}
          ${xLabels}
        </svg>
      </div>
      <div class="chart-card">
        <div class="chart-head"><span>Next 72h Precipitation by Model</span><span>${rU}</span></div>
        <div class="rain-list">${rainTotals}</div>
      </div>
    `;
    return;
  }

  if (state.drawerTab === 'sounding') {
    const h = prof?.hourly;
    if (!h?.time?.length) { body.innerHTML = '<div class="chart-card">Vertical sounding unavailable.</div>'; return; }
    let idx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < h.time.length; i++) {
      const diff = Math.abs(Date.parse(h.time[i] + 'Z') - activeMs);
      if (diff < bestDiff) { bestDiff = diff; idx = i; }
    }
    const rows = SOUNDING_LEVELS.map((l) => ({
      ...l,
      t: h[`temperature_${l.p}hPa`]?.[idx],
      w: h[`wind_speed_${l.p}hPa`]?.[idx],
      rh: h[`relative_humidity_${l.p}hPa`]?.[idx],
    })).filter((r) => Number.isFinite(r.t));

    const W = 344, H = 216, padL = 48, padR = 16, padT = 14, padB = 22;
    const tVals = rows.map((r) => convertVal(r.t, 'temp').v);
    const freezeVal = convertVal(0, 'temp').v;
    const tMin = Math.floor(Math.min(...tVals, freezeVal) - 4);
    const tMax = Math.ceil(Math.max(...tVals, freezeVal) + 4);
    const xOf = (t) => padL + ((t - tMin) / (tMax - tMin || 1)) * (W - padL - padR);
    const logMax = Math.log(1050 / 185);
    const yOfP = (p) => H - padB - (Math.log(1050 / p) / logMax) * (H - padT - padB);
    const zeroX = xOf(freezeVal);
    const pts = rows.map((r) => `${xOf(convertVal(r.t, 'temp').v).toFixed(1)},${yOfP(r.p).toFixed(1)}`).join(' ');
    const dots = rows.map((r) => {
      const cx = xOf(convertVal(r.t, 'temp').v).toFixed(1);
      const cy = yOfP(r.p).toFixed(1);
      return `<line x1="${padL}" y1="${cy}" x2="${W - padR}" y2="${cy}" stroke="var(--grid-line)" stroke-dasharray="2 3"/><circle cx="${cx}" cy="${cy}" r="3.2" fill="#f97316"/><text x="4" y="${(Number(cy) + 3).toFixed(1)}" fill="var(--muted)" font-size="9">${r.p}hPa</text>`;
    }).join('');
    const tU = convertVal(0, 'temp').u;
    const wU = convertVal(0, 'wind').u;
    const freezeLbl = `${Math.round(freezeVal)}${tU}`;
    const showZeroLbl = zeroX - padL > 30 && (W - padR) - zeroX > 30;
    const altText = (km) => (prefs.rain === 'in' ? `${(km * 3.28084).toFixed(1)} kft` : `${km} km`);
    const profTime = fmtLocalClock(Date.parse(h.time[idx] + 'Z'), tzOffsetSec, true);

    body.innerHTML = `
      <div class="chart-card">
        <div class="chart-head"><span>Sounding (${tU} vs log-P · ${profTime})</span><span>${freezeLbl} dashed</span></div>
        <svg viewBox="0 0 ${W} ${H}">
          <line x1="${zeroX.toFixed(1)}" y1="${padT}" x2="${zeroX.toFixed(1)}" y2="${H - padB}" stroke="var(--accent)" stroke-dasharray="3 3" opacity="0.75"/>
          ${dots}
          <polyline points="${pts}" fill="none" stroke="#f97316" stroke-width="2.2" stroke-linejoin="round"/>
          <text x="${padL}" y="${H - 5}" fill="var(--muted)" font-size="9">${tMin}${tU}</text>
          ${showZeroLbl ? `<text x="${zeroX.toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="var(--accent)" font-size="9">${freezeLbl}</text>` : ''}
          <text x="${W - padR}" y="${H - 5}" text-anchor="end" fill="var(--muted)" font-size="9">${tMax}${tU}</text>
        </svg>
      </div>
      <div class="chart-card">
        <div class="chart-head"><span>Upper-Air Profile</span><span>Temp · Wind · RH</span></div>
        <div class="rain-list">${[...rows].reverse().map((r) =>
          `<div class="set-row"><span>${r.p} hPa (~${altText(r.km)})</span><span>${convertVal(r.t, 'temp').v.toFixed(1)}${tU} · ${Math.round(convertVal(r.w ?? 0, 'wind').v)} ${wU} · ${Math.round(r.rh ?? 0)}%</span></div>`
        ).join('')}</div>
      </div>
    `;
  }
}

for (const m of WEATHER_MODELS) {
  const opt = document.createElement('option');
  opt.value = m.id;
  opt.textContent = m.label;
  $('model-select').append(opt);
}
$('model-select').value = state.weatherModelId;
$('opacity-slider').value = String(Math.round(prefs.opacity * 100));

function syncSettingsUI() {
  for (const seg of document.querySelectorAll('.seg')) {
    const k = seg.dataset.unit;
    for (const b of seg.querySelectorAll('button')) b.classList.toggle('active', b.dataset.v === prefs[k]);
  }
}
syncSettingsUI();

for (const seg of document.querySelectorAll('.seg')) {
  const k = seg.dataset.unit;
  for (const b of seg.querySelectorAll('button')) {
    b.onclick = () => {
      const prevTheme = prefs.theme;
      prefs[k] = b.dataset.v;
      localStorage.setItem('vq_prefs', JSON.stringify(prefs));
      syncSettingsUI();
      applyThemeAttr();
      renderLayerList();
      renderLegend();
      updateValueLabels();
      if (state.selectedLoc) { updateDrawerSub(); updateDrawerHero(); renderDrawerTab(); }
      if (k === 'theme' && prevTheme !== prefs.theme) {
        if (marker && state.selectedLoc) {
          marker.remove();
          marker = new maplibregl.Marker({ color: prefs.theme === 'light' ? '#0284c7' : '#38bdf8' }).setLngLat([state.selectedLoc.lon, state.selectedLoc.lat]).addTo(map);
        }
        if (styleHandler) map.off('style.load', styleHandler);
        styleHandler = () => { styleHandler = null; attachMapLayers(); renderMapData(); };
        map.once('style.load', styleHandler);
        map.setStyle(styleUrl());
      }
      if (k === 'clock') {
        if (state.isRadar && state.radarFrames[state.step]) $('time-label').textContent = fmtTimelineTime(state.radarFrames[state.step].time * 1000);
        else if (state.meta) $('time-label').textContent = fmtTimelineTime(state.meta.valid_times[state.step]);
      }
    };
  }
}

$('model-select').onchange = () => {
  state.weatherModelId = $('model-select').value;
  if (state.alt === 'sfc') state.surfaceModelId = state.weatherModelId;
  activateCurrentLayer();
};
$('alt-select').onchange = () => { state.alt = $('alt-select').value; activateCurrentLayer(); };
$('wind-btn').onclick = cycleWindMode;
$('contour-btn').onclick = () => { state.contours = !state.contours; updateToolbarUI(); renderMapData(); };
$('values-btn').onclick = () => { state.showValues = !state.showValues; updateToolbarUI(); updateValueLabels(); };
$('globe-btn').onclick = () => { state.globe = !state.globe; map.setProjection({ type: state.globe ? 'globe' : 'mercator' }); updateToolbarUI(); };
const toggleSettings = () => $('settings-pop').classList.toggle('open');
$('settings-btn').onclick = toggleSettings;
$('mobile-settings-btn').onclick = toggleSettings;
$('mobile-layers-btn').onclick = () => $('layer-dock').classList.toggle('mobile-open');
$('opacity-slider').oninput = () => {
  prefs.opacity = Number($('opacity-slider').value) / 100;
  localStorage.setItem('vq_prefs', JSON.stringify(prefs));
  if (useGpu && !state.isRadar) fieldLayer?.setOpacity(prefs.opacity);
  for (const id of ['radar-0', 'radar-1', 'weather-raster-0', 'weather-raster-1']) {
    if (map.getLayer(id)) map.setPaintProperty(id, 'raster-opacity', prefs.opacity);
  }
};
$('share-btn').onclick = async () => {
  syncHash();
  try { await navigator.clipboard.writeText(location.href); toast('Link copied to clipboard'); }
  catch { toast(location.href); }
};
$('play-btn').onclick = togglePlay;
$('speed-btn').onclick = () => { state.speedIdx = (state.speedIdx + 1) % SPEEDS.length; $('speed-btn').textContent = `${SPEEDS[state.speedIdx]}×`; };
$('time-label').onclick = jumpToNow;
$('slider').oninput = () => { stopPlay(); setStep(Number($('slider').value), false); };
$('drawer-close').onclick = closeDrawer;
$('fav-btn').onclick = () => {
  if (!state.selectedLoc) return;
  const idx = favorites.findIndex((f) => Math.hypot(f.lat - state.selectedLoc.lat, f.lon - state.selectedLoc.lon) < 0.08);
  if (idx >= 0) favorites.splice(idx, 1);
  else favorites = [...favorites, { name: state.selectedLoc.name, lat: state.selectedLoc.lat, lon: state.selectedLoc.lon }].slice(-8);
  localStorage.setItem('vq_favs', JSON.stringify(favorites));
  renderFavorites();
};
for (const b of document.querySelectorAll('.drawer-tabs .btn')) {
  b.onclick = () => { state.drawerTab = b.dataset.tab; renderDrawerTab(); };
}

$('search-input').oninput = () => {
  clearTimeout(searchTimer);
  searchAbort?.abort();
  const q = $('search-input').value.trim();
  if (q.length < 2) { $('search-results').classList.remove('open'); return; }
  searchTimer = setTimeout(async () => {
    searchAbort = new AbortController();
    try {
      const data = await fetchJsonChecked(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`, searchAbort.signal);
      const host = $('search-results');
      host.innerHTML = '';
      for (const r of data.results ?? []) {
        const item = document.createElement('button');
        item.className = 'search-item';
        const nm = document.createElement('span');
        nm.textContent = r.name;
        const sub = document.createElement('span');
        sub.className = 'search-sub';
        sub.textContent = [r.admin1, r.country_code].filter(Boolean).join(', ');
        item.append(nm, sub);
        item.onclick = () => {
          host.classList.remove('open');
          $('search-input').value = r.name;
          openLocation(r.latitude, r.longitude, r.name, true);
        };
        host.append(item);
      }
      host.classList.toggle('open', (data.results ?? []).length > 0);
    } catch (err) {
      if (err.name !== 'AbortError') console.error('Search failed:', err);
    }
  }, 220);
};

$('locate-btn').onclick = () => {
  if (!navigator.geolocation) { toast('Geolocation unavailable'); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => openLocation(p.coords.latitude, p.coords.longitude, 'My Location', true),
    () => toast('Location permission denied'),
    { timeout: 8000 }
  );
};

document.addEventListener('click', (e) => {
  if (!$('settings-pop').contains(e.target) && e.target !== $('settings-btn') && e.target !== $('mobile-settings-btn')) $('settings-pop').classList.remove('open');
  if (!$('search-results').contains(e.target) && e.target !== $('search-input')) $('search-results').classList.remove('open');
});

window.addEventListener('keydown', (e) => {
  const isTextInput = e.target.tagName === 'SELECT' || (e.target.tagName === 'INPUT' && e.target.type !== 'range');
  if (isTextInput) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.code === 'ArrowRight' && e.target.type !== 'range') { stopPlay(); setStep(state.step + 1); }
  if (e.code === 'ArrowLeft' && e.target.type !== 'range') { stopPlay(); setStep(state.step - 1); }
  if (e.key === 'Escape') { closeDrawer(); $('settings-pop').classList.remove('open'); $('layer-dock').classList.remove('mobile-open'); }
});

window.addEventListener('hashchange', () => {
  const v = parseHash();
  map.jumpTo({ center: v.center, zoom: v.zoom });
  $('model-select').value = state.weatherModelId;
  activateCurrentLayer();
});

window.addEventListener('offline', () => { setStatus('error', 'Offline'); toast('Offline — showing cached data'); });
window.addEventListener('online', () => { toast('Back online'); activateCurrentLayer(); });

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  $('install-btn').style.display = 'inline-flex';
});
$('install-btn').onclick = async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $('install-btn').style.display = 'none';
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

renderCategories();
renderLayerList();
renderAltSelect();
renderLegend();
renderFavorites();
updateToolbarUI();

map.on('load', () => {
  document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  syncBounds();
  attachMapLayers();
  activateCurrentLayer();
});

map.on('moveend', () => {
  syncBounds();
  syncHash();
  if (state.meta && !state.isRadar && useGpu) renderMapData();
  else updateValueLabels();
});

map.on('sourcedata', (e) => {
  if (e.isSourceLoaded && e.sourceId?.startsWith('weather-raster-')) updateValueLabels();
});

map.on('mousemove', (e) => {
  if (probeRaf || !state.fieldUrl || state.isRadar) return;
  probeRaf = requestAnimationFrame(async () => {
    probeRaf = 0;
    const layer = getLayer();
    const scale = getColorScale(resolveVariable(layer, state.alt), prefs.theme === 'dark', settings.colorScales);
    const val = await getValueFromLatLong(e.lngLat.lat, e.lngLat.lng, state.fieldUrl, map.getZoom()).catch(() => null);
    const probe = $('probe');
    if (!val || !Number.isFinite(val.value)) { probe.classList.remove('show'); return; }
    const c = convertVal(val.value, layer.kind, scale?.unit ?? '');
    const dir = Number.isFinite(val.direction) ? ` ${DIRS[Math.round(val.direction / 45) % 8]}` : '';
    probe.textContent = `${layer.label}: ${c.v.toFixed(1)} ${c.u}${dir}`;
    probe.classList.add('show');
  });
});

map.on('mouseleave', () => $('probe').classList.remove('show'));

map.on('click', (e) => {
  if ($('settings-pop').classList.contains('open') || $('search-results').classList.contains('open')) return;
  openLocation(e.lngLat.lat, e.lngLat.lng, null, false, e.point);
});
