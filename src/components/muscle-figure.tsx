/* Half of each figure on a 120×112 canvas; the other half is mirrored. */
const arm: Record<string, string> = { Antebrazo: "M12.5 74C8 81 6 90 7 99L13 100C19 92 22 84 22.5 76Z" };
const front: Record<string, string> = { ...arm,
 Trapecio: "M59 6L50 8L49 18L38 24L59 27Z",
 Hombro: "M37 25.5C24 25 16 34 16 47C22 49 28 44 31 38C33 33 37 30 43 27.5Z",
 Pecho: "M46 28.5C37 31 34 38 33 45C35 55 47 58 59 53L59 30.5C54 28.5 50 27.5 46 28.5Z",
 "Bíceps": "M16 50C12 57 11 65 13 71.5L22.5 73C27 65 29 57 29 47C25 51 20 51.5 16 50Z",
 Oblicuo: "M34 55C36 67 36 79 37 92L45 98L45 60.5C40 60 36.5 58 34 55Z",
 Abdomen: "M47.5 60.5L59 57.5V67.5H47.5ZM47.5 70H59V80H47.5ZM47.5 82.5H59V92H47.5ZM48 94.5H59V110C53 107 49 102 48 94.5Z" };
const back: Record<string, string> = { ...arm, Hombro: front.Hombro, "Tríceps": front["Bíceps"],
 Trapecio: "M59 6L51 8L50 18L39 24.5L50 33L59 56Z",
 Espalda: "M46 33C40 35 35 39 33 45C34 60 40 74 51 84L59 81V62Z",
 Lumbar: "M38 72C38 80 38 88 37 95L59 104V85L51 88C46 84 41 78 38 72Z" };
const legF: Record<string, string> = { Cadera: "M35 3H59V16L52 13L35 9Z",
 Pierna: "M34 12C27 28 28 48 35 63L41 62C45 46 44 28 39 13ZM42 14C48 30 48 48 44 63L51 65C57 50 59 34 58 20Z",
 Tibia: "M36 69C32 80 33 93 38 108L42 108L43 70ZM46 70L45 108H49C54 96 54 82 51 70Z" };
const legB: Record<string, string> = { Lumbar: "M37 2H59V11L38 9Z",
 "Glúteo": "M37 11C30 18 29 30 33 38C42 42 53 41 59 36V14Z",
 Femoral: "M33 42C30 51 32 60 36 67L43 66C46 58 46 50 44 44ZM47 44C49 52 49 60 46 66L52 67C57 58 59 50 58 41Z",
 Pantorrilla: "M36 71C30 82 33 92 39 98L43 98L44 71ZM47 71L46 98L49 98C55 91 56 81 52 71ZM40 101H48V110H40Z" };

const figures: Record<string, { parts: Record<string, string>; active: string[] }> = {
  chest: { parts: front, active: ["Pecho"] },
  shoulder: { parts: front, active: ["Hombro"] },
  biceps: { parts: front, active: ["Bíceps"] },
  core: { parts: front, active: ["Abdomen", "Oblicuo"] },
  back: { parts: back, active: ["Espalda"] },
  lowerBack: { parts: back, active: ["Lumbar"] },
  triceps: { parts: back, active: ["Tríceps"] },
  legs: { parts: legF, active: ["Pierna"] },
  hamstrings: { parts: legB, active: ["Femoral"] },
  glutes: { parts: legB, active: ["Glúteo"] },
  calves: { parts: legB, active: ["Pantorrilla"] },
};

const names: Array<[RegExp, keyof typeof figures]> = [
  [/pech|pector|chest/, "chest"], [/hombro|deltoid|shoulder/, "shoulder"], [/tricep/, "triceps"],
  [/isqui|femoral|hamstring/, "hamstrings"], [/bicep/, "biceps"], [/lumbar/, "lowerBack"],
  [/espalda|dorsal|trapeci|back/, "back"], [/core|abdom|oblicu/, "core"], [/glute/, "glutes"],
  [/pantorrilla|gemelo|soleo|calf|calves/, "calves"], [/pierna|cuadricep|quad|leg/, "legs"],
];

function figureFor(muscle: string) {
  const name = muscle.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const match = names.find(([pattern]) => pattern.test(name));
  return match ? figures[match[1]] : null;
}

/** Decorative: always shown next to the muscle"s name. Unknown groups get a neutral torso. */
export function MuscleFigure({ muscle, size = 64 }: { muscle: string; size?: number }) {
  const { parts, active } = figureFor(muscle) ?? { parts: front, active: [] };
  const rest = Object.keys(parts).filter((key) => !active.includes(key)).map((key) => parts[key]).join("");
  const highlighted = active.map((key) => parts[key]).join("");
  return (
    <svg aria-hidden="true" className="shrink-0" height={size} viewBox="0 0 120 112" width={size}>
      {[undefined, "translate(120 0) scale(-1 1)"].map((transform) => (
        <g key={transform ?? "left"} transform={transform}><path d={rest} fill="#565656" /><path d={highlighted} fill="#fff" /></g>
      ))}
    </svg>
  );
}
