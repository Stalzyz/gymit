/** Types shared by the API, worker and frontends. Never import framework code here. */

export type UUID = string;
export type IsoDateTime = string;
export type PermissionKey = `${string}.${string}`;

export const UserStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type UserStatus = (typeof UserStatus)[keyof typeof UserStatus];

export const OrganizationStatus = {
  TRIAL: 'TRIAL',
  ACTIVE: 'ACTIVE',
  PAST_DUE: 'PAST_DUE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type OrganizationStatus = (typeof OrganizationStatus)[keyof typeof OrganizationStatus];

export const MembershipStatus = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  ACTIVE: 'ACTIVE',
  FROZEN: 'FROZEN',
  EXPIRING: 'EXPIRING',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
} as const;
export type MembershipStatus = (typeof MembershipStatus)[keyof typeof MembershipStatus];

/** Resolved once per request. The only valid source of tenant identity in business code. */
export interface TenantContext {
  requestId: string;
  userId: UUID;
  organizationId: UUID;
  organizationSlug: string;
  outletId?: UUID;
  allowedOutletIds: UUID[] | 'ALL';
  roleKeys: string[];
  permissions: ReadonlySet<PermissionKey>;
  subscription: {
    status: OrganizationStatus;
    /** Subscription row status, when one exists. Legacy trials omit it. */
    billingStatus?: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'SUSPENDED';
    entitlements: readonly string[];
    /** Numeric plan caps from `limitsJson`. Missing keys are unlimited. */
    limits?: Readonly<Record<string, number>>;
    graceEndsAt?: IsoDateTime;
  };
  isPlatformAdmin: boolean;
  timezone: string;
  currency: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  requestId?: string;
}

export interface ListResponse<T> {
  data: T[];
  meta: PaginationMeta;
}

export interface ItemResponse<T> {
  data: T;
  meta: { requestId?: string };
}

export interface HealthStatus {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  checks: {
    database: { ok: boolean; latencyMs: number };
    redis: { ok: boolean; latencyMs: number };
  };
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
    requestId: string;
  };
}

/** Stable outbox envelope published with the business transaction. */
export interface DomainEvent<TPayload = Record<string, unknown>> {
  id: UUID;
  type: string;
  version: number;
  occurredAt: IsoDateTime;
  organizationId: UUID;
  outletId?: UUID;
  entity: { type: string; id: UUID };
  payload: TPayload;
  idempotencyKey: string;
}

export const DOMAIN_EVENT_TYPES = [
  'member.created',
  'membership.activated',
  'membership.expiring',
  'membership.expired',
  'payment.received',
  'payment.failed',
  'invoice.issued',
  'refund.completed',
  'attendance.checked_in',
  'attendance.inactivity_detected',
  'enquiry.created',
  'enquiry.followup_due',
  'enquiry.converted',
  'expense.created',
  'class.booking_created',
  'whatsapp.sent',
  'whatsapp.received',
  'email.sent',
  'email.bounced',
  'notification.suppressed',
] as const;
export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];

export const QUEUE_NAMES = {
  domainEvents: 'domain-events',
  automationEvents: 'automation.events',
  automation: 'automation.executions',
  messages: 'messages.outbound',
  reports: 'reports.export',
  deadLetter: 'automation.dlq',
} as const;

/** All queues and caches are namespaced by organization; no key may omit it. */
export const cacheKey = (organizationId: UUID, ...parts: readonly string[]): string =>
  `org:${organizationId}:${parts.join(':')}`;

// --- Phase 1 API shapes ---------------------------------------------------

export interface AuthenticatedUser {
  id: UUID;
  name: string;
  email: string;
}

export interface MembershipSummary {
  organizationId: UUID;
  organizationName: string;
  slug: string;
  status: OrganizationStatus;
  roleName?: string;
  permissions?: PermissionKey[];
}

export interface AuthSession {
  user: AuthenticatedUser;
  organizations: MembershipSummary[];
}

export interface Organization {
  id: UUID;
  name: string;
  slug: string;
  status: OrganizationStatus;
  timezone: string;
  currency: string;
  logoUrl?: string | null;
  stateCode?: string | null;
  settings?: { settingsJson?: unknown } | null;
}

