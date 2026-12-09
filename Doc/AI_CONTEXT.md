# AI Codebase Signature & Route Index (Generated)

> This auto-generated index contains the signatures, types, and routes of the application without full function bodies. Feed this to AI assistants along with Doc/ARCHITECTURE.md.

**Total Files Scanned:** 106

## Components (UI)

### `src/components/AdminPortal.tsx` (616 lines)
```typescript
export interface AdminPortalProps extends UseAdminPortalDataProps {}
export const AdminPortal: React.FC<AdminPortalProps> = (props)
```

### `src/components/AnalyticsTab.tsx` (904 lines)
```typescript
export const AnalyticsTab: React.FC = ()
```

### `src/components/AssignInstrumentModal.tsx` (842 lines)
```typescript
export interface CandidateItem
export interface SeriesAggregateCandidate
export interface AssignInstrumentModalProps
export const AssignInstrumentModal: React.FC<AssignInstrumentModalProps> = (
```

### `src/components/AuthScreen.tsx` (971 lines)
```typescript
export const AuthScreen: React.FC = ()
```

### `src/components/AvailabilityCalendar.tsx` (1349 lines)
```typescript
export interface Instrument
export interface ReservedSlot
export const AvailabilityCalendar: React.FC<AvailabilityCalendarProps> = (
```

### `src/components/ConditionCheckModal.tsx` (549 lines)
```typescript
export interface ConditionCheckModalProps
export const ConditionCheckModal: React.FC<ConditionCheckModalProps> = (
```

### `src/components/EditReservationModal.tsx` (1785 lines)
```typescript
export interface EditReservationModalProps
export const EditReservationModal: React.FC<EditReservationModalProps> = (
```

### `src/components/ErrorBoundary.tsx` (93 lines)
*No top-level exports or routes detected*

### `src/components/HandoverSheetModal.tsx` (774 lines)
```typescript
export interface HandoverSheetModalProps
export const HandoverSheetModal: React.FC<HandoverSheetModalProps> = (
```

### `src/components/InstallAppPrompt.tsx` (204 lines)
```typescript
export interface InstallAppPromptProps
export const InstallAppPrompt: React.FC<InstallAppPromptProps> = (
```

### `src/components/InstrumentDetailModal.tsx` (1368 lines)
```typescript
export interface InstrumentDetailModalProps
export const InstrumentDetailModal: React.FC<InstrumentDetailModalProps> = (
```

### `src/components/LanguageProfileDropdown.tsx` (287 lines)
```typescript
export interface LanguageProfileDropdownProps
export const LanguageProfileDropdown: React.FC<
```

### `src/components/MusicianMinistryProfileModal.tsx` (496 lines)
```typescript
export interface MusicianMinistryProfileModalProps
export const MusicianMinistryProfileModal: React.FC<
```

### `src/components/MyReservations.tsx` (1362 lines)
```typescript
export interface MyReservationsProps
export const MyReservations: React.FC<MyReservationsProps> = (
```

### `src/components/NotificationsModal.tsx` (1550 lines)
```typescript
export interface AppNotification
export interface NotificationsModalProps
export const NotificationsModal: React.FC<NotificationsModalProps> = (
```

### `src/components/PolicyExplainerModal.tsx` (340 lines)
```typescript
export interface PolicyExplainerModalProps
export const PolicyExplainerModal: React.FC<PolicyExplainerModalProps> = (
```

### `src/components/PushNotificationPrompt.tsx` (423 lines)
```typescript
export const PushNotificationPrompt: React.FC = ()
```

### `src/components/QuickRebookCard.tsx` (551 lines)
```typescript
export interface QuickRebookSuggestion
export interface QuickRebookCardProps
export const QuickRebookCard: React.FC<QuickRebookCardProps> = (
```

### `src/components/ReservationChatView.tsx` (1654 lines)
```typescript
export const getThreadClosureStatus = (
export interface ReservationChatViewProps
export const ReservationChatView: React.FC<ReservationChatViewProps> = (
```

### `src/components/ReservationDetailModal.tsx` (3326 lines)
```typescript
export interface ReservationDetailModalProps
export const ReservationDetailModal: React.FC<ReservationDetailModalProps> = (
```

