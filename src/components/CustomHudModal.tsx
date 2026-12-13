import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Crosshair,
  Flame,
  Heart,
  MoveVertical,
  RotateCcw,
  RotateCw,
  Save,
  Shield,
  X,
  Zap,
} from 'lucide-react';
import {
  cloneDefaultHudLayout,
  DEFAULT_HUD_LAYOUT,
  HUD_CONTROL_LABELS,
  loadHudLayout,
  saveHudLayout,
  type HudControlId,
  type HudLayoutMap,
} from '../lib/hudLayout';

interface CustomHudModalProps {
  uid: string;
  onClose: () => void;
}

const CONTROL_IDS = Object.keys(DEFAULT_HUD_LAYOUT) as HudControlId[];

export const CustomHudModal: React.FC<CustomHudModalProps> = ({ uid, onClose }) => {
  const [layout, setLayout] = useState<HudLayoutMap>(() => loadHudLayout(uid));
  const [selected, setSelected] = useState<HudControlId>('mainFire');
  const [toolbarBottom, setToolbarBottom] = useState(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    id: HudControlId;
    pointerId: number;
    startX: number;
    startY: number;
    origXPct: number;
    origYPct: number;
  } | null>(null);

  const handleControlPointerDown = (
    id: HudControlId,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(id);
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origXPct: layout[id].xPct,
      origYPct: layout[id].yPct,
    };
  };

  const handleControlPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const box = canvasRef.current;
    if (!drag || !box || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const rect = box.getBoundingClientRect();
    const dxPct = ((e.clientX - drag.startX) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - drag.startY) / Math.max(1, rect.height)) * 100;
    const nextX = Math.min(96, Math.max(4, drag.origXPct + dxPct));
    const nextY = Math.min(95, Math.max(5, drag.origYPct + dyPct));
    setLayout((prev) => ({
      ...prev,
      [drag.id]: {
        ...prev[drag.id],
        xPct: Number(nextX.toFixed(1)),
        yPct: Number(nextY.toFixed(1)),
      },
    }));
  };

  const handleControlPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const selectedItem = layout[selected];
  const selectedLabel = HUD_CONTROL_LABELS[selected];

  const renderPreviewVisual = (id: HudControlId) => {
    switch (id) {
      case 'joystick':
        return (
          <div className="flex h-28 w-28 items-center justify-center rounded-full border-2 border-white/40 bg-[#0b0f14]/80">
            <div className="h-11 w-11 rounded-full border-2 border-white/70 bg-white/25" />
          </div>
        );
      case 'leftFire':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-amber-400/80 bg-amber-500/25 text-amber-300">
            <Crosshair className="h-5 w-5" />
          </div>
        );
      case 'gloo':
        return (
          <div className="flex h-12 items-center gap-2 rounded-xl border border-cyan-500/60 bg-[#0b0f14]/90 px-3 text-xs font-bold text-cyan-300">
            <Zap className="h-4 w-4" />
            <span>[G] Gloo (4)</span>
          </div>
        );
      case 'medkit':
        return (
          <div className="flex h-11 items-center gap-1.5 rounded-xl border border-emerald-500/50 bg-[#0b0f14]/90 px-3 text-xs font-semibold text-emerald-300">
            <Heart className="h-4 w-4" />
            <span>[H] 2</span>
          </div>
        );
      case 'grenade':
        return (
          <div className="flex h-11 items-center gap-1.5 rounded-xl border border-orange-500/50 bg-[#0b0f14]/90 px-3 text-xs font-semibold text-orange-300">
            <Flame className="h-4 w-4" />
            <span>[V] 2</span>
          </div>
        );
      case 'mainFire':
        return (
          <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 border-amber-300 bg-gradient-to-br from-amber-500 to-red-600 text-white shadow-xl">
            <Crosshair className="h-7 w-7" />
            <span className="mt-0.5 text-[10px] font-black">FIRE</span>
          </div>
        );
      case 'scope':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-[#0b0f14]/90 text-[10px] font-bold text-slate-200">
            SCOPE
          </div>
        );
      case 'jump':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-[#0b0f14]/90 text-slate-200">
            <ArrowUp className="h-4 w-4" />
          </div>
        );
      case 'crouch':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-[#0b0f14]/90 text-slate-200">
            <ArrowDown className="h-4 w-4" />
          </div>
        );
      case 'prone':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-[#0b0f14]/90 text-[10px] font-bold text-slate-200">
            PRONE
          </div>
        );
      case 'reload':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-[#0b0f14]/90 text-slate-200">
            <RotateCw className="h-4 w-4" />
          </div>
        );
      case 'sprint':
        return (
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-[#0b0f14]/90 text-[10px] font-bold text-slate-200">
            RUN
          </div>
        );
      case 'weapons':
        return (
          <div className="flex items-center gap-1 rounded-xl border border-white/20 bg-[#0b0f14]/90 p-1.5 text-[10px] font-bold text-amber-300">
            <span className="rounded bg-amber-500/20 px-2 py-1">[1] AK-47</span>
            <span className="rounded bg-white/5 px-2 py-1 text-slate-300">[2] MP40</span>
            <span className="rounded bg-white/5 px-2 py-1 text-slate-300">[3] AWM</span>
            <span className="rounded bg-white/5 px-2 py-1 text-slate-300">[4] M1887</span>
            <span className="rounded bg-white/5 px-2 py-1 text-slate-300">[5] Pan</span>
          </div>
        );
      case 'vitals':
        return (
          <div className="w-64 rounded-xl border border-white/20 bg-[#0b0f14]/90 p-2.5 text-[11px]">
            <div className="flex justify-between">
              <span className="font-bold text-amber-400">EP 50/100</span>
              <span className="text-cyan-400">
                <Shield className="mr-1 inline h-3 w-3" />
                Vest 50
              </span>
            </div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-amber-400/70" />
            <div className="mt-1.5 flex justify-between font-bold text-emerald-400">
              <span>HP</span>
              <span className="text-white">200/200</span>
            </div>
            <div className="mt-1 h-2 w-full rounded-full bg-emerald-500" />
          </div>
        );
    }
  };

  return (
    <div
      ref={canvasRef}
      className="fixed inset-0 z-50 overflow-hidden bg-[#0b0f14] select-none"
    >
      <img
        src="/src/assets/images/ff_lobby_character_stage_1797143688561.jpg"
        alt="Custom HUD Preview Arena"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-45"
      />
      {/* Alignment Grid Lines */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.2) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      {/* Draggable Free Fire Controls */}
      {CONTROL_IDS.map((id) => {
        const item = layout[id];
        const isSel = selected === id;
        return (
          <div
            key={id}
            onPointerDown={(e) => handleControlPointerDown(id, e)}
            onPointerMove={handleControlPointerMove}
            onPointerUp={handleControlPointerUp}
            onPointerCancel={handleControlPointerUp}
            style={{
              left: `${item.xPct}%`,
              top: `${item.yPct}%`,
              transform: `translate(-50%, -50%) scale(${item.scale})`,
              opacity: item.opacity,
            }}
            className={`absolute cursor-move touch-none rounded-xl transition-shadow ${
              isSel ? 'z-20 ring-2 ring-amber-400 ring-offset-2 ring-offset-[#0b0f14]' : 'z-10 hover:ring-1 hover:ring-white/40'
            }`}
          >
            {renderPreviewVisual(id)}
            {isSel && (
              <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950">
                {HUD_CONTROL_LABELS[id].np}
              </div>
            )}
          </div>
        );
      })}

      {/* Floating Inspector Toolbar */}
      <div
        className={`absolute left-1/2 z-30 flex w-[95vw] max-w-3xl -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-[#121820]/95 px-4 py-3 shadow-2xl ${
          toolbarBottom ? 'bottom-4' : 'top-4'
        }`}
      >
        <div>
          <div className="font-display text-sm font-bold text-amber-400">
            Custom HUD: {selectedLabel.en} ({selectedLabel.np})
          </div>
          <div className="text-[11px] text-slate-400">
            Drag any button anywhere · Adjust size & opacity below
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
          <label className="flex items-center gap-2">
            <span>Size {Math.round(selectedItem.scale * 100)}%</span>
            <input
              type="range"
              min={0.65}
              max={1.65}
              step={0.05}
              value={selectedItem.scale}
              onChange={(e) =>
                setLayout((prev) => ({
                  ...prev,
                  [selected]: { ...prev[selected], scale: Number(e.target.value) },
                }))
              }
              className="w-24 accent-amber-400"
            />
          </label>
          <label className="flex items-center gap-2">
            <span>Opacity {Math.round(selectedItem.opacity * 100)}%</span>
            <input
              type="range"
              min={0.35}
              max={1.0}
              step={0.05}
              value={selectedItem.opacity}
              onChange={(e) =>
                setLayout((prev) => ({
                  ...prev,
                  [selected]: { ...prev[selected], opacity: Number(e.target.value) },
                }))
              }
              className="w-24 accent-cyan-400"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setToolbarBottom((b) => !b)}
            className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:border-amber-400"
            title="Move toolbar top/bottom"
          >
            <MoveVertical className="h-3.5 w-3.5" />
            <span>{toolbarBottom ? 'Top' : 'Bottom'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setLayout((prev) => ({
                ...prev,
                [selected]: { ...DEFAULT_HUD_LAYOUT[selected] },
              }))
            }
            className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:border-cyan-400"
          >
            Reset 1
          </button>
          <button
            type="button"
            onClick={() => setLayout(cloneDefaultHudLayout())}
            className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 hover:border-red-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset All</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            <span>Cancel</span>
          </button>
          <button
            type="button"
            onClick={() => {
              saveHudLayout(uid, layout);
              onClose();
            }}
            className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Save HUD</span>
          </button>
        </div>
      </div>
    </div>
  );
};
