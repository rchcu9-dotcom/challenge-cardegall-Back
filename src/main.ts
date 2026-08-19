import './env';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import type { Application } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  (app.getHttpAdapter().getInstance() as Application).set('trust proxy', 1);

  app.use(helmet());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const envOrigins = process.env.CORS_ORIGINS;
  const defaultOrigins = ['http://localhost:5183'];

  const origins = envOrigins
    ? envOrigins
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    : defaultOrigins;

  app.enableCors({ origin: origins });

  await app.listen(process.env.PORT ?? 3010);
}

void bootstrap().catch((err) => {
  console.error('Fatal bootstrap error', err);
});