### `src/components/ReservationFiltersPopover.tsx` (1271 lines)
```typescript
export type ReservationFilterState =
export const EMPTY_FILTER_STATE: ReservationFilterState =
export interface FilterOptions
export const countActiveFilters = (f: ReservationFilterState): number
export const hasActiveFilters = (f: ReservationFilterState): boolean
export const matchesFilters = (
export interface ActiveFiltersBarProps
export const ActiveFiltersBar: React.FC<ActiveFiltersBarProps> = (
export interface ReservationFiltersPopoverProps
export const ReservationFiltersPopover: React.FC<
```

### `src/components/ReservationFormModal.tsx` (3205 lines)
```typescript
export interface ReservationFormProps
export const ReservationFormModal: React.FC<ReservationFormProps> = (
```

### `src/components/ReservationUsageTypeSelector.tsx` (165 lines)
```typescript
export interface ReservationUsageTypeSelectorProps
export const ReservationUsageTypeSelector: React.FC<
```

### `src/components/UserChatView.tsx` (19 lines)
```typescript
export type UserChatViewProps = Omit<ReservationChatViewProps, "mode">;
export const UserChatView: React.FC<UserChatViewProps> = (props)
```

### `src/components/UserDetailModal.tsx` (1283 lines)
```typescript
export interface UserDetailModalProps
export const UserDetailModal: React.FC<UserDetailModalProps> = (props)
```

### `src/components/admin/AdminAccountsTab.tsx` (209 lines)
```typescript
export interface AdminAccountItem
export const AdminAccountsTab: React.FC<AdminAccountsTabProps> = (
```

### `src/components/admin/AdminConfirmModal.tsx` (92 lines)
```typescript
export interface ConfirmModalState
export const AdminConfirmModal: React.FC<AdminConfirmModalProps> = (
```

### `src/components/admin/AdminModalsHost.tsx` (148 lines)
```typescript
export interface AdminModalsHostProps
export const AdminModalsHost: React.FC<AdminModalsHostProps> = (
```

### `src/components/admin/AdminStatCards.tsx` (197 lines)
```typescript
export interface AdminStatCardsProps
export const AdminStatCards: React.FC<AdminStatCardsProps> = (
```

### `src/components/admin/BookOnBehalfModal.tsx` (57 lines)
```typescript
export interface BookOnBehalfUserState
export const BookOnBehalfModal: React.FC<BookOnBehalfModalProps> = (
```

### `src/components/admin/BulkSelectionBottomBar.tsx` (139 lines)
```typescript
export interface BulkSelectionBottomBarProps
export const BulkSelectionBottomBar: React.FC<BulkSelectionBottomBarProps> = (
```

### `src/components/admin/CancelReasonModal.tsx` (142 lines)
```typescript
export interface CancelReasonModalState
export const CancelReasonModal: React.FC<CancelReasonModalProps> = (
```

### `src/components/admin/DeleteInstrumentModal.tsx` (148 lines)
```typescript
export const DeleteInstrumentModal: React.FC<DeleteInstrumentModalProps> = (
```

### `src/components/admin/HardLimitsTab.tsx` (343 lines)
```typescript
export interface HardLimitsFormState
export const HardLimitsTab: React.FC<HardLimitsTabProps> = (
```

### `src/components/admin/InstrumentFormModal.tsx` (655 lines)
```typescript
export interface InstrumentFormState
export const InstrumentFormModal: React.FC<InstrumentFormModalProps> = (
```

### `src/components/admin/NewAdminModal.tsx` (225 lines)
```typescript
export interface NewAdminFormState
export const NewAdminModal: React.FC<NewAdminModalProps> = (
```

### `src/components/admin/NotificationSettingsTab.tsx` (341 lines)
```typescript
export interface AdminPushPreferences
export interface NotificationSettingsState
export const NotificationSettingsTab: React.FC<NotificationSettingsTabProps> = (
```

### `src/components/admin/PaymentSettingsTab.tsx` (88 lines)
```typescript
export interface PaymentSettingsState
export const PaymentSettingsTab: React.FC<PaymentSettingsTabProps> = (
```

### `src/components/admin/PromoteUserModal.tsx` (362 lines)
```typescript
export type PromoteRoleOption =
export interface PromoteModalState
export const PromoteUserModal: React.FC<PromoteUserModalProps> = (
```

