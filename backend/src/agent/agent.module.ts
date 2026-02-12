import { Module } from '@nestjs/common';
import { ToolsModule } from 'src/tools/tools.module';
import { AgentService } from './agent.service';
import { ToolsService } from 'src/tools/tools.service';
import { LlmModule } from 'src/llm/llm.module';

@Module({
    imports: [ToolsModule, LlmModule],
    providers: [AgentService, ToolsService, LlmModule],
    exports: [AgentService],
})
export class AgentModule {}
