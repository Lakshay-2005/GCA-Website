import { apiClient } from "./client";
import type {
  AdminDeviceView,
  AdminElderView,
  AdminRelationshipView,
  AdminUserView,
  Alert,
  AlertDelivery,
  AlertTimelineEvent,
  AppNotification,
  AuditLogEntry,
  AuthResult,
  CaregiverDashboard,
  ConsentEntry,
  DeviceView,
  ElderDashboard,
  ElderSummary,
  LatestVitals,
  PersonalBaseline,
  DetectorStatus,
  Medication,
  MedicationDose,
  MedicationHistory,
  PublicUser,
  Reminder,
  ReportRecord,
  ReportSummary,
  ReportType,
  SystemConfiguration,
  SystemHealth,
  EmergencySettings,
  TrustedContactDashboardEntry,
  TrustedContactView,
  VoiceProcessResult,
  MlMonitoringOverview,
} from "@/types/api";

/** Thin, typed wrappers around every GCA REST endpoint the frontend uses (docs/09 API Specification). */

export const AuthApi = {
  login: (email: string, password: string) => apiClient.post<AuthResult>("/auth/login", { email, password }, { skipAuth: true }),
  register: (input: { name: string; email: string; password: string; role: "ELDER" | "CAREGIVER" | "TRUSTED_CONTACT"; phone?: string }) =>
    apiClient.post<AuthResult>("/auth/register", input, { skipAuth: true }),
  logout: (refreshToken: string) => apiClient.post("/auth/logout", { refreshToken }),
  me: () => apiClient.get<PublicUser>("/auth/me"),
  updateMe: (input: Partial<Pick<PublicUser, "name" | "phone" | "preferredLanguage">>) => apiClient.patch<PublicUser>("/users/me", input),
  forgotPassword: (email: string) => apiClient.post<{ message: string }>("/auth/forgot-password", { email }, { skipAuth: true }),
  resetPassword: (token: string, password: string) => apiClient.post<{ reset: boolean }>("/auth/reset-password", { token, password }, { skipAuth: true }),
};

export const ElderApi = {
  list: () => apiClient.get<ElderSummary[]>("/elders"),
  get: (elderId: string) => apiClient.get<ElderSummary>(`/elders/${elderId}`),
  update: (elderId: string, input: Record<string, unknown>) => apiClient.patch<ElderSummary>(`/elders/${elderId}`, input),
  createByCaregiver: (input: { name: string; email: string; password: string; phone?: string }) =>
    apiClient.post<ElderSummary>("/caregiver/elders", input),
  caregiverDashboard: () => apiClient.get<CaregiverDashboard>("/caregiver/dashboard"),
  elderDashboard: (elderId: string) => apiClient.get<ElderDashboard>(`/elders/${elderId}/dashboard`),
  trustedContactDashboard: () => apiClient.get<TrustedContactDashboardEntry[]>("/trusted-contact/dashboard"),
  listTrustedContacts: (elderId: string) => apiClient.get<TrustedContactView[]>(`/elders/${elderId}/trusted-contacts`),
  addTrustedContact: (elderId: string, input: { email: string; relationshipLabel: string; isPrimaryEmergencyContact?: boolean }) =>
    apiClient.post(`/elders/${elderId}/trusted-contacts`, input),
  removeTrustedContact: (contactId: string) => apiClient.delete(`/trusted-contacts/${contactId}`),
  getAccessPolicy: (elderId: string) => apiClient.get<ConsentEntry[]>(`/elders/${elderId}/access`),
  updateAccessPolicy: (elderId: string, granteeUserId: string, updates: { category: string; isGranted: boolean }[]) =>
    apiClient.patch(`/elders/${elderId}/access`, { granteeUserId, updates }),
  getEmergencySettings: (elderId: string) => apiClient.get<EmergencySettings>(`/elders/${elderId}/emergency-settings`),
  updateEmergencySettings: (elderId: string, input: Partial<Omit<EmergencySettings, "defaults" | "deviceConfigVersion">>) =>
    apiClient.put<EmergencySettings>(`/elders/${elderId}/emergency-settings`, input),
  contactCaregiver: (elderId: string, message?: string) => apiClient.post<{ notified: number }>(`/elders/${elderId}/contact-caregiver`, { message }),
};

