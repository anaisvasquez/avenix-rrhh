import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthController } from './auth/auth';
import { DbModule, Publica, SesionGuard } from './common/nest';
import { CertificadosController, DocumentosController, MisLiquidacionesController } from './colaborador/documentos';
import { MarcajesController } from './colaborador/marcajes';
import { MeController } from './colaborador/me';
import { SolicitudesController } from './colaborador/solicitudes';
import {
  AdminDocumentosController, AdminLiquidacionesController, AdminMarcajesController, AdminSolicitudesController,
  CatalogosController, DashboardController, EmpleadosController,
} from './admin/admin';
import { AdminEncuestasController, EncuestasController } from './encuestas/encuestas';
import { AdminCapacitacionesController, CapacitacionesController } from './encuestas/capacitaciones';
import { AdminDesempenoController, DesempenoController } from './desempeno/desempeno';
import { AdminMensajesController, MensajesController } from './mensajes/mensajes';
import { AdminEvaluacionesController } from './evaluaciones/evaluaciones';

@Controller('salud')
class SaludController {
  @Publica()
  @Get()
  ok() {
    return { ok: true, app: 'AVENIX API', hora: new Date().toISOString() };
  }
}

@Module({
  imports: [DbModule],
  controllers: [
    SaludController, AuthController,
    MeController, MarcajesController, SolicitudesController, DocumentosController, MisLiquidacionesController, CertificadosController,
    DashboardController, EmpleadosController, AdminMarcajesController, AdminSolicitudesController, AdminDocumentosController,
    AdminLiquidacionesController, CatalogosController,
    EncuestasController, CapacitacionesController, AdminEncuestasController, AdminCapacitacionesController,
    DesempenoController, AdminDesempenoController,
    MensajesController, AdminMensajesController, AdminEvaluacionesController,
  ],
  providers: [{ provide: APP_GUARD, useClass: SesionGuard }],
})
export class AppModule {}
