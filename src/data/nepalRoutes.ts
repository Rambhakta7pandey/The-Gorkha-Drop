import type { ArenaPoint, LatLngPoint, NepalRoutePreset, WeaponId, WeaponSpec } from '../types/game';

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  ak47: {
    id: 'ak47',
    name: 'AK-47 Himalayan',
    labelNp: 'एके-४७',
    damage: 24,
    headshotMultiplier: 1.85,
    fireRateMs: 135,
    magSize: 30,
    reloadMs: 1450,
    range: 145,
    spread: 0.022,
    adsSpread: 0.007,
    pelletColor: 0xf59e0b,
  },
  mp40: {
    id: 'mp40',
    name: 'MP40 Cobra',
    labelNp: 'एमपी-४०',
    damage: 17,
    headshotMultiplier: 1.6,
    fireRateMs: 82,
    magSize: 36,
    reloadMs: 1200,
    range: 95,
    spread: 0.036,
    adsSpread: 0.015,
    pelletColor: 0x06b6d4,
  },
  awm: {
    id: 'awm',
    name: 'AWM Everest',
    labelNp: 'एडब्लुएम स्निपर',
    damage: 78,
    headshotMultiplier: 2.2,
    fireRateMs: 920,
    magSize: 5,
    reloadMs: 1950,
    range: 240,
    spread: 0.014,
    adsSpread: 0.001,
    pelletColor: 0xef4444,
  },
  m1887: {
    id: 'm1887',
    name: 'M1887 Gurkha',
    labelNp: 'एम-१८८७ सटगन',
    damage: 68,
    headshotMultiplier: 1.75,
    fireRateMs: 520,
    magSize: 2,
    reloadMs: 1350,
    range: 34,
    spread: 0.055,
    adsSpread: 0.032,
    pelletColor: 0xfb7185,
  },
  pan: {
    id: 'pan',
    name: 'Gorkha Pan',
    labelNp: 'तावा (Melee)',
    damage: 65,
    headshotMultiplier: 1.5,
    fireRateMs: 420,
    magSize: 1,
    reloadMs: 100,
    range: 3.8,
    spread: 0.0,
    adsSpread: 0.0,
    pelletColor: 0xf8fafc,
  },
};

