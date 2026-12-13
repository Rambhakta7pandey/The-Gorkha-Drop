export type HudControlId =
  | 'joystick'
  | 'leftFire'
  | 'gloo'
  | 'medkit'
  | 'grenade'
  | 'mainFire'
  | 'scope'
  | 'jump'
  | 'crouch'
  | 'prone'
  | 'reload'
  | 'sprint'
  | 'weapons'
  | 'vitals';

export interface HudItemLayout {
  xPct: number; // 0..100 horizontal center %
  yPct: number; // 0..100 vertical center %
  scale: number; // 0.65..1.65
  opacity: number; // 0.35..1.0
}

export type HudLayoutMap = Record<HudControlId, HudItemLayout>;

export const HUD_CONTROL_LABELS: Record<HudControlId, { en: string; np: string }> = {
  joystick: { en: 'Joystick', np: 'जोइस्टिक' },
  leftFire: { en: 'Left Fire', np: 'बायाँ फायर' },
  gloo: { en: 'Gloo Wall [G]', np: 'ग्लु वाल [G]' },
  medkit: { en: 'Medkit [H]', np: 'मेडकिट [H]' },
  grenade: { en: 'Grenade [V]', np: 'ग्रेनेड [V]' },
  mainFire: { en: 'Main Fire', np: 'मुख्य फायर' },
  scope: { en: 'Scope [Q]', np: 'स्कोप [Q]' },
  jump: { en: 'Jump [Space]', np: 'जम्प' },
  crouch: { en: 'Crouch [C]', np: 'क्राउच' },
  prone: { en: 'Prone [Z]', np: 'प्रोन (सुत्ने)' },
  reload: { en: 'Reload [R]', np: 'रिलोड' },
  sprint: { en: 'Auto-Sprint [X]', np: 'रन (स्प्रिन्ट)' },
  weapons: { en: 'Weapon Slots', np: 'हतियार बक्स' },
  vitals: { en: 'EP / HP / Vest', np: 'HP र EP बार' },
};

export const DEFAULT_HUD_LAYOUT: HudLayoutMap = {
  joystick: { xPct: 10, yPct: 79, scale: 1, opacity: 0.95 },
  leftFire: { xPct: 10, yPct: 58, scale: 1, opacity: 0.92 },
  gloo: { xPct: 22, yPct: 73, scale: 1, opacity: 0.95 },
  medkit: { xPct: 20, yPct: 86, scale: 1, opacity: 0.95 },
  grenade: { xPct: 28, yPct: 86, scale: 1, opacity: 0.95 },
  vitals: { xPct: 50, yPct: 90, scale: 1, opacity: 0.95 },
  weapons: { xPct: 68, yPct: 7, scale: 1, opacity: 0.95 },
  sprint: { xPct: 75, yPct: 75, scale: 1, opacity: 0.92 },
  scope: { xPct: 81, yPct: 67, scale: 1, opacity: 0.95 },
  crouch: { xPct: 75, yPct: 86, scale: 1, opacity: 0.95 },
  prone: { xPct: 82, yPct: 86, scale: 1, opacity: 0.95 },
  reload: { xPct: 84, yPct: 56, scale: 1, opacity: 0.95 },
  jump: { xPct: 92, yPct: 64, scale: 1, opacity: 0.95 },
  mainFire: { xPct: 91, yPct: 81, scale: 1, opacity: 0.98 },
};

const STORAGE_PREFIX = 'gorkha_custom_hud_v1_';

export function cloneDefaultHudLayout(): HudLayoutMap {
  const out = {} as HudLayoutMap;
  for (const key of Object.keys(DEFAULT_HUD_LAYOUT) as HudControlId[]) {
    out[key] = { ...DEFAULT_HUD_LAYOUT[key] };
  }
  return out;
}

export function loadHudLayout(uid: string): HudLayoutMap {
  const fallback = cloneDefaultHudLayout();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Record<HudControlId, Partial<HudItemLayout>>>;
    for (const key of Object.keys(DEFAULT_HUD_LAYOUT) as HudControlId[]) {
      const item = parsed[key];
      if (item && typeof item.xPct === 'number' && typeof item.yPct === 'number') {
        fallback[key] = {
          xPct: Math.min(96, Math.max(4, item.xPct)),
          yPct: Math.min(95, Math.max(5, item.yPct)),
          scale: typeof item.scale === 'number' ? Math.min(1.65, Math.max(0.65, item.scale)) : 1,
          opacity:
            typeof item.opacity === 'number' ? Math.min(1.0, Math.max(0.35, item.opacity)) : 0.95,
        };
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveHudLayout(uid: string, layout: HudLayoutMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(layout));
  } catch {
    // Ignore storage quota issues
  }
}
