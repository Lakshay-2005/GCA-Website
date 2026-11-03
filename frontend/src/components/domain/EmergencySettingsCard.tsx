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
      <div className="flex flex-col gap-5">
        <ol className="flex flex-col gap-1 rounded-xl bg-surface-2 p-4 text-[14px] text-neutral-700">
          <li>1. On every fall the wearable texts the caregiver from its SIM card, and the alert appears here</li>
          <li>2. If no one taps Acknowledge in time, the trusted contact is texted and alerted</li>
          <li>3. If the trusted contact does not respond either, the alert shows the call 112 marker</li>
        </ol>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Caregiver must acknowledge within (seconds)"
            type="number"
            min={15}
            value={ackSec}
            onChange={(e) => setAckSec(e.target.value)}
            hint={`Default ${initial.defaults.caregiverAckTimeoutSec} s. Also used by the wearable before it texts the trusted contact`}
          />
          <Input
            label="Trusted contact must respond within (seconds)"
            type="number"
            min={30}
            value={tcSec}
            onChange={(e) => setTcSec(e.target.value)}
            hint={`Default ${initial.defaults.trustedContactTimeoutSec} s`}
          />
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-neutral-200 p-4">
          <div>
            <p className="text-[15px] font-semibold text-neutral-900">Real SMS from the wearable</p>
            <p className="text-[13px] text-neutral-500">Sent by the SIM card in the device. Plain text only, no quotes or emoji. The device adds the event number</p>
          </div>
          <Input
            label="Caregiver phone for wearable SMS"
            placeholder="+919876543210"
            value={devNumber}
            onChange={(e) => setDevNumber(e.target.value)}
            hint="International format. Empty = the caregiver's profile phone"
          />
          <Textarea label="Text the caregiver receives" rows={2} maxLength={130} value={devMsg} onChange={(e) => setDevMsg(e.target.value)} />
          <p className="-mt-3 text-[13px] text-neutral-500">{`${devMsg.length}/130`}</p>
          <p className="text-[13px] text-neutral-500">
            The trusted contact is texted on their profile phone, with the trusted-contact text below. Config version {version}; the wearable picks up changes
            within 5 minutes while online.
          </p>
        </div>

        <div className="flex flex-col gap-4 rounded-xl border border-neutral-200 p-4">
          <div>
            <p className="text-[15px] font-semibold text-neutral-900">Message text</p>
            <p className="text-[13px] text-neutral-500">{"Placeholders: {elder} {event} {ref}. Empty = built-in text"}</p>
          </div>
          <Textarea label="Website SMS to caregiver" rows={2} value={cgSms} onChange={(e) => setCgSms(e.target.value)} />
          <Textarea label="SMS to trusted contact (website and wearable)" rows={2} value={tcSms} onChange={(e) => setTcSms(e.target.value)} />
        </div>
        <Button variant="primary" onClick={save} isLoading={saving} className="self-start">
          Save emergency settings
        </Button>
      </div>
    </Card>
  );
}
