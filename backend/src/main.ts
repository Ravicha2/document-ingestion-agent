import { NestFactory } from '@nestjs/core';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { json, urlencoded } from 'express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppWorkerModule } from './app-worker.module';
import { ApiAppModule } from './app-api.module';

async function bootstrap() {
  const appRole = process.env.APP_ROLE || 'api';
  let app: INestApplication;

  switch (appRole) {
    case 'worker': {
      console.log('🤖 Starting in WORKER mode...');
      
      app = await NestFactory.create(AppWorkerModule, { 
        bodyParser: false 
      });

      app.use(json({ 
        limit: '50mb',
        verify: (req: any, res, buf) => {
          req.rawBody = buf;
        }
      }));
      app.use(urlencoded({ extended: true, limit: '50mb' }));

      // 3. Start Server
      const port = process.env.WORKER_PORT || 3001;
      await app.listen(port, '0.0.0.0');
      console.log(`app_${appRole} running on: ${await app.getUrl()}`);
      break;
    }

    case 'api': {
      console.log('👩‍✈️ Starting in API mode...');
      
      app = await NestFactory.create(ApiAppModule, { bodyParser: false }); 

      app.use(json({ limit: '50mb' })); 
      app.use(urlencoded({ extended: true, limit: '50mb' }));

      app.enableCors({
        origin: 'http://localhost:5173',
        methods: 'GET,HEAD,PUT,POST,PATCH,DELETE', 
        credentials: true,
      });
    
      // 3. Swagger
      const config = new DocumentBuilder()
        .setTitle('Inngest PoC API')
        .setDescription('The demonstration of Inngest concept API description')
        .build();
      const document = SwaggerModule.createDocument(app, config);
      SwaggerModule.setup('api', app, document);
    
      const port = process.env.API_PORT || 3000;
      await app.listen(port, '0.0.0.0');
      console.log(`app_${appRole} running on: ${await app.getUrl()}`);
      break;
    }
  }
}
bootstrap();