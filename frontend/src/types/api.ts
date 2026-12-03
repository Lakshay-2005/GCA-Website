/** Shared API types mirroring the GCA backend contract (docs/09 API Specification). */

export type UserRole = "ELDER" | "CAREGIVER" | "TRUSTED_CONTACT" | "ADMIN";
export type AccountStatus = "ACTIVE" | "DISABLED";
export type VoiceLanguage = "EN" | "HI";

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone: string | null;
  status: AccountStatus;
  preferredLanguage: VoiceLanguage;
  createdAt: string;
}

export interface AuthResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

/** NO_DATA = the device has never reported. Never treat it as reassuring. */
export type DeviceFreshness = "ONLINE" | "STALE" | "OFFLINE" | "NO_DATA";

export interface LatestVitals {
  heartRate: number | null;
  spo2: number | null;
  fallStatus: boolean;
  wifiRssi: number | null;
  timestamp: string | null;
  freshness: DeviceFreshness;
  /** True when the latest reading came from the mock provider / simulate panel. */
  simulated?: boolean;
  deviceStatus?: DeviceStatus;
}

export type BaselineState = "not_configured" | "collecting" | "ready" | "unavailable" | "error";
export type BaselineBlock = "night" | "morning" | "afternoon" | "evening";
export interface BaselineRange {
  median: number;
  spread: number;
  windows: number;
}
export interface BaselineDeviation {
  value: number;
  z: number;
}
export interface PersonalBaseline {
  state: BaselineState;
  qualifiedDays: number;
  requiredDays: number;
  baseline?: Record<BaselineBlock, { heartRate: BaselineRange | null; spo2: BaselineRange | null }>;
  current?: {
    block: BaselineBlock;
    heartRate: BaselineDeviation | null;
    spo2: BaselineDeviation | null;
    level: "usual" | "watch" | "unusual";
  };
  message: string;
}

export interface DetectorResult {
  model: string;
  state: "collecting" | "ready";
  message: string;
  daysOfData: number;
  calibrationDays: number;
  sensor?: { latestStatus: string; notifications: { kind: string; notifiedAt: string }[] };
}
export interface DetectorDetection {
  id: string;
  kind: "personal" | "safety" | "sensor";
  channel: string;
  tier: "flag" | "urgent" | "caution" | "notice";
  rule: string;
  firedAt: string;
}
export interface DetectorStatus {
  configured: boolean;
  shadowMode: true;
  band: { extendedReadings7d: number; lastExtendedAt: string | null };
  assessment: { state: "collecting" | "ready" | "error" | "unavailable"; computedAt: string; daysOfData: number | null; error: string | null; result: DetectorResult | null } | null;
  detections: DetectorDetection[];
}

export interface ElderSummary {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  address: string | null;
  interfaceMode: "SIMPLE" | "DETAILED";
  timezone?: string;
  medicalHistory?: string;
  careNotes?: string;
}

export type AlertType = "FALL" | "SOS" | "DEVICE_OFFLINE" | "TELEMETRY_STALE" | "HEALTH_ANOMALY" | "MEDICATION_MISSED" | "SYSTEM";
export type AlertSeverity = "INFORMATIONAL" | "WARNING" | "CRITICAL" | "EMERGENCY";
export type AlertStatus =
  | "DETECTED"
  | "PENDING_CONFIRMATION"
  | "CONFIRMED"
  | "NOTIFIED"
  | "ACKNOWLEDGED"
  | "ESCALATING"
  | "ESCALATED"
  | "RESOLVED"
  | "CANCELLED"
  | "FALSE_POSITIVE";
export type EscalationTier = "TIER_1_SOURCE" | "TIER_2_CAREGIVER" | "TIER_3_TRUSTED_CONTACT" | "TIER_4_EMERGENCY_SERVICES";

