import { expect, it } from "vitest";
import { describeExercise } from "./exercise-library";

const describe = (exerciseKey: string, exerciseName = "") => {
  const { muscle_group, equipment } = describeExercise({ exerciseKey, exerciseName });
  return `${muscle_group} · ${equipment}`;
};

it.each([
  ["hip_abduction", "Abducción de cadera", "Glúteo · Máquina"],
  ["hip_adduction", "", "Pierna · Máquina"],
  ["bulgarian_split_squat", "Sentadilla búlgara con mancuernas", "Pierna · Mancuernas"],
  ["seated_leg_curl", "", "Femoral · Máquina"],
  ["hammer_curl", "Curl martillo mancuernas", "Bíceps · Mancuernas"],
  ["standing_calf_raise", "", "Pantorrilla · Sin especificar"],
  ["hanging_leg_raise", "", "Core · Sin especificar"],
  ["db_shoulder_press", "", "Hombro · Mancuernas"],
  ["pull_up", "Dominadas", "Espalda · Peso corporal"],
  ["", "Remo con barra", "Espalda · Barra"],
  ["", "Press de banca con barra", "Pecho · Barra"],
  ["", "Extensión de cuádriceps", "Pierna · Sin especificar"],
  ["xyz", "Algo nuevo", "Sin clasificar · Sin especificar"],
])("classifies %s %s", (key, name, expected) => {
  expect(describe(key, name)).toBe(expected);
});

it("names an exercise after its key when the sheet has no name", () => {
  expect(describeExercise({ exerciseKey: "hip_abduction", exerciseName: " " }).name).toBe("Hip abduction");
  expect(describeExercise({ exerciseKey: "", exerciseName: "x".repeat(200) }).name).toHaveLength(120);
});
