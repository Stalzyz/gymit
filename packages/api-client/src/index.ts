import type {
  ApiErrorBody,
  AttendanceCheckInInput,
  AttendanceDevice,
  AttendanceQuery,
  AttendanceRecord,
  AuthOtpChallengeView,
  AuthOtpRecoveryResult,
  AuthOtpRequestInput,
  AuthOtpSessionResult,
  AuthOtpVerifiedResult,
  AuthOtpVerifyInput,
  AuthSession,
  AssignLeadInput,
  GoogleAuthStartInput,
  GoogleAuthStartResult,
  HealthQuestionnaireView,
  HealthQuestionnaireSubmission,
  AutomationExecutionView,
  AutomationGraph,
  AutomationLogView,
  AutomationPublishEventInput,
  AutomationScheduleView,
  AutomationStepView,
  AutomationTriggerView,
  AutomationWorkflowView,
  AssignPlanInput,
  ClassBookingView,
  ClassFeedbackView,
  CompleteFollowUpInput,
  ConvertEnquiryInput,
  CreateAttendanceDeviceInput,
  CommunicationChannelValue,
  CommunicationConsent,
  ConnectEmailInput,
  ConnectWhatsAppInput,
  ConsentPurposeValue,
  ConsentStatusValue,
  Conversation,
  ConversationMessage,
  CreateAvailabilityInput,
  CreateCheckoutInput,
  CreateClassInput,
  CreateDietPlanInput,
  CreateEnquiryInput,
  CreateExerciseInput,
  CreateExpenseInput,
  CreateInvoiceInput,
  CreateMeasurementInput,
  CreateMemberInput,
  CreateMembershipInput,
  CreateMembershipPlanInput,
  CreatePaymentInput,
  CreatePlanVersionInput,
  CreateRefundInput,
  CreateTaskInput,
  CreateTrainerAssignmentInput,
  CreateTrainerInput,
  CreateTrainerSessionInput,
  CreateTrialBookingInput,
  CreateWorkoutPlanInput,
  CreditNoteInput,
  CreateRetailProductInput,
  CheckoutSession,
  CrmTask,
  DietMealInput,
  DietPlanView,
  EmailAccount,
  EmailCampaign,
  EmailTemplate,
  Enquiry,
  ExerciseView,
  Expense,
  ExpenseCategory,
  FinanceOverview,
  FitnessClassView,
  FinanceReportRow,
  FollowUp,
  FollowUpInput,
  Invoice,
  InvoiceQuery,
  InventoryBalanceView,
  Invitation,
  JournalEntryView,
  LeadActivity,
  LeadActivityInput,
  LeadSource,
  Payment,
  PaymentQuery,
  PosOrderView,
  CreatePosOrderInput,
  UpdatePosOrderInput,
  IsoDateTime,
  LoginInput,
  Member,
  MemberAttendanceEntry,
  MemberAuthSession,
  MemberDeviceView,
  MemberDocument,
  MemberInvitationView,
  MemberMeasurementView,
  MemberNote,
  MemberNotificationView,
  MemberPortalProfile,
  MemberProfile,
  MemberQrToken,
  MemberReferralView,
  MemberRenewalCheckout,
  MemberSearchParams,
  MemberSupportView,
  MemberTag,
  Membership,
  MembershipPlan,
  MembershipPlanVersion,
  MembershipStatus,
  MembershipSummary,
  MembershipTransitionInput,
  NotificationMessage,
  Organization,
  OrganizationStatus,
  Outlet,
  PermissionKey,
  PlanAssignmentView,
  PlatformLoginResult,
  QrCheckInToken,
  QrTokenClaims,
  Refund,
  RegisterInput,
  RetailProductView,
  Role,
  SendNotificationInput,
  SendResult,
  StockAdjustmentInput,
  StockAdjustmentResult,
  StockMovementView,
  SuppressionEntry,
  SwitchOrganizationInput,
  TrainerAvailabilityView,
  TrainerAssignmentView,
  TrainerCandidateView,
  TrainerSessionView,
  TrainerView,
  TrialBooking,
  UpdateEnquiryInput,
  UpdateExpenseInput,
  UpdateMemberInput,
  UpdateRetailProductInput,
  UpdateTaskInput,
  UUID,
  VerifyCheckoutInput,
  WorkoutPlanItemInput,
  WorkoutPlanView,
  WhatsAppAccount,
  WhatsAppCampaign,
  WhatsAppMessage,
  WhatsAppTemplate,
} from '@gym-saas/types';

export interface ApiClientOptions {
  baseUrl: string;
  organizationId?: UUID;
  outletId?: UUID;
  credentials?: RequestCredentials;
  /** Used by server components to forward the browser's session cookie. */
  headers?: Record<string, string>;
}

export interface ResponseMeta {
  requestId?: string;
  page?: number;
  limit?: number;
  total?: number;
  totalPages?: number;
}

export interface Envelope<T> {
  data: T;
  meta?: ResponseMeta;
}

export interface MfaSetupResult {
  secret: string;
  uri: string;
}

export interface MfaEnableResult {
  recoveryCodes: string[];
}

/** Phase 8 SaaS billing views. Decimal columns are serialized as strings. */
export type BillingMoney = string | number;

export interface BillingPlan {
  id: UUID;
  name: string;
  description?: string | null;
  priceMonthly: BillingMoney;
  priceQuarterly?: BillingMoney | null;
  priceYearly?: BillingMoney | null;
  billingInterval: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  trialDays: number;
  graceDays: number;
  featuresJson: string[];
  limitsJson: Record<string, number>;
  isActive: boolean;
  createdAt: IsoDateTime;
}

export interface BillingCoupon {
  id: UUID;
  code: string;
  description?: string | null;
  percentOff?: number | null;
  amountOff?: BillingMoney | null;
  appliesToPlanId?: UUID | null;
  maxRedemptions?: number | null;
  redemptions: number;
  status: 'ACTIVE' | 'EXPIRED' | 'DISABLED';
  expiresAt?: IsoDateTime | null;
  createdAt: IsoDateTime;
}

export interface BillingSubscription {
  id: UUID;
  organizationId: UUID;
  planId: UUID;
  couponId?: UUID | null;
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'SUSPENDED';
  currentPeriodStart: IsoDateTime;
  currentPeriodEnd: IsoDateTime;
  trialEndsAt?: IsoDateTime | null;
  graceEndsAt?: IsoDateTime | null;
  cancelAtPeriodEnd: boolean;
  lastFailureAt?: IsoDateTime | null;
  createdAt: IsoDateTime;
}

export interface BillingInvoice {
  id: UUID;
  organizationId: UUID;
  subscriptionId: UUID;
  invoiceNumber: string;
  status: 'OPEN' | 'PAID' | 'FAILED' | 'VOID' | 'REFUNDED';
  amount: BillingMoney;
  taxAmount: BillingMoney;
  totalAmount: BillingMoney;
  currency: string;
  periodStart: IsoDateTime;
  periodEnd: IsoDateTime;
  issuedAt: IsoDateTime;
  paidAt?: IsoDateTime | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  failureReason?: string | null;
}

export interface BillingRevenue {
  mrr: number;
  arr: number;
  activeSubscriptions: number;
  cancelledInWindow: number;
  churnRate: number;
  collectedInWindow: number;
  windowStart: IsoDateTime;
}

export interface BillingUsage {
  organizationId: UUID;
  totals: Record<string, number>;
  current: { members: number; outlets: number; staff: number };
}

export interface OrganizationBillingSummary extends PlatformOrganization {
  deletedAt?: IsoDateTime | null;
  retentionExpiresAt?: IsoDateTime | null;
  counts: { members: number; outlets: number; organizationUsers: number };
  subscription:
    | (Pick<BillingSubscription, 'id' | 'status' | 'currentPeriodEnd'> & {
        plan: Pick<BillingPlan, 'name' | 'featuresJson' | 'limitsJson'>;
      })
    | null;
}

