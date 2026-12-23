"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import type { NewExercise } from "./exercise-actions";
import type { ExerciseOption } from "./workout";

const equipments = ["Barra", "Mancuernas", "Máquina", "Cable", "Peso corporal"];
const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function ExercisePicker({ title, hint, options, used, muscle, busy, error, onPick, onRemove, onClose }: {
  title: string; hint?: string; options: ExerciseOption[]; used: string[]; muscle: string; busy: boolean; error: string | null;
  onPick: (exercise: string | NewExercise) => void; onRemove?: () => void; onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [newMuscle, setNewMuscle] = useState(muscle);
  const [equipment, setEquipment] = useState(equipments[2]);
  const query = plain(search.trim());
  const available = options.filter((option) => !used.includes(option.id) && (!query || plain(`${option.name} ${option.muscle_group}`).includes(query)));
  const muscles = [...new Set([muscle, ...options.map((option) => option.muscle_group)])].filter(Boolean);
  // Same muscle first: it is what a taken machine calls for.
  const groups = muscles.map((name) => ({ name, items: available.filter((option) => option.muscle_group === name) })).filter((group) => group.items.length);
  const known = options.some((option) => plain(option.name) === query);

  return (
    <div aria-labelledby="picker-title" aria-modal="true" className="fixed inset-0 z-[60] flex flex-col justify-end bg-black/60" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} role="dialog">
      <div className="mx-auto flex h-[88dvh] w-full max-w-2xl flex-col rounded-t-[2.25rem] bg-[var(--background)] px-6 pt-5">
        <div className="flex items-center justify-between gap-3"><h2 className="page-title" id="picker-title">{title}</h2><button aria-label="Cerrar" autoFocus className="icon-button" onClick={onClose} type="button"><Icon name="close" size={20} /></button></div>
        {hint ? <p className="mt-1 text-[0.9375rem] text-[var(--muted)]">{hint}</p> : null}
        <input aria-label="Buscar ejercicio" className="field mt-4 shrink-0" onChange={(event) => setSearch(event.target.value)} placeholder="Buscar o crear" type="search" value={search} />
        {error ? <p className="mt-3 text-[0.9375rem] text-[var(--warning)]" role="alert">{error}</p> : null}
        <div className="mt-2 min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
          {groups.map((group) => (
            <section className="mt-4" key={group.name}>
              <h3 className="mb-2 text-[0.9375rem] text-[var(--muted)]">{group.name}</h3>
              <ul className="space-y-2">{group.items.map((option) => <li key={option.id}><button className="row-pill w-full text-left" disabled={busy} onClick={() => onPick(option.id)} type="button"><span className="min-w-0">{option.name}</span><span className="ml-auto shrink-0 text-sm text-[var(--muted)]">{option.equipment}</span></button></li>)}</ul>
            </section>
          ))}
          {query && !known ? (
            <section className="card mt-5 p-5">
              <h3 className="font-medium">Crear «{search.trim()}»</h3>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <label className="text-sm">Músculo<select className="field mt-2" onChange={(event) => setNewMuscle(event.target.value)} value={newMuscle}>{muscles.map((name) => <option key={name}>{name}</option>)}</select></label>
                <label className="text-sm">Material<select className="field mt-2" onChange={(event) => setEquipment(event.target.value)} value={equipment}>{equipments.map((name) => <option key={name}>{name}</option>)}</select></label>
              </div>
              <button className="secondary-button mt-4 w-full" disabled={busy} onClick={() => onPick({ name: search.trim(), muscle: newMuscle, equipment })} type="button">Crear y usar</button>
            </section>
          ) : null}
          {onRemove && !query ? <button className="mt-5 min-h-12 w-full text-[var(--danger)]" disabled={busy} onClick={onRemove} type="button">Quitar del entreno</button> : null}
        </div>
      </div>
    </div>
  );
}
