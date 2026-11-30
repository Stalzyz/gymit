import { z } from 'zod';

const contactPhone = z.string().regex(/^[0-9+\s-]{8,20}$/);
const whatsappNumber = z.string().regex(/^\+[1-9][0-9]{7,14}$/);

export const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email().max(254),
  phone: contactPhone.optional(),
  whatsappNumber: whatsappNumber.optional(),
  skipWhatsappVerification: z.boolean().optional(),
  password: z.string().min(12).max(128),
  organizationName: z.string().min(2).max(120),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const authOtpAudienceSchema = z.enum(['STAFF', 'MEMBER', 'PLATFORM']);
export const authOtpChannelSchema = z.enum(['EMAIL', 'WHATSAPP']);
export const authOtpPurposeSchema = z.enum([
  'EMAIL_VERIFICATION',
  'PASSWORDLESS_LOGIN',
  'PASSWORD_RECOVERY',
  'WHATSAPP_VERIFICATION',
  'WHATSAPP_LOGIN',
]);

export const requestOtpSchema = z
  .object({
    audience: authOtpAudienceSchema,
    channel: authOtpChannelSchema,
    purpose: authOtpPurposeSchema,
    email: z.string().email().max(254).optional(),
    whatsappNumber: whatsappNumber.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.channel === 'EMAIL' && !value.email) {
      context.addIssue({ code: 'custom', path: ['email'], message: 'Email is required for email OTP' });
    }
    if (value.channel === 'WHATSAPP' && !value.whatsappNumber) {
      context.addIssue({
        code: 'custom',
        path: ['whatsappNumber'],
        message: 'WhatsApp number is required for WhatsApp OTP',
      });
    }
  });

export const verifyOtpSchema = z
  .object({
    challengeId: z.string().min(20).max(200),
    code: z.string().regex(/^[0-9]{6}$/),
  })
  .strict();

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(200).optional(),
  sort: z.string().max(200).optional(),
});

export const tenantHeadersSchema = z.object({
  organizationId: z.string().uuid().optional(),
  outletId: z.string().uuid().optional(),
});

export const domainEventEnvelopeSchema = z.object({
  id: z.string().uuid(),
  type: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.string().datetime(),
  organizationId: z.string().uuid(),
  outletId: z.string().uuid().optional(),
  entity: z.object({ type: z.string().min(1), id: z.string().uuid() }),
  payload: z.record(z.string(), z.unknown()),
  idempotencyKey: z.string().min(1),
});

// --- Phase 2: members, membership lifecycle and attendance ------------------

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'expected an INR amount');
const taxRate = z.string().regex(/^(0(\.\d{1,4})?|1(\.0{1,4})?)$/, 'expected 0 to 1');
const memberStatus = z.enum(['ACTIVE', 'INACTIVE', 'SUSPENDED']);
const membershipStatus = z.enum([
  'PENDING_PAYMENT', 'ACTIVE', 'FROZEN', 'EXPIRING', 'EXPIRED', 'CANCELLED',
]);
const attendanceMethod = z.enum(['QR', 'BIOMETRIC', 'MANUAL', 'STAFF']);

export const createMemberSchema = z
  .object({
    memberCode: z.string().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),
    name: z.string().min(2).max(160),
    phone: z.string().regex(/^[0-9+\s-]{8,20}$/),
    email: z.string().email().max(254).optional(),
    gender: z.string().min(1).max(20).optional(),
    dob: isoDate.optional(),
    outletId: uuid.optional(),
  })
  .strict();

export const updateMemberSchema = createMemberSchema
  .partial()
  .extend({ status: memberStatus.optional() })
  .strict();

export const listMembersSchema = paginationSchema
  .extend({ outletId: uuid.optional(), status: memberStatus.optional() })
  .strict();

export const upsertMemberProfileSchema = z
  .object({
    address: z.string().max(2000).optional(),
    emergencyContactName: z.string().min(2).max(160).optional(),
    emergencyContactPhone: z.string().regex(/^[0-9+\s-]{8,20}$/).optional(),
    medicalNotes: z.string().max(4000).optional(),
    goals: z.string().max(4000).optional(),
  })
  .strict();

