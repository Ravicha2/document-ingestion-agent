import { Annotation, AnnotationRoot } from "@langchain/langgraph";
import { Document } from "langchain";

export const AgentState:any = Annotation.Root({
    filePath: Annotation<string>(),
    rawDocs: Annotation<Document[]>(),
    chunks: Annotation<Document[]>(),
    status: Annotation<string>(),
});