import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { MailModule } from '../mail/mail.module';
import { GoogleAuthService } from './google-auth.service';
import { OtpService } from './otp.service';
import { WhatsAppAuthClient } from './whatsapp-auth.client';

/** Not wired into AppModule yet; the parent session owns controller wiring. */
@Module({
  imports: [AuditModule, MailModule],
  providers: [OtpService, WhatsAppAuthClient, GoogleAuthService],
  exports: [OtpService, WhatsAppAuthClient, GoogleAuthService],
})
export class OtpModule {}