export interface Outlet {
  id: UUID;
  organizationId: UUID;
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface Role {
  id: UUID;
  organizationId: UUID;
  name: string;
  isSystem: boolean;
  outletScoped: boolean;
  rolePermissions?: Array<{ permission: { key: PermissionKey } }>;
}

export interface Invitation {
  id: UUID;
  email: string;
  roleId: UUID;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED' | 'FAILED';
  expiresAt: IsoDateTime;
  organizationName: string;
  roleName: string;
}

export interface PlatformIdentity {
  platformUserId: UUID;
  email: string;
  role: 'SUPER_ADMIN' | 'SUPPORT';
  mfaEnabled: boolean;
}

export interface PlatformLoginResult {
  identity: PlatformIdentity;
  mfaRequired: boolean;
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  organizationName: string;
  /** General contact number. Kept for backwards compatibility with invitations. */
  phone?: string;
  /** Optional WhatsApp contact used for authentication, not SMS. */
  whatsappNumber?: string;
  /** Explicit user choice to skip optional WhatsApp verification. */
  skipWhatsappVerification?: boolean;
}

export interface LoginInput {
  email: string;
  password: string;
}

export type AuthOtpAudienceValue = 'STAFF' | 'MEMBER' | 'PLATFORM';
export type AuthOtpChannelValue = 'EMAIL' | 'WHATSAPP';
export type AuthOtpPurposeValue =
  | 'EMAIL_VERIFICATION'
  | 'PASSWORDLESS_LOGIN'
  | 'PASSWORD_RECOVERY'
  | 'WHATSAPP_VERIFICATION'
  | 'WHATSAPP_LOGIN';

export interface AuthOtpRequestInput {
  audience: AuthOtpAudienceValue;
  channel: AuthOtpChannelValue;
  purpose: AuthOtpPurposeValue;
  email?: string;
  whatsappNumber?: string;
}

export interface AuthOtpChallengeView {
  challengeId: string;
  maskedDestination: string;
  expiresAt: IsoDateTime;
  resendAt: IsoDateTime;
}

export interface AuthOtpVerifyInput {
  challengeId: string;
  code: string;
}

export interface AuthOtpVerifiedResult {
  verified: true;
}

export interface AuthOtpRecoveryResult {
  accepted: true;
  resetToken: string;
}

export interface AuthOtpSessionResult {
  user?: AuthenticatedUser;
  organizations?: MembershipSummary[];
  member?: { id: UUID; memberCode: string; name: string };
  organization?: { id: UUID; name: string; slug: string; status: string };
  identity?: PlatformIdentity;
  mfaRequired?: boolean;
}

export interface GoogleAuthStartInput {
  audience: AuthOtpAudienceValue;
  purpose: 'LOGIN' | 'LINK';
}

export interface GoogleAuthStartResult {
  authorizationUrl: string;
}

export interface SwitchOrganizationInput {
  organizationId: UUID;
  outletId?: UUID;
}

// --- Phase 2 API shapes ---------------------------------------------------

export type MemberStatusValue = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type MembershipPlanCategoryValue = 'MEMBERSHIP' | 'PT' | 'SERVICE';
export type MembershipPlanStatusValue = 'ACTIVE' | 'ARCHIVED';
export type AttendanceMethodValue = 'QR' | 'BIOMETRIC' | 'MANUAL' | 'STAFF';

export interface Member {
  id: UUID;
  organizationId: UUID;
  outletId: UUID | null;
  memberCode: string;
  name: string;
  phone: string;
  email: string | null;
  gender: string | null;
  dob: string | null;
  status: MemberStatusValue;
  joinedAt: string;
  createdAt: IsoDateTime;
}

export interface MemberProfile {
  id: UUID;
  memberId: UUID;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  medicalNotes: string | null;
  goals: string | null;
}

export interface MemberNote {
  id: UUID;
  memberId: UUID;
  userId: UUID;
  note: string;
  isPinned: boolean;
  createdAt: IsoDateTime;
}

export interface MemberTag {
  id: UUID;
  name: string;
}

export interface MemberDocument {
  id: UUID;
  memberId: UUID;
  fileKey: string;
  documentType: string;
  verifiedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

export interface MembershipPlanVersion {
  id: UUID;
  version: number;
  price: string;
  taxRate: string;
  effectiveFrom: IsoDateTime;
}

export interface MembershipPlan {
  id: UUID;
  name: string;
  category: MembershipPlanCategoryValue;
  durationMonths: number;
  status: MembershipPlanStatusValue;
  currentVersion: MembershipPlanVersion;
}

export interface MembershipFreeze {
  id: UUID;
  membershipId: UUID;
  startDate: string;
  endDate: string;
  reason: string | null;
  createdBy: UUID;
  createdAt: IsoDateTime;
}

export interface MembershipHistoryEntry {
  id: UUID;
  membershipId: UUID;
  eventType: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  actorId: UUID;
  occurredAt: IsoDateTime;
}

export interface Membership {
  id: UUID;
  memberId: UUID;
  planId: UUID;
  planVersionId: UUID;
  startDate: string;
  expiryDate: string;
  status: MembershipStatus;
  paidAmount: string;
  autoRenew: boolean;
  frozenDays: number;
  daysRemaining: number;
  isCheckinAllowed: boolean;
  /** Present on detail responses and on list rows that include their relations. */
  member?: { id: UUID; memberCode: string; name: string };
  plan?: { id: UUID; name: string; category: MembershipPlanCategoryValue; durationMonths: number };
  planVersion?: { id: UUID; version: number; price: string; taxRate: string };
  freezes?: MembershipFreeze[];
  history?: MembershipHistoryEntry[];
}

export interface AttendanceRecord {
  id: UUID;
  memberId: UUID;
  outletId: UUID;
  checkIn: IsoDateTime;
  checkOut: IsoDateTime | null;
  method: AttendanceMethodValue;
}

export interface AttendanceDevice {
  id: UUID;
  outletId: UUID;
  deviceIdentifier: string;
  provider: string;
  status: 'ACTIVE' | 'INACTIVE';
  lastSeenAt: IsoDateTime | null;
}

export interface QrCheckInToken {
  token: string;
  expiresAt: IsoDateTime;
}

export interface QrTokenClaims {
  organizationId: UUID;
  memberId: UUID;
  nonce: UUID;
  exp: number;
}

export interface CreateMemberInput {
  memberCode: string;
  name: string;
  phone: string;
  email?: string;
  gender?: string;
  dob?: string;
  outletId?: UUID;
}

export interface UpdateMemberInput {
  memberCode?: string;
  name?: string;
  phone?: string;
  email?: string;
  gender?: string;
  dob?: string;
  outletId?: UUID;
  status?: MemberStatusValue;
}

export interface MemberSearchParams {
  page?: number;
  limit?: number;
  search?: string;
  outletId?: UUID;
  status?: MemberStatusValue;
}

export interface CreateMembershipPlanInput {
  name: string;
  category?: MembershipPlanCategoryValue;
  durationMonths: number;
  initialPrice: string;
  taxRate?: string;
}

export interface CreatePlanVersionInput {
  price: string;
  taxRate?: string;
  effectiveFrom?: IsoDateTime;
}

export interface CreateMembershipInput {
  planVersionId: UUID;
  startDate?: string;
  paidAmount?: string;
  autoRenew?: boolean;
}

export interface MembershipTransitionInput {
  reason?: string;
  paidAmount?: string;
  autoRenew?: boolean;
  startDate?: string;
}

export interface AttendanceCheckInInput {
  memberId: UUID;
  outletId?: UUID;
  method?: AttendanceMethodValue;
  eventId?: string;
}

export interface AttendanceQuery {
  memberId?: UUID;
  outletId?: UUID;
  from?: IsoDateTime;
  to?: IsoDateTime;
  page?: number;
  limit?: number;
}

export interface CreateAttendanceDeviceInput {
  outletId: UUID;
  deviceIdentifier: string;
  provider?: 'MOCK';
  credentials?: Record<string, unknown>;
}

export interface QrTokenInput {
  memberId: UUID;
}

// --- Phase 3 API shapes ---------------------------------------------------

export type EnquiryStatusValue =
  | 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'FOLLOW_UP' | 'TRIAL' | 'CONVERTED' | 'LOST';
export type LeadActivityTypeValue =
  | 'CALL' | 'WHATSAPP' | 'EMAIL' | 'VISIT' | 'NOTE' | 'STATUS_CHANGE' | 'ASSIGNMENT';
export type FollowUpStatusValue = 'PENDING' | 'COMPLETED' | 'CANCELLED';
export type TaskStatusValue = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type TrialBookingStatusValue = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
export type InvoiceStatusValue = 'DRAFT' | 'ISSUED' | 'PAID' | 'PARTIAL' | 'VOID';
export type PaymentMethodValue =
  | 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'GATEWAY' | 'OTHER';
export type PaymentStatusValue =
  | 'PENDING' | 'CAPTURED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
export type RefundStatusValue = 'PENDING' | 'COMPLETED' | 'FAILED';
export type LedgerAccountTypeValue = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type JournalEntryStatusValue = 'DRAFT' | 'POSTED';

export interface LeadSource {
  id: UUID;
  name: string;
  createdAt: IsoDateTime;
}

export interface Enquiry {
  id: UUID;
  outletId: UUID | null;
  sourceId: UUID | null;
  name: string;
  phone: string;
  email: string | null;
  interestedIn: string | null;
  status: EnquiryStatusValue;
  score: number;
  convertedMemberId: UUID | null;
  convertedAt: IsoDateTime | null;
  activeAssigneeId?: UUID | null;
  createdAt: IsoDateTime;
}

export interface LeadActivity {
  id: UUID;
  enquiryId: UUID;
  activityType: LeadActivityTypeValue;
  description: string;
  actorId: UUID;
  occurredAt: IsoDateTime;
}

export interface FollowUp {
  id: UUID;
  enquiryId: UUID;
  assignedTo: UUID | null;
  dueAt: IsoDateTime;
  status: FollowUpStatusValue;
  note: string | null;
  completedAt: IsoDateTime | null;
}

export interface CrmTask {
  id: UUID;
  title: string;
  description: string | null;
  assignedTo: UUID | null;
  dueAt: IsoDateTime | null;
  status: TaskStatusValue;
  relatedType: string | null;
  relatedId: UUID | null;
  createdAt: IsoDateTime;
}

export interface TrialBooking {
  id: UUID;
  enquiryId: UUID | null;
  memberId: UUID | null;
  outletId: UUID;
  scheduledAt: IsoDateTime;
  status: TrialBookingStatusValue;
  trainerId: UUID | null;
  notes: string | null;
}

export interface CreateEnquiryInput {
  outletId?: UUID;
  sourceId?: UUID;
  name: string;
  phone: string;
  email?: string;
  interestedIn?: string;
  score?: number;
  assignTo?: UUID;
}

export interface UpdateEnquiryInput {
  name?: string;
  phone?: string;
  email?: string;
  interestedIn?: string;
  status?: EnquiryStatusValue;
  score?: number;
}

export interface AssignLeadInput {
  userId: UUID;
  note?: string;
}

export interface LeadActivityInput {
  activityType: LeadActivityTypeValue;
  description: string;
}

export interface FollowUpInput {
  assignedTo?: UUID;
  dueAt: IsoDateTime;
  note?: string;
}

export interface CompleteFollowUpInput {
  status: 'COMPLETED' | 'CANCELLED';
  note?: string;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  assignedTo?: UUID;
  dueAt?: IsoDateTime;
  relatedType?: 'enquiry' | 'member' | 'invoice';
  relatedId?: UUID;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  assignedTo?: UUID;
  dueAt?: IsoDateTime;
  status?: TaskStatusValue;
}

export interface CreateTrialBookingInput {
  enquiryId?: UUID;
  memberId?: UUID;
  outletId: UUID;
  scheduledAt: IsoDateTime;
  trainerId?: UUID;
  notes?: string;
}

export interface ConvertEnquiryInput {
  memberCode: string;
  outletId?: UUID;
  planVersionId?: UUID;
  startDate?: string;
  paidAmount?: string;
}

export interface TaxLine {
  label: 'CGST' | 'SGST' | 'IGST';
  rate: string;
  amount: string;
}

export interface InvoiceTaxBreakup {
  lines: TaxLine[];
  taxableAmount: string;
  totalTax: string;
}

export interface InvoiceItemView {
  id: UUID;
  itemType: string;
  itemId: UUID | null;
  description: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
  taxAmount: string;
  hsnSacCode: string | null;
  amount: string;
}

export interface Invoice {
  id: UUID;
  invoiceNumber: string | null;
  fiscalYear: string;
  outletId: UUID | null;
  memberId: UUID | null;
  customerName: string;
  customerStateCode: string | null;
  status: InvoiceStatusValue;
  subtotal: string;
  tax: string;
  total: string;
  amountDue: string;
  taxBreakup: InvoiceTaxBreakup | null;
  currency: string;
  notes: string | null;
  issuedAt: IsoDateTime | null;
  dueAt: IsoDateTime | null;
  items?: InvoiceItemView[];
}

export interface InvoiceItemInput {
  itemType: 'MEMBERSHIP' | 'PT' | 'SERVICE' | 'MANUAL';
  itemId?: UUID;
  description: string;
  quantity?: string;
  unitPrice: string;
  taxRate?: string;
  hsnSacCode?: string;
}

export interface CreateInvoiceInput {
  outletId?: UUID;
  memberId?: UUID;
  customerName: string;
  customerStateCode?: string;
  dueAt?: IsoDateTime;
  notes?: string;
  items: InvoiceItemInput[];
  issue?: boolean;
}

export interface Payment {
  id: UUID;
  reference: string | null;
  memberId: UUID | null;
  amount: string;
  method: PaymentMethodValue;
  status: PaymentStatusValue;
  paidAt: IsoDateTime;
  gateway: string | null;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  isReconciled: boolean;
  amountRefunded: string;
  amountAllocated: string;
  unallocatedAmount: string;
}

export interface CreatePaymentInput {
  reference?: string;
  memberId?: UUID;
  amount: string;
  method?: PaymentMethodValue;
  paidAt?: IsoDateTime;
  notes?: string;
  autoAllocate?: boolean;
}

export interface CreateCheckoutInput {
  invoiceId: UUID;
  amount?: string;
}

export interface CheckoutSession {
  orderId: string;
  keyId: string;
  amount: string;
  currency: string;
  receipt: string;
}

export interface VerifyCheckoutInput {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}

export interface Refund {
  id: UUID;
  paymentId: UUID;
  amount: string;
  reason: string | null;
  status: RefundStatusValue;
  gatewayRefundId: string | null;
  createdAt: IsoDateTime;
}

export interface CreateRefundInput {
  amount: string;
  reason?: string;
}

export interface CreditNoteInput {
  number: string;
  amount: string;
  reason?: string;
}

export interface PaymentQuery {
  memberId?: UUID;
  status?: PaymentStatusValue;
  from?: IsoDateTime;
  to?: IsoDateTime;
  page?: number;
  limit?: number;
}

export interface InvoiceQuery {
  memberId?: UUID;
  status?: InvoiceStatusValue;
  from?: IsoDateTime;
  to?: IsoDateTime;
  page?: number;
  limit?: number;
}

export interface ExpenseCategory {
  id: UUID;
  name: string;
  ledgerAccountId: UUID | null;
}

export interface Expense {
  id: UUID;
  outletId: UUID | null;
  categoryId: UUID | null;
  amount: string;
  date: string;
  paymentMethod: PaymentMethodValue;
  description: string | null;
  fileKey: string | null;
  isRecurring: boolean;
}

export interface CreateExpenseInput {
  outletId?: UUID;
  categoryId?: UUID;
  amount: string;
  date: string;
  paymentMethod?: PaymentMethodValue;
  description?: string;
  fileKey?: string;
  isRecurring?: boolean;
}

export type UpdateExpenseInput = Partial<CreateExpenseInput>;

export interface LedgerAccountView {
  id: UUID;
  accountCode: string;
  name: string;
  accountType: LedgerAccountTypeValue;
  isSystem: boolean;
}

export interface JournalEntryView {
  id: UUID;
  reference: string | null;
  entryDate: string;
  status: JournalEntryStatusValue;
  description: string | null;
  postedAt: IsoDateTime | null;
  lines: Array<{
    id: UUID;
    ledgerAccountId: UUID;
    debit: string;
    credit: string;
    description: string | null;
  }>;
}

export interface FinanceOverview {
  currency: string;
  collected: string;
  refunded: string;
  invoiced: string;
  amountDue: string;
  expenses: string;
  revenue: string;
}

export interface FinanceReportRow {
  period: string;
  income: string;
  expenses: string;
  net: string;
}

// --- Phase 4: communications ------------------------------------------------

export type CommunicationChannelValue = 'WHATSAPP' | 'EMAIL';
export type ConsentPurposeValue = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
export type ConsentStatusValue = 'OPT_IN' | 'OPT_OUT';
export type WhatsAppTemplateCategoryValue = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
export type WhatsAppTemplateStatusValue = 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED';
export type MessageStatusValue = 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
export type CampaignStatusValue = 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED';
export type EmailProviderValue = 'RESEND' | 'SMTP' | 'SES';
export type EmailEventTypeValue =
  | 'SENT' | 'DELIVERED' | 'BOUNCE' | 'COMPLAINT' | 'OPEN' | 'CLICK' | 'UNSUBSCRIBE';

export interface WhatsAppAccount {
  id: UUID;
  wabaId: string;
  phoneNumberId: string;
  businessId: string | null;
  displayPhone: string;
  status: 'ACTIVE' | 'DISCONNECTED';
  webhookStatus: 'PENDING' | 'VERIFIED';
}

export interface ConnectWhatsAppInput {
  wabaId: string;
  phoneNumberId: string;
  accessToken: string;
  businessId?: string;
  displayPhone: string;
}

export interface WhatsAppTemplate {
  id: UUID;
  metaTemplateId: string;
  name: string;
  category: WhatsAppTemplateCategoryValue;
  status: WhatsAppTemplateStatusValue;
  language: string;
  componentsJson: Record<string, unknown> | null;
}

export interface WhatsAppMessage {
  id: UUID;
  recipient: string;
  messageType: 'SESSION' | 'TEMPLATE';
  status: MessageStatusValue;
  providerMessageId: string | null;
  templateId: UUID | null;
  conversationId: UUID | null;
  cost: string | null;
  sentAt: IsoDateTime | null;
}

export interface Conversation {
  id: UUID;
  contact: string;
  assignedUserId: UUID | null;
  status: 'OPEN' | 'CLOSED';
  lastMessageAt: IsoDateTime | null;
}

export interface ConversationMessage {
  id: UUID;
  direction: 'INBOUND' | 'OUTBOUND';
  content: string;
  providerMessageId: string | null;
  occurredAt: IsoDateTime;
}

export type WhatsAppConversation = Conversation;
export type WhatsAppConversationMessage = ConversationMessage;

export interface EmailAccount {
  id: UUID;
  senderEmail: string;
  provider: EmailProviderValue;
  status: 'ACTIVE' | 'DISCONNECTED';
  dailyLimit: number;
}

/** Secret values are write-only; no response shape contains credentials. */
export interface ConnectEmailInput {
  senderEmail: string;
  provider: EmailProviderValue;
  secret: Record<string, string>;
  dailyLimit?: number;
}

export interface EmailTemplate {
  id: UUID;
  name: string;
  subject: string;
  htmlContent: string;
  variablesJson: string[];
}

export interface EmailCampaign {
  id: UUID;
  templateId: UUID;
  accountId: UUID | null;
  name: string;
  audienceFilterJson: Record<string, unknown>;
  scheduledAt: IsoDateTime | null;
  status: CampaignStatusValue;
  sentCount: number;
}

export interface WhatsAppCampaign {
  id: UUID;
  accountId: UUID;
  templateId: UUID;
  name: string;
  audienceFilterJson: Record<string, unknown>;
  scheduledAt: IsoDateTime | null;
  status: CampaignStatusValue;
  sentCount: number;
}

export interface CommunicationConsent {
  id: UUID;
  memberId: UUID;
  channel: CommunicationChannelValue;
  purpose: ConsentPurposeValue;
  status: ConsentStatusValue;
  source: string;
  recordedAt: IsoDateTime;
}

export interface SuppressionEntry {
  id: UUID;
  channel: CommunicationChannelValue;
  recipient: string;
  reason: string;
  createdAt: IsoDateTime;
}

export interface NotificationMessage {
  id: UUID;
  channel: CommunicationChannelValue;
  recipient: string;
  purpose: ConsentPurposeValue;
  status: MessageStatusValue | 'SUPPRESSED' | 'REJECTED';
  providerMessageId: string | null;
  errorCode: string | null;
  memberId: UUID | null;
  createdAt: IsoDateTime;
}

export interface SendNotificationInput {
  channel: CommunicationChannelValue;
  recipient: string;
  purpose: ConsentPurposeValue;
  memberId?: UUID;
  templateName?: string;
  templateVariables?: Record<string, string>;
  sessionText?: string;
  subject?: string;
  htmlContent?: string;
}

export interface SendResult {
  notificationId: UUID;
  status: NotificationMessage['status'];
  duplicate: boolean;
  errorCode: string | null;
}

// --- Phase 5: automation ---------------------------------------------------

export type AutomationWorkflowStatusValue = 'DRAFT' | 'PUBLISHED' | 'PAUSED' | 'ARCHIVED';
export type AutomationExecutionStatusValue =
  | 'PENDING' | 'RUNNING' | 'WAITING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type AutomationStepStatusValue =
  | 'PENDING' | 'RUNNING' | 'WAITING' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED';

export const AUTOMATION_TRIGGERS = [
  'member.created',
  'membership.activated',
  'membership.expiring',
  'membership.expired',
  'payment.received',
  'payment.failed',
  'invoice.issued',
  'refund.completed',
  'attendance.inactivity_detected',
  'enquiry.followup_due',
  'enquiry.converted',
  'schedule',
  'manual',
] as const;
export type AutomationTriggerValue = (typeof AUTOMATION_TRIGGERS)[number];

export const AUTOMATION_NODE_TYPES = [
  'trigger', 'condition', 'delay', 'whatsapp', 'email', 'notification',
  'task', 'payment_link', 'member_update', 'webhook',
] as const;
export type AutomationNodeTypeValue = (typeof AUTOMATION_NODE_TYPES)[number];

export const AUTOMATION_ACTIONS = [
  'whatsapp', 'email', 'notification', 'task', 'payment_link', 'member_update', 'webhook',
] as const;
export type AutomationActionValue = (typeof AUTOMATION_ACTIONS)[number];

export interface AutomationNodeConfig {
  field?: string;
  operator?: 'EQ' | 'NEQ' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'CONTAINS' | 'EXISTS';
  value?: string | number | boolean | null;
  seconds?: number;
  channel?: CommunicationChannelValue;
  recipientField?: string;
  recipient?: string;
  purpose?: ConsentPurposeValue;
  templateName?: string;
  templateVariables?: Record<string, string>;
  subject?: string;
  htmlContent?: string;
  sessionText?: string;
  title?: string;
  description?: string;
  dueHours?: number;
  amountPaise?: number;
  descriptionText?: string;
  memberId?: UUID;
  memberField?: string;
  updates?: Record<string, string | number | boolean | null>;
  url?: string;
  secretRef?: string;
  [key: string]: unknown;
}

export interface AutomationGraphNode {
  id: string;
  type: AutomationNodeTypeValue;
  name?: string;
  config: AutomationNodeConfig;
}

export interface AutomationGraphEdge {
  from: string;
  to: string;
  label?: 'TRUE' | 'FALSE' | 'NEXT';
}

export interface AutomationGraph {
  version: 1;
  nodes: AutomationGraphNode[];
  edges: AutomationGraphEdge[];
}

export interface AutomationWorkflowView {
  id: UUID;
  name: string;
  description: string | null;
  status: AutomationWorkflowStatusValue;
  triggerType: AutomationTriggerValue;
  version: number;
  currentVersionId: UUID | null;
  isDefault: boolean;
  graph: AutomationGraph | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface AutomationExecutionView {
  id: UUID;
  workflowId: UUID;
  versionId: UUID;
  eventId: UUID | null;
  status: AutomationExecutionStatusValue;
  errorCode: string | null;
  error: string | null;
  startedAt: IsoDateTime | null;
  completedAt: IsoDateTime | null;
  cancelledAt: IsoDateTime | null;
  createdAt: IsoDateTime;
}

export interface AutomationStepView {
  id: UUID;
  nodeId: string;
  nodeType: AutomationNodeTypeValue;
  status: AutomationStepStatusValue;
  attempt: number;
  idempotencyKey: string;
  errorCode: string | null;
  startedAt: IsoDateTime | null;
  completedAt: IsoDateTime | null;
}

export interface AutomationLogView {
  id: UUID;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  createdAt: IsoDateTime;
}

export interface AutomationScheduleView {
  id: UUID;
  workflowId: UUID;
  name: string;
  rrule: string;
  nextRunAt: IsoDateTime;
  lastRunAt: IsoDateTime | null;
  status: 'ACTIVE' | 'PAUSED';
}

export interface AutomationTriggerView {
  type: AutomationTriggerValue;
  description: string;
}

export interface AutomationActionView {
  type: AutomationActionValue;
  description: string;
}

export interface AutomationEventJobData {
  organizationId: UUID;
  eventId: UUID;
}

export interface AutomationExecutionJobData {
  organizationId: UUID;
  executionId: UUID;
  nodeId?: string;
  attempt?: number;
}

export interface AutomationPublishEventInput {
  eventId: UUID;
  type: string;
  version: number;
  occurredAt: IsoDateTime;
  entity: { type: string; id: UUID };
  outletId?: UUID;
  payload: Record<string, unknown>;
  idempotencyKey: string;
}

/** Approved reliability contract: six attempts and a fixed backoff ladder. */
export const AUTOMATION_RETRY_DELAYS_MS = [
  60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000, 6 * 60 * 60_000,
] as const;
export const AUTOMATION_MAX_ATTEMPTS = AUTOMATION_RETRY_DELAYS_MS.length + 1;
export const AUTOMATION_NODE_TIMEOUT_MS = 30_000;
export const AUTOMATION_EXECUTION_TIMEOUT_MS = 10 * 60_000;
/** Approved loop guard: ten executions for the same workflow and entity in ten minutes. */
export const AUTOMATION_LOOP_WINDOW_MS = 10 * 60_000;
export const AUTOMATION_LOOP_THRESHOLD = 10;

// --- Phase 6 fitness shapes -------------------------------------------------

export const TrainerStatus = { ACTIVE: 'ACTIVE', INACTIVE: 'INACTIVE' } as const;
export type TrainerStatus = (typeof TrainerStatus)[keyof typeof TrainerStatus];

export const TrainerSessionStatus = {
  SCHEDULED: 'SCHEDULED', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED',
} as const;
export type TrainerSessionStatus = (typeof TrainerSessionStatus)[keyof typeof TrainerSessionStatus];

export const PlanAssignmentStatus = {
  ACTIVE: 'ACTIVE', COMPLETED: 'COMPLETED', CANCELLED: 'CANCELLED',
} as const;
export type PlanAssignmentStatus = (typeof PlanAssignmentStatus)[keyof typeof PlanAssignmentStatus];

export const MealType = {
  BREAKFAST: 'BREAKFAST', LUNCH: 'LUNCH', DINNER: 'DINNER', SNACK: 'SNACK',
} as const;
export type MealType = (typeof MealType)[keyof typeof MealType];

export const ClassBookingStatus = {
  BOOKED: 'BOOKED', WAITLISTED: 'WAITLISTED', CANCELLED: 'CANCELLED', ATTENDED: 'ATTENDED',
} as const;
export type ClassBookingStatus = (typeof ClassBookingStatus)[keyof typeof ClassBookingStatus];

export const FITNESS_LIMITS = {
  MAX_CLASS_CAPACITY: 1000,
  MIN_SESSION_MINUTES: 15,
  MAX_SESSION_MINUTES: 480,
} as const;

export interface TrainerView {
  id: UUID;
  organizationId: UUID;
  staffProfileId: UUID;
  organizationUserId: UUID;
  outletId: UUID;
  name: string;
  email: string | null;
  specialization: string | null;
  bio: string | null;
  certifications: unknown[];
  status: TrainerStatus;
  createdAt: IsoDateTime;
}

/**
 * Active organization user who can be attached to a trainer staff profile.
 * Returned by the tenant-scoped fitness API so the UI never asks operators to
 * copy internal UUIDs out of the database.
 */
export interface TrainerCandidateView {
  organizationUserId: UUID;
  userId: UUID;
  name: string;
  email: string;
  roleNames: string[];
  trainerOutletIds: UUID[];
}

export interface TrainerAvailabilityView {
  id: UUID;
  organizationId: UUID;
  trainerId: UUID;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface TrainerAssignmentView {
  id: UUID;
  organizationId: UUID;
  trainerId: UUID;
  memberId: UUID;
  assignedAt: IsoDateTime;
  endsAt: IsoDateTime | null;
  status: PlanAssignmentStatus;
}

export interface TrainerSessionView {
  id: UUID;
  organizationId: UUID;
  trainerId: UUID;
  memberId: UUID | null;
  outletId: UUID;
  title: string;
  scheduledAt: IsoDateTime;
  durationMinutes: number;
  status: TrainerSessionStatus;
  createdBy: UUID;
}

export interface ExerciseView {
  id: UUID;
  organizationId: UUID;
  name: string;
  muscleGroup: string | null;
  equipment: string | null;
  description: string | null;
  isActive: boolean;
}

export interface WorkoutPlanView {
  id: UUID;
  organizationId: UUID;
  name: string;
  description: string | null;
  items: WorkoutPlanItemView[];
}

export interface WorkoutPlanItemView {
  id: UUID;
  organizationId: UUID;
  planId: UUID;
  exerciseId: UUID;
  dayIndex: number;
  sets: number | null;
  reps: number | null;
  restSeconds: number | null;
  notes: string | null;
}

export interface DietPlanView {
  id: UUID;
  organizationId: UUID;
  name: string;
  description: string | null;
  meals: DietMealView[];
}

export interface DietMealView {
  id: UUID;
  organizationId: UUID;
  planId: UUID;
  mealType: MealType;
  foods: string[];
  notes: string | null;
}

export interface PlanAssignmentView {
  id: UUID;
  organizationId: UUID;
  memberId: UUID;
  planId: UUID;
  kind: 'WORKOUT' | 'DIET';
  status: PlanAssignmentStatus;
  startDate: string;
  endDate: string | null;
  assignedAt: IsoDateTime;
}

export interface MemberMeasurementView {
  id: UUID;
  organizationId: UUID;
  memberId: UUID;
  measuredAt: IsoDateTime;
  weightKg: string | null;
  bodyFatPct: string | null;
  bmi: string | null;
  notes: string | null;
}

export interface FitnessClassView {
  id: UUID;
  organizationId: UUID;
  outletId: UUID;
  trainerId: UUID | null;
  title: string;
  capacity: number;
  startAt: IsoDateTime;
  endAt: IsoDateTime;
  recurrenceRule: string | null;
  status: 'ACTIVE' | 'CANCELLED';
  bookedCount: number;
  waitlistedCount: number;
}

export interface ClassBookingView {
  id: UUID;
  organizationId: UUID;
  scheduleId: UUID;
  memberId: UUID;
  status: ClassBookingStatus;
  bookedAt: IsoDateTime;
  waitlistPosition: number | null;
}

export interface ClassFeedbackView {
  id: UUID;
  organizationId: UUID;
  scheduleId: UUID;
  bookingId: UUID;
  memberId: UUID;
  rating: number;
  comment: string | null;
  status: 'PUBLISHED' | 'HIDDEN';
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

// ---------------------------------------------------------------------------
// Retail inventory. Decimal columns are serialized as strings so money and
// tax rates never pass through floating point arithmetic.
// ---------------------------------------------------------------------------

export type RetailProductStatus = 'ACTIVE' | 'ARCHIVED';

export type StockMovementType =
  | 'OPENING'
  | 'PURCHASE'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'DAMAGE'
  | 'SALE'
  | 'RETURN';

export interface RetailProductView {
  id: UUID;
  organizationId: UUID;
  sku: string;
  name: string;
  description: string | null;
  category: string | null;
  unitType: string;
  hsnCode: string | null;
  salePrice: string;
  costPrice: string | null;
  taxRate: string;
  status: RetailProductStatus;
  trackInventory: boolean;
  lowStockThreshold: number;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  balances: InventoryBalanceView[];
}

export interface InventoryBalanceView {
  id: UUID;
  organizationId: UUID;
  outletId: UUID;
  productId: UUID;
  quantityOnHand: number;
  reservedQuantity: number;
  availableQuantity: number;
  updatedAt: IsoDateTime;
  product?: { id: UUID; sku: string; name: string } | null;
}

export interface StockMovementView {
  id: UUID;
  organizationId: UUID;
  outletId: UUID;
  productId: UUID;
  balanceId: UUID;
  movementType: StockMovementType;
  quantityDelta: number;
  balanceAfter: number;
  reason: string | null;
  referenceType: string | null;
  referenceId: UUID | null;
  actorId: UUID;
  createdAt: IsoDateTime;
}

export interface CreateRetailProductInput {
  sku: string;
  name: string;
  description?: string;
  category?: string;
  unitType?: string;
  hsnCode?: string;
  salePrice: string;
  costPrice?: string;
  taxRate?: string;
  trackInventory?: boolean;
  lowStockThreshold?: number;
}

export type UpdateRetailProductInput = Partial<CreateRetailProductInput>;

export interface StockAdjustmentInput {
  outletId: UUID;
  movementType: StockMovementType;
  quantityDelta: number;
  reason?: string;
  referenceType?: string;
  referenceId?: UUID;
}

export interface StockAdjustmentResult {
  balance: InventoryBalanceView;
  movement: StockMovementView;
}

export type PosOrderStatus = 'DRAFT' | 'COMPLETED' | 'CANCELLED';

export type PosOrderSource = 'POS' | 'MANUAL';

export interface PosOrderLineInput {
  productId?: UUID | null;
  productSku?: string | null;
  productName: string;
  quantity: number;
  unitPrice: string;
  discountType?: string | null;
  discountValue?: string;
  taxRate?: string;
  taxAmount?: string;
  amount?: string;
}

export interface PosOrderView {
  id: UUID;
  organizationId: UUID;
  outletId: UUID;
  status: PosOrderStatus;
  source: PosOrderSource;
  currency: string;
  customerName: string | null;
  memberId: UUID | null;
  subtotal: string;
  tax: string;
  discount: string;
  grandTotal: string;
  dueAmount: string;
  idempotencyKey: string | null;
  createdBy: UUID;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  completedAt: IsoDateTime | null;
  cancelledAt: IsoDateTime | null;
  items: PosOrderLineView[];
}

export interface PosOrderLineView extends PosOrderLineInput {
  id: UUID;
}

export interface CreatePosOrderInput {
  outletId: UUID;
  source?: PosOrderSource;
  customerName?: string | null;
  memberId?: UUID | null;
  idempotencyKey?: string | null;
  lines: PosOrderLineInput[];
}

export interface UpdatePosOrderInput {
  customerName?: string | null;
  memberId?: UUID | null;
  lines?: PosOrderLineInput[];
}

export interface CreateTrainerInput {
  organizationUserId: UUID;
  outletId: UUID;
  specialization?: string | null;
  bio?: string | null;
  certifications?: unknown[];
}

export interface CreateAvailabilityInput {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
}

export interface CreateTrainerAssignmentInput {
  memberId: UUID;
  endsAt?: IsoDateTime | null;
}

export interface CreateTrainerSessionInput {
  trainerId: UUID;
  memberId?: UUID | null;
  outletId: UUID;
  title: string;
  scheduledAt: IsoDateTime;
  durationMinutes: number;
}

export interface CreateExerciseInput {
  name: string;
  muscleGroup?: string | null;
  equipment?: string | null;
  description?: string | null;
}

export interface CreateWorkoutPlanInput {
  name: string;
  description?: string | null;
}

export interface WorkoutPlanItemInput {
  exerciseId: UUID;
  dayIndex: number;
  sets?: number | null;
  reps?: number | null;
  restSeconds?: number | null;
  notes?: string | null;
}

export interface CreateDietPlanInput {
  name: string;
  description?: string | null;
}

export interface DietMealInput {
  mealType: MealType;
  foods: string[];
  notes?: string | null;
}

export interface AssignPlanInput {
  memberId: UUID;
  startDate?: string;
  endDate?: string | null;
}

export interface CreateMeasurementInput {
  memberId: UUID;
  measuredAt: IsoDateTime;
  weightKg?: string | null;
  bodyFatPct?: string | null;
  bmi?: string | null;
  notes?: string | null;
}

export interface CreateClassInput {
  outletId: UUID;
  trainerId?: UUID | null;
  title: string;
  capacity: number;
  startAt: IsoDateTime;
  endAt: IsoDateTime;
  recurrenceRule?: string | null;
}

// --- Phase 7: member portal ------------------------------------------------

/** The only identity a /member/* handler may trust. Never client-supplied. */
export interface MemberSessionIdentity {
  userId: UUID;
  memberId: UUID;
  organizationId: UUID;
  organizationSlug: string;
}

export interface MemberAuthSession {
  user: { id: UUID; name: string; email: string };
  member: { id: UUID; memberCode: string; name: string };
  organization: {
    id: UUID;
    name: string;
    slug: string;
    status: OrganizationStatus;
    theme?: Record<string, string>;
  };
}

export interface MemberInvitationView {
  id: UUID;
  memberId: UUID;
  email: string;
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED' | 'REVOKED';
  expiresAt: IsoDateTime;
  createdAt: IsoDateTime;
}

export interface MemberPortalProfile {
  id: UUID;
  memberCode: string;
  name: string;
  phone: string;
  email: string | null;
  gender: string | null;
  dob: string | null;
  status: string;
  joinedAt: string;
  outletId: UUID | null;
  organization: { id: UUID; name: string; slug: string; currency: string };
  profile: {
    address: string | null;
    emergencyContactName: string | null;
    emergencyContactPhone: string | null;
    medicalNotes: string | null;
    goals: string | null;
  } | null;
}

export interface HealthQuestionnaireField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options?: Array<{ value: string; label: string }>;
}

export interface HealthQuestionnaireSubmission {
  id: UUID;
  version: number;
  answers: Record<string, unknown>;
  riskFlag: boolean;
  consentedAt: IsoDateTime;
  submittedAt: IsoDateTime;
  reviewedAt?: IsoDateTime | null;
  reviewedBy?: UUID | null;
}

export interface HealthQuestionnaireView {
  version: number;
  fields: HealthQuestionnaireField[];
  submission: HealthQuestionnaireSubmission | null;
}

export interface MemberQrToken {
  token: string;
  expiresAt: IsoDateTime;
}

export interface MemberAttendanceEntry {
  id: UUID;
  checkIn: IsoDateTime;
  checkOut: IsoDateTime | null;
  method: string;
  outletId: UUID | null;
}

export interface MemberDeviceView {
  id: UUID;
  platform: string;
  status: 'ACTIVE' | 'REVOKED';
  lastSeenAt: IsoDateTime;
}

export interface MemberSupportView {
  id: UUID;
  subject: string;
  message: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface MemberReferralView {
  id: UUID;
  code: string;
  invitedEmail: string | null;
  status: 'PENDING' | 'CONVERTED' | 'EXPIRED';
  convertedMemberId: UUID | null;
  createdAt: IsoDateTime;
}

export interface MemberNotificationView {
  id: UUID;
  channel: string;
  purpose: string;
  status: string;
  createdAt: IsoDateTime;
}

export interface MemberRenewalCheckout {
  invoiceId: UUID;
  orderId: string;
  keyId: string;
  amount: string;
  currency: string;
  receipt: string;
  mode: 'live' | 'mock';
}