### `src/components/admin/RejectReasonModal.tsx` (202 lines)
```typescript
export interface RejectModalState
export const RejectReasonModal: React.FC<RejectReasonModalProps> = (
```

### `src/components/admin/RetireInstrumentModal.tsx` (96 lines)
```typescript
export interface RetireInstrumentItem
export const RetireInstrumentModal: React.FC<RetireInstrumentModalProps> = (
```

### `src/components/admin/ServiceUsersModal.tsx` (738 lines)
```typescript
export interface ServiceUser
export interface ServiceUsersModalProps
export const ServiceUsersModal: React.FC<ServiceUsersModalProps> = (
```

### `src/components/admin/TrustedStatusTab.tsx` (277 lines)
```typescript
export interface TrustedStatusAuditLogItem
export const TrustedStatusTab: React.FC<TrustedStatusTabProps> = (
```

### `src/components/admin/tabs/ApprovalsTab.tsx` (564 lines)
```typescript
export interface ApprovalsTabProps
export const ApprovalsTab: React.FC<ApprovalsTabProps> = (
```

### `src/components/admin/tabs/DashboardTab.tsx` (410 lines)
```typescript
export interface DashboardTabProps
export const DashboardTab: React.FC<DashboardTabProps> = (
```

### `src/components/admin/tabs/DoorPasscodesTab.tsx` (905 lines)
```typescript
export interface DoorPasscodeLinkedReservation
export interface DoorPasscodeItem
export interface DoorPasscodesTabProps
export const DoorPasscodesTab: React.FC<DoorPasscodesTabProps> = (
```

### `src/components/admin/tabs/InstrumentsTab.tsx` (668 lines)
```typescript
export interface InstrumentsTabProps
export const InstrumentsTab: React.FC<InstrumentsTabProps> = (
```

### `src/components/admin/tabs/MessagingTab.tsx` (12 lines)
```typescript
export type MessagingTabProps = Omit<ReservationChatViewProps, "mode">;
export const MessagingTab: React.FC<MessagingTabProps> = (props)
```

### `src/components/admin/tabs/ReviewTab.tsx` (1125 lines)
```typescript
export interface ReviewTabProps
export const ReviewTab: React.FC<ReviewTabProps> = (
```

### `src/components/admin/tabs/ServicesTab.tsx` (675 lines)
```typescript
export interface ServiceItem
export interface ServicesTabProps
export const ServicesTab: React.FC<ServicesTabProps> = (
```

### `src/components/admin/tabs/UsersTab.tsx` (399 lines)
```typescript
export interface UsersTabProps
export const UsersTab: React.FC<UsersTabProps> = (
```

### `src/components/admin/useAdminPortalData.ts` (2337 lines)
```typescript
export type AdminTab =
export interface UseAdminPortalDataProps
export const ADMIN_TABS_EVENT = "admin-tabs:update";
export function useAdminPortalData(
```

### `src/components/shared/EmptyStateCard.tsx` (37 lines)
```typescript
export interface EmptyStateCardProps
export const EmptyStateCard: React.FC<EmptyStateCardProps> = (
```

### `src/components/shared/LoadingSpinner.tsx` (54 lines)
```typescript
export interface LoadingSpinnerProps
export const LoadingSpinner: React.FC<LoadingSpinnerProps> = (
```

### `src/components/shared/ModalActionButtons.tsx` (76 lines)
```typescript
export interface ModalActionButtonsProps
export const ModalActionButtons: React.FC<ModalActionButtonsProps> = (
```

### `src/components/shared/ModalShell.tsx` (108 lines)
```typescript
export interface ModalShellProps
export const ModalShell: React.FC<ModalShellProps> = (
```

### `src/components/shared/ReservationStatusBadge.tsx` (44 lines)
```typescript
export interface ReservationStatusBadgeProps
export const ReservationStatusBadge: React.FC<ReservationStatusBadgeProps> = (
```

## Hooks

### `src/hooks/useAppModalSequence.ts` (51 lines)
```typescript
export interface AppModalSequenceProps
export interface AppModalSequenceState
export function useAppModalSequence(
```

