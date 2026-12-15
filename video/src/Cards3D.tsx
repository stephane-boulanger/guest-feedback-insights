// Every analysed review as a card: a drifting cloud that sorts itself into one column per theme.

import { ThreeCanvas } from "@remotion/three";
import { useMemo } from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { BoxGeometry } from "three";
import { DATA } from "./data.generated.ts";
import { polarityColor } from "./theme.ts";

const CAMERA_Z = 9;
const FOV = 40;
/** Pixels per world unit on the z = 0 plane of a 1080-pixel-high frame: HTML labels line up with the columns. */
export const PX_PER_UNIT = 540 / (CAMERA_Z * Math.tan(((FOV / 2) * Math.PI) / 180));
export const COLUMN_GAP = 0.95;
export const SORT_BASE_Y = -2.1;
const CARD_W = 0.27;
const CARD_H = 0.16;
const ROW = 0.2;
const PER_ROW = 3;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Vec = [number, number, number];
const lerp = (a: Vec, b: Vec, t: number): Vec => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ease = Easing.bezier(0.45, 0, 0.2, 1);

export const Cards3D = ({ sort }: { sort: number }) => {
  const frame = useCurrentFrame();
  const geometry = useMemo(() => new BoxGeometry(CARD_W, CARD_H, 0.012), []);
  const layout = useMemo(() => {
    const rand = mulberry32(7);
    const filled = new Map<number, number>();
    const middle = (DATA.themeLabels.length - 1) / 2;
    return DATA.cards.map((card) => {
      const k = filled.get(card.theme) ?? 0;
      filled.set(card.theme, k + 1);
      return {
        cloud: [(rand() - 0.5) * 15, (rand() - 0.5) * 7.5, -4.5 + rand() * 5.5] as Vec,
        cloudRot: [(rand() - 0.5) * 0.9, (rand() - 0.5) * 1.4, (rand() - 0.5) * 0.6] as Vec,
        sorted: [
          (card.theme - middle) * COLUMN_GAP + ((k % PER_ROW) - 1) * (CARD_W + 0.04),
          SORT_BASE_Y + Math.floor(k / PER_ROW) * ROW + CARD_H / 2,
          0,
        ] as Vec,
        color: polarityColor(card.polarity),
        phase: rand() * Math.PI * 2,
      };
    });
  }, []);
  const n = layout.length;

  return (
    <ThreeCanvas width={1920} height={1080} camera={{ position: [0, 0, CAMERA_Z], fov: FOV }}>
      <ambientLight intensity={0.7} />
      <directionalLight position={[3, 4, 6]} intensity={2.2} />
      <group rotation={[0, (1 - sort) * Math.sin(frame / 240) * 0.25, 0]}>
        {layout.map((card, i) => {
          // Staggered: the first cards leave the cloud first.
          const t = ease(interpolate(sort * 1.5 - (i / n) * 0.5, [0, 1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
          const drift: Vec = [card.cloud[0], card.cloud[1] + Math.sin(frame / 45 + card.phase) * 0.18, card.cloud[2]];
          const rot = lerp([card.cloudRot[0] + Math.sin(frame / 70 + card.phase) * 0.15, card.cloudRot[1], card.cloudRot[2]], [0, 0, 0], t);
          return (
            <mesh key={i} geometry={geometry} position={lerp(drift, card.sorted, t)} rotation={rot} scale={1.5 - 0.5 * t}>
              <meshStandardMaterial color={card.color} roughness={0.55} metalness={0.05} />
            </mesh>
          );
        })}
      </group>
    </ThreeCanvas>
  );
};
