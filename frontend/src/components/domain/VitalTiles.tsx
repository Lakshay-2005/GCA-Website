import { Droplets, FlaskConical, HeartPulse, TriangleAlert } from "lucide-react";
import { cn, timeAgo } from "@/lib/utils";
import type { LatestVitals } from "@/types/api";

/**
 * Plain-language range words only: these are general reference ranges, not a
 * diagnosis, and say nothing when the reading is missing or not current.
 */
function heartWord(v: number) {
  if (v < 50) return { word: "Low", tone: "warn" as const };
  if (v > 110) return { word: "High", tone: "warn" as const };
  return { word: "Typical range", tone: "ok" as const };
}
function oxygenWord(v: number) {
  if (v < 90) return { word: "Low", tone: "warn" as const };
  if (v < 95) return { word: "A little low", tone: "warn" as const };
  return { word: "Typical range", tone: "ok" as const };
}

function Tile({
  icon: Icon,
  label,
  value,
  unit,
  verdict,
  accent,
  large,
}: {
  icon: typeof HeartPulse;
  label: string;
  value: number | null;
  unit: string;
  verdict: { word: string; tone: "ok" | "warn" } | null;
  accent: string;
  large: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-neutral-200/70 bg-surface-2 p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", accent)}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden="true" />
        </span>
        <span className={cn("font-semibold text-neutral-600", large ? "text-[17px]" : "text-[14px]")}>{label}</span>
      </div>
      {value === null ? (
        <p className={cn("font-semibold text-neutral-500", large ? "text-[20px]" : "text-[15px]")}>Not available</p>
      ) : (
        <p className="flex items-baseline gap-1.5 text-neutral-900">
          <span className={cn("tabular font-bold tracking-tight", large ? "text-[44px] leading-none" : "text-[34px] leading-none")}>{value}</span>
          <span className={cn("font-semibold text-neutral-500", large ? "text-[18px]" : "text-[14px]")}>{unit}</span>
        </p>
      )}
      {verdict && (
        <p className={cn("text-[14px] font-semibold", verdict.tone === "ok" ? "text-success" : "text-warning", large && "text-[16px]")}>{verdict.word}</p>
      )}
    </div>
  );
}

/** Heart rate + oxygen tiles with freshness and simulated-data labels always visible. */
export function VitalTiles({ vitals, large = false, className }: { vitals: LatestVitals; large?: boolean; className?: string }) {
  const current = vitals.freshness === "ONLINE";
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {vitals.freshness === "NO_DATA" ? (
        <p className={cn("rounded-[20px] bg-neutral-100 p-5 text-neutral-600", large ? "text-elder-body" : "text-[15px]")}>No readings from the wearable yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Tile
            icon={HeartPulse}
            label="Heart rate"
            value={vitals.heartRate}
            unit="bpm"
            verdict={current && vitals.heartRate !== null ? heartWord(vitals.heartRate) : null}
            accent="bg-primary-light text-primary-hover"
            large={large}
          />
          <Tile
            icon={Droplets}
            label="Oxygen"
            value={vitals.spo2}
            unit="%"
            verdict={current && vitals.spo2 !== null ? oxygenWord(vitals.spo2) : null}
            accent="bg-info-light text-info"
            large={large}
          />
        </div>
      )}
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", large ? "text-[16px]" : "text-[13px]")}>
        {vitals.timestamp && (
          <span className={cn("flex items-center gap-1.5 font-medium", current ? "text-neutral-500" : "text-warning")}>
            {!current && <TriangleAlert className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />}
            Measured {timeAgo(vitals.timestamp)}
            {!current && " — not current"}
          </span>
        )}
        {vitals.simulated && (
          <span className="flex items-center gap-1.5 font-medium text-info">
            <FlaskConical className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" /> Simulated test data
          </span>
        )}
      </div>
    </div>
  );
}