### `src/hooks/useInstallPrompt.ts` (171 lines)
```typescript
export interface BeforeInstallPromptEvent extends Event
export interface InstallPromptState
export function checkIsStandalone(): boolean
export function isDismissedRecently(): boolean
export function useInstallPrompt(): InstallPromptState
```

### `src/hooks/useWindowExpiryTimer.ts` (21 lines)
```typescript
export function useWindowExpiryTimer(intervalMs: number = 30000): number
```

## Constants

### `src/constants/instruments.ts` (21 lines)
```typescript
export const INSTRUMENT_CATEGORIES: string[] = [
export type BookingMode = (typeof BOOKING_MODES)[keyof typeof BOOKING_MODES];
```

### `src/constants/reservationPresets.ts` (7 lines)
*No top-level exports or routes detected*

### `src/constants/reservationTimes.ts` (38 lines)
```typescript
export const FULL_DAY_START = "09:00";
export const FULL_DAY_END = "22:00";
export const TIME_SLOTS: string[] = (()
export const START_TIME_SLOTS: string[] = TIME_SLOTS.slice(0, -1);
```

## Server Routes (API)

### `src/server/admin.ts` (5831 lines)
```typescript
Route: GET /analytics
Route: GET /types
Route: GET /users
Route: GET /approvals
Route: GET /services
Route: POST /services
Route: GET /types
export interface LinkedDoorPasscodeReservation
```

### `src/server/auth.ts` (1042 lines)
```typescript
Route: POST /register
Route: POST /login
Route: GET /me
Route: POST /logout
```

### `src/server/dev-flags.ts` (11 lines)
```typescript
export function isFlexibleTimeEnabled(): boolean
```

### `src/server/error-response.ts` (212 lines)
```typescript
export interface ClassifiedError
export function classifyError(error: unknown): ClassifiedError
export function sendSafeErrorResponse(
```

### `src/server/instruments.ts` (672 lines)
```typescript
export async function ensureSampleInstruments(): Promise<void>
Route: GET /types
Route: GET /
Route: GET /availability
Route: GET /:id
Route: PUT /:id/mode
```

### `src/server/notifications.ts` (142 lines)
```typescript
Route: GET /
Route: POST /:id/read
```

### `src/server/push.ts` (324 lines)
```typescript
Route: GET /public-key
Route: POST /subscribe
Route: POST /unsubscribe
Route: POST /test
Route: GET /preferences
Route: POST /preferences
```

### `src/server/reservations.ts` (2287 lines)
```typescript
export function isValidUuid(value: string): boolean
Route: GET /limits
export function getMaskedInstrumentName(type?: string | null): string
Route: POST /evaluate
Route: POST /series
Route: POST /
Route: PUT /:id
Route: GET /
Route: GET /:id
```

### `src/server/session-manager.ts` (326 lines)
```typescript
export interface SessionUser
export interface ActiveSession
export function generateSessionToken(): string
export async function createSession(
export async function validateSession(
export async function destroySession(token: string): Promise<void>
export async function requireAuth(
export async function withUserContext<T>(
```

### `src/server-app.ts` (52 lines)
```typescript
export function createExpressApp()
```

## Services & Business Logic

### `src/services/door-passcode-logic.ts` (206 lines)
```typescript
export function parsePasscodeLength(rawLength: unknown): number
export function normalizePasscodeLabel(rawLabel: unknown): string | null
export function isAllSameDigit(code: string): boolean
export function isStrictlySequential(code: string): boolean
export function isValidDoorPasscodeCandidate(
export function findLowestAvailableSlot(
export function validateCustomDoorPasscode(
export function generateDoorPasscode(
export interface DoorPasscodeStalenessInput
export function isDoorPasscodeStale(
```

### `src/services/reservation-logic.ts` (4956 lines)
```typescript
export interface TimeSlot
export interface ReservationSubmissionInput
export interface SeriesSubmissionInput
export interface EvaluationResult
export function getMaskedInstrumentName(type?: string | null): string
export function buildTimeRange(
export function validateWorkingHours(start: Date, end: Date)
export async function getNotificationSettings(
export async function getHardLimits(executor: DatabaseExecutor = db)
export function toNullableString(val: any): string | null
export async function resolveUserAndAdminIds(
export async function evaluateReservationSubmission(
export async function autoRejectOverlappingPending(
export async function createReservation(input: ReservationSubmissionInput)
export async function createReservationSeries(input: SeriesSubmissionInput)
// ... +27 more signatures
```

