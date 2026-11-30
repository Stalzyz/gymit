import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { configureApp } from './app.setup';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');

  try {
    // Raw bodies are required to verify Razorpay webhook signatures byte-for-byte.
    const app = await NestFactory.create(AppModule, { rawBody: true });
    const config = configureApp(app);

    app.enableShutdownHooks();

    const openApi = new DocumentBuilder()
      .setTitle('Gym SaaS API')
      .setDescription('Multi-tenant gym management API. Tenant selection is verified server-side.')
      .setVersion('1.0')
      .addCookieAuth('gym_access')
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, openApi));

    await app.listen(config.port, '0.0.0.0');
    logger.log(`API listening on port ${config.port} (/health, /metrics, /api/v1, /api/docs)`);
  } catch (error: unknown) {
    logger.error('API failed to start', error instanceof Error ? error.stack : String(error));
    process.exit(1);
  }
}

void bootstrap();
