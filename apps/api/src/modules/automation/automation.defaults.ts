import type { AutomationGraph, AutomationTriggerValue } from '@gym-saas/types';

export interface DefaultWorkflowDefinition {
  name: string;
  description: string;
  triggerType: AutomationTriggerValue;
  graph: AutomationGraph;
}

const graph = (
  action: AutomationGraph['nodes'][number],
  actionName: string,
): AutomationGraph => ({
  version: 1,
  nodes: [
    { id: 'trigger', type: 'trigger', name: 'Event received', config: {} },
    { id: action.id, type: action.type, name: actionName, config: action.config },
  ],
  edges: [{ from: 'trigger', to: action.id, label: 'NEXT' }],
});

/**
 * Approved starter set. Defaults are installed per organization as PAUSED so
 * no outbound message is sent until an operator configures accounts/templates
 * and explicitly publishes the workflow.
 */
export const DEFAULT_WORKFLOWS: readonly DefaultWorkflowDefinition[] = [
  {
    name: 'Welcome new member',
    description: 'Email a welcome note when a member is created.',
    triggerType: 'member.created',
    graph: graph(
      {
        id: 'welcome_email', type: 'notification',
        config: {
          channel: 'EMAIL', purpose: 'UTILITY', recipientField: 'entity.email',
          subject: 'Welcome to the gym', htmlContent: '<p>Welcome aboard!</p>',
        },
      },
      'Send welcome email',
    ),
  },
  {
    name: 'Membership expiring reminder',
    description: 'Remind a member before their membership expires.',
    triggerType: 'membership.expiring',
    graph: graph(
      {
        id: 'expiry_whatsapp', type: 'notification',
        config: {
          channel: 'WHATSAPP', purpose: 'UTILITY', recipientField: 'member.phone',
          templateName: 'membership_expiry',
          templateVariables: { days: 'payload.daysUntilExpiry' },
        },
      },
      'Send expiry reminder',
    ),
  },
  {
    name: 'Membership expired follow-up',
    description: 'Ask an expired member to renew.',
    triggerType: 'membership.expired',
    graph: graph(
      {
        id: 'renewal_email', type: 'notification',
        config: {
          channel: 'EMAIL', purpose: 'UTILITY', recipientField: 'entity.email',
          subject: 'Your membership has expired', htmlContent: '<p>Renew today.</p>',
        },
      },
      'Send renewal email',
    ),
  },
  {
    name: 'Payment receipt',
    description: 'Email a receipt after a payment is captured.',
    triggerType: 'payment.received',
    graph: graph(
      {
        id: 'receipt_email', type: 'notification',
        config: {
          channel: 'EMAIL', purpose: 'UTILITY', recipientField: 'member.email',
          subject: 'Payment receipt', htmlContent: '<p>Thank you for your payment.</p>',
        },
      },
      'Send receipt',
    ),
  },
  {
    name: 'Failed payment follow-up task',
    description: 'Create a staff task when a payment fails.',
    triggerType: 'payment.failed',
    graph: graph(
      {
        id: 'retry_task', type: 'task',
        config: { title: 'Follow up on failed payment', dueHours: 24 },
      },
      'Create follow-up task',
    ),
  },
  {
    name: 'Invoice delivery',
    description: 'Email an invoice when it is issued.',
    triggerType: 'invoice.issued',
    graph: graph(
      {
        id: 'invoice_email', type: 'notification',
        config: {
          channel: 'EMAIL', purpose: 'UTILITY', recipientField: 'member.email',
          subject: 'Your invoice', htmlContent: '<p>Your invoice is ready.</p>',
        },
      },
      'Send invoice email',
    ),
  },
  {
    name: 'Refund confirmation',
    description: 'Confirm a completed refund by email.',
    triggerType: 'refund.completed',
    graph: graph(
      {
        id: 'refund_email', type: 'notification',
        config: {
          channel: 'EMAIL', purpose: 'UTILITY', recipientField: 'member.email',
          subject: 'Refund confirmation', htmlContent: '<p>Your refund has been processed.</p>',
        },
      },
      'Send refund confirmation',
    ),
  },
  {
    name: 'Inactivity alert',
    description: 'Create a staff task when member inactivity is detected.',
    triggerType: 'attendance.inactivity_detected',
    graph: graph(
      {
        id: 'inactivity_task', type: 'task',
        config: { title: 'Check in on inactive member', dueHours: 48 },
      },
      'Create inactivity task',
    ),
  },
  {
    name: 'Enquiry follow-up reminder',
    description: 'Remind staff when an enquiry follow-up is due.',
    triggerType: 'enquiry.followup_due',
    graph: graph(
      {
        id: 'followup_task', type: 'task',
        config: { title: 'Follow up on enquiry', dueHours: 12 },
      },
      'Create follow-up task',
    ),
  },
  {
    name: 'Converted enquiry welcome',
    description: 'Welcome a member after an enquiry converts.',
    triggerType: 'enquiry.converted',
    graph: graph(
      {
        id: 'converted_email', type: 'notification',
        config: {
          channel: 'EMAIL', purpose: 'UTILITY', recipientField: 'member.email',
          subject: 'Welcome to the gym', htmlContent: '<p>We are glad you joined.</p>',
        },
      },
      'Send welcome email',
    ),
  },
];