## Utilities & Lib

### `src/lib/auth-helpers.ts` (76 lines)
```typescript
export function normalizeEmail(email: string): string
export function isValidEmail(email: string): boolean
export function normalizePhoneNumber(rawPhone: string): string
export function phoneToPseudoEmail(rawPhone: string): string
export function getAuthSessionToken(explicitToken?: string | null): string | null
export async function adminFetch(
```

### `src/lib/date-utils.ts` (282 lines)
```typescript
export function isConditionCheckWindowOpen(
export function isNoShowWindowOpen(
export function getCairoParts(dateInput: Date | string | number | null | undefined = new Date())
export function getCairoDateString(date: Date | string | number | null | undefined = new Date()): string
export function getCairoTimeString(date: Date | string | number | null | undefined = new Date()): string
export function formatCairoDateTime(date: Date | string | number | null | undefined): string
export function cairoDateTimeToDate(dateStr: string, timeStr: string): Date
export function getLocalDateString(d: Date = new Date()): string
export function getTodayDateString(): string
export function parseLocalDate(dateStr: string): Date
export function addDaysToDateString(dateStr: string, days: number): string
export function formatDisplayDate(dateStr: string, locale?: string): string
export function formatHhmmTo12Hour(hhmm: string, locale?: string): string
export function shiftDateToWeekday(dateStr: string, targetWeekday: number): string
export function isFullDayReservation(
// ... +2 more signatures
```

### `src/lib/dev-flags.ts` (120 lines)
```typescript
export function isFlexibleTimeEnabled(): boolean
export interface FlexibleTimeValidationResult
export function validateFlexibleTimeRange(
export function formatFlexibleDuration(
```

### `src/lib/door-passcode-helpers.ts` (54 lines)
```typescript
export interface SortableDoorPasscode
export function doesPasscodeLabelMatchReservation(
```

### `src/lib/door-passcodes-sync.ts` (34 lines)
```typescript
export const DOOR_PASSCODES_CHANGED_EVENT = "irs:door-passcodes-changed";
export type DoorPasscodeSyncSource = "tab" | "modal";
export function notifyDoorPasscodesChanged(
export function onDoorPasscodesChanged(
```

### `src/lib/email.ts` (106 lines)
```typescript
export async function sendOtpEmail(
```

### `src/lib/firebase.ts` (17 lines)
```typescript
export const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
```

### `src/lib/handover-export.ts` (444 lines)
```typescript
export type HandoverExportFormat = "csv" | "xlsx" | "pdf";
export interface HandoverReservationItem
export function formatHandoverDate(iso: string | null | undefined): string
export function escapeCsvCell(val: any): string
export function getHandoverFileName(
export async function fetchHandoverReservations(
export function buildHandoverCsvContent(
export function downloadHandoverCsv(
export async function downloadHandoverXlsx(
export async function downloadHandoverExport(
```

### `src/lib/handover-templates.ts` (404 lines)
```typescript
export type HandoverLocale = "ar" | "en";
export interface HandoverTemplateOptions
export function buildHandoverWhatsAppMessage(
export async function shareHandoverMessage(
export function buildHandoverWhatsAppUrl(
export function buildHandoverPrintHtml(
export function printHandoverSheet(
```

### `src/lib/hard-limits.ts` (73 lines)
```typescript
export type HardLimitsState =
export function normalizeHardLimitsState(limits: any): HardLimitsState
export function buildHardLimitsPayload(state: any)
```

### `src/lib/i18n.ts` (53 lines)
*No top-level exports or routes detected*

### `src/lib/instrument-display.ts` (142 lines)
```typescript
export function getInstrumentDisplayName(
export function getReservationInstrumentDisplayName(
export function formatInstrumentOptionLabel(
```

### `src/lib/mailer.ts` (1379 lines)
```typescript
export async function sendOtpEmail(
export interface AccountApprovedEmailData
export async function sendAccountApprovedEmail(
export interface ReservationApprovedEmailData
export async function sendReservationApprovedEmail(
export interface ReservationRejectedEmailData
export async function sendReservationRejectedEmail(
export async function sendSuperAdminNotificationEmail(
export interface ReservationPaidEmailData
export async function sendReservationPaidEmail(
export interface NewMessageToMemberEmailData
export async function sendNewMessageToMemberEmail(
export interface NewMessageToAdminsEmailData
export async function sendNewMessageToAdminsEmail(
export interface InstantReservationAdminEmailData
// ... +1 more signatures
```