export const TelemetryApi = {
  latest: (elderId: string) => apiClient.get<LatestVitals>(`/elders/${elderId}/vitals/latest`),
  history: (elderId: string, params: { from?: string; to?: string; page?: number; limit?: number }) =>
    apiClient.get(`/elders/${elderId}/vitals/history`, params),
  status: (elderId: string) => apiClient.get(`/elders/${elderId}/telemetry/status`),
  detector: (elderId: string) => apiClient.get<DetectorStatus>(`/elders/${elderId}/detector`),
  baseline: (elderId: string) => apiClient.get<PersonalBaseline>(`/elders/${elderId}/baseline`),
};

export const DeviceApi = {
  list: () => apiClient.get<DeviceView[]>("/devices"),
  get: (deviceId: string) => apiClient.get<DeviceView>(`/devices/${deviceId}`),
  register: (input: { deviceIdentifier: string; firmwareVersion?: string }) => apiClient.post<DeviceView>("/devices", input),
  assign: (deviceId: string, input: { elderId: string; telemetrySource: { type: "THINGSPEAK"; channelId: string; readApiKey?: string } }) =>
    apiClient.post<DeviceView>(`/devices/${deviceId}/assign`, input),
  unassign: (deviceId: string) => apiClient.post<DeviceView>(`/devices/${deviceId}/unassign`),
  update: (deviceId: string, input: { firmwareVersion?: string }) => apiClient.patch<DeviceView>(`/devices/${deviceId}`, input),
  setStatus: (deviceId: string, status: "ACTIVE" | "DISABLED") => apiClient.patch<DeviceView>(`/devices/${deviceId}/status`, { status }),
  remove: (deviceId: string) => apiClient.delete<{ id: string; deleted: boolean }>(`/devices/${deviceId}`),
  simulate: (deviceId: string, input: { heartRate?: number; spo2?: number; fallStatus?: boolean; wifiRssi?: number }) =>
    apiClient.post<{ heartRate: number | null; spo2: number | null; fallStatus: boolean; wifiRssi: number | null; timestamp: string }>(
      `/devices/${deviceId}/simulate`,
      input,
    ),
};

export const AlertApi = {
  list: (params: { elderId?: string; status?: string; severity?: string; type?: string; open?: boolean; page?: number; limit?: number }) =>
    apiClient.get<Alert[]>("/alerts", params),
  get: (alertId: string) => apiClient.get<Alert>(`/alerts/${alertId}`),
  acknowledge: (alertId: string) => apiClient.post<Alert>(`/alerts/${alertId}/acknowledge`),
  resolve: (alertId: string, resolutionNote?: string) => apiClient.post<Alert>(`/alerts/${alertId}/resolve`, { resolutionNote }),
  falsePositive: (alertId: string, reason?: string) => apiClient.post<Alert>(`/alerts/${alertId}/false-positive`, { reason }),
  /** Elder only: "I'm OK" — cancels their own open fall/SOS alert. */
  cancel: (alertId: string) => apiClient.post<Alert>(`/alerts/${alertId}/cancel`),
  timeline: (alertId: string) => apiClient.get<AlertTimelineEvent[]>(`/alerts/${alertId}/timeline`),
  deliveries: (alertId: string) => apiClient.get<AlertDelivery[]>(`/alerts/${alertId}/deliveries`),
};

export const EmergencyApi = {
  triggerSos: (elderId?: string) => apiClient.post<Alert>("/emergencies/sos", { elderId, source: "WEB_SOS" }),
  getActive: (elderId: string) => apiClient.get<Alert | null>(`/elders/${elderId}/emergency`),
  escalate: (emergencyId: string) => apiClient.post<Alert>(`/emergencies/${emergencyId}/escalate`),
};

export const MedicationApi = {
  list: (elderId: string, params?: { includeInactive?: boolean }) => apiClient.get<Medication[]>(`/elders/${elderId}/medications`, params),
  history: (medicationId: string) => apiClient.get<MedicationHistory>(`/medications/${medicationId}/history`),
  create: (elderId: string, input: { name: string; dosage: string; instructions?: string; scheduleTimes: string[] }) =>
    apiClient.post<Medication>(`/elders/${elderId}/medications`, input),
  update: (medicationId: string, input: Record<string, unknown>) => apiClient.patch<Medication>(`/medications/${medicationId}`, input),
  remove: (medicationId: string) => apiClient.delete(`/medications/${medicationId}`),
  confirm: (medicationId: string, doseId?: string) => apiClient.post(`/medications/${medicationId}/confirm`, { doseId }),
  skip: (medicationId: string, doseId: string) => apiClient.post<MedicationDose>(`/medications/${medicationId}/skip`, { doseId }),
  snooze: (medicationId: string, doseId: string, minutes = 10) =>
    apiClient.post<MedicationDose>(`/medications/${medicationId}/snooze`, { doseId, minutes }),
};

