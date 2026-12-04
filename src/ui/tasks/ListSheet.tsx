"use client";
import { useState } from "react";
import { SWATCHES } from "@/domain/palette";
import type { TaskList } from "@/domain/types";
import { actions } from "@/store/actions";
import { Button, Field, Segmented, Sheet } from "@/ui/kit";
import { ColorPicker, IconPicker } from "@/ui/kit/IconPicker";

/** Create (list = null) or edit an own list. */
export function ListSheet({ open, list, onClose, onCreated }: { open: boolean; list: TaskList | null; onClose: () => void; onCreated?: (id: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={list ? "Lijst bewerken" : "Nieuwe lijst"}>
      {open ? <ListForm key={list?.id ?? "new"} list={list} onClose={onClose} onCreated={onCreated} /> : null}
    </Sheet>
  );
}

function ListForm({ list, onClose, onCreated }: { list: TaskList | null; onClose: () => void; onCreated?: (id: string) => void }) {
  const [name, setName] = useState(list?.name ?? "");
  const [icon, setIcon] = useState(list?.icon ?? "tag");
  const [color, setColor] = useState<string | null>(list?.color ?? null);
  const [kind, setKind] = useState<TaskList["kind"]>(list?.kind ?? "tasks");
  const [confirm, setConfirm] = useState(false);

  const save = () => {
    const n = name.trim();
    if (!n) return;
    if (list) actions.updateList(list.id, { name: n, icon, color, kind });
    else onCreated?.(actions.addList(n, icon, kind, color).id);
    onClose();
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Naam">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bijv. Huis, Studie, Klussen" required />
      </Field>
      <div className="field">
        <span>Soort</span>
        <Segmented
          label="Soort lijst"
          value={kind}
          onChange={setKind}
          options={[
            { value: "tasks", label: "Taken" },
            { value: "shopping", label: "Boodschappen" },
          ]}
        />
        <small className="text-text3 text-xs">{kind === "shopping" ? "Typ meerdere dingen tegelijk: ‘melk, eieren en brood’." : "Taken met datum, tijd en herhaling."}</small>
      </div>
      <div className="field">
        <span>Kleur</span>
        <ColorPicker label="Kleur" value={color} onChange={setColor} colors={SWATCHES} />
      </div>
      <div className="field">
        <span>Icoon</span>
        <IconPicker value={icon} onChange={setIcon} color={color} />
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {list ? "Bewaren" : "Lijst maken"}
        </Button>
        {list ? (
          confirm ? (
            <Button
              variant="danger"
              className="ml-auto"
              onClick={() => {
                actions.deleteList(list.id);
                onClose();
              }}
            >
              Ja, lijst en taken verwijderen
            </Button>
          ) : (
            <Button variant="ghost" icon="trash" className="ml-auto" onClick={() => setConfirm(true)}>
              Verwijderen
            </Button>
          )
        ) : null}
      </div>
    </form>
  );
}
