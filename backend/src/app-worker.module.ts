/*
Backend module handling AI workload, Heavy lifting ,database WRITE, and Inngest step execution
*/

import { Module } from '@nestjs/common';
import { SharedModule } from './shared/shared.module';
import { AgentModule } from './agent/agent.module';
import { ToolsModule } from './tools/tools.module';
import { InngestController } from './inngest/inngest.controller'; // for /api/inngest
import { LlmModule } from './llm/llm.module';

@Module({
    imports: [
        SharedModule, 
        AgentModule, 
        ToolsModule,
        LlmModule
    ],
    controllers: [InngestController],
})
export class AppWorkerModule {}