### `src/lib/push-client.ts` (251 lines)
```typescript
export function isPushSupported(): boolean
export function isInAppBrowser(): boolean
export function isIOS(): boolean
export function isIOSStandalone(): boolean
export function getNotificationPermission(): NotificationPermission | "unsupported"
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null>
export async function getCurrentSubscription(): Promise<PushSubscription | null>
export async function subscribeToPush(
export async function unsubscribeFromPush(sessionToken?: string | null): Promise<boolean>
export async function sendTestNotification(
export async function resyncPushSubscriptionOnLogin(
```

### `src/lib/push-service.ts` (296 lines)
```typescript
export interface PushNotificationPayload
export type AdminNotificationCategory =
export function safeWaitUntil(task: Promise<any>): void
export async function sendPushToUser(
export async function sendPushToAdmins(
export async function sendTestPushToSubscription(
```

### `src/lib/push-vapid.ts` (108 lines)
```typescript
export function isPushConfigured(): boolean
export function getVapidKeys(): VapidKeys | null
export function getVapidPublicKey(): string
```

### `src/lib/reservant-colors.ts` (200 lines)
```typescript
export interface ReservantColorTheme
export const RESERVANT_COLOR_PALETTES: ReservantColorTheme[] = [
export function getReservantColorTheme(reservantKey?: string | null): ReservantColorTheme
```

### `src/lib/reservation-owner.ts` (20 lines)
```typescript
export interface OnBehalfOf
export const buildOwnerPayload = (
```

### `src/lib/safe-fetch.ts` (62 lines)
```typescript
export interface SafeJsonResult<T = any>
export async function parseJsonSafe<T = any>(
export async function fetchJsonWithRetry<T = any>(
```

### `src/lib/status-colors.ts` (29 lines)
```typescript
export const RESERVATION_STATUS_COLORS: Record<string, string> =
export const getStatusColor = (status: string)
export const RESERVATION_TYPE_COLORS: Record<string, string> =
export const getReservationTypeColor = (type: string)
```

## Database & Schema

### `src/db/drizzle.config.local.ts` (19 lines)
*No top-level exports or routes detected*

### `src/db/drizzle.config.prod.ts` (33 lines)
*No top-level exports or routes detected*

### `src/db/drizzle.config.ts` (27 lines)
*No top-level exports or routes detected*

### `src/db/index.ts` (261 lines)
```typescript
export const createPool = ()
export const pool = createPool();
export const db = drizzle(pool,
export type DatabaseExecutor =
export async function withRetry<T>(
export async function ensureEnhancedColumns(): Promise<void>
export async function ensurePushTables(): Promise<void>
export async function ensureServiceVisibilitySchema(): Promise<void>
```

### `src/db/schema.ts` (708 lines)
```typescript
export const tstzrange = customType<
export const users = pgTable(
export const admins = pgTable(
export const services = pgTable("services",
export const userServices = pgTable(
export const instruments = pgTable(
export const instrumentTypeSettings = pgTable("instrument_type_settings",
export const reservationSeries = pgTable(
export const reservations = pgTable(
export const messages = pgTable("messages",
export const notifications = pgTable("notifications",
export const hardLimits = pgTable("hard_limits",
export const paymentSettings = pgTable("payment_settings",
export const notificationSettings = pgTable("notification_settings",
export const trustedStatusAuditLog = pgTable(
// ... +21 more signatures
```

### `src/db/seed-super-admin.ts` (145 lines)
```typescript
export async function seedSuperAdmin(): Promise<void>
```

## Contexts & Core

### `src/App.tsx` (1715 lines)
*No top-level exports or routes detected*

### `src/contexts/AuthContext.tsx` (404 lines)
```typescript
export interface UserProfile
export const AuthProvider: React.FC<
export const useAuth = ()
```

### `src/env-loader.ts` (11 lines)
*No top-level exports or routes detected*

### `src/main.tsx` (19 lines)
*No top-level exports or routes detected*

