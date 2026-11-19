import './tz';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { useContainer } from 'class-validator';
import { HttpValidationPipe } from './common/pipes/http-validation.pipe';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);

  useContainer(app.select(AppModule), { fallbackOnErrors: true });

  const isProd = process.env.NODE_ENV === 'production';

  // Startup'da JWT secret'larni tekshirish (zaif/yo'q secret bilan ishga tushmaslik)
  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const value = process.env[key];
    if (!value || value.length < 32) {
      const msg = `${key} o'rnatilmagan yoki 32 belgidan qisqa`;
      if (isProd) throw new Error(msg);
      logger.warn(`⚠️  ${msg} (production'da ishga tushmaydi)`);
    }
  }

  app.use(helmet());

  const defaultOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:8081',
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://localhost',
    'http://127.0.0.1',
  ];
  app.enableCors({
    // CORS_ORIGINS=https://crm.klinika.uz,https://admin.klinika.uz
    origin: process.env.CORS_ORIGINS
      ? process.env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
      : defaultOrigins,
    credentials: true,
    // Frontend yuklab olingan fayl nomini o'qiy olishi uchun
    exposedHeaders: ['Content-Disposition'],
    // methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // allowedHeaders: ['Content-Type', 'Authorization', 'Cookie', 'Accept'],
  });

  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new HttpValidationPipe());
  app.useGlobalFilters(new PrismaExceptionFilter());
  app.useGlobalFilters(new HttpExceptionFilter());

  // Swagger faqat production bo'lmaganda (yoki SWAGGER_ENABLED=true)
  if (!isProd || process.env.SWAGGER_ENABLED === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Clinic API')
      .setVersion('0.1.0')
      .setDescription('Klinikani boshqarish tizimi API dokumentatsiyasi')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          in: 'header',
          description: 'JWT token kiriting (misol: Bearer eyJhbGciOiJIUzI1NiIs...)',
        },
        'bearer', // Barcha kontrollerlardagi @ApiBearerAuth() bilan mos ishlashi uchun
      )
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true, // Sahifa yangilanganda token saqlanadi
      },
    });
  }

  const port = process.env.PORT ?? 3000;
  await app.listen(port);

  logger.log(`🚀 Application is running on: http://localhost:${port}/api`);
  logger.log(`📖 Swagger documentation: http://localhost:${port}/docs`);
}
bootstrap();
