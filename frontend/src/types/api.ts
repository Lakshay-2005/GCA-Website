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

export type DeviceFreshness = "ONLINE" | "STALE" | "OFFLINE";

export interface LatestVitals {
  heartRate: number | null;
  spo2: number | null;
  fallStatus: boolean;
  wifiRssi: number | null;
  timestamp: string | null;
  freshness: DeviceFreshness;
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
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  elder?: { user: { name: string } };
}

export interface AlertTimelineEvent {
  id: string;
  alertId: string;
  eventType: string;
  message: string;
  actorUserId: string | null;
  createdAt: string;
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
  telemetrySource?: { type: "THINGSPEAK"; channelId: string } | null;
  telemetryMode: "mock" | "thingspeak";
}

export type MedicationDoseStatus = "UPCOMING" | "DUE" | "TAKEN" | "DELAYED" | "MISSED";

export interface MedicationDose {
  id: string;
  medicationId: string;
  scheduledFor: string;
  status: MedicationDoseStatus;
  confirmedAt: string | null;
}

export interface Medication {
  id: string;
  elderId: string;
  name: string;
  dosage: string;
  instructions: string | null;
  scheduleTimes: string[];
  isActive: boolean;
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
  id: string;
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
    device: { id: string; status: DeviceStatus; freshness: DeviceFreshness; lastHeartRate: number | null; lastSpo2: number | null; lastTelemetryAt: string | null } | null;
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
  activeAlerts: Alert[];
  upcomingMedications: (MedicationDose & { medicationName: string; dosage: string })[];
}

export interface TrustedContactDashboardEntry {
  elder: { id: string; name: string };
  isPrimaryEmergencyContact: boolean;
  majorAlerts: Alert[];
}

export interface VoiceProcessResult {
  language: VoiceLanguage;
  intent: string;
  response: string;
  data?: unknown;
}

export interface SystemHealth {
  backend: string;
  database: string;
  notificationService: string;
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
}

export interface SystemConfiguration {
  alerts: { caregiverAckTimeoutMs: number; trustedContactEscalationTimeoutMs: number };
  telemetry: { thingSpeakPollIntervalMs: number; deviceStaleThresholdMs: number; deviceOfflineThresholdMs: number };
  voice: { provider: string; supportedLanguages: string[] };
  notifications: { emailProvider: string; smsProvider: string };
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
}
