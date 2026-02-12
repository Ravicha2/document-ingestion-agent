import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import neo4j, { Driver, Session } from 'neo4j-driver';
import { AzureChatOpenAI } from "@langchain/openai";
import { z } from "zod";


@Injectable()
export class GraphService implements OnModuleInit, OnModuleDestroy {
    private driver: Driver;
    
    constructor(@Optional() private readonly llm: AzureChatOpenAI) {
        this.driver = neo4j.driver(
          'bolt://neo4j_docker:7687',
          neo4j.auth.basic('neo4j', 'password') 
        );
    }

    async onModuleInit() {
        if (!this.llm) {
            console.warn("⚠️ [GraphService] LLM is null. Graph extraction will fail if called.");
        }
        try {
            await this.driver.verifyConnectivity();
            console.log('[GraphService] Connected to Neo4j');
            
            const session = this.driver.session();
            try {
                await session.executeWrite(async transaction => {
                    await transaction.run(`CREATE CONSTRAINT FOR (e:Entity) REQUIRE e.name IS UNIQUE`);
                });
            } catch (e) { /* Ignore if already exists */ } 
            finally { await session.close(); }
        } catch (e) {
            console.error("❌ [GraphService] Neo4j Connection Failed", e);
        }
    }
    async onModuleDestroy() {
        await this.driver.close();
    }

    private async getActiveVocabulary(): Promise<string[]> {
        const session = this.driver.session();
        try {
            const baseLabel = [
                "INCLUDES", 
                "CAUSES", 
                "REQUIRE",
                "LIVES_IN", 
                "TIMESTAMPED_AT", 
                "HOSTED_BY", 
                "WORKS_FOR",
                "OPPOSE",
                "IS_A"
            ];
            const result = await session.run(`
                MATCH ()-[r]->() 
                RETURN DISTINCT type(r) AS type, count(r) AS freq
                ORDER BY freq DESC 
                LIMIT 27
            `);

            const existingTypes = result.records.map(row => row.get("type"));
            const vocabulary = new Set([baseLabel, ...existingTypes]);
        
            return Array.from(vocabulary);
        } finally {
            await session.close();
        }
    }

    async textToGraph(chunkId: string, text: string) {
        if (!this.llm) throw new Error("LLM not Init");

        const activeLabels = await this.getActiveVocabulary(); // get 20 most frequently used relationship types

        const schema = z.object({
            nodes: z.array(z.object({
                name: z.string().describe("The unique name of the entity"),
                type: z.string().describe("The type of entity (e.g. Person, Technology, Company)"),
                // properties: z.record(z.string()).describe("Additional description summarise the node")
            })),
            relationships: z.array(z.object({
                from: z.string().describe("Name of the source entity"),
                to: z.string().describe("Name of the target entity"),
                type: z.string().describe("The relationship type (e.g. USES, DEVELOPED_BY, MENTIONS)"),
                // properties: z.record(z.string()).describe("Additional description summarise the node")
            })),
        });

        const systemPrompt = `
### Knowledge Graph Extraction Specialist
Your task is to extract entities and relationships from the provided text.

### Existing Taxonomy (Preferred Labels)
To maintain consistency, Prioritize using these existing relationship types if they fit the context:
PREFERRED LABELS: [${activeLabels.join(", ")}].

### Extraction Rules:
1. **Nodes:** Identify unique entities (Name, Type).
2. **Relationships:** Identify interactions. 
3. **Format:** Use UPPER_SNAKE_CASE for relationship types.
4. **Consistency:** If a relationship is similar to one in the 'Preferred Labels' list, use the existing one. Only create a new label if no existing type accurately describes the interaction.
`;

        const structuredLLM = this.llm.withStructuredOutput(schema);
        try {
            const result = await structuredLLM.invoke([
                ["system", systemPrompt],
                ["human", `Extract from: "${text}"`]
            ]);
            return { chunkId, ...result };
        } catch (error) {
            console.error(`[GraphService] Extraction error`, error);
            return { chunkId, nodes: [], relationships: [] };
        }
    }

