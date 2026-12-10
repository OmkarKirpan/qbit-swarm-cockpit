// ISO-2 country centroids [lat, lon] covering global BitTorrent swarms
export const COUNTRY_COORDS = {
  IN: [20.59, 78.96],
  US: [38.90, -95.71],
  CA: [54.13, -106.35],
  MX: [23.63, -102.55],
  BR: [-14.24, -51.93],
  AR: [-34.60, -63.62],
  CL: [-33.45, -70.67],
  CO: [4.57, -74.30],
  PE: [-9.19, -75.02],
  VE: [6.42, -66.59],
  UY: [-32.52, -55.77],
  GB: [53.50, -2.40],
  IE: [53.14, -7.69],
  NL: [52.23, 5.29],
  BE: [50.64, 4.67],
  LU: [49.82, 6.13],
  FR: [46.60, 2.21],
  DE: [51.17, 10.45],
  CH: [46.82, 8.23],
  AT: [47.52, 14.55],
  IT: [42.50, 12.57],
  ES: [40.46, -3.75],
  PT: [39.40, -8.22],
  PL: [52.07, 19.15],
  CZ: [49.82, 15.47],
  SK: [48.67, 19.70],
  HU: [47.16, 19.50],
  RO: [45.94, 24.97],
  BG: [42.73, 25.49],
  GR: [39.07, 21.82],
  RS: [44.02, 21.01],
  HR: [45.10, 15.20],
  SI: [46.15, 14.99],
  UA: [48.38, 31.17],
  MD: [47.41, 28.37],
  BY: [53.71, 27.95],
  RU: [56.85, 44.00],
  SE: [60.13, 18.64],
  NO: [60.47, 8.47],
  FI: [61.92, 25.75],
  DK: [56.26, 9.50],
  IS: [64.96, -19.02],
  EE: [58.60, 25.01],
  LV: [56.88, 24.60],
  LT: [55.17, 23.88],
  TR: [38.96, 35.24],
  IL: [31.05, 34.85],
  AE: [24.45, 54.38],
  SA: [23.89, 45.08],
  QA: [25.35, 51.18],
  KW: [29.31, 47.48],
  EG: [26.82, 30.80],
  ZA: [-29.00, 24.65],
  NG: [9.08, 8.68],
  KE: [-0.02, 37.91],
  MA: [31.79, -7.09],
  PK: [30.38, 69.35],
  BD: [23.68, 90.36],
  LK: [7.87, 80.77],
  NP: [28.39, 84.12],
  KZ: [48.02, 66.92],
  UZ: [41.38, 64.59],
  MY: [4.21, 101.98],
  SG: [1.35, 103.82],
  ID: [-2.55, 112.90],
  PH: [12.88, 121.77],
  TH: [15.87, 100.99],
  VN: [15.90, 106.80],
  KH: [12.57, 104.99],
  MM: [21.91, 95.96],
  CN: [34.50, 108.90],
  HK: [22.32, 114.17],
  TW: [23.70, 120.96],
  JP: [36.20, 138.25],
  KR: [36.50, 127.80],
  AU: [-27.47, 138.00],
  NZ: [-40.90, 174.89]
};