export interface PlatformCheckout {
  invoiceId: UUID;
  invoiceNumber: string;
  orderId: string;
  amount: number;
  amountMinor: number;
  currency: string;
  gateway: 'mock' | 'razorpay';
  keyId: string;
}

export interface PlatformOrganization {
  id: UUID;
  name: string;
  slug: string;
  status: OrganizationStatus;
  createdAt: IsoDateTime;
}

export interface PlatformAuditLog {
  id: UUID;
  organizationId?: UUID;
  actorType: string;
  actorId: UUID;
  action: string;
  targetType?: string;
  targetId?: UUID;
  reason?: string;
  requestId?: string;
  createdAt: IsoDateTime;
}

/** PATCH bodies keep `undefined` explicit for exactOptionalPropertyTypes callers. */
export interface UpdateTrainerInput {
  status?: TrainerView['status'] | null | undefined;
  specialization?: string | null | undefined;
  bio?: string | null | undefined;
  certifications?: unknown[] | null | undefined;
}

export interface FitnessMemberView {
  id: UUID;
  name: string;
  memberCode: string;
  status: string;
}

export interface FitnessMemberPlans {
  workout: PlanAssignmentView[];
  diet: PlanAssignmentView[];
}

export interface FitnessDeleteResult {
  deleted: true;
  promoted?: ClassBookingView | null | undefined;
}

export type FitnessBookingView = ClassBookingView & { duplicate?: boolean | undefined };
export type AddMeasurementInput = Omit<CreateMeasurementInput, 'memberId'>;
/** POST /fitness/sessions always names the trainer whose calendar is written. */
export type CreateTrainerSessionRequest = CreateTrainerSessionInput & { trainerId: UUID };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface AttendanceReportRow {
  memberId: UUID;
  memberCode: string;
  name: string;
  checkIns: number;
  totalMinutes: number;
  lastSeenAt: IsoDateTime | null;
}

export interface AttendanceSettings {
  outletId: UUID;
  configurationJson: Record<string, unknown>;
}

export interface QrVerificationResult extends QrTokenClaims {
  member: { id: UUID; memberCode: string; name: string };
  expiresAt: IsoDateTime;
}

export interface DeviceTestResult {
  ok: boolean;
  provider: 'MOCK';
  latencyMs: number;
  message: string;
}

const queryString = (params: Record<string, unknown>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
};

/**
 * Typed fetch wrapper for the v1 API. Tenant headers are server-side selections:
 * the API still validates membership and outlet grants on every request.
 */
