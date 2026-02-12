import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';


@Injectable()
export class AgeGraphService implements OnModuleInit, OnModuleDestroy {
    private pool: Pool;
    private readonly GRAPH_NAME = 'graph_rag';
    constructor() {
        // Use the connection string from environment variables
        this.pool = new Pool({
            connectionString: process.env.GRAPH_DATABASE_URL,
        });
    }

    async onModuleInit() {
        const client = await this.pool.connect();
        try {
            await client.query(`CREATE EXTENSION IF NOT EXISTS age;`);
            await client.query(`LOAD 'age';`);
            await client.query(`SET search_path = ag_catalog, "$user", public;`);

            const checkGraph = await client.query(
                `SELECT * FROM ag_catalog.ag_graph WHERE name = $1`, 
                [this.GRAPH_NAME]
            );

            if (checkGraph.rowCount === 0) {
                await client.query(`SELECT create_graph($1);`, [this.GRAPH_NAME]);
                console.log(`[AgeService] Graph '${this.GRAPH_NAME}' created.`);
            }
            console.log('[AgeService] Connected to Apache AGE via Pool');
        } catch (e) {
            console.error("❌ [AgeService] Connection Failed", e);
        } finally {
            client.release();
        }
    }

    async onModuleDestroy() {
        await this.pool.end();
    }

    private async executeCypher(client: PoolClient, cypher: string, params: any = {}) {
        const wrappedQuery = `
            SELECT * FROM cypher('${this.GRAPH_NAME}', $$
                ${cypher}
            $$, $1) as (v agtype);
        `;
        return await client.query(wrappedQuery, [JSON.stringify(params)]);
    }

    async getActiveVocabulary(): Promise<string[]> {
        const client = await this.pool.connect();
        try {
            await client.query(`LOAD 'age';`);
            await client.query(`SET search_path = ag_catalog, "$user", public;`);

            const baseLabels = [
                "INCLUDES", "CAUSES", "REQUIRE", "LIVES_IN", 
                "TIMESTAMPED_AT", "HOSTED_BY", "WORKS_FOR", "OPPOSE", "IS_A"
            ];

            const query = `
                SELECT * FROM cypher('${this.GRAPH_NAME}', $$
                    MATCH ()-[r]->() 
                    RETURN type(r), count(r)
                    ORDER BY count(r) DESC 
                    LIMIT 27
                $$) as (rel_type agtype, freq agtype);
            `;

            const result = await client.query(query);

            const existingTypes = result.rows.map(row => {
                let typeVal = row.rel_type;
                if (typeof typeVal === 'string') {
                    typeVal = typeVal.replace(/^"|"$/g, '');
                }
                return typeVal;
            });

            const vocabulary = new Set([...baseLabels, ...existingTypes]);
            return Array.from(vocabulary);

        } catch (e) {
            console.warn("[AgeService] Could not fetch vocabulary. Using defaults.");
            return ["INCLUDES", "CAUSES", "REQUIRE", "LIVES_IN", "IS_A"];
        } finally {
            client.release();
        }
    }

    async insertGraphData(data: { chunkId: string; nodes: any[]; relationships: any[] }) {
        if ((!data.nodes?.length) && (!data.relationships?.length)) return;

        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(`LOAD 'age';`);
            await client.query(`SET search_path = ag_catalog, "$user", public;`);

            if (data.nodes.length > 0) {
                const nodeQuery = `
                    UNWIND $nodes AS n
                    MERGE (node:Entity { name: n.name })
                    SET
                        node.type = n.type,
                        node.chunkIds = CASE                                                    
                            WHEN node.chunkIds IS NULL THEN [$chunkId]                          
                            WHEN NOT $chunkId IN node.chunkIds THEN node.chunkIds + $chunkId    
                            ELSE node.chunkIds                                                  
                        END
                    SET node.referenced_chunks = size(node.chunkIds)
                `;
                await this.executeCypher(client, nodeQuery, { 
                    nodes: data.nodes, 
                    chunkId: data.chunkId 
                });
            }

            const relsByType = data.relationships.reduce((acc, rel) => {
                if (!acc[rel.type]) acc[rel.type] = [];
                acc[rel.type].push(rel);
                return acc;
            }, {} as Record<string, any[]>);
            
            for (const [type ,rels] of Object.entries(relsByType)) {
                const safeType = type.replace("/[^a-zA-Z0-9_]","");

                const relQuery = `
                UNWIND $rels AS r
                MATCH (from:Entity {name: r.from})
                MATCH (to:Entity {name: r.to})
                MERGE (from)-[rel:${safeType}]->(to)
                SET
                    rel.chunkIds = CASE
                        WHEN rel.chunkIds IS NULL THEN [$chunkId]
                        WHEN NOT $chunkId IN rel.chunkIds THEN rel.chunkIds + $chunkId
                        ELSE rel.chunkIds
                    END,
                    rel.referenced_chunks = size(
                        CASE
                          WHEN rel.chunkIds IS NULL THEN [$chunkId]
                          WHEN NOT $chunkId IN rel.chunkIds THEN rel.chunkIds + $chunkId
                          ELSE rel.chunkIds
                        END
                      )
                `;

                await this.executeCypher(client, relQuery, { 
                    rels: rels, 
                    chunkId: data.chunkId 
                });
            }

            await client.query('COMMIT');
            console.log(`[AgeService] Inserted chunk ${data.chunkId}`);
        } catch (e) {
            await client.query('ROLLBACK');
            console.error(`[AgeService] Insert Failed for chunk ${data.chunkId}`, e);
            throw e;
        } finally {
            client.release();
        }
    }
}