export const memberNoteSchema = z
  .object({ note: z.string().min(1).max(4000), isPinned: z.boolean().optional() })
  .strict();

export const createMembershipPlanSchema = z
  .object({
    name: z.string().min(2).max(120),
    category: z.enum(['MEMBERSHIP', 'PT', 'SERVICE']).optional(),
    durationMonths: z.number().int().positive(),
    initialPrice: money,
    taxRate: taxRate.optional(),
  })
  .strict();

export const createPlanVersionSchema = z
  .object({
    price: money,
    taxRate: taxRate.optional(),
    effectiveFrom: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const createMembershipSchema = z
  .object({
    planVersionId: uuid,
    startDate: isoDate.optional(),
    paidAmount: money.optional(),
    autoRenew: z.boolean().optional(),
  })
  .strict();

export const membershipTransitionSchema = z
  .object({
    reason: z.string().max(1000).optional(),
    paidAmount: money.optional(),
    autoRenew: z.boolean().optional(),
    startDate: isoDate.optional(),
  })
  .strict();

export const listMembershipsSchema = paginationSchema
  .extend({ memberId: uuid.optional(), status: membershipStatus.optional() })
  .strict();

export const attendanceCheckInSchema = z
  .object({
    memberId: uuid,
    outletId: uuid.optional(),
    method: attendanceMethod.optional(),
    eventId: z.string().min(1).max(160).optional(),
  })
  .strict();

export const attendanceCheckOutSchema = z.object({ memberId: uuid }).strict();
export const attendanceQuerySchema = paginationSchema
  .extend({
    memberId: uuid.optional(),
    outletId: uuid.optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const qrTokenSchema = z.object({ memberId: uuid }).strict();
export const qrVerifySchema = z.object({ token: z.string().min(20).max(2048) }).strict();

export const createAttendanceDeviceSchema = z
  .object({
    outletId: uuid,
    deviceIdentifier: z.string().min(2).max(120),
    provider: z.literal('MOCK').optional(),
    credentials: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const deviceEventSchema = z
  .object({
    eventId: z.string().min(1).max(160),
    payload: z.record(z.string(), z.unknown()),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RequestOtpInput = z.infer<typeof requestOtpSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type ListMembersInput = z.infer<typeof listMembersSchema>;
export type CreateMembershipPlanInput = z.infer<typeof createMembershipPlanSchema>;
export type CreateMembershipInput = z.infer<typeof createMembershipSchema>;
export type AttendanceCheckInInput = z.infer<typeof attendanceCheckInSchema>;
export type CreateAttendanceDeviceInput = z.infer<typeof createAttendanceDeviceSchema>;

// --- Phase 3: CRM, GST invoices and Razorpay webhooks -----------------------

const percent = z.string().regex(
  /^(100(\.0{1,4})?|[1-9]?\d(\.\d{1,4})?)$/,
  'expected a percentage from 0 to 100',
);

export const createEnquirySchema = z
  .object({
    outletId: uuid.optional(),
    sourceId: uuid.optional(),
    name: z.string().min(2).max(160),
    phone: z.string().regex(/^[0-9+\s-]{8,20}$/),
    email: z.string().email().max(254).optional(),
    interestedIn: z.string().max(160).optional(),
    score: z.number().int().min(0).max(100).optional(),
    assignTo: uuid.optional(),
  })
  .strict();

export const invoiceItemSchema = z
  .object({
    itemType: z.enum(['MEMBERSHIP', 'PT', 'SERVICE', 'MANUAL']),
    itemId: uuid.optional(),
    description: z.string().min(1).max(255),
    quantity: money.optional(),
    unitPrice: money,
    taxRate: percent.optional(),
    hsnSacCode: z.string().max(20).optional(),
  })
  .strict();

export const createInvoiceSchema = z
  .object({
    outletId: uuid.optional(),
    memberId: uuid.optional(),
    customerName: z.string().min(2).max(160),
    customerStateCode: z.string().min(2).max(10).optional(),
    dueAt: z.string().datetime({ offset: true }).optional(),
    notes: z.string().max(4000).optional(),
    items: z.array(invoiceItemSchema).min(1),
    issue: z.boolean().optional(),
  })
  .strict();

export const createPaymentSchema = z
  .object({
    reference: z.string().min(1).max(160).optional(),
    memberId: uuid.optional(),
    amount: money,
    method: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'GATEWAY', 'OTHER']).optional(),
    paidAt: z.string().datetime({ offset: true }).optional(),
    notes: z.string().max(4000).optional(),
    autoAllocate: z.boolean().optional(),
  })
  .strict();

export const createRefundSchema = z
  .object({ amount: money, reason: z.string().max(1000).optional() })
  .strict();

export const createCheckoutSchema = z
  .object({ invoiceId: uuid, amount: money.optional() })
  .strict();

const razorpayPaymentEntity = z
  .object({
    id: z.string().min(1),
    order_id: z.string().min(1).optional(),
    amount: z.number().int().positive().optional(),
    status: z.string().min(1).optional(),
  })
  .passthrough();

const razorpayRefundEntity = z
  .object({
    id: z.string().min(1),
    payment_id: z.string().min(1),
    amount: z.number().int().positive().optional(),
  })
  .passthrough();

/** Only fields needed for routing and state changes are asserted; the raw body is verified separately. */
export const razorpayWebhookSchema = z
  .object({
    event: z.string().min(1).max(120),
    payload: z
      .object({
        payment: z.object({ entity: razorpayPaymentEntity }).passthrough().optional(),
        refund: z.object({ entity: razorpayRefundEntity }).passthrough().optional(),
        order: z
          .object({ entity: z.object({ id: z.string().min(1), receipt: z.string().optional() }).passthrough() })
          .passthrough()
          .optional(),
      })
      .passthrough(),
  })
  .passthrough();

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type RazorpayWebhookEvent = z.infer<typeof razorpayWebhookSchema>;

// --- Phase 4: communications ------------------------------------------------

const channel = z.enum(['WHATSAPP', 'EMAIL']);
const purpose = z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']);
const phone = z.string().regex(/^[0-9+\s-]{8,20}$/);
const providerMessageId = z.string().min(1).max(200);

export const connectWhatsAppSchema = z
  .object({
    wabaId: z.string().min(4).max(80),
    phoneNumberId: z.string().min(4).max(80),
    accessToken: z.string().min(8).max(4096),
    businessId: z.string().max(80).optional(),
    displayPhone: phone,
  })
  .strict();

export const syncTemplatesSchema = z
  .object({
    templates: z
      .array(
        z
          .object({
            metaTemplateId: z.string().min(1).max(120),
            name: z.string().min(1).max(120),
            category: z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']),
            status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'DISABLED']),
            language: z.string().min(2).max(10).default('en'),
            componentsJson: z.record(z.string(), z.unknown()).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(200),
  })
  .strict();

export const sendWhatsAppSchema = z
  .object({
    recipient: phone,
    templateName: z.string().min(1).max(120).optional(),
    templateVariables: z.record(z.string(), z.string().max(500)).optional(),
    sessionText: z.string().min(1).max(4000).optional(),
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .strict()
  .refine((value) => value.templateName !== undefined || value.sessionText !== undefined, {
    message: 'templateName or sessionText is required',
  });

export const assignConversationSchema = z
  .object({ assignedUserId: uuid.nullable() })
  .strict();

export const replyConversationSchema = z
  .object({ content: z.string().min(1).max(4000) })
  .strict();

export const createWhatsAppCampaignSchema = z
  .object({
    accountId: uuid,
    templateId: uuid,
    name: z.string().min(2).max(120),
    audienceFilterJson: z.record(z.string(), z.unknown()),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const connectEmailSchema = z
  .object({
    senderEmail: z.string().email().max(254),
    provider: z.enum(['RESEND', 'SMTP', 'SES']),
    secret: z.record(z.string(), z.string().max(4096)),
    dailyLimit: z.number().int().min(1).max(1_000_000).optional(),
  })
  .strict();

export const emailTemplateSchema = z
  .object({
    name: z.string().min(2).max(120),
    subject: z.string().min(1).max(200),
    htmlContent: z.string().min(1).max(100_000),
    variablesJson: z.array(z.string().max(80)).default([]),
  })
  .strict();

export const createEmailCampaignSchema = z
  .object({
    templateId: uuid,
    accountId: uuid.optional(),
    name: z.string().min(2).max(120),
    audienceFilterJson: z.record(z.string(), z.unknown()),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const consentSchema = z
  .object({
    memberId: uuid,
    channel,
    purpose,
    status: z.enum(['OPT_IN', 'OPT_OUT']),
    source: z.string().min(1).max(120),
  })
  .strict();

export const suppressionSchema = z
  .object({
    channel,
    recipient: z.string().min(4).max(254),
    reason: z.string().min(1).max(500),
  })
  .strict();

export const sendNotificationSchema = z
  .object({
    channel,
    recipient: z.string().min(4).max(254),
    purpose,
    memberId: uuid.optional(),
    templateName: z.string().min(1).max(120).optional(),
    templateVariables: z.record(z.string(), z.string().max(500)).optional(),
    sessionText: z.string().max(4000).optional(),
    subject: z.string().max(200).optional(),
    htmlContent: z.string().max(100_000).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.channel === 'EMAIL'
        ? value.subject !== undefined && value.htmlContent !== undefined
        : value.templateName !== undefined || value.sessionText !== undefined,
    { message: 'EMAIL needs subject and htmlContent; WHATSAPP needs a template or sessionText' },
  );

/** Only routing/state fields are asserted; raw-body HMAC is verified separately. */
export const metaWebhookSchema = z
  .object({
    object: z.string().optional(),
    entry: z
      .array(
        z
          .object({
            id: z.string().optional(),
            changes: z
              .array(
                z
                  .object({
                    field: z.string().optional(),
                    value: z
                      .object({
                        phone_number_id: z.string().min(1).optional(),
                        metadata: z
                          .object({ phone_number_id: z.string().min(1).optional() })
                          .passthrough()
                          .optional(),
                        messages: z
                          .array(
                            z
                              .object({
                                id: providerMessageId,
                                from: z.string().min(1),
                                timestamp: z.string().optional(),
                                text: z.object({ body: z.string().max(4000) }).passthrough().optional(),
                              })
                              .passthrough(),
                          )
                          .optional(),
                        statuses: z
                          .array(
                            z
                              .object({
                                id: providerMessageId,
                                status: z.string().min(1),
                                timestamp: z.string().optional(),
                              })
                              .passthrough(),
                          )
                          .optional(),
                      })
                      .passthrough(),
                  })
                  .passthrough(),
              )
              .optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

/** Minimal provider-agnostic email event contract; signature is checked on raw bytes. */
export const emailWebhookSchema = z
  .object({
    messageId: z.string().min(1).max(200),
    type: z.enum(['SENT', 'DELIVERED', 'BOUNCE', 'COMPLAINT', 'OPEN', 'CLICK', 'UNSUBSCRIBE']),
    recipient: z.string().email().optional(),
    occurredAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export type ConnectWhatsAppInput = z.infer<typeof connectWhatsAppSchema>;
export type SendNotificationInput = z.infer<typeof sendNotificationSchema>;
export type MetaWebhookEvent = z.infer<typeof metaWebhookSchema>;
export type EmailWebhookEvent = z.infer<typeof emailWebhookSchema>;

// --- Phase 5: automation ---------------------------------------------------

const automationNodeTypeSchema = z.enum([
  'trigger', 'condition', 'delay', 'whatsapp', 'email', 'notification',
  'task', 'payment_link', 'member_update', 'webhook',
]);

export const automationGraphSchema = z.object({
  version: z.literal(1),
  nodes: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        type: automationNodeTypeSchema,
        name: z.string().max(120).optional(),
        config: z
          .object({
            field: z.string().max(120).optional(),
            operator: z
              .enum(['EQ', 'NEQ', 'GT', 'GTE', 'LT', 'LTE', 'CONTAINS', 'EXISTS'])
              .optional(),
            value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
            seconds: z.number().int().min(1).max(86_400).optional(),
            channel: z.enum(['WHATSAPP', 'EMAIL']).optional(),
            recipientField: z.string().max(120).optional(),
            recipient: z.string().max(254).optional(),
            purpose: z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']).optional(),
            templateName: z.string().max(120).optional(),
            templateVariables: z.record(z.string(), z.string()).optional(),
            subject: z.string().max(200).optional(),
            htmlContent: z.string().max(20_000).optional(),
            sessionText: z.string().max(4_000).optional(),
            title: z.string().max(160).optional(),
            description: z.string().max(2_000).optional(),
            dueHours: z.number().int().min(0).max(720).optional(),
            amountPaise: z.number().int().min(1).optional(),
            descriptionText: z.string().max(200).optional(),
            memberId: z.string().uuid().optional(),
            memberField: z.string().max(120).optional(),
            updates: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
            url: z.string().url().max(2_000).optional(),
            secretRef: z.string().max(120).optional(),
          })
          .strict(),
      }),
    )
    .min(1)
    .max(50),
  edges: z
    .array(
      z.object({
        from: z.string().min(1).max(80),
        to: z.string().min(1).max(80),
        label: z.enum(['TRUE', 'FALSE', 'NEXT']).optional(),
      }),
    )
    .max(100),
}).strict();

export const automationEventJobSchema = z
  .object({
    organizationId: z.string().uuid(),
    eventId: z.string().uuid(),
  })
  .strict();

export const automationExecutionJobSchema = z
  .object({
    organizationId: z.string().uuid(),
    executionId: z.string().uuid(),
    nodeId: z.string().min(1).max(80).optional(),
    attempt: z.number().int().min(1).optional(),
  })
  .strict();

export type AutomationGraphInput = z.infer<typeof automationGraphSchema>;
export type AutomationEventJob = z.infer<typeof automationEventJobSchema>;
export type AutomationExecutionJob = z.infer<typeof automationExecutionJobSchema>;

// --- Phase 6: trainers, fitness plans, measurements and classes -------------

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const isoDateTime = z.string().datetime({ offset: true });
const nullableText = z.string().max(1000).nullish();

export const createTrainerSchema = z
  .object({
    organizationUserId: uuid,
    outletId: uuid,
    specialization: nullableText,
    bio: nullableText,
    certifications: z.array(z.string().max(200)).max(50).optional(),
  })
  .strict();

export const createAvailabilitySchema = z
  .object({ dayOfWeek: z.number().int().min(0).max(6), startTime: timeOfDay, endTime: timeOfDay })
  .strict()
  .refine((value) => value.endTime > value.startTime, {
    message: 'INVALID_TIME_RANGE: endTime must be after startTime',
  });

export const createTrainerAssignmentSchema = z
  .object({ memberId: uuid, endsAt: isoDateTime.nullish() })
  .strict();

export const createTrainerSessionSchema = z
  .object({
    trainerId: uuid,
    memberId: uuid.nullish(),
    outletId: uuid,
    title: z.string().min(2).max(160),
    scheduledAt: isoDateTime,
    durationMinutes: z.number().int().min(15).max(480),
  })
  .strict();

export const createExerciseSchema = z
  .object({
    name: z.string().min(2).max(160),
    muscleGroup: nullableText,
    equipment: nullableText,
    description: nullableText,
  })
  .strict();

export const createWorkoutPlanSchema = z
  .object({ name: z.string().min(2).max(160), description: nullableText })
  .strict();

export const workoutPlanItemsSchema = z
  .object({
    items: z.array(z.object({
      exerciseId: uuid,
      dayIndex: z.number().int().min(0).max(6),
      sets: z.number().int().min(1).max(50).nullish(),
      reps: z.number().int().min(1).max(500).nullish(),
      restSeconds: z.number().int().min(0).max(3600).nullish(),
      notes: nullableText,
    }).strict()).min(1).max(100),
  })
  .strict();

export const createDietPlanSchema = z
  .object({ name: z.string().min(2).max(160), description: nullableText })
  .strict();

export const dietMealsSchema = z
  .object({
    meals: z.array(z.object({
      mealType: z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK']),
      foods: z.array(z.string().max(500)).min(1).max(100),
      notes: nullableText,
    }).strict()).min(1).max(20),
  })
  .strict();

export const assignPlanSchema = z
  .object({ memberId: uuid, startDate: isoDate, endDate: isoDate.nullish() })
  .strict()
  .refine((value) => !value.endDate || value.endDate >= value.startDate, {
    message: 'INVALID_DATE_RANGE: endDate cannot precede startDate',
  });

export const createMeasurementSchema = z
  .object({
    memberId: uuid,
    measuredAt: isoDateTime,
    weightKg: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, 'expected kilograms').nullish(),
    bodyFatPct: z.string().regex(/^\d{1,5}(\.\d{1,2})?$/, 'expected a percentage').nullish(),
    bmi: z.string().regex(/^\d{1,5}(\.\d{1,2})?$/, 'expected a BMI').nullish(),
    notes: nullableText,
  })
  .strict();

export const createClassSchema = z
  .object({
    outletId: uuid,
    trainerId: uuid.nullish(),
    title: z.string().min(2).max(160),
    capacity: z.number().int().min(1).max(1000),
    startAt: isoDateTime,
    endAt: isoDateTime,
    recurrenceRule: z.string().max(200).nullish(),
  })
  .strict()
  .refine((value) => value.endAt > value.startAt, {
    message: 'INVALID_TIME_RANGE: endAt must be after startAt',
  });

export const bookClassSchema = z.object({ memberId: uuid }).strict();

export type CreateTrainerInput = z.infer<typeof createTrainerSchema>;
export type CreateAvailabilityInput = z.infer<typeof createAvailabilitySchema>;
export type CreateTrainerSessionInput = z.infer<typeof createTrainerSessionSchema>;
export type CreateClassInput = z.infer<typeof createClassSchema>;
export type BookClassInput = z.infer<typeof bookClassSchema>;

// --- Phase 7: member portal ------------------------------------------------
// Every schema is strict and deliberately has no memberId/organizationId field:
// a /member/* caller cannot smuggle another member's identity in a body.

export const memberLoginSchema = z
  .object({ email: z.string().email().max(254), password: z.string().min(1).max(128) })
  .strict();

export const createMemberInvitationSchema = z
  .object({ memberId: uuid, email: z.string().email().max(254).optional() })
  .strict();

export const acceptMemberInvitationSchema = z
  .object({
    token: z.string().min(20).max(200),
    password: z.string().min(12).max(128).optional(),
    name: z.string().min(2).max(120).optional(),
  })
  .strict();

export const updateMemberProfileSchema = z
  .object({
    phone: z.string().min(8).max(20).optional(),
    email: z.string().email().max(254).optional(),
    gender: z.string().min(1).max(20).nullish(),
    dob: z.string().date().nullish(),
    address: z.string().max(1000).nullish(),
    emergencyContactName: z.string().max(160).nullish(),
    emergencyContactPhone: z.string().max(20).nullish(),
    medicalNotes: z.string().max(1000).nullish(),
    goals: z.string().max(1000).nullish(),
  })
  .strict();

export const registerMemberDeviceSchema = z
  .object({
    platform: z.enum(['WEB', 'ANDROID', 'IOS']),
    token: z.string().min(20).max(512),
  })
  .strict();

export const createMemberSupportSchema = z
  .object({ subject: z.string().min(2).max(160), message: z.string().min(5).max(4000) })
  .strict();

export const createMemberReferralSchema = z
  .object({ invitedEmail: z.string().email().max(254).optional() })
  .strict();

export const memberRenewalSchema = z.object({ planVersionId: uuid.optional() }).strict();

export const memberListSchema = paginationSchema;

export type MemberLoginInput = z.infer<typeof memberLoginSchema>;
export type CreateMemberInvitationInput = z.infer<typeof createMemberInvitationSchema>;
export type AcceptMemberInvitationInput = z.infer<typeof acceptMemberInvitationSchema>;
export type UpdateMemberProfileInput = z.infer<typeof updateMemberProfileSchema>;
export type RegisterMemberDeviceInput = z.infer<typeof registerMemberDeviceSchema>;
export type CreateMemberSupportInput = z.infer<typeof createMemberSupportSchema>;
export type CreateMemberReferralInput = z.infer<typeof createMemberReferralSchema>;
export type MemberRenewalInput = z.infer<typeof memberRenewalSchema>;