    async insertGraphData(data: { chunkId: string; nodes: any[]; relationships: any[] }) {
        if ((!data.nodes || data.nodes.length === 0) && (!data.relationships || data.relationships.length === 0)) {
            return;
        }

        const sortedRels = [...(data.relationships || [])].sort((a, b) => { // we insert relationships in alphabetical order, this is to prevent deadlock
            const keyA = `${a.from}-${a.to}`; 
            const keyB = `${b.from}-${b.to}`;
            return keyA.localeCompare(keyB);
        });

        const session = this.driver.session();

        try {
            await session.executeWrite(async tx => {
                if (data.nodes.length > 0) {
                    const nodeQuery = `
                    UNWIND $nodes AS n                      // take a list of nodes ($nodes) passed in as n
                    MERGE (node:Entity { name: n.name })    // find or create node labelled Entity and matched name property
                    ON CREATE SET                           // if not found, create
                        node.type = n.type,
                        node.chunkIds = [$chunkId]
                    ON MATCH SET                            // if found
                        node.chunkIds = CASE 
                            WHEN $chunkId IN node.chunkIds THEN node.chunkIds   // chunkIds added
                            ELSE node.chunkIds + $chunkId                       // else append chunkId
                        END
                    SET node.referenced_chunks = size(node.chunkIds)
                    SET node += coalesce(n.properties, {})
                    `;

                    await tx.run(nodeQuery, {
                        nodes: data.nodes, 
                        chunkId: data.chunkId
                    });
                }

                if (sortedRels.length > 0) {
                    const relQuery = `
                    UNWIND $rels AS r
                    MATCH (from:Entity {name: r.from})
                    MATCH (to:Entity {name: r.to})
                
                    WITH from, to, r
                    ORDER BY r.from, r.to 
                    SET from._lock = timestamp(), to._lock = timestamp() // force write lock on nodes to avoid deadlock
                    WITH from, to, r
                    CALL apoc.merge.relationship(from, r.type, {}, {}, to, {}) YIELD rel

                    SET rel.chunkIds = apoc.coll.toSet(coalesce(rel.chunkIds, []) + $chunkId)
                    SET rel.referenced_chunks = size(rel.chunkIds)
                    SET rel += coalesce(r.properties, {})
                    `;
        
                    await tx.run(relQuery, { 
                        rels: data.relationships,
                        chunkId: data.chunkId
                    });
                }
            });

            console.log(`[GraphService] Chunk ${data.chunkId} insertion completed Completed`);
            console.log(`[GraphService] Inserted ${data.nodes.length} nodes and ${data.relationships.length} edges`);
        } catch (e) {
            console.error(`[GraphService] DB Insert Failed for chunk ${data.chunkId}`, e);
            throw e;
        } finally {
          await session.close();
        }
    }

    async deleteChunksFromGraph(chunkIds: string[]) {
        const session = this.driver.session();
        try {
            await session.executeWrite(async tx => {
                // Step 1: Handle Relationships
                // Filter the array to remove the deleted chunkIds. 
                // If the resulting array is empty, delete the relationship.
                const relQuery = `
                    MATCH ()-[r]-()
                    WHERE ANY(id IN r.chunkIds WHERE id IN $chunkIds)               // any relationship contain chunkIds
                    
                    WITH r, 
                        [id IN r.chunkIds WHERE NOT id IN $chunkIds] AS newChunks   // newChunks excluded target deleting chunk
                    
                    // Update weight and list
                    SET r.chunkIds = newChunks
                    SET r.referenced_chunks = size(newChunks)
                    
                    WITH r
                    WHERE r.referenced_chunks = 0
                    DELETE r
                `;
    
                // Step 2: Handle Nodes
                // Same logic: filter the array, then delete the node if it's "orphaned"
                const nodeQuery = `
                    UNWIND $chunkIds AS targetId
                    MATCH (n:Entity)
                    WHERE targetId IN n.chunkIds
                    SET n.chunkIds = [id IN n.chunkIds WHERE NOT id IN $chunkIds]
                    SET n.referenced_chunks = size(n.chunkIds)
                    WITH n
                    WHERE n.referenced_chunks = 0
                    DETACH DELETE n
                `;
    
                await tx.run(relQuery, { chunkIds });
                await tx.run(nodeQuery, { chunkIds });
            });
            console.log(`[GraphService] Cleaned up graph for ${chunkIds.length} chunks`);
        } catch (e) {
            console.error("❌ [GraphService] Deletion Failed", e);
            throw e;
        } finally {
            await session.close();
        }
    }
}