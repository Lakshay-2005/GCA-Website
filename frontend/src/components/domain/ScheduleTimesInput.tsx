"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "../ui/Button";

/**
 * Multi-time-of-day picker for recurring daily medication schedules (docs/13 §22).
 * The backend stores a flat list of HH:MM times that repeat every day — this
 * component builds that list without asking caregivers to type comma-separated text.
 */
export function ScheduleTimesInput({ value, onChange }: { value: string[]; onChange: (times: string[]) => void }) {
  const [draft, setDraft] = useState("08:00");

  function addTime() {
    if (!draft || value.includes(draft)) return;
    onChange([...value, draft].sort());
  }

  function removeTime(time: string) {
    onChange(value.filter((t) => t !== time));
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="text-secondary font-medium text-neutral-700">Daily Schedule</label>
      <p className="text-caption text-neutral-500">Add each time this medication repeats, every day.</p>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((time) => (
            <span
              key={time}
              className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-neutral-50 py-1 pl-3 pr-1.5 text-secondary font-medium text-neutral-700"
            >
              {time}
              <button
                type="button"
                onClick={() => removeTime(time)}
                aria-label={`Remove ${time}`}
                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700"
              >
                <X className="h-3 w-3" strokeWidth={2.5} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2">
        <input
          type="time"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="min-h-touch rounded-md border border-neutral-200 bg-surface px-3 text-body text-neutral-900 focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary"
        />
        <Button type="button" variant="secondary" size="sm" onClick={addTime}>
          <Plus className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
          Add Time
        </Button>
      </div>
    </div>
  );
}
