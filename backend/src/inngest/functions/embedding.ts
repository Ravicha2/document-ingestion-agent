import { inngestClient } from "../inngest.client";
import { ToolsService } from "src/tools/tools.service";

export const createEmbeddingWorker = (ToolsService: ToolsService) => {
    return inngestClient.createFunction(
        {
            id: "agent-embed-worker",
            concurrency: {
                limit: 5 // max step run at the same time
            }
        },
        { event: "app/rag.process_vector_batch" },
        async ({ event, step, publish}) => {
            const { chunkIds, batchIndex, totalBatches, channelName } = event.data;

            const chunksToProcess = await step.run("fetch-chunks", async () => {
                return await ToolsService.getChunksByIds(chunkIds);
            });

            if (!chunksToProcess || chunksToProcess.length == 0) {
                return { success: false, message: "Chunk not found for Ids"};
            }

            await step.run("embed-and-update", async () => {
                await ToolsService.embedAndUpdate(chunksToProcess);
            });

            await publish({
                channel: channelName,
                topic: "progress",
                data: {
                    status: "PROCESSING",
                    message: `Embedded batch ${batchIndex + 1}`,
                    action: "Embedding",
                    totalBatches: totalBatches

                }
            });

            return {
                success: true,
                batchIndex,
                processedCount: chunksToProcess.length
            };
        }
    );
};