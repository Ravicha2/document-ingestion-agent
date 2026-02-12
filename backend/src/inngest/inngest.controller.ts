import { Controller, Post, Req, Res, HttpStatus, All } from '@nestjs/common';
import { serve } from 'inngest/express';
import { inngestClient } from './inngest.client';   
import { helloWorldFunction } from './functions/hello-world';
import { createIngestionOrchestrator } from './functions/ingestion';
import { createEmbeddingWorker } from './functions/embedding'; 
import { AgentService } from 'src/agent/agent.service';
import { ToolsService } from 'src/tools/tools.service';
import { createGraphWorker } from './functions/graph-worker';
import { GraphService } from 'src/tools/graph.service';
import { createDeletionWorker } from 'src/inngest/functions/deletions'
import { AgeGraphService } from 'src/tools/age.service';

@Controller('api/inngest') 
export class InngestController {

    constructor(
        private readonly agentService: AgentService, 
        private readonly toolsService: ToolsService,
        private readonly graphService: GraphService,
        private readonly ageGraphService: AgeGraphService,
    ) {}

    @All()
    async handleInngest(@Req() req:any, @Res() res:any) {

        if (process.env.APP_ROLE === 'worker') {
            
            const ragOrchestrator = createIngestionOrchestrator(
                this.agentService, 
                this.toolsService
            );

            const embedWorker = createEmbeddingWorker(
                this.toolsService
            );

            const graphWorker = createGraphWorker(
                this.toolsService,
                this.graphService,
                this.ageGraphService,
            )

            const deletionWorker = createDeletionWorker(this.toolsService);

            const handler = serve({
                client: inngestClient,
                functions: [
                    helloWorldFunction,
                    ragOrchestrator, 
                    embedWorker,
                    graphWorker,
                    deletionWorker,
                ],
            });
            return handler(req, res);
        } else {
            return res.status(HttpStatus.NOT_FOUND).json({ 
                message: "Inngest endpoint not available on this service",
                role: process.env.APP_ROLE 
            });
        }
    }
}