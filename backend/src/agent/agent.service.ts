import { Injectable } from '@nestjs/common';
import { StateGraph, END, START } from '@langchain/langgraph';
import { ProgressCallback, ToolsService } from 'src/tools/tools.service';
import { AgentState } from './state';
import { PDFLoader } from '@langchain/community/document_loaders/fs/pdf';

@Injectable()
export class AgentService {
    constructor(private readonly toolsService: ToolsService) {}

    public buildGraph(onProgress?: ProgressCallback) {
        const graph = new StateGraph(AgentState)
        .addNode("load_pdf", async (state) => {
            if(onProgress) await onProgress("Loading PDF", 6);

            const loader = new PDFLoader(state.filePath);
            const docs = await loader.load();

            if(onProgress) await onProgress("Loading PDF", 10);

            return { rawDocs: docs, status: "PDF Loaded" };
        })
        .addNode("split_text", async (state) => {
            const chunks = await this.toolsService.splitPdfPage(
                state.rawDocs,
                onProgress
                );
            return { chunks, status: "Text Splitted, Ready fo Batching" };
        });
        
        graph.addEdge(START, "load_pdf");
        graph.addEdge("load_pdf", "split_text");
        graph.addEdge("split_text", END);

        return graph.compile()
    }

    async run(filePath: string, onProgress?: ProgressCallback) {
        const graph = this.buildGraph(onProgress);
        return await graph.invoke({ filePath });
    }
}