export const NEPAL_ROUTES: NepalRoutePreset[] = [
  {
    id: 'ktm_heritage_route',
    name: 'Kathmandu Heritage Corridor',
    nameNp: 'काठमाडौं दरबार-स्वयम्भू रुट',
    region: 'Kathmandu Valley, Nepal',
    origin: { lat: 27.7149, lng: 85.2903 }, // Swayambhunath Stupa
    destination: { lat: 27.7104, lng: 85.3487 }, // Pashupatinath Corridor
    waypoints: [
      { lat: 27.7048, lng: 85.3075 }, // Basantapur Durbar Square
      { lat: 27.7154, lng: 85.3123 }, // Thamel Junction
    ],
    landmarkNames: ['Swayambhunath Base', 'Basantapur Square', 'Thamel Drop', 'Pashupati Ridge'],
    description: 'Urban heritage road from Swayambhunath through Basantapur & Thamel toward Pashupatinath.',
    skyTheme: 'sunset',
  },
  {
    id: 'pokhara_lakeside_route',
    name: 'Pokhara Sarangkot-Fewa Route',
    nameNp: 'पोखरा सराङकोट-फेवाताल रुट',
    region: 'Kaski, Pokhara, Nepal',
    origin: { lat: 28.2439, lng: 83.9486 }, // Sarangkot Ridge
    destination: { lat: 28.2096, lng: 83.9595 }, // Fewa Lakeside
    waypoints: [
      { lat: 28.2295, lng: 83.9540 }, // Pame Switchback
      { lat: 28.2165, lng: 83.9570 }, // Hallan Chowk
    ],
    landmarkNames: ['Sarangkot Peak', 'Switchback Bend', 'Hallan Chowk', 'Fewa Lakeside'],
    description: 'High-elevation ridge descent from Sarangkot overlooking Annapurna down to Fewa Lakeside.',
    skyTheme: 'alpine',
  },
  {
    id: 'nagarkot_himalayan_route',
    name: 'Bhaktapur-Nagarkot Ridge Route',
    nameNp: 'भक्तपुर-नगरकोट हिमाली रुट',
    region: 'Bhaktapur / Bagmati, Nepal',
    origin: { lat: 27.6722, lng: 85.4280 }, // Bhaktapur Durbar
    destination: { lat: 27.7026, lng: 85.5205 }, // Nagarkot Tower
    waypoints: [
      { lat: 27.6880, lng: 85.4620 }, // Kharipati Bend
      { lat: 27.6942, lng: 85.4892 }, // Telkot Pass
    ],
    landmarkNames: ['Bhaktapur Gate', 'Kharipati Ridge', 'Telkot Pass', 'Nagarkot Tower'],
    description: 'Twisting Himalayan mountain highway climbing from Bhaktapur through Telkot Pass to Nagarkot.',
    skyTheme: 'mist',
  },
  {
    id: 'araniko_dhulikhel_route',
    name: 'Banepa-Dhulikhel Highway Route',
    nameNp: 'बनेपा-धुलिखेल राजमार्ग रुट',
    region: 'Kavrepalanchok, Nepal',
    origin: { lat: 27.6324, lng: 85.5214 }, // Banepa Chowk
    destination: { lat: 27.6195, lng: 85.5563 }, // Dhulikhel Viewpoint
    waypoints: [
      { lat: 27.6285, lng: 85.5345 }, // Araniko Curve
      { lat: 27.6230, lng: 85.5450 }, // Saraswati Bazar
    ],
    landmarkNames: ['Banepa Chowk', 'Araniko Curve', 'Saraswati Ridge', 'Dhulikhel Peak'],
    description: 'Fast tactical Araniko highway stretch from Banepa up to Dhulikhel Himalayan overlook.',
    skyTheme: 'sunset',
  },
];

/**
 * Projects an array of geographic LatLng points (from Google Maps Route.computeRoutes
 * or preset waypoints) into a normalized 3D combat arena coordinate corridor (-110..110 meters).
 */
export function projectLatLngPathToArena(latLngPath: LatLngPoint[]): ArenaPoint[] {
  if (!latLngPath || latLngPath.length < 2) {
    return [
      { x: -90, z: 35 },
      { x: -35, z: -20 },
      { x: 30, z: 25 },
      { x: 90, z: -30 },
    ];
  }

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const p of latLngPath) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }

  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;
  const cosLat = Math.cos((centerLat * Math.PI) / 180);

  // Convert to relative meters
  const rawMeters = latLngPath.map((p) => ({
    x: (p.lng - centerLng) * 111320 * cosLat,
    z: -(p.lat - centerLat) * 110540,
  }));

  let maxSpan = 1;
  for (const m of rawMeters) {
    const absX = Math.abs(m.x);
    const absZ = Math.abs(m.z);
    if (absX > maxSpan) maxSpan = absX;
    if (absZ > maxSpan) maxSpan = absZ;
  }

  // Fit cleanly within a [-95, +95] meter tactical combat corridor
  const scale = 95 / maxSpan;
  const simplified: ArenaPoint[] = [];
  const step = Math.max(1, Math.floor(rawMeters.length / 28));
  for (let i = 0; i < rawMeters.length; i += step) {
    simplified.push({
      x: Number((rawMeters[i].x * scale).toFixed(2)),
      z: Number((rawMeters[i].z * scale).toFixed(2)),
    });
  }
  const last = rawMeters[rawMeters.length - 1];
  simplified.push({
    x: Number((last.x * scale).toFixed(2)),
    z: Number((last.z * scale).toFixed(2)),
  });

  return simplified;
}

export function getRouteFallbackArenaPoints(routeId: string): ArenaPoint[] {
  const preset = NEPAL_ROUTES.find((r) => r.id === routeId) ?? NEPAL_ROUTES[0];
  return projectLatLngPathToArena([preset.origin, ...preset.waypoints, preset.destination]);
}
