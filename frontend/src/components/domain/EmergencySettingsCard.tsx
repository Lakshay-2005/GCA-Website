"use client";

import { useState } from "react";
import { Siren } from "lucide-react";
import { ApiClientError } from "@/lib/api/client";
import { ElderApi } from "@/lib/api/endpoints";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import type { EmergencySettings } from "@/types/api";

/** Escalation timing, SMS wording and the wearable's own fallback SMS, editable by the caregiver (or an admin). */
export function EmergencySettingsCard({ elderId }: { elderId: string }) {
  const { data } = useFetch<EmergencySettings>(() => ElderApi.getEmergencySettings(elderId), [elderId]);
  if (!data) return null;
  return <Form key={data.deviceConfigVersion} elderId={elderId} initial={data} />;
}

function Form({ elderId, initial }: { elderId: string; initial: EmergencySettings }) {
  const [ackSec, setAckSec] = useState(initial.caregiverAckTimeoutSec?.toString() ?? "");
  const [tcSec, setTcSec] = useState(initial.trustedContactTimeoutSec?.toString() ?? "");
  const [cgSms, setCgSms] = useState(initial.caregiverSmsTemplate ?? "");
  const [tcSms, setTcSms] = useState(initial.trustedContactSmsTemplate ?? "");
  const [devNumber, setDevNumber] = useState(initial.deviceFallbackSmsNumber ?? "");
  const [devMsg, setDevMsg] = useState(initial.deviceFallbackSmsMessage ?? "");
  const [version, setVersion] = useState(initial.deviceConfigVersion);
  const [saving, setSaving] = useState(false);
  const { showToast } = useToast();
  const num = (v: string) => (v.trim() === "" ? null : Number(v));

  async function save() {
    setSaving(true);
    try {
      const res = await ElderApi.updateEmergencySettings(elderId, {
        caregiverAckTimeoutSec: num(ackSec),
        trustedContactTimeoutSec: num(tcSec),
        caregiverSmsTemplate: cgSms,
        trustedContactSmsTemplate: tcSms,
        deviceFallbackSmsNumber: devNumber.trim(),
        deviceFallbackSmsMessage: devMsg,
      });
      setVersion(res.data.deviceConfigVersion);
      showToast("Emergency settings saved.", "success");
    } catch (err) {
      showToast(err instanceof ApiClientError ? err.message : "Could not save settings.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Emergency settings" icon={Siren} />
      <div className="flex flex-col gap-4">
        <p className="text-secondary text-neutral-600">
          Escalation order: caregiver → trusted contacts → &quot;call 112&quot; marker. Leave a field empty to use the default.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Caregiver must respond within (seconds)"
            type="number"
            min={15}
            value={ackSec}
            onChange={(e) => setAckSec(e.target.value)}
            hint={`Default ${initial.defaults.caregiverAckTimeoutSec}s, then trusted contacts are messaged.`}
          />
          <Input
            label="Trusted contacts respond within (seconds)"
            type="number"
            min={30}
            value={tcSec}
            onChange={(e) => setTcSec(e.target.value)}
            hint={`Default ${initial.defaults.trustedContactTimeoutSec}s.`}
          />
        </div>
        <Textarea
          label="SMS to caregiver"
          rows={2}
          value={cgSms}
          onChange={(e) => setCgSms(e.target.value)}
        />
      <p className="text-secondary text-neutral-500 -mt-3">{"Placeholders: {elder} {event} {ref}. Empty = built-in text."}</p>
        <Textarea
          label="SMS to trusted contacts (escalation)"
          rows={2}
          value={tcSms}
          onChange={(e) => setTcSms(e.target.value)}
        />
      <p className="text-secondary text-neutral-500 -mt-3">{"Placeholders: {elder} {event} {ref}. Empty = built-in text."}</p>
        <div className="rounded-card border border-neutral-200 p-3.5 flex flex-col gap-4">
          <p className="text-body font-medium text-neutral-900">Wearable backup SMS (sent by the device itself when Wi-Fi is down)</p>
          <Input
            label="Backup SMS number"
            placeholder="+919876543210"
            value={devNumber}
            onChange={(e) => setDevNumber(e.target.value)}
            hint="International format. Empty = number built into the firmware."
          />
          <Textarea
            label="Backup SMS text"
            rows={2}
            maxLength={130}
            value={devMsg}
            onChange={(e) => setDevMsg(e.target.value)}
          />
        <p className="text-secondary text-neutral-500 -mt-3">{`${devMsg.length}/130. Plain text only (no quotes or emoji). The device adds the event number.`}</p>
          <p className="text-secondary text-neutral-500">
            Config version {version}. The wearable picks up changes within 5 minutes while it is online.
          </p>
        </div>
        <Button variant="primary" onClick={save} isLoading={saving} className="self-start">
          Save emergency settings
        </Button>
      </div>
    </Card>
  );
}