export interface Alert {
  id: string;
  elderId: string;
  deviceId: string | null;
  type: AlertType;
  severity: AlertSeverity;
  status: AlertStatus;
  currentEscalationTier: EscalationTier;
  detectedAt: string;
  receivedAt?: string;
  caregiverNotifiedAt?: string | null;
  ackDeadlineAt?: string | null;
  trustedContactNotifiedAt?: string | null;
  trustedContactAckDeadlineAt?: string | null;
  trustedContactAcknowledgedAt?: string | null;
  trustedContactAcknowledgedByUserId?: string | null;
  acknowledgedAt: string | null;
  acknowledgedByUserId?: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  falsePositiveReason?: string | null;
  sensorSnapshot?: Record<string, unknown> | null;
  elder?: { user: { name: string } };
  acknowledgedBy?: { id: string; name: string } | null;
  trustedContactAcknowledgedBy?: { id: string; name: string } | null;
  resolvedBy?: { id: string; name: string } | null;
  emergency?: { id: string; triggerSource: string } | null;
}

export type DeliveryStatus = "QUEUED" | "ATTEMPTED" | "ACCEPTED" | "DELIVERED" | "RETRYING" | "FAILED" | "UNKNOWN" | "SIMULATED" | "NOT_CONFIGURED";

export interface AlertDelivery {
  id: string;
  channel: string;
  provider: string;
  purpose: string;
  destination: string | null;
  status: DeliveryStatus;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  providerStatus: string | null;
  acceptedAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  recipientUserId: string;
  recipientName: string | null;
  recipientRole: UserRole | null;
}

export interface AlertTimelineEvent {
  id: string;
  alertId: string;
  eventType: string;
  message: string;
  createdAt: string;
  actor?: { id: string; name: string; role: UserRole } | null;
}

export type DeviceStatus = "REGISTERED" | "ACTIVE" | "STALE" | "OFFLINE" | "MAINTENANCE" | "DISABLED";

export interface DeviceView {
  id: string;
  deviceIdentifier: string;
  status: DeviceStatus;
  elderId: string | null;
  firmwareVersion: string | null;
  lastTelemetryAt: string | null;
  lastWifiRssi: number | null;
  freshness: DeviceFreshness;
  lastTelemetrySimulated?: boolean;
  telemetrySource?: {
    type: "THINGSPEAK";
    channelId: string;
    hasReadApiKey?: boolean;
    lastPolledAt?: string | null;
    lastPollStatus?: string | null;
    lastPollError?: string | null;
    consecutiveFailures?: number;
    lastEntryId?: number | null;
  } | null;
  telemetryMode: "mock" | "thingspeak";
}

export type MedicationDoseStatus = "UPCOMING" | "DUE" | "TAKEN" | "DELAYED" | "MISSED" | "SKIPPED";

export interface MedicationDose {
  id: string;
  medicationId: string;
  scheduledFor: string;
  status: MedicationDoseStatus;
  confirmedAt: string | null;
  /** While in the future, the reminder is held (snoozed). */
  snoozedUntil?: string | null;
}

export interface Medication {
  id: string;
  elderId: string;
  name: string;
  dosage: string;
  instructions: string | null;
  scheduleTimes: string[];
  isActive: boolean;
  timezone?: string;
  doses: MedicationDose[];
}

export interface MedicationAdherence {
  adherenceRate: number | null;
  totalDoses: number;
  taken: number;
  delayed: number;
  missed: number;
}

export interface MedicationHistory {
  medication: Omit<Medication, "doses">;
  doses: MedicationDose[];
  adherence: MedicationAdherence;
}

export type NotificationType =
  | "FALL_DETECTED"
  | "SOS_TRIGGERED"
  | "CAREGIVER_UNRESPONSIVE"
  | "EMERGENCY_ESCALATION"
  | "DEVICE_OFFLINE"
  | "DEVICE_CONNECTION_ISSUE"
  | "TELEMETRY_STALE"
  | "HEALTH_ANOMALY"
  | "MEDICATION_REMINDER"
  | "MEDICATION_MISSED"
  | "CAREGIVER_MESSAGE"
  | "VOICE_REMINDER"
  | "EMERGENCY_CONFIRMATION"
  | "WEEKLY_REPORT"
  | "SYSTEM";