export const createApiClient = (options: ApiClientOptions) => {
  const tenant: { organizationId?: UUID; outletId?: UUID } = {
    ...(options.organizationId !== undefined ? { organizationId: options.organizationId } : {}),
    ...(options.outletId !== undefined ? { outletId: options.outletId } : {}),
  };

  const setTenant = (selection: { organizationId?: UUID; outletId?: UUID | null }): void => {
    if (selection.organizationId !== undefined) tenant.organizationId = selection.organizationId;
    if (selection.outletId !== undefined) {
      if (selection.outletId === null) delete tenant.outletId;
      else tenant.outletId = selection.outletId;
    }
  };

  async function request<T>(path: string, init: RequestInit = {}): Promise<Envelope<T>> {
    const headers = new Headers(init.headers);
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      if (!headers.has(name)) headers.set(name, value);
    }
    headers.set('Accept', 'application/json');
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (tenant.organizationId) headers.set('X-Organization-Id', tenant.organizationId);
    if (tenant.outletId) headers.set('X-Outlet-Id', tenant.outletId);

    const response = await fetch(`${options.baseUrl.replace(/\/$/, '')}${path}`, {
      ...init,
      headers,
      credentials: options.credentials ?? 'include',
    });

    const body = (await response.json().catch(() => null)) as
      | Envelope<T>
      | ApiErrorBody
      | null;
    if (!response.ok) {
      const error = body as ApiErrorBody | null;
      throw new ApiError(
        response.status,
        error?.error.code ?? 'INTERNAL_ERROR',
        error?.error.message ?? 'Request failed',
        error?.error.requestId ?? 'unknown',
        error?.error.details,
      );
    }
    return body as Envelope<T>;
  }

  async function data<T>(path: string, init: RequestInit = {}): Promise<T> {
    return (await request<T>(path, init)).data;
  }

  const post = <T>(path: string, body?: unknown): Promise<T> =>
    data<T>(path, {
      method: 'POST',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const postIdempotent = <T>(path: string, body: unknown, key: string): Promise<T> =>
    data<T>(path, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(body),
    });

  const paged = <T>(path: string): Promise<Envelope<T[]>> => request<T[]>(path);

  const pdfRequest = (path: string): Promise<Response> => {
    const headers = new Headers({ Accept: 'application/pdf' });
    for (const [name, value] of Object.entries(options.headers ?? {})) {
      if (!headers.has(name)) headers.set(name, value);
    }
    if (tenant.organizationId) headers.set('X-Organization-Id', tenant.organizationId);
    if (tenant.outletId) headers.set('X-Outlet-Id', tenant.outletId);
    return fetch(`${options.baseUrl.replace(/\/$/, '')}${path}`, {
      headers,
      credentials: options.credentials ?? 'include',
    });
  };

  return {
    request,
    data,
    setTenant,
    getTenant: () => ({ ...tenant }),
    get: <T>(path: string) => data<T>(path),
    post,
    patch: <T>(path: string, body: unknown) =>
      data<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
    delete: <T>(path: string) => data<T>(path, { method: 'DELETE' }),
    list: <T>(path: string) => data<T[]>(path),
    paged,

    auth: {
      register: (input: RegisterInput) => post<AuthSession>('/api/v1/auth/register', input),
      login: (input: LoginInput) => post<AuthSession>('/api/v1/auth/login', input),
      refresh: () => post<{ refreshed: true }>('/api/v1/auth/refresh'),
      logout: () => post<{ loggedOut: true }>('/api/v1/auth/logout'),
      logoutAll: () => post<{ loggedOutAll: true }>('/api/v1/auth/logout-all'),
      me: () => data<AuthSession>('/api/v1/auth/me'),
      switchOrganization: (input: SwitchOrganizationInput) => {
        const result = post<{ organizationId: UUID; outletId?: UUID }>(
          '/api/v1/auth/switch-organization',
          input,
        );
        // Keep the client headers in step with the server-side session selection.
        void result.then((selection) =>
          setTenant({
            organizationId: selection.organizationId,
            ...(selection.outletId !== undefined ? { outletId: selection.outletId } : {}),
          }),
        );
        return result;
      },
      forgotPassword: (email: string) =>
        post<{ accepted: true }>('/api/v1/auth/forgot-password', { email }),
      resetPassword: (token: string, password: string) =>
        post<{ accepted: true }>('/api/v1/auth/reset-password', { token, password }),
      requestOtp: (input: AuthOtpRequestInput) =>
        post<AuthOtpChallengeView>('/api/v1/auth/otp/request', input),
      resendOtp: (challengeId: string) =>
        post<AuthOtpChallengeView>('/api/v1/auth/otp/resend', { challengeId }),
      verifyOtp: (input: AuthOtpVerifyInput) =>
        post<AuthOtpVerifiedResult | AuthOtpRecoveryResult | AuthOtpSessionResult>(
          '/api/v1/auth/otp/verify',
          input,
        ),
      googleStart: (input: GoogleAuthStartInput) =>
        post<GoogleAuthStartResult>('/api/v1/auth/google/start', input),
    },

    organizations: {
      list: () => data<MembershipSummary[]>('/api/v1/organizations'),
      create: (name: string) => post<MembershipSummary>('/api/v1/organizations', { name }),
      get: (id: UUID) => data<Organization>(`/api/v1/organizations/${id}`),
      update: (
        id: UUID,
        input: {
          name?: string;
          stateCode?: string;
          logoUrl?: string;
          timezone?: string;
          primaryColor?: string;
          secondaryColor?: string;
          accentColor?: string;
          backgroundColor?: string;
          surfaceColor?: string;
          textColor?: string;
          legalName?: string;
          gstin?: string;
          pan?: string;
          billingAddress?: string;
          sacCode?: string;
          defaultTaxRate?: number;
          invoicePrefix?: string;
          invoiceTerms?: string;
          bankName?: string;
          accountHolder?: string;
          accountNumber?: string;
          ifscCode?: string;
          upiId?: string;
          paymentQrUrl?: string;
        },
      ) =>
        data<Organization>(`/api/v1/organizations/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
    },

    outlets: {
      list: (outletId?: UUID) =>
        data<Outlet[]>(
          `/api/v1/outlets${outletId !== undefined ? `?outletId=${encodeURIComponent(outletId)}` : ''}`,
        ),
      create: (input: { name: string; code: string; address?: string; phone?: string }) =>
        post<Outlet>('/api/v1/outlets', input),
      get: (id: UUID) => data<Outlet>(`/api/v1/outlets/${id}`),
      update: (id: UUID, input: Record<string, unknown>) =>
        data<Outlet>(`/api/v1/outlets/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
    },

    roles: {
      list: () => data<Role[]>('/api/v1/roles'),
      permissions: () => data<PermissionKey[]>('/api/v1/permissions'),
      create: (input: { name: string; permissionKeys: PermissionKey[]; outletScoped?: boolean }) =>
        post<Role>('/api/v1/roles', input),
      update: (
        id: UUID,
        input: { name?: string; permissionKeys?: PermissionKey[]; outletScoped?: boolean },
      ) => data<Role>(`/api/v1/roles/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
      assign: (userId: UUID, roleIds: UUID[]) =>
        post<{ assigned: number }>('/api/v1/roles/assign', { userId, roleIds }),
    },

    invitations: {
      create: (email: string, roleId: UUID) =>
        post<Invitation>('/api/v1/invitations', { email, roleId }),
      accept: (token: string, input?: { name?: string; password?: string; phone?: string }) =>
        post<{ userId: UUID; organizationId: UUID }>('/api/v1/invitations/accept', {
          token,
          ...input,
        }),
    },

    members: {
      list: (params: MemberSearchParams = {}) =>
        paged<Member>(`/api/v1/members${queryString({ ...params })}`),
      create: (input: CreateMemberInput) => post<Member>('/api/v1/members', input),
      get: (id: UUID) => data<Member>(`/api/v1/members/${id}`),
      update: (id: UUID, input: UpdateMemberInput) =>
        data<Member>(`/api/v1/members/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
      delete: (id: UUID) => data<{ success: true }>(`/api/v1/members/${id}`, { method: 'DELETE' }),
      history: (id: UUID) => data<Array<Record<string, unknown>>>(`/api/v1/members/${id}/history`),
      profile: {
        get: (id: UUID) => data<MemberProfile>(`/api/v1/members/${id}/profile`),
        save: (id: UUID, input: Record<string, unknown>) =>
          data<MemberProfile>(`/api/v1/members/${id}/profile`, {
            method: 'PATCH',
            body: JSON.stringify(input),
          }),
      },
      notes: {
        list: (id: UUID) => data<MemberNote[]>(`/api/v1/members/${id}/notes`),
        create: (id: UUID, note: string, isPinned = false) =>
          post<MemberNote>(`/api/v1/members/${id}/notes`, { note, isPinned }),
      },
      tags: {
        list: (id: UUID) => data<MemberTag[]>(`/api/v1/members/${id}/tags`),
        create: (name: string) => post<MemberTag>('/api/v1/members/tags', { name }),
        assign: (id: UUID, tagId: UUID) =>
          post<{ success: true }>(`/api/v1/members/${id}/tags`, { tagId }),
      },
      documents: {
        list: (id: UUID) => data<MemberDocument[]>(`/api/v1/members/${id}/documents`),
        create: (id: UUID, fileKey: string, documentType: string) =>
          post<MemberDocument>(`/api/v1/members/${id}/documents`, { fileKey, documentType }),
      },
      healthQuestionnaire: (id: UUID) =>
        data<HealthQuestionnaireView>(`/api/v1/members/${id}/health-questionnaire`),
    },

    membershipPlans: {
      list: () => data<MembershipPlan[]>('/api/v1/membership-plans'),
      catalogue: () => data<MembershipPlan[]>('/api/v1/membership-plans/catalogue'),
      get: (id: UUID) => data<MembershipPlan>(`/api/v1/membership-plans/${id}`),
      create: (input: CreateMembershipPlanInput) =>
        post<MembershipPlan>('/api/v1/membership-plans', input),
      update: (id: UUID, input: Record<string, unknown>) =>
        data<MembershipPlan>(`/api/v1/membership-plans/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
      versions: (id: UUID) =>
        data<MembershipPlanVersion[]>(`/api/v1/membership-plans/${id}/versions`),
      createVersion: (id: UUID, input: CreatePlanVersionInput) =>
        post<MembershipPlanVersion>(`/api/v1/membership-plans/${id}/versions`, input),
    },

    memberships: {
      list: (params: { memberId?: UUID; status?: MembershipStatus; page?: number; limit?: number } = {}) =>
        paged<Membership>(`/api/v1/memberships${queryString({ ...params })}`),
      expiring: (days = 7) =>
        data<Membership[]>(`/api/v1/memberships/expiring${queryString({ days })}`),
      get: (id: UUID) => data<Membership>(`/api/v1/memberships/${id}`),
      forMember: (memberId: UUID) => data<Membership[]>(`/api/v1/members/${memberId}/memberships`),
      create: (memberId: UUID, input: CreateMembershipInput) =>
        post<Membership>(`/api/v1/members/${memberId}/memberships`, input),
      activate: (id: UUID) => post<Membership>(`/api/v1/memberships/${id}/activate`),
      renew: (id: UUID, input: MembershipTransitionInput = {}) =>
        post<Membership>(`/api/v1/memberships/${id}/renew`, input),
      freeze: (id: UUID, input: MembershipTransitionInput = {}) =>
        post<Membership>(`/api/v1/memberships/${id}/freeze`, input),
      unfreeze: (id: UUID) => post<Membership>(`/api/v1/memberships/${id}/unfreeze`),
      cancel: (id: UUID, reason: string) =>
        post<Membership>(`/api/v1/memberships/${id}/cancel`, { reason }),
      // Freeze and history entries are included in `get(id)`.
    },

    attendance: {
      list: (params: AttendanceQuery = {}) =>
        paged<AttendanceRecord>(`/api/v1/attendance${queryString({ ...params })}`),
      today: () => data<AttendanceRecord[]>('/api/v1/attendance/today'),
      inside: () => data<AttendanceRecord[]>('/api/v1/attendance/inside'),
      history: (params: AttendanceQuery = {}) =>
        paged<AttendanceRecord>(`/api/v1/attendance/history${queryString({ ...params })}`),
      report: (params: { from?: string; to?: string } = {}) =>
        data<AttendanceReportRow[]>(`/api/v1/attendance/report${queryString({ ...params })}`),
      checkIn: (input: AttendanceCheckInInput) =>
        post<AttendanceRecord>('/api/v1/attendance/check-in', input),
      checkOut: (memberId: UUID) =>
        post<AttendanceRecord>('/api/v1/attendance/check-out', { memberId }),
      qr: {
        token: (memberId: UUID) =>
          post<QrCheckInToken>('/api/v1/attendance/qr/token', { memberId }),
        verify: (token: string) =>
          post<QrVerificationResult>('/api/v1/attendance/qr/verify', { token }),
        checkIn: (token: string) =>
          post<AttendanceRecord>('/api/v1/attendance/qr/check-in', { token }),
      },
      devices: {
        list: () => data<AttendanceDevice[]>('/api/v1/attendance/devices'),
        create: (input: CreateAttendanceDeviceInput) =>
          post<AttendanceDevice>('/api/v1/attendance/devices', input),
        test: (id: UUID) => post<DeviceTestResult>(`/api/v1/attendance/devices/${id}/test`),
        ingest: (id: UUID, eventId: string, payload: Record<string, unknown>) =>
          post<AttendanceRecord | { duplicate: true }>(`/api/v1/attendance/devices/${id}/events`, {
            eventId,
            payload,
          }),
      },
      settings: {
        get: (outletId: UUID) =>
          data<AttendanceSettings>(`/api/v1/attendance/settings${queryString({ outletId })}`),
        save: (outletId: UUID, configurationJson: Record<string, unknown>) =>
          data<AttendanceSettings>('/api/v1/attendance/settings', {
            method: 'PATCH',
            body: JSON.stringify({ outletId, configurationJson }),
          }),
      },
    },

    enquiries: {
      list: (params: { status?: string; sourceId?: UUID; page?: number; limit?: number } = {}) =>
        paged<Enquiry>(`/api/v1/enquiries${queryString({ ...params })}`),
      create: (input: CreateEnquiryInput) => post<Enquiry>('/api/v1/enquiries', input),
      get: (id: UUID) => data<Enquiry>(`/api/v1/enquiries/${id}`),
      update: (id: UUID, input: UpdateEnquiryInput) =>
        data<Enquiry>(`/api/v1/enquiries/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
      assign: (id: UUID, input: AssignLeadInput) =>
        post<Enquiry>(`/api/v1/enquiries/${id}/assign`, input),
      activities: (id: UUID) => data<LeadActivity[]>(`/api/v1/enquiries/${id}/activities`),
      addActivity: (id: UUID, input: LeadActivityInput) =>
        post<LeadActivity>(`/api/v1/enquiries/${id}/activities`, input),
      followUps: (id: UUID) => data<FollowUp[]>(`/api/v1/enquiries/${id}/follow-ups`),
      addFollowUp: (id: UUID, input: FollowUpInput) =>
        post<FollowUp>(`/api/v1/enquiries/${id}/follow-ups`, input),
      completeFollowUp: (id: UUID, followUpId: UUID, input: CompleteFollowUpInput) =>
        post<FollowUp>(`/api/v1/enquiries/${id}/follow-ups/${followUpId}/complete`, input),
      convert: (id: UUID, input: ConvertEnquiryInput) =>
        post<{ enquiry: Enquiry; memberId: UUID; membershipId?: UUID }>(
          `/api/v1/enquiries/${id}/convert`,
          input,
        ),
    },

    crm: {
      sources: () => data<LeadSource[]>('/api/v1/lead-sources'),
      createSource: (name: string) => post<LeadSource>('/api/v1/lead-sources', { name }),
      pipeline: () => data<Array<{ status: string; count: number; value: number }>>('/api/v1/crm/pipeline'),
      tasks: (params: { status?: string; assignedTo?: UUID } = {}) =>
        data<CrmTask[]>(`/api/v1/crm/tasks${queryString({ ...params })}`),
      createTask: (input: CreateTaskInput) => post<CrmTask>('/api/v1/crm/tasks', input),
      updateTask: (id: UUID, input: UpdateTaskInput) =>
        data<CrmTask>(`/api/v1/crm/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
      trials: (params: { from?: string; to?: string } = {}) =>
        data<TrialBooking[]>(`/api/v1/trials${queryString({ ...params })}`),
      createTrial: (input: CreateTrialBookingInput) => post<TrialBooking>('/api/v1/trials', input),
      updateTrial: (id: UUID, input: { status?: string; scheduledAt?: string; notes?: string }) =>
        data<TrialBooking>(`/api/v1/trials/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    },

    invoices: {
      list: (params: InvoiceQuery = {}) =>
        paged<Invoice>(`/api/v1/invoices${queryString({ ...params })}`),
      get: (id: UUID) => data<Invoice>(`/api/v1/invoices/${id}`),
      getByNumber: (number: string) =>
        data<Invoice>(`/api/v1/invoices/by-number/${encodeURIComponent(number)}`),
      create: (input: CreateInvoiceInput) => post<Invoice>('/api/v1/invoices', input),
      issue: (id: UUID) => post<Invoice>(`/api/v1/invoices/${id}/issue`),
      pdf: (id: UUID) => pdfRequest(`/api/v1/invoices/${id}/pdf`),
      creditNotes: (id: UUID, input: CreditNoteInput) =>
        post<{ id: UUID; number: string; amount: string }>(
          `/api/v1/invoices/${id}/credit-notes`,
          input,
        ),
    },

    payments: {
      list: (params: PaymentQuery = {}) =>
        paged<Payment>(`/api/v1/payments${queryString({ ...params })}`),
      get: (id: UUID) => data<Payment>(`/api/v1/payments/${id}`),
      create: (input: CreatePaymentInput, idempotencyKey: string) =>
        postIdempotent<Payment>('/api/v1/payments', input, idempotencyKey),
      refund: (id: UUID, input: CreateRefundInput, idempotencyKey: string) =>
        postIdempotent<Refund>(`/api/v1/payments/${id}/refund`, input, idempotencyKey),
      checkout: (input: CreateCheckoutInput, idempotencyKey: string) =>
        postIdempotent<CheckoutSession>('/api/v1/payments/checkout', input, idempotencyKey),
      verify: (input: VerifyCheckoutInput, idempotencyKey: string) =>
        postIdempotent<Payment>('/api/v1/payments/verify', input, idempotencyKey),
    },

    finance: {
      overview: () => data<FinanceOverview>('/api/v1/finance/overview'),
      ledger: (params: { accountId?: UUID; from?: string; to?: string } = {}) =>
        data<JournalEntryView[]>(`/api/v1/finance/ledger${queryString({ ...params })}`),
      journalEntries: () => data<JournalEntryView[]>('/api/v1/finance/journal-entries'),
      reports: (type: 'income-expense' | 'outstanding' = 'income-expense') =>
        data<FinanceReportRow[]>(`/api/v1/finance/reports${queryString({ type })}`),
      categories: () => data<ExpenseCategory[]>('/api/v1/expense-categories'),
      createCategory: (name: string, ledgerAccountId?: UUID) =>
        post<ExpenseCategory>('/api/v1/expense-categories', { name, ledgerAccountId }),
      expenses: (params: { from?: string; to?: string } = {}) =>
        data<Expense[]>(`/api/v1/expenses${queryString({ ...params })}`),
      createExpense: (input: CreateExpenseInput) => post<Expense>('/api/v1/expenses', input),
      updateExpense: (id: UUID, input: UpdateExpenseInput) =>
        data<Expense>(`/api/v1/expenses/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    },

    fitness: {
      trainers: {
        list: () => data<TrainerView[]>('/api/v1/fitness/trainers'),
        candidates: () => data<TrainerCandidateView[]>('/api/v1/fitness/trainers/candidates'),
        create: (input: CreateTrainerInput) => post<TrainerView>('/api/v1/fitness/trainers', input),
        get: (id: UUID) => data<TrainerView>(`/api/v1/fitness/trainers/${id}`),
        update: (id: UUID, input: UpdateTrainerInput) =>
          data<TrainerView>(`/api/v1/fitness/trainers/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(input),
          }),
        availability: {
          list: (trainerId: UUID) =>
            data<TrainerAvailabilityView[]>(`/api/v1/fitness/trainers/${trainerId}/availability`),
          create: (trainerId: UUID, input: CreateAvailabilityInput) =>
            post<TrainerAvailabilityView>(`/api/v1/fitness/trainers/${trainerId}/availability`, input),
          delete: (id: UUID) =>
            data<FitnessDeleteResult>(`/api/v1/fitness/availability/${id}`, { method: 'DELETE' }),
        },
        assignments: {
          list: (trainerId: UUID) =>
            data<TrainerAssignmentView[]>(`/api/v1/fitness/trainers/${trainerId}/assignments`),
          create: (trainerId: UUID, input: CreateTrainerAssignmentInput) =>
            post<TrainerAssignmentView>(`/api/v1/fitness/trainers/${trainerId}/assignments`, input),
          delete: (id: UUID) =>
            data<FitnessDeleteResult>(`/api/v1/fitness/assignments/${id}`, { method: 'DELETE' }),
        },
      },
      sessions: {
        list: (params: { trainerId?: UUID; memberId?: UUID; from?: string; to?: string } = {}) =>
          data<TrainerSessionView[]>(`/api/v1/fitness/sessions${queryString({ ...params })}`),
        create: (input: CreateTrainerSessionRequest, idempotencyKey: string) =>
          postIdempotent<TrainerSessionView>('/api/v1/fitness/sessions', input, idempotencyKey),
        cancel: (id: UUID) =>
          post<TrainerSessionView>(`/api/v1/fitness/sessions/${id}/cancel`),
        complete: (id: UUID) =>
          post<TrainerSessionView>(`/api/v1/fitness/sessions/${id}/complete`),
      },
      exercises: {
        list: () => data<ExerciseView[]>('/api/v1/fitness/exercises'),
        create: (input: CreateExerciseInput) => post<ExerciseView>('/api/v1/fitness/exercises', input),
      },
      workoutPlans: {
        list: () => data<WorkoutPlanView[]>('/api/v1/fitness/workout-plans'),
        create: (input: CreateWorkoutPlanInput) =>
          post<WorkoutPlanView>('/api/v1/fitness/workout-plans', input),
        get: (id: UUID) => data<WorkoutPlanView>(`/api/v1/fitness/workout-plans/${id}`),
        setItems: (id: UUID, items: WorkoutPlanItemInput[]) =>
          data<WorkoutPlanView>(`/api/v1/fitness/workout-plans/${id}/items`, {
            method: 'PUT',
            body: JSON.stringify({ items }),
          }),
        assign: (id: UUID, input: AssignPlanInput) =>
          post<PlanAssignmentView>(`/api/v1/fitness/workout-plans/${id}/assign`, input),
      },
      dietPlans: {
        list: () => data<DietPlanView[]>('/api/v1/fitness/diet-plans'),
        create: (input: CreateDietPlanInput) =>
          post<DietPlanView>('/api/v1/fitness/diet-plans', input),
        get: (id: UUID) => data<DietPlanView>(`/api/v1/fitness/diet-plans/${id}`),
        setMeals: (id: UUID, meals: DietMealInput[]) =>
          data<DietPlanView>(`/api/v1/fitness/diet-plans/${id}/meals`, {
            method: 'PUT',
            body: JSON.stringify({ meals }),
          }),
        assign: (id: UUID, input: AssignPlanInput) =>
          post<PlanAssignmentView>(`/api/v1/fitness/diet-plans/${id}/assign`, input),
      },
      members: {
        get: (id: UUID) => data<FitnessMemberView>(`/api/v1/fitness/members/${id}`),
        measurements: (id: UUID) =>
          data<MemberMeasurementView[]>(`/api/v1/fitness/members/${id}/measurements`),
        addMeasurement: (id: UUID, input: AddMeasurementInput) =>
          post<MemberMeasurementView>(`/api/v1/fitness/members/${id}/measurements`, input),
        plans: (id: UUID) =>
          data<FitnessMemberPlans>(`/api/v1/fitness/members/${id}/plans`),
      },
      classes: {
        list: (params: { from?: string; to?: string } = {}) =>
          data<FitnessClassView[]>(`/api/v1/fitness/classes${queryString({ ...params })}`),
        create: (input: CreateClassInput) => post<FitnessClassView>('/api/v1/fitness/classes', input),
        get: (id: UUID) => data<FitnessClassView>(`/api/v1/fitness/classes/${id}`),
        bookings: (id: UUID) =>
          data<ClassBookingView[]>(`/api/v1/fitness/classes/${id}/bookings`),
        waitlist: (id: UUID) =>
          data<ClassBookingView[]>(`/api/v1/fitness/classes/${id}/waitlist`),
        book: (id: UUID, memberId: UUID, idempotencyKey: string) =>
          postIdempotent<FitnessBookingView>(`/api/v1/fitness/classes/${id}/bookings`, { memberId }, idempotencyKey),
        cancelBooking: (id: UUID) =>
          data<FitnessDeleteResult>(`/api/v1/fitness/bookings/${id}`, { method: 'DELETE' }),
      },
    },

    inventory: {
      products: (params: { outletId?: UUID; status?: 'ACTIVE' | 'ARCHIVED' | 'ALL'; search?: string } = {}) =>
        data<RetailProductView[]>(`/api/v1/inventory/products${queryString(params)}`),
      createProduct: (input: CreateRetailProductInput) =>
        post<RetailProductView>('/api/v1/inventory/products', input),
      getProduct: (id: UUID) => data<RetailProductView>(`/api/v1/inventory/products/${id}`),
      updateProduct: (id: UUID, input: UpdateRetailProductInput) =>
        data<RetailProductView>(`/api/v1/inventory/products/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
      archiveProduct: (id: UUID) =>
        data<RetailProductView>(`/api/v1/inventory/products/${id}`, { method: 'DELETE' }),
      balances: (params: { outletId?: UUID } = {}) =>
        data<InventoryBalanceView[]>(`/api/v1/inventory/balances${queryString(params)}`),
      adjustStock: (productId: UUID, input: StockAdjustmentInput) =>
        post<StockAdjustmentResult>(`/api/v1/inventory/products/${productId}/stock-adjustments`, input),
      movements: (params: { outletId?: UUID; productId?: UUID; from?: string; to?: string } = {}) =>
        data<StockMovementView[]>(`/api/v1/inventory/movements${queryString(params)}`),
    },

    orders: {
      create: (input: CreatePosOrderInput) =>
        post<PosOrderView>('/api/v1/orders', input),
      list: (params: { outletId?: UUID } = {}) =>
        data<PosOrderView[]>(`/api/v1/orders${queryString(params)}`),
      get: (id: UUID) => data<PosOrderView>(`/api/v1/orders/${id}`),
      update: (id: UUID, input: UpdatePosOrderInput) =>
        data<PosOrderView>(`/api/v1/orders/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
      complete: (id: UUID, input: { paymentId?: UUID } = {}) =>
        data<PosOrderView>(`/api/v1/orders/${id}/complete`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
    },

    integrations: {
      whatsapp: {
        list: () => data<WhatsAppAccount[]>('/api/v1/integrations/whatsapp'),
        connect: (input: ConnectWhatsAppInput) =>
          post<WhatsAppAccount>('/api/v1/integrations/whatsapp/connect', input),
        test: (id: UUID) => post<{ ok: boolean }>(`/api/v1/integrations/whatsapp/${id}/test`),
        disconnect: (id: UUID) =>
          post<WhatsAppAccount>(`/api/v1/integrations/whatsapp/${id}/disconnect`),
      },
      email: {
        list: () => data<EmailAccount[]>('/api/v1/integrations/email'),
        connect: (input: ConnectEmailInput) =>
          post<EmailAccount>('/api/v1/integrations/email/connect', input),
        test: (id: UUID) => post<{ ok: boolean }>(`/api/v1/integrations/email/${id}/test`),
        disconnect: (id: UUID) =>
          post<EmailAccount>(`/api/v1/integrations/email/${id}/disconnect`),
      },
    },

    whatsapp: {
      templates: (accountId?: UUID) =>
        data<WhatsAppTemplate[]>(`/api/v1/whatsapp/templates${queryString({ accountId })}`),
      syncTemplates: (accountId: UUID, templates: Array<{
        metaTemplateId: string;
        name: string;
        category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
        status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'DISABLED';
        language?: string;
        componentsJson?: Record<string, unknown>;
      }>) => post<WhatsAppTemplate[]>('/api/v1/whatsapp/templates/sync', { accountId, templates }),
      messages: (params: { accountId?: UUID; status?: string } = {}) =>
        paged<WhatsAppMessage>(`/api/v1/whatsapp/messages${queryString({ ...params })}`),
      send: (input: {
        recipient: string;
        templateName?: string;
        templateVariables?: Record<string, string>;
        sessionText?: string;
      }, idempotencyKey: string) =>
        postIdempotent<WhatsAppMessage>('/api/v1/whatsapp/messages', input, idempotencyKey),
      conversations: (params: { status?: string } = {}) =>
        data<Conversation[]>(`/api/v1/whatsapp/conversations${queryString({ ...params })}`),
      assign: (id: UUID, assignedUserId: UUID | null) =>
        data<Conversation>(`/api/v1/whatsapp/conversations/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ assignedUserId }),
        }),
      conversationMessages: (id: UUID) =>
        data<ConversationMessage[]>(`/api/v1/whatsapp/conversations/${id}/messages`),
      reply: (id: UUID, content: string) =>
        post<WhatsAppMessage>(`/api/v1/whatsapp/conversations/${id}/messages`, { content }),
      campaigns: () => data<WhatsAppCampaign[]>('/api/v1/whatsapp/campaigns'),
      createCampaign: (input: {
        accountId: UUID;
        templateId: UUID;
        name: string;
        audienceFilterJson: Record<string, unknown>;
        scheduledAt?: string;
      }) => post<WhatsAppCampaign>('/api/v1/whatsapp/campaigns', input),
      scheduleCampaign: (id: UUID, scheduledAt: string) =>
        post<WhatsAppCampaign>(`/api/v1/whatsapp/campaigns/${id}/schedule`, { scheduledAt }),
      sendCampaign: (id: UUID, idempotencyKey: string) =>
        postIdempotent<WhatsAppCampaign>(`/api/v1/whatsapp/campaigns/${id}/send`, {}, idempotencyKey),
    },

    email: {
      templates: () => data<EmailTemplate[]>('/api/v1/email/templates'),
      createTemplate: (input: {
        name: string;
        subject: string;
        htmlContent: string;
        variablesJson?: string[];
      }) => post<EmailTemplate>('/api/v1/email/templates', input),
      updateTemplate: (id: UUID, input: {
        name?: string;
        subject?: string;
        htmlContent?: string;
        variablesJson?: string[];
      }) => data<EmailTemplate>(`/api/v1/email/templates/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),
      campaigns: () => data<EmailCampaign[]>('/api/v1/email/campaigns'),
      createCampaign: (input: {
        templateId: UUID;
        accountId?: UUID;
        name: string;
        audienceFilterJson: Record<string, unknown>;
        scheduledAt?: string;
      }) => post<EmailCampaign>('/api/v1/email/campaigns', input),
      scheduleCampaign: (id: UUID, scheduledAt: string) =>
        post<EmailCampaign>(`/api/v1/email/campaigns/${id}/schedule`, { scheduledAt }),
      sendCampaign: (id: UUID, idempotencyKey: string) =>
        postIdempotent<EmailCampaign>(`/api/v1/email/campaigns/${id}/send`, {}, idempotencyKey),
      events: (params: { campaignId?: UUID; type?: string } = {}) =>
        data<Array<{ id: UUID; type: string; recipient: string; occurredAt: string }>>(
          `/api/v1/email/events${queryString({ ...params })}`,
        ),
    },

    notifications: {
      list: (params: { channel?: CommunicationChannelValue; status?: string } = {}) =>
        paged<NotificationMessage>(`/api/v1/notifications${queryString({ ...params })}`),
      send: (input: SendNotificationInput, idempotencyKey: string) =>
        postIdempotent<SendResult>('/api/v1/notifications/send', input, idempotencyKey),
      consents: (memberId?: UUID) =>
        data<CommunicationConsent[]>(`/api/v1/notifications/consents${queryString({ memberId })}`),
      setConsent: (input: {
        memberId: UUID;
        channel: CommunicationChannelValue;
        purpose: ConsentPurposeValue;
        status: ConsentStatusValue;
        source: string;
      }) => post<CommunicationConsent>('/api/v1/notifications/consents', input),
      suppressions: () => data<SuppressionEntry[]>('/api/v1/notifications/suppressions'),
      suppress: (input: { channel: CommunicationChannelValue; recipient: string; reason: string }) =>
        post<SuppressionEntry>('/api/v1/notifications/suppressions', input),
      unsuppress: (id: UUID) =>
        data<SuppressionEntry>(`/api/v1/notifications/suppressions/${id}`, { method: 'DELETE' }),
    },

    automation: {
      workflows: () => data<AutomationWorkflowView[]>('/api/v1/automation/workflows'),
      getWorkflow: (id: UUID) => data<AutomationWorkflowView>(`/api/v1/automation/workflows/${id}`),
      createWorkflow: (input: {
        name: string;
        description?: string;
        triggerType: string;
        graph: AutomationGraph;
        triggerConfig?: Record<string, unknown>;
      }, idempotencyKey: string) =>
        postIdempotent<AutomationWorkflowView>('/api/v1/automation/workflows', input, idempotencyKey),
      updateWorkflow: (id: UUID, version: number, input: {
        name?: string;
        description?: string;
        triggerType?: string;
        graph?: AutomationGraph;
        triggerConfig?: Record<string, unknown>;
      }) => data<AutomationWorkflowView>(`/api/v1/automation/workflows/${id}`, {
        method: 'PATCH',
        headers: { 'If-Match': `"${version}"` },
        body: JSON.stringify(input),
      }),
      validateGraph: (id: UUID, graph: AutomationGraph) =>
        post<{ valid: boolean; code?: string; message?: string }>(
          `/api/v1/automation/workflows/${id}/validate`,
          { graph },
        ),
      testWorkflow: (id: UUID, input: {
        eventType?: string; payload?: Record<string, unknown>; memberId?: UUID;
      }, idempotencyKey: string) =>
        postIdempotent<{ executionId: UUID }>(`/api/v1/automation/workflows/${id}/test`, input, idempotencyKey),
      publishWorkflow: (id: UUID, idempotencyKey: string) =>
        postIdempotent<AutomationWorkflowView>(`/api/v1/automation/workflows/${id}/publish`, {}, idempotencyKey),
      pauseWorkflow: (id: UUID, idempotencyKey: string) =>
        postIdempotent<AutomationWorkflowView>(`/api/v1/automation/workflows/${id}/pause`, {}, idempotencyKey),
      duplicateWorkflow: (id: UUID, name: string, idempotencyKey: string) =>
        postIdempotent<AutomationWorkflowView>(`/api/v1/automation/workflows/${id}/duplicate`, { name }, idempotencyKey),
      setWebhookSecret: (id: UUID, nodeId: string, secret: string, idempotencyKey: string) =>
        postIdempotent<{ stored: boolean }>(`/api/v1/automation/workflows/${id}/webhook-secret`, {
          nodeId, secret,
        }, idempotencyKey),
      triggers: () => data<AutomationTriggerView[]>('/api/v1/automation/triggers'),
      actions: () => data<Array<{ type: string; description: string }>>('/api/v1/automation/actions'),
      templates: () => data<Array<{ name: string; triggerType: string; description: string }>>(
        '/api/v1/automation/templates',
      ),
      schedules: (workflowId: UUID) =>
        data<AutomationScheduleView[]>(
          `/api/v1/automation/workflows/${workflowId}/schedules`,
        ),
      createSchedule: (workflowId: UUID, input: {
        name: string; rrule: string; nextRunAt: string; config?: Record<string, unknown>;
      }, idempotencyKey: string) =>
        postIdempotent<AutomationScheduleView>(
          `/api/v1/automation/workflows/${workflowId}/schedules`,
          input,
          idempotencyKey,
        ),
      updateSchedule: (id: UUID, input: {
        name?: string; rrule?: string; nextRunAt?: string; active?: boolean;
      }) => data<AutomationScheduleView>(`/api/v1/automation/schedules/${id}`, {
        method: 'PATCH', body: JSON.stringify(input),
      }),
      deleteSchedule: (id: UUID) => data<{ success: true }>(`/api/v1/automation/schedules/${id}`, {
        method: 'DELETE',
      }),
      executions: (params: { workflowId?: UUID; status?: string; page?: number; limit?: number } = {}) =>
        data<{ items: AutomationExecutionView[]; total: number; page: number; limit: number }>(
          `/api/v1/automation/executions${queryString({ ...params })}`,
        ),
      getExecution: (id: UUID) => data<AutomationExecutionView & {
        steps: AutomationStepView[]; logs: AutomationLogView[];
      }>(`/api/v1/automation/executions/${id}`),
      cancelExecution: (id: UUID, idempotencyKey: string) =>
        postIdempotent<{ cancelled: boolean }>(
          `/api/v1/automation/executions/${id}/cancel`,
          {},
          idempotencyKey,
        ),
      retryExecution: (id: UUID, idempotencyKey: string, nodeId?: string) =>
        postIdempotent<{ retried: boolean }>(
          `/api/v1/automation/executions/${id}/retry`,
          nodeId ? { nodeId } : {},
          idempotencyKey,
        ),
      publishEvent: (input: AutomationPublishEventInput, idempotencyKey: string) =>
        postIdempotent<{ duplicate: boolean; executionIds: UUID[] }>(
          '/api/v1/automation/events',
          input,
          idempotencyKey,
        ),
    },

    /** Staff-issued member portal invitations and member session bootstrap. */
    memberAuth: {
      invite: (input: { memberId: UUID; email?: string }) =>
        post<MemberInvitationView>('/api/v1/member-invitations', input),
      accept: (input: { token: string; password?: string; name?: string }) =>
        post<MemberAuthSession>('/api/v1/member-invitations/accept', input),
      login: (input: { email: string; password: string }) =>
        post<MemberAuthSession>('/api/v1/member/auth/login', input),
      refresh: () => post<{ refreshed: true }>('/api/v1/member/auth/refresh'),
      logout: () => post<{ loggedOut: true }>('/api/v1/member/auth/logout'),
      me: () => data<MemberAuthSession>('/api/v1/member/auth/me'),
      requestOtp: (input: AuthOtpRequestInput) =>
        post<AuthOtpChallengeView>('/api/v1/member/auth/otp/request', input),
      resendOtp: (challengeId: string) =>
        post<AuthOtpChallengeView>('/api/v1/member/auth/otp/resend', { challengeId }),
      verifyOtp: (input: AuthOtpVerifyInput) =>
        post<AuthOtpVerifiedResult | AuthOtpRecoveryResult | AuthOtpSessionResult>(
          '/api/v1/member/auth/otp/verify',
          input,
        ),
      googleStart: (input: GoogleAuthStartInput) =>
        post<GoogleAuthStartResult>('/api/v1/member/auth/google/start', input),
    },

    /**
     * Member-self API. There are deliberately no memberId parameters: the API
     * derives identity from the httpOnly member session on every call.
     */
    member: {
      profile: () => data<MemberPortalProfile>('/api/v1/member/profile'),
      updateProfile: (input: {
        phone?: string; email?: string; gender?: string | null; dob?: string | null;
        address?: string | null; emergencyContactName?: string | null;
        emergencyContactPhone?: string | null; medicalNotes?: string | null;
        goals?: string | null;
      }) => data<MemberPortalProfile>('/api/v1/member/profile', {
        method: 'PATCH', body: JSON.stringify(input),
      }),
      card: () => data<{ member: MemberPortalProfile; membership: unknown }>('/api/v1/member/card'),
      qr: () => post<MemberQrToken>('/api/v1/member/qr'),
      membership: () => data<unknown>('/api/v1/member/membership'),
      attendance: (params: { page?: number; limit?: number } = {}) =>
        paged<MemberAttendanceEntry>(`/api/v1/member/attendance${queryString(params)}`),
      payments: (params: { page?: number; limit?: number } = {}) =>
        paged<Payment>(`/api/v1/member/payments${queryString(params)}`),
      invoices: (params: { page?: number; limit?: number } = {}) =>
        paged<Invoice>(`/api/v1/member/invoices${queryString(params)}`),
      renewalCheckout: (input: { planVersionId?: UUID } = {}) =>
        post<MemberRenewalCheckout>('/api/v1/member/renewal/checkout', input),
      workouts: () => data<PlanAssignmentView[]>('/api/v1/member/workouts'),
      diet: () => data<PlanAssignmentView[]>('/api/v1/member/diet'),
      progress: () => data<MemberMeasurementView[]>('/api/v1/member/progress'),
      healthQuestionnaire: () =>
        data<HealthQuestionnaireView>('/api/v1/member/health-questionnaire'),
      submitHealthQuestionnaire: (answers: Record<string, unknown>) =>
        post<HealthQuestionnaireSubmission>(
          '/api/v1/member/health-questionnaire',
          { answers },
        ),
      classes: () => data<FitnessClassView[]>('/api/v1/member/classes'),
      bookClass: (scheduleId: UUID, idempotencyKey: string) =>
        postIdempotent<FitnessBookingView>(`/api/v1/member/classes/${scheduleId}/book`, {}, idempotencyKey),
      submitClassFeedback: (scheduleId: UUID, input: { rating: number; comment?: string }) =>
        post<ClassFeedbackView>(`/api/v1/member/classes/${scheduleId}/feedback`, input),
      notifications: (params: { page?: number; limit?: number } = {}) =>
        paged<MemberNotificationView>(`/api/v1/member/notifications${queryString(params)}`),
      devices: () => data<MemberDeviceView[]>('/api/v1/member/devices'),
      registerDevice: (input: { platform: 'WEB' | 'ANDROID' | 'IOS'; token: string }) =>
        post<MemberDeviceView>('/api/v1/member/devices', input),
      revokeDevice: (id: UUID) =>
        data<{ revoked: true }>(`/api/v1/member/devices/${id}`, { method: 'DELETE' }),
      support: (params: { page?: number; limit?: number } = {}) =>
        paged<MemberSupportView>(`/api/v1/member/support${queryString(params)}`),
      createSupport: (input: { subject: string; message: string }) =>
        post<MemberSupportView>('/api/v1/member/support', input),
      referrals: (params: { page?: number; limit?: number } = {}) =>
        paged<MemberReferralView>(`/api/v1/member/referrals${queryString(params)}`),
      createReferral: (input: { invitedEmail?: string } = {}) =>
        post<MemberReferralView>('/api/v1/member/referrals', input),
    },

    /** Tenant-visible billing read models; all authorization is server-side. */
    billing: {
      invoices: () => data<BillingInvoice[]>('/api/v1/billing/invoices'),
      usage: () =>
        data<Array<{ id: UUID; metric: string; quantity: number; recordedAt: IsoDateTime }>>(
          '/api/v1/billing/usage',
        ),
      mfa: {
        setup: () => post<MfaSetupResult>('/api/v1/auth/mfa/setup'),
        enable: (code: string) => post<MfaEnableResult>('/api/v1/auth/mfa/enable', { code }),
        disable: (code: string) =>
          post<{ disabled: true }>('/api/v1/auth/mfa/disable', { code }),
      },
    },

    platform: {
      login: (input: { email: string; password: string; code?: string; recoveryCode?: string }) =>
        post<PlatformLoginResult>('/api/v1/super-admin/login', input),
      logout: () => post<{ loggedOut: true }>('/api/v1/super-admin/logout'),
      setupMfa: () => post<MfaSetupResult>('/api/v1/super-admin/mfa/setup'),
      enableMfa: (code: string) =>
        post<MfaEnableResult>('/api/v1/super-admin/mfa/enable', { code }),
      requestOtp: (input: AuthOtpRequestInput) =>
        post<AuthOtpChallengeView>('/api/v1/super-admin/otp/request', input),
      resendOtp: (challengeId: string) =>
        post<AuthOtpChallengeView>('/api/v1/super-admin/otp/resend', { challengeId }),
      verifyOtp: (input: AuthOtpVerifyInput) =>
        post<AuthOtpVerifiedResult | AuthOtpRecoveryResult | AuthOtpSessionResult>(
          '/api/v1/super-admin/otp/verify',
          input,
        ),
      organizations: (query: { search?: string; status?: string } = {}) =>
        data<OrganizationBillingSummary[]>(
          `/api/v1/super-admin/organizations${queryString(query)}`,
        ),
      createOrganization: (input: { name: string; ownerName: string; ownerEmail: string; ownerPassword: string }) =>
        post<OrganizationBillingSummary>('/api/v1/super-admin/organizations', input),
      auditLogs: (organizationId?: UUID) =>
        data<PlatformAuditLog[]>(
          `/api/v1/super-admin/audit-logs${
            organizationId !== undefined ? `?organizationId=${encodeURIComponent(organizationId)}` : ''
          }`,
        ),
      suspendOrganization: (id: UUID, reason: string) =>
        data<Organization>(`/api/v1/super-admin/organizations/${id}/suspend`, {
          method: 'PATCH',
          body: JSON.stringify({ reason }),
        }),
      updateOrganization: (id: UUID, input: { name?: string; logoUrl?: string; stateCode?: string; timezone?: string; primaryColor?: string; secondaryColor?: string; accentColor?: string; backgroundColor?: string; surfaceColor?: string; textColor?: string }) =>
        data<Organization>(`/api/v1/super-admin/organizations/${id}/settings`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),
      updateOrganizationOwner: (id: UUID, input: { ownerName: string; ownerEmail: string }) =>
        data<{ organizationId: UUID; userId: UUID; ownerName: string; ownerEmail: string }>(
          `/api/v1/super-admin/organizations/${id}/owner`,
          { method: 'PATCH', body: JSON.stringify(input) },
        ),

      /** Phase 8 SaaS administration. Every route is guarded by platform permissions. */
      billing: {
        organizations: (query: { search?: string; status?: string } = {}) =>
          data<OrganizationBillingSummary[]>(
            `/api/v1/super-admin/organizations${queryString(query)}`,
          ),
        organizationUsage: (id: UUID) =>
          data<BillingUsage>(`/api/v1/super-admin/organizations/${id}/usage`),
        reactivateOrganization: (id: UUID, reason: string) =>
          post<Organization>(`/api/v1/super-admin/organizations/${id}/reactivate`, { reason }),
        softDeleteOrganization: (id: UUID, reason: string) =>
          post<Organization>(`/api/v1/super-admin/organizations/${id}/soft-delete`, { reason }),
        restoreOrganization: (id: UUID, reason: string) =>
          post<Organization>(`/api/v1/super-admin/organizations/${id}/restore`, { reason }),
        exportOrganization: (id: UUID) =>
          data<Record<string, unknown>>(`/api/v1/super-admin/organizations/${id}/export`),
        purgeOrganization: (id: UUID, reason: string) =>
          post<{ id: UUID; purged: true }>(`/api/v1/super-admin/organizations/${id}/purge`, {
            reason,
          }),

        plans: () => data<BillingPlan[]>('/api/v1/super-admin/plans'),
        createPlan: (input: {
          name: string;
          description?: string;
          priceMonthly: number;
          priceQuarterly?: number;
          priceYearly?: number;
          billingInterval?: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
          trialDays?: number;
          graceDays?: number;
          featuresJson: string[];
          limitsJson: Record<string, number>;
          isActive?: boolean;
        }) => post<BillingPlan>('/api/v1/super-admin/plans', input),
        updatePlan: (
          id: UUID,
          input: Partial<{
            name: string;
            description: string;
            priceMonthly: number;
            priceQuarterly: number;
            priceYearly: number;
            billingInterval: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
            trialDays: number;
            graceDays: number;
            featuresJson: string[];
            limitsJson: Record<string, number>;
            isActive: boolean;
          }>,
        ) => data<BillingPlan>(`/api/v1/super-admin/plans/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        }),

        coupons: () => data<BillingCoupon[]>('/api/v1/super-admin/coupons'),
        createCoupon: (input: {
          code: string;
          description?: string;
          percentOff?: number;
          amountOff?: number;
          appliesToPlanId?: UUID;
          maxRedemptions?: number;
          status?: 'ACTIVE' | 'EXPIRED' | 'DISABLED';
          expiresAt?: string;
        }) => post<BillingCoupon>('/api/v1/super-admin/coupons', input),

        subscriptions: (organizationId?: UUID) =>
          data<BillingSubscription[]>(
            `/api/v1/super-admin/subscriptions${
              organizationId !== undefined ? `?organizationId=${encodeURIComponent(organizationId)}` : ''
            }`,
          ),
        createSubscription: (input: {
          organizationId: UUID;
          planId: UUID;
          interval?: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
          couponCode?: string;
          trialDays?: number;
        }) => post<BillingSubscription>('/api/v1/super-admin/subscriptions', input),
        subscription: (id: UUID) =>
          data<BillingSubscription & { plan: BillingPlan }>(`/api/v1/super-admin/subscriptions/${id}`),
        cancelSubscription: (id: UUID, reason: string) =>
          post<BillingSubscription>(`/api/v1/super-admin/subscriptions/${id}/cancel`, { reason }),
        resumeSubscription: (id: UUID, reason: string) =>
          post<BillingSubscription>(`/api/v1/super-admin/subscriptions/${id}/resume`, { reason }),
        checkout: (
          id: UUID,
          input: { interval?: 'MONTHLY' | 'QUARTERLY' | 'YEARLY'; couponCode?: string } = {},
        ) => post<PlatformCheckout>(`/api/v1/super-admin/subscriptions/${id}/checkout`, input),

        invoices: (query: { organizationId?: UUID; from?: string; to?: string } = {}) =>
          data<BillingInvoice[]>(`/api/v1/super-admin/invoices${queryString(query)}`),
        invoice: (id: UUID) => data<BillingInvoice>(`/api/v1/super-admin/invoices/${id}`),
        revenue: (query: { from?: string; to?: string } = {}) =>
          data<BillingRevenue>(`/api/v1/super-admin/revenue${queryString(query)}`),
        usage: (query: { organizationId?: UUID; from?: string; to?: string } = {}) =>
          data<Record<string, number>>(`/api/v1/super-admin/usage${queryString(query)}`),
        recordUsage: (input: {
          organizationId: UUID;
          metric: string;
          quantity: number;
          recordedAt?: string;
        }) => post<{ id: UUID }>('/api/v1/super-admin/usage', input),
      },
    },
  };
};

export type ApiClient = ReturnType<typeof createApiClient>;
