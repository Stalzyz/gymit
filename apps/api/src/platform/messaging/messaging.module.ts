import { Global, Module } from '@nestjs/common';
import { MessagingPolicyService } from './messaging-policy.service';

@Global()
@Module({ providers: [MessagingPolicyService], exports: [MessagingPolicyService] })
export class MessagingModule {}
