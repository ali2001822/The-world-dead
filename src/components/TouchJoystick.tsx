import React, { useRef, useState } from 'react';

interface TouchJoystickProps {
  onVectorChange: (dx: number, dz: number) => void;
  ariaLabel: string;
}

/**
 * Mobile-First Landscape Virtual Movement Joystick (GDD Section 4 & 13).
 * Maps thumb displacement cleanly into camera-aligned isometric movement vector.
 */
export const TouchJoystick: React.FC<TouchJoystickProps> = ({ onVectorChange, ariaLabel }) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const maxRadius = 38;

  const updateFromClient = (clientX: number, clientY: number) => {
    const rect = baseRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rawX = clientX - cx;
    const rawY = clientY - cy;
    const dist = Math.hypot(rawX, rawY);
    const clamped = Math.min(dist, maxRadius);
    const angle = Math.atan2(rawY, rawX);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    setKnob({ x: kx, y: ky });

    const normX = kx / maxRadius;
    const normY = ky / maxRadius;
    onVectorChange(normX, normY);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onVectorChange(0, 0);
  };

  return (
    <div
      ref={baseRef}
      role="application"
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerIdRef.current = e.pointerId;
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        reset();
      }}
      onPointerCancel={() => reset()}
      className="relative w-[108px] h-[108px] rounded-full border-2 border-[#D4C5AE]/45 bg-[#15181C]/65 pointer-events-auto touch-none select-none flex items-center justify-center shadow-lg"
    >
      <div className="w-2.5 h-2.5 rounded-full bg-[#D4C5AE]/30 pointer-events-none" />
      <div
        className="w-11 h-11 rounded-full bg-[#D9A756] border-2 border-[#FFF3DC] shadow-md absolute pointer-events-none"
        style={{
          transform: `translate(${knob.x}px, ${knob.y}px)`,
        }}
      />
    </div>
  );
};