export const NotificationApi = {
  list: (params: { page?: number; limit?: number; unreadOnly?: boolean }) => apiClient.get<AppNotification[]>("/notifications", params),
  markRead: (notificationId: string) => apiClient.patch(`/notifications/${notificationId}/read`),
  markAllRead: () => apiClient.post("/notifications/read-all"),
};

export const ReportApi = {
  /** Lists stored reports (never generates). meta.availableTypes lists what the viewer may open/generate. */
  listForElder: (elderId: string, params?: { type?: ReportType; page?: number; limit?: number }) =>
    apiClient.get<ReportSummary[]>(`/elders/${elderId}/reports`, params),
  generate: (elderId: string, input: { type: ReportType; from?: string; to?: string }) => apiClient.post<ReportRecord>(`/elders/${elderId}/reports`, input),
  get: (reportId: string) => apiClient.get<ReportRecord>(`/reports/${reportId}`),
};

export const ReminderApi = {
  list: (elderId: string) => apiClient.get<Reminder[]>(`/elders/${elderId}/reminders`),
  create: (elderId: string, input: { text: string; dueAt: string }) => apiClient.post<Reminder>(`/elders/${elderId}/reminders`, input),
  cancel: (reminderId: string) => apiClient.post<Reminder>(`/reminders/${reminderId}/cancel`),
};

export const VoiceApi = {
  process: (input: { text: string; language: "EN" | "HI"; elderId?: string }) => apiClient.post<VoiceProcessResult>("/voice/process", input),
};

export const AdminApi = {
  systemHealth: () => apiClient.get<SystemHealth>("/admin/system-health"),
  mlMonitoring: () => apiClient.get<MlMonitoringOverview>("/admin/ml-monitoring"),
  mlRefresh: () => apiClient.post<{ summaries: number; weekStart: string }>("/admin/ml-monitoring/refresh", {}),
  mlLabel: (input: { elderId: string; type: string; channel: "hr" | "spo2"; start: string; end: string; source: string; notes?: string }) =>
    apiClient.post("/admin/ml-monitoring/labels", input),
  listUsers: (params: { page?: number; limit?: number; role?: string; includeDeleted?: boolean }) =>
    apiClient.get<AdminUserView[]>("/admin/users", params),
  createUser: (input: { name: string; email: string; password: string; role: "CAREGIVER" | "TRUSTED_CONTACT" | "ADMIN"; phone?: string }) =>
    apiClient.post<AdminUserView>("/admin/users", input),
  updateUser: (userId: string, input: { name?: string; email?: string; phone?: string }) =>
    apiClient.patch<AdminUserView>(`/admin/users/${userId}`, input),
  setUserStatus: (userId: string, status: "ACTIVE" | "DISABLED") => apiClient.patch<AdminUserView>(`/admin/users/${userId}/status`, { status }),
  deleteUser: (userId: string) => apiClient.delete<{ id: string; deleted: boolean }>(`/admin/users/${userId}`),
  deviceInfrastructure: () => apiClient.get<AdminDeviceView[]>("/admin/devices"),
  auditLogs: (params: { page?: number; limit?: number }) => apiClient.get<AuditLogEntry[]>("/audit-logs", params),
  configuration: () => apiClient.get<SystemConfiguration>("/admin/configuration"),
  elders: () => apiClient.get<AdminElderView[]>("/admin/elders"),
  relationships: () => apiClient.get<AdminRelationshipView[]>("/admin/relationships"),
  linkCaregiver: (input: { caregiverUserId: string; elderId: string; isPrimary?: boolean }) => apiClient.post("/admin/relationships/caregiver", input),
  setRelationshipStatus: (kind: "CAREGIVER" | "TRUSTED_CONTACT", id: string, status: "ACTIVE" | "INACTIVE") =>
    apiClient.patch(`/admin/relationships/${kind}/${id}`, { status }),
  registerDevice: (input: { deviceIdentifier: string; firmwareVersion?: string }) => apiClient.post<{ id: string; deviceIdentifier: string }>("/admin/devices", input),
  assignDevice: (deviceId: string, input: { elderId: string; channelId: string; readApiKey?: string }) => apiClient.post(`/admin/devices/${deviceId}/assign`, input),
  unassignDevice: (deviceId: string) => apiClient.post(`/admin/devices/${deviceId}/unassign`),
};
