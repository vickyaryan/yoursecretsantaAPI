import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';

export async function createUnifiedBackend() {
  const expressApp = express();
  const adapter = new ExpressAdapter(expressApp);

  const app = await NestFactory.create(AppModule, adapter, {
    rawBody: true,
    bufferLogs: true,
  });

  const config = app.get(ConfigService);
  const apiPrefix = config.get<string>('apiPrefix') || 'api/v1';
  const corsOrigins = config.get<string[]>('corsOrigins') || ['*'];

  app.setGlobalPrefix(apiPrefix);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.enableCors({
    origin: corsOrigins.includes('*') ? true : corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.enableShutdownHooks();

  if (process.env.VERCEL !== '1') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('YourSecretSanta E-Commerce API')
      .setDescription(
        'Unified production REST API for YourSecretSanta luxury Indian gifting platform',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  await app.init();

  expressApp.get('/', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'YourSecretSantaAPI',
      health: `/${apiPrefix}/health`,
      docs: '/api/docs',
    });
  });

  return { app, expressApp, apiPrefix };
}
