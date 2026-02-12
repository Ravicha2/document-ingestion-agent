import { inngestClient } from "../inngest.client";
import { AgentService } from "src/agent/agent.service";
import { ToolsService } from "src/tools/tools.service";
import { getChannelId } from "../realtime";

// Utility to split an array of IDs into smaller batches
const batchArray = (arr: string[], size: number) => 
    Array.from({ length: Math.ceil(arr.length / size) }, (v, i) =>
        arr.slice(i * size, i * size + size)
    );

export const createIngestionOrchestrator = (
    agentService: AgentService,
    toolsService: ToolsService
) => {
    return inngestClient.createFunction(
        { id: "agent-rag-orchestrator" },
        { event: "app/pdf.uploaded" },
        async ({ event, step, publish }) => {
            const { filePath, runId } = event.data;
            const channelName = getChannelId(runId);

            // 1. Run Agent to Extract Text (Load & Split)
            const extractionResult = await step.run("extract-chunks", async () => {
                await publish({
                    channel: channelName,
                    topic: "progress",
                    data: { status: "PROCESSING", action: "SPLITTING",message: "Parsing PDF...", percent: 10 }
                });
                
                return await agentService.run(filePath);
            });

            const rawChunks = extractionResult.chunks || [];
            if (rawChunks.length === 0) {
                 return { success: false, message: "No text found in PDF" };
            }

            // 2. Save Initial Chunks to DB (Text only, Embedding is NULL)
            const chunkIds = await step.run("save-initial-chunks", async () => {
                const ids = await toolsService.saveInitChunks(rawChunks, runId, filePath);
                return ids;
            });

            // 3. Create Batches
            const BATCH_SIZE = 10; 
            const idBatches = batchArray(chunkIds, BATCH_SIZE);

            const events = idBatches.flatMap((batchOfIds, index) => {
                const payload = {
                  runId, 
                  chunkIds: batchOfIds, 
                  batchIndex: index,
                  totalBatches: idBatches.length,
                  channelName 
                };
              
                return [
                  {
                    name: "app/rag.process_vector_batch",
                    data: payload
                  },
                  {
                    name: "app/rag.process_graph_batch",
                    data: payload
                  }
                ];
              });
            // 5. Notify Client of "Queued" Status
            await step.sendEvent("dispatch-parallel-jobs", events);

            // 5. Notify Client
            await publish({
                channel: channelName,
                topic: "progress",
                data: {
                    status: "PROCESSING",
                    action: "Splitting",
                    message: `Queued ${idBatches.length} parallel embedding jobs...`,
                    percent: 30 
                }
            });

            return { 
                success: true, 
                totalChunks: chunkIds.length, 
                batches: idBatches.length, 
                jobsCreated: events.length 
            };
        }
    );
};