export interface AppNotification {
  id: string;
  recipientUserId: string;
  alertId: string | null;
  type: NotificationType;
  severity: AlertSeverity;
  channel: string;
  status: string;
  title: string;
  body: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export type ConsentCategory = "WEEKLY_REPORT" | "MEDICATION" | "DAILY_WELLNESS" | "HEART_RATE" | "MEDICAL_HISTORY" | "CLINICAL_REPORTS";

export interface ConsentEntry {
  granteeUserId: string;
  granteeName?: string;
  category: ConsentCategory;
  isGranted: boolean;
}

export interface TrustedContactView {
  /** Relationship id (used to remove the contact). */
  id: string;
  /** The contact's user id (consent grantee). */
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  relationshipLabel: string;
  isPrimaryEmergencyContact: boolean;
}

export interface CaregiverDashboard {
  elders: {
    id: string;
    name: string;
    activeAlertCount: number;
    highestActiveSeverity: AlertSeverity | null;
    device: {
      id: string;
      status: DeviceStatus;
      freshness: DeviceFreshness;
      lastHeartRate: number | null;
      lastSpo2: number | null;
      lastTelemetryAt: string | null;
      simulated?: boolean;
    } | null;
  }[];
  summary: { totalElders: number; emergencyAlerts: number; criticalAlerts: number; devicesOffline: number; medicationsNeedingAttention: number };
  recentActivity: {
    id: string;
    elderId: string;
    elderName: string;
    type: AlertType;
    severity: AlertSeverity;
    status: AlertStatus;
    detectedAt: string;
  }[];
}

export interface ElderDashboard {
  elder: { id: string; name: string; interfaceMode: "SIMPLE" | "DETAILED" };
  telemetry: LatestVitals | null;
  telemetryMode?: "mock" | "thingspeak";
  timezone?: string;
  activeAlerts: Alert[];
  upcomingMedications: (MedicationDose & { medicationName: string; dosage: string })[];
}

export interface TrustedContactDashboardEntry {
  elder: { id: string; name: string };
  isPrimaryEmergencyContact: boolean;
  relationshipLabel?: string;
  vitalsConsent?: boolean;
  majorAlerts: Alert[];
}

export interface Reminder {
  id: string;
  elderId: string;
  text: string;
  dueAt: string;
  status: "PENDING" | "SENT" | "CANCELLED";
  source: "MANUAL" | "VOICE";
  sentAt: string | null;
  createdAt: string;
}

export interface VoiceProcessResult {
  language: VoiceLanguage;
  intent: string;
  response: string;
  data?: unknown;
}

export interface JobHeartbeat {
  name: string;
  intervalMs: number;
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastError: string | null;
  lastDurationMs: number | null;
  runs: number;
  failures: number;
}

export interface SystemHealth {
  generatedAt: string;
  backend: { status: string; uptimeSeconds: number; nodeEnv: string };
  database: { status: "OK" | "DOWN"; latencyMs: number | null };
  telemetry: {
    mode: "mock" | "thingspeak";
    status: string;
    sources: number;
    failingSources: number;
    pollStatusCounts: Record<string, number>;
    readKeyConfigured: boolean;
  };
  notifications: {
    inApp: string;
    email: { provider: string; state: string };
    sms: { provider: string; state: string; status: string; problems: string[] };
    deliveriesLast24h: Partial<Record<DeliveryStatus, number>>;
  };
  jobs: JobHeartbeat[];
  totalUsers: number;
  totalDevices: number;
  devicesByStatus: { status: DeviceStatus; _count: number }[];
  activeSystemAlertCount: number;
}

export interface AdminUserView {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  phone: string | null;
  status: AccountStatus | "DELETED";
  createdAt: string;
}

export interface AdminDeviceView {
  id: string;
  deviceIdentifier: string;
  status: DeviceStatus;
  freshness: DeviceFreshness;
  elderId: string | null;
  telemetrySourceType: "THINGSPEAK" | null;
  lastTelemetryAt: string | null;
  lastTelemetrySimulated?: boolean;
  firmwareVersion?: string | null;
  lastPollStatus?: string | null;
  lastPolledAt?: string | null;
  lastPollError?: string | null;
  consecutivePollFailures?: number;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  result: "SUCCESS" | "FAILURE";
  createdAt: string;
  actor?: { id: string; name: string; email: string; role: UserRole } | null;
}

export type ReportType = "HEART_RATE_TREND" | "SPO2_TREND" | "FALL_EVENT_HISTORY" | "ALERT_HISTORY" | "MEDICATION_ADHERENCE" | "DEVICE_CONNECTIVITY";

export interface ReportRecord {
  id: string;
  elderId: string;
  type: ReportType;
  periodStart: string;
  periodEnd: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt?: string;
}

export type ReportSummary = Omit<ReportRecord, "data">;

export interface SystemConfiguration {
  alerts: {
    caregiverAckTimeoutMs: number;
    trustedContactEscalationTimeoutMs: number;
    escalationCheckIntervalMs?: number;
    emergencyServicesIntegration?: string;
  };
  telemetry: {
    mode?: string;
    thingSpeakPollIntervalMs: number;
    thingSpeakFetchResults?: number;
    deviceStaleThresholdMs: number;
    deviceOfflineThresholdMs: number;
  };
  voice: { provider: string; supportedLanguages: string[] };
  notifications: {
    emailProvider: string;
    smsProvider: string;
    smsConfig?: { provider: string; state: string; problems: string[] };
    maxAttempts?: number;
    retryBaseMs?: number;
    deliveryReportsEnabled?: boolean;
  };
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  availableTypes?: ReportType[];
}

export interface AdminElderView {
  elderId: string;
  name: string;
  email: string;
  status: AccountStatus;
  devices: { id: string; deviceIdentifier: string }[];
}

export interface AdminRelationshipView {
  id: string;
  kind: "CAREGIVER" | "TRUSTED_CONTACT";
  status: "ACTIVE" | "INACTIVE";
  elderId: string;
  elderName: string;
  person: { id: string; name: string; email: string };
  detail: string;
}

export interface EmergencySettings {
  caregiverAckTimeoutSec: number | null;
  trustedContactTimeoutSec: number | null;
  caregiverSmsTemplate: string | null;
  trustedContactSmsTemplate: string | null;
  deviceFallbackSmsNumber: string | null;
  deviceFallbackSmsMessage: string | null;
  deviceConfigVersion: number;
  defaults: { caregiverAckTimeoutSec: number; trustedContactTimeoutSec: number };
}

/** Admin detector monitoring (backend mlMonitoring.service). Shadow mode: nothing here alerts anyone. */
export interface MlDaySummary {
  day: string;
  minutesWithData: number;
  coverage: number;
  qualityP10: number | null;
  qualityP50: number | null;
  qualityP90: number | null;
  offWristShare: number | null;
  windows: number;
  qualityRejectedShare: number | null;
  usableStillWindows: number;
  sensorNotices: number;
  personalFlags: number;
  safetyFindings: number;
  computedAt: string;
}
export interface MlDriftReport {
  weekStart: string;
  computedAt: string;
  elders: number;
  personDays: number;
  inputPsi: Record<"hr" | "spo2" | "accel" | "quality", { psi: number | null; n: number }>;
  outputPsi: { hr: number | null; spo2: number | null; windows: number };
  flagsPerPersonDay: { personal: number | null; safety: number | null; sensor: number | null };
  labelledEvents: number;
  missedEvents: number | null;
  falseAlertsPerPersonDay: number | null;
  triggers: { level: "info" | "warning"; message: string }[];
}
export interface MlMonitoringOverview {
  configured: boolean;
  service: { model?: string; weightsSha256?: string; commit?: string | null; policy?: Record<string, unknown> } | null;
  thresholds: { quality: number; qualityCoverage: number; rejectWarn: number; minStillWindows: number; calibrationDays: number };
  reference: { source: string };
  bands: {
    deviceId: string;
    deviceIdentifier: string;
    firmwareVersion: string | null;
    elder: { id: string; name: string } | null;
    detector: { state: string; computedAt: string; daysOfData: number | null } | null;
    days: MlDaySummary[];
    warnings: { level: "warning"; code: string; message: string }[];
  }[];
  driftReports: MlDriftReport[];
  labels: number;
}
