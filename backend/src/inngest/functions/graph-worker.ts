// src/inngest/functions/graph-worker.ts
import { inngestClient } from "../inngest.client";
import { ToolsService } from "../../tools/tools.service";
import { GraphService } from "../../tools/graph.service";
import { AgeGraphService } from "src/tools/age.service";

export const createGraphWorker = (
  toolsService: ToolsService,
  graphService: GraphService,
  ageGraphService: AgeGraphService,
) => {
  return inngestClient.createFunction(
    { 
        id: "agent-graph-extraction",
        // Concurrency Control: 
        concurrency: {
            limit: 5, 
        }
    },
    { event: "app/rag.process_graph_batch" },
    async ({ event, step }) => {
      const { chunkIds, batchIndex, totalBatches } = event.data;

      // 1. Fetch Text Content
      // We need the text to send to the LLM
      const chunks = await step.run("fetch-chunk-content", async () => {
        return await toolsService.getChunksByIds(chunkIds);
      });

      // 2. Process Batch
      // We loop sequentially to manage LLM Rate Limits effectively
      let processedCount = 0;
      
      for (const chunk of chunks) {
        await step.run(`process-graph-chunks`, async () => {
          // A. Extract (LLM)
          const graphData = await graphService.textToGraph(
              (chunk as any).id, 
              chunk.pageContent
          );

          // STEP B: Dual Write (Parallel)
          // We write to both DBs simultaneously.
          const results = await Promise.allSettled([
            graphService.insertGraphData(graphData),     // Write to Neo4j
            ageGraphService.insertGraphData(graphData)   // Write to AGE
          ]);

          if (results[0].status === 'rejected') {
            throw new Error(`Neo4j Insert Failed: ${results[0].reason}`);
          }
          if (results[1].status === 'rejected') {
            console.error(`⚠️ [AGE Warning] Insert failed for chunk ${chunk.id}`, results[1].reason);
            // Optional: throw results[1].reason; // Uncomment if you want strict consistency
          }
            
          processedCount++;
          return { 
            id: chunk.id, 
            nodes: graphData.nodes?.length || 0,
            neo4j: results[0].status,
            age: results[1].status
          };
        });
      }

      return { 
        status: "success", 
        batch: batchIndex + 1, // not yet usable
        total: totalBatches,   // not yet usable
        processed: processedCount // not yet usable
      };
    }
  );
};