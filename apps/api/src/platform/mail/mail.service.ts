import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { AppConfigService } from '../config/config.service';

@Injectable()
export class MailService {
  private readonly logger = new Logger('MailService');
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: AppConfigService) {
    this.transporter = createTransport(config.values.SMTP_URL);
    this.from = config.values.MAIL_FROM;
  }

  async sendInvitation(to: string, organizationName: string, inviteUrl: string): Promise<void> {
    // Never log the token-bearing URL.
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: `You are invited to ${organizationName} on GYMIT`,
      text: `Accept your invitation: ${inviteUrl}\nThis link expires in 7 days.`,
      html: `<p>Accept your invitation to <strong>${escapeHtml(organizationName)}</strong>.</p><p><a href="${escapeHtml(inviteUrl)}">Accept invitation</a></p>`,
    });
    this.logger.debug(`Invitation email accepted for ${to.replace(/^(.).*@/, '$1***@')}`);
  }

  async sendMemberInvitation(to: string, organizationName: string, inviteUrl: string): Promise<void> {
    // The token-bearing URL is never logged.
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: `Your ${organizationName} member portal invitation`,
      text: `Set up your member portal: ${inviteUrl}\nThis link expires in 7 days.`,
      html: `<p>You have been invited to the <strong>${escapeHtml(organizationName)}</strong> member portal.</p><p><a href="${escapeHtml(inviteUrl)}">Set up your account</a></p><p>This link expires in 7 days.</p>`,
    });
    this.logger.debug(`Member invitation email accepted for ${to.replace(/^(.).*@/, '$1***@')}`);
  }

  async sendPasswordReset(to: string, resetUrl: string): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: 'Reset your GYMIT password',
      text: `Reset your password: ${resetUrl}\nThis link expires in 30 minutes.`,
      html: `<p><a href="${escapeHtml(resetUrl)}">Reset password</a></p><p>This link expires in 30 minutes.</p>`,
    });
    this.logger.debug(`Password reset email accepted for ${to.replace(/^(.).*@/, '$1***@')}`);
  }

  /** Short OTP template. The code is never logged; only a masked address is. */
  async sendEmailOtp(to: string, code: string, purpose: string): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to,
      subject: 'Your GYMIT verification code',
      text: `Your GYMIT verification code is ${code}.\nIt expires in 5 minutes. If you did not request it, ignore this email.`,
      html: `<p>Your GYMIT ${escapeHtml(purpose)} verification code is <strong>${escapeHtml(code)}</strong>.</p><p>It expires in 5 minutes. If you did not request it, ignore this email.</p>`,
    });
    this.logger.debug(`OTP email accepted for ${maskEmail(to)}`);
  }
}

const maskEmail = (value: string): string => value.replace(/^(.).*@/, '$1***@');

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => {
    const entities: Record<string, string> = {
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    };
    return entities[char] ?? char;
  });
