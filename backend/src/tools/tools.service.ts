import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AzureOpenAIEmbeddings } from '@langchain/openai';
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { Document } from "@langchain/core/documents";
import { Pool } from 'pg';
import { GraphService } from './graph.service';
import * as path from 'path';

export type ProgressCallback = (action:string, percent: number) => Promise<void>;

@Injectable()
export class ToolsService implements OnModuleInit, OnModuleDestroy{

    private dbPool: Pool;
    private readonly tableName = "rag_documents";

    constructor(
        private readonly embeddings: AzureOpenAIEmbeddings,
        private readonly graphService: GraphService,
        ) {
        this.dbPool = new Pool({
            connectionString: process.env.VECTOR_DATABASE_URL
        });
    }

    async onModuleInit() {
        const client = await this.dbPool.connect();
        // pgvector init
        try {
            try {
                await client.query('CREATE EXTENSION IF NOT EXISTS vector');
            } catch (e) {
                if (e.code !== '23505') throw e; 
            }

            await client.query(`
                CREATE TABLE IF NOT EXISTS ${this.tableName} (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    content text,
                    metadata jsonb,
                    embedding vector(1536) -- 1536 for for Azure OpenAI embedding small
                );
            `);

            console.log(`[ToolsService] Table '${this.tableName}' is ready.`);

        } catch (error) {
            console.error("[ToolsService] Initialization failed", error);
        } finally {
            client.release();
        }
    }
    async onModuleDestroy() {
        await this.dbPool.end();
    }

    async splitPdfPage(pages: Document[], onProgress?: ProgressCallback): Promise<Document[]> {
        const splitter = new RecursiveCharacterTextSplitter({
            chunkSize: 1000,
            chunkOverlap: 200,
        });

        let allChunks: Document[] = [];
        const total = pages.length;

        for (let i = 0; i < total; i++) {
            const pageChunks = await splitter.splitDocuments([pages[i]]);
            allChunks = allChunks.concat(pageChunks);

            if (onProgress) {
                const percent = Math.round(((i + 1)/total) * 30) + 10;
                await onProgress("Splitting", percent);
            }
        }
        console.log(`[ToolsService] Chunking completed, there are ${allChunks.length} chunks in total`)
        return allChunks;
    }

    async saveInitChunks(documents: Document[], runId: string, filePath:string): Promise<string[]> {
        const client = await this.dbPool.connect();
        const fileName = path.basename(filePath);
        try {
            const ids: string[] = [];
            
            const query = `
                INSERT INTO ${this.tableName} (content, metadata, embedding)
                VALUES ($1, $2, NULL)
                RETURNING id;
            `;
            for (const doc of documents) {
                const runIdWithMetadata ={ 
                    ...doc.metadata, 
                    runId: runId, 
                    fileName: fileName
                };
    
                const res = await client.query(query, [
                    doc.pageContent,
                    JSON.stringify(runIdWithMetadata)
                ]);
                ids.push(res.rows[0].id);
            }
            return ids;
        } finally {
            client.release();
        }
    }

    async deleteFile(filePath:string): Promise<void> {
        const client = await this.dbPool.connect();
        const fileName = path.basename(filePath); // Normalize input
        try {
            const findQuery = `
            SELECT id FROM ${this.tableName} 
            WHERE metadata->>'fileName' = $1
            `;
            const res = await client.query(findQuery, [fileName]);
            const chunkIds = res.rows.map(row => row.id);

            if (chunkIds.length === 0) {
                console.warn(`[ToolsService] No chunks found for file: ${fileName}`);
                return;
            }

            const deleteQuery = `DELETE FROM ${this.tableName} WHERE id = ANY($1)`;
            await this.graphService.deleteChunksFromGraph(chunkIds);
            console.log(`[ToolsService] Deleted ${chunkIds.length} chunks from Postgres`);
            await client.query(deleteQuery, [chunkIds]);
        } catch (error) {
            console.error(`[ToolsService] Failed to delete file ${fileName}`, error);
            throw error;
        } finally {
            client.release();
        }
    }

    async getChunksByIds(ids:string[]): Promise<Document[] & { id: string }[]> {
        const client = await this.dbPool.connect();
        try {
            const query = `SELECT id, content, metadata FROM ${this.tableName} where id = ANY($1)`;
            const res = await client.query(query, [ids]);

            return res.rows.map(row => {
                const doc = new Document({
                    pageContent: row.content,
                    metadata: row.metadata
                });

                (doc as any).id = row.id;
                return doc as any;
            });
        } finally {
            client.release();
        }
    }

    async embedAndUpdate(documents: (Document & { id: string })[]): Promise<void> {
        if (documents.length === 0) {
            console.log("⚠️ [ToolsService] No documents to embed.");
            return;
        }
        const client = await this.dbPool.connect();
        try {
            // 1. Parallelize Embedding (API Side)
            const text = documents.map(d => d.pageContent);
            const vectors = await this.embeddings.embedDocuments(text);
    
            // 2. Prepare Data for Bulk Update (DB Side)
            const ids = documents.map(d => d.id);
            // Ensure vectors are stringified for pgvector
            const vectorStrings = vectors.map(v => JSON.stringify(v));
    
            await client.query('BEGIN');
    
            // 3. Query
            const bulkUpdateQuery = `
                UPDATE ${this.tableName} as t
                SET embedding = v.embedding::vector
                FROM (
                    SELECT * FROM unnest($1::uuid[], $2::text[]) AS a(id, embedding)
                ) as v
                WHERE t.id = v.id
            `;
    
            await client.query(bulkUpdateQuery, [
                ids,           // $1: Array of IDs
                vectorStrings  // $2: Array of Vector Strings
            ]);
    
            await client.query('COMMIT');
        } catch (e) {
            await client.query('ROLLBACK');
            console.error("Bulk update failed", e);
            throw e;
        } finally {
            client.release();
        }
    }
}
