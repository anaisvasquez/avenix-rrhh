import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { config } from './config';
import { DB } from './common/nest';
import { Db } from './db/db';
import { migrate } from './db/migrate';

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error', 'warn', 'log'], bodyParser: false });
  // 1 MB alcanza para la foto de perfil (data URL); el resto de las solicitudes son mucho más chicas.
  app.useBodyParser('json', { limit: '1mb' });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigins, credentials: true });
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  // Mantiene la base al día al arrancar (en Azure lo hará el job de Flyway).
  const aplicadas = await migrate(app.get<Db>(DB));
  if (aplicadas.length) console.log(`Migraciones aplicadas: ${aplicadas.join(', ')}`);

  app.enableShutdownHooks(['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']);
  await app.listen(config.port);
  console.log(`AVENIX API en http://localhost:${config.port}/api`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
