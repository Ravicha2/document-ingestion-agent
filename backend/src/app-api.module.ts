/*
Backend module handling file ingestion, frontend request Database READ ,and sending event to Inngest
*/

import { Module } from '@nestjs/common';
import { SharedModule } from './shared/shared.module';
import { IngestFileController } from './ingest-file/ingest-file.controller';
import { InngestService } from './inngest/inngest.service'; // Needed to SEND events
import { ToolsModule } from './tools/tools.module';

@Module({
  imports: [SharedModule, ToolsModule],
  controllers: [IngestFileController], // Endpoints: Upload, Token
  providers: [InngestService], 
})
export class ApiAppModule {}