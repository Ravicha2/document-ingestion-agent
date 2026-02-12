// import { Module } from '@nestjs/common';
// import { ConfigModule } from '@nestjs/config'
// import { AppController } from './app.controller';
// import { AppService } from './app.service';
// import { InngestModule } from './inngest/inngest.module';
// import { TestController } from './test/test.controller';
// import { LlmModule } from './llm/llm.module';
// import { ToolsService } from './tools/tools.service';
// import { ToolsModule } from './tools/tools.module';
// import { AgentService } from './agent/agent.service';
// import { AgentModule } from './agent/agent.module';
// import { IngestFileController } from './ingest-file/ingest-file.controller';
// import { SharedModule } from './shared/shared.module';
// import { AppApiModule } from './app-api.module';

// @Module({
//   imports: [
//     ConfigModule.forRoot({
//       isGlobal: true,
//       envFilePath: '.env',
//     }),
//     InngestModule,
//     LlmModule,
//     ToolsModule,
//     AgentModule,
//     SharedModule,
//     AppApiModule
//   ],
//   controllers: [AppController, TestController, IngestFileController],
//   providers: [AppService, ToolsService, AgentService],
// })
// export class AppModule {}
