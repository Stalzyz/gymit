import { Module } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { RequestIdInterceptor } from './request-id.interceptor';

@Module({ providers: [RequestIdInterceptor, AllExceptionsFilter] })
export class HttpModule {}