// Map world-atlas ISO-3166 numeric strings to ISO-2 alpha codes
export const ISO_NUM_TO_ALPHA2 = {
  '356': 'IN', '840': 'US', '124': 'CA', '484': 'MX', '076': 'BR', '032': 'AR', '152': 'CL',
  '170': 'CO', '604': 'PE', '862': 'VE', '858': 'UY', '826': 'GB', '372': 'IE', '528': 'NL',
  '056': 'BE', '442': 'LU', '250': 'FR', '276': 'DE', '756': 'CH', '040': 'AT', '380': 'IT',
  '724': 'ES', '620': 'PT', '616': 'PL', '203': 'CZ', '703': 'SK', '348': 'HU', '642': 'RO',
  '100': 'BG', '300': 'GR', '688': 'RS', '191': 'HR', '705': 'SI', '804': 'UA', '498': 'MD',
  '112': 'BY', '643': 'RU', '752': 'SE', '578': 'NO', '246': 'FI', '208': 'DK', '352': 'IS',
  '233': 'EE', '428': 'LV', '440': 'LT', '792': 'TR', '376': 'IL', '784': 'AE', '682': 'SA',
  '634': 'QA', '414': 'KW', '818': 'EG', '710': 'ZA', '566': 'NG', '404': 'KE', '504': 'MA',
  '586': 'PK', '050': 'BD', '144': 'LK', '524': 'NP', '398': 'KZ', '860': 'UZ', '458': 'MY',
  '360': 'ID', '608': 'PH', '764': 'TH', '704': 'VN', '116': 'KH', '104': 'MM', '156': 'CN',
  '158': 'TW', '392': 'JP', '410': 'KR', '036': 'AU', '554': 'NZ', '012': 'DZ', '788': 'TN',
  '364': 'IR', '368': 'IQ', '031': 'AZ', '268': 'GE', '051': 'AM', '070': 'BA', '807': 'MK',
  '008': 'AL', '499': 'ME', '196': 'CY',
  '004': 'AF', '024': 'AO', '044': 'BS', '064': 'BT', '068': 'BO', '072': 'BW',
  '084': 'BZ', '090': 'SB', '096': 'BN', '108': 'BI', '120': 'CM', '140': 'CF',
  '148': 'TD', '178': 'CG', '180': 'CD', '188': 'CR', '192': 'CU', '204': 'BJ',
  '214': 'DO', '218': 'EC', '222': 'SV', '226': 'GQ', '231': 'ET', '232': 'ER',
  '238': 'FK', '242': 'FJ', '260': 'TF', '262': 'DJ', '266': 'GA', '270': 'GM',
  '275': 'PS', '288': 'GH', '304': 'GL', '320': 'GT', '324': 'GN', '328': 'GY',
  '332': 'HT', '340': 'HN', '384': 'CI', '388': 'JM', '400': 'JO', '408': 'KP',
  '417': 'KG', '418': 'LA', '422': 'LB', '426': 'LS', '430': 'LR', '434': 'LY',
  '450': 'MG', '454': 'MW', '466': 'ML', '478': 'MR', '496': 'MN', '508': 'MZ',
  '512': 'OM', '516': 'NA', '540': 'NC', '548': 'VU', '558': 'NI', '562': 'NE',
  '591': 'PA', '598': 'PG', '600': 'PY', '624': 'GW', '626': 'TL', '630': 'PR',
  '646': 'RW', '686': 'SN', '694': 'SL', '706': 'SO', '716': 'ZW', '728': 'SS',
  '729': 'SD', '732': 'EH', '740': 'SR', '748': 'SZ', '760': 'SY', '762': 'TJ',
  '768': 'TG', '780': 'TT', '795': 'TM', '800': 'UG', '834': 'TZ', '854': 'BF',
  '887': 'YE', '894': 'ZM'
};

export function resolveHome(home) {
  const language = globalThis.navigator?.language || 'en';
  let code = home?.code ?? null;
  if (!home && typeof Intl.Locale === 'function') {
    const region = new Intl.Locale(language).maximize().region;
    if (COUNTRY_COORDS[region]) code = region;
  }

  const [lat, lon] = Number.isFinite(home?.lat) && Number.isFinite(home?.lon)
    ? [home.lat, home.lon]
    : COUNTRY_COORDS[code] || [20, 0];
  const name = code && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames([language], { type: 'region' }).of(code) || code
    : code || 'Home';
  return { code, lat, lon, name };
}

export function formatHomeCoords({ lat, lon }) {
  return `${Math.abs(lat).toFixed(1)}°${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(1)}°${lon < 0 ? 'W' : 'E'}`;
}

const REGION_FALLBACK = {
  asia: [22.0, 96.0],
  europe: [50.0, 14.0],
  americas: [35.0, -90.0],
  other: [-25.0, 134.0]
};

function hashKey(str = '') {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export function peerLatLon(peer) {
  const code = (peer.countryCode || '').toUpperCase();
  const base = COUNTRY_COORDS[code] || REGION_FALLBACK[peer.region] || REGION_FALLBACK.other;
  const s1 = typeof peer.angleSeed === 'number' ? peer.angleSeed : hashKey(peer.key || peer.ip);
  const s2 = hashKey(`${peer.key || peer.ip}:lon`);
  const spreadLat = code === 'SG' || code === 'HK' ? 0.9 : 3.2;
  const spreadLon = code === 'SG' || code === 'HK' ? 1.2 : 4.2;
  const lat = Math.max(-72, Math.min(78, base[0] + (s1 - 0.5) * 2 * spreadLat));
  const lon = base[1] + (s2 - 0.5) * 2 * spreadLon;
  return { lat, lon };
}

export function disposeThreeScene(scene, renderer) {
  if (renderer) {
    renderer.setAnimationLoop(null);
  }
  if (scene) {
    scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          for (const key of Object.keys(m)) {
            const val = m[key];
            if (val && typeof val === 'object' && val.isTexture) {
              val.dispose();
            }
          }
          m.dispose();
        }
      }
    });
  }
  if (renderer) {
    renderer.dispose();
  }
}
