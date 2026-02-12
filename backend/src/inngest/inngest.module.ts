import { Module } from '@nestjs/common';
import { InngestController } from './inngest.controller';
import { InngestService } from './inngest.service';
import { AgentModule } from 'src/agent/agent.module';
import { ToolsModule } from 'src/tools/tools.module';
import { GraphService } from 'src/tools/graph.service';


@Module({
  imports: [AgentModule, ToolsModule],
  controllers: [InngestController],
  providers: [InngestService, GraphService],
  exports: [InngestService],
})
export class InngestModule {}
