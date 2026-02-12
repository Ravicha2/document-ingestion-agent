# System Overview

This project implement an RAG agent with Event Driven Architecture using NestJS as the application framework, LangchainJS and LanggraphJS as agentic framework, and Inngest as the durable execution engine and orchestrator of the workflow.
The project also support graph ingestion which persisted through Neo4j(graph native database) and AGE(RDBMS with graph extension)

![Alt text](./assets/workflow.png)

# Getting Start

**Prerequisite**
- Docker Desktop
- set up env

### frontend env set up

```VITE_INNGEST_BASE_URL=http://localhost:9999```

### backend env set up

```
INNGEST_SIGNING_KEY=
INNGEST_EVENT_KEY=
INNGEST_BASE_URL=

VECTOR_DATABASE_URL=
DATABASE_URL=

AZURE_OPENAI_API_INSTANCE_NAME=
AZURE_OPENAI_API_DEPLOYMENT_NAME=
AZURE_OPENAI_API_KEY=
AZURE_OPENAI_API_VERSION=
AZURE_OPENAI_API_EMBEDDING_DEPLOYMENT_NAME=

APP_ROLE=worker
API_PORT=3000
WORKER_PORT=3001
```

## Front End

```sh
# from root of the project
cd frontend
npm install
```

After installation, run

```sh
npm run dev
```

## Back End

```sh
cd backend
docker-compose up -d
```

All backend logs can be shown with command

```sh
docker logs <container name>
```

# Workflow

## 0. create Clients, Functions, and Endpoint

- [Create Client](./backend/src/inngest/inngest.client.ts): use to config application, create function, and send event. `eventKey` should be provided for Auth, `middleware` is needed for realtime feature.
- [Create Functions](./backend/src/inngest/functions/ingestion.ts): These will be registered to inngest to be later called

   - id: function name (required)
   - event: event name (use as identifier to trigger function execution)

- [Create Endpoint](./backend/src/inngest/inngest.controller.ts): The channel where inngest will talk to backend conventionally set to `/api/inngest`

## 1. Handshake

![Alt text](./assets/step1.png)

1. Backend expose endpoint `/api/inngest`
2. Inngest server send POST request to exposed endpoint
3. Backend respond with client detail and functions via `serve()`. done at [inngest.controller](./backend/src/inngest/inngest.controller.ts)
4. function register at inngest and display on inngest dashboard (default port 8288)

**note** If start inngest server in production mode, namely `inngest start` instead of `inngest dev`, the polling feature will be disable. thus we need to sync app manually which can be done on dashboard on "app" page (first time build)

## 2. Front end generate event

![Alt text](./assets/step2.png)

1. Front end upload file to [`uploadPdf()`](./backend/src/ingest-file/ingest-file.controller.ts)
2. uuid generated and used as runId, which passed together with saved file path to [inngestService](./backend/src/inngest/inngest.service.ts)
3. `inngestClient.send()` will send event to inngest server which will be queued for execution.
4. `uploadPdf()` then return response back to front end with file upload successful and the runId for subscription.

## 3. Orchestration with Inngest

### 3.1 Event scheduling

1. After received the event, event immediately validated ,persisted ,and waiting to be call by runner (on Inngest)
2. Inngest match the event name with registered function then create function run with initial state.
3. For each step, Inngest callback to the backend to execute the exactly one step. persist output, raise error publish result,and retry state. steps execution can be found [here](./backend/src/inngest/functions/ingestion.ts)
4. Inngest manages retries, resumes paused runs, cancels executions, and records execution logs until completion.

### 3.2 Data Publishing

1. At each step of the execution inngest can broadcast the result using `publish()` through specific channel(job-${runId}) and topic(hard-coded to be 'progress')
2. After frontend get runId of the sent job (upload file). It request [backend](./backend/src/ingest-file/ingest-file.controller.ts) for token using received runId
3. backend then use input runId to get token of the channel and topics by below function. where **channel and topics** are required to get to the right socket.

```yaml
      getSubscriptionToken(inngestClient, {
                  channel: job-${runId},
                  topics: ["progress"],
            })
```

4. [Frontend](./frontend/src/ragSubscription.js) then use received token object which include **{channel, topics, key}** to subscribe to the websocket
5. After connection established. Frontend will received data object as defined in `publish()`. Some useful parameter included

   1. `latestData`: get last realtime.Message broadcasted on the websocket
   2. `connectionState / InngestSubscriptionState`: current state of the subscription

6. Frontend can then used those received data from subscription to render on [App.jsx](./frontend/src/App.jsx)

### 3.3 Concurrency with sendEvent()

As oppose to inngestClient.send(), [step.sendEvent()](https://www.inngest.com/docs/reference/functions/step-send-event) is used to send event from within the functions. This enable us to fan out many functions to run concurrently.

- For this poc, vector embedding and graph extraction will run 5 steps concurrently as defined in [graph-worker](./backend/src/inngest/functions/graph-worker.ts) ,and [embedding](./backend/src/inngest/functions/embedding.ts)

#### Embedding Workflow

![Alt text](./assets/step4.1.png)

#### Graph Extraction Workflow

![Alt text](./assets/step4.2.png)

# Configuration and Self-hosting

For ***inngest server*** to function properly, it needs 3 component in container

1. Inngest image

   1. main inngest function, by default can be access through **port 8288**(configurable)
   2. 2 modes for startup

      1. `npx inngest-cli@latest dev [-u http://localhost:3000/api/inngest]`

         1. -u will automatically sync inngest with the app
         2. Don't need Event key to work

      2. `inngest start`

         1. Strict Authentication (Event key needed)

   3. environment

      - `DATABASE_URL=postgres://inngest:password@db:5432/inngest?sslmode=disable`
      - `REDIS_URL=redis://redis:6379`
      - `INNGEST_EVENT_KEY`: customizable
      - `INNGEST_SIGNING_KEY`: generate via `openssl rand -hex 32`
      - `INNGEST_PORT`: configurable port

2. redis: for ephemeral tasks
3. db (SQLite or PostgreSQL): for persistence

#### Inngest Container

```yaml
inngest:
    image: inngest/inngest:latest
    container_name: inngest_server
    ports: ["9999:9999"]                                                         # bind port
    restart: always

    volumes:
      - ./inngest.json:/inngest.json

    environment:
      - DATABASE_URL=postgres://inngest:password@db:5432/inngest?sslmode=disable # Inngest_db
      - REDIS_URL=redis://redis:6379                                             # ingest_redis

      - INNGEST_EVENT_KEY=${INNGEST_EVENT_KEY}
      - INNGEST_SIGNING_KEY=${INNGEST_SIGNING_KEY}
      - INNGEST_PORT=9999                                                        # configurable port

    command: 
      - "inngest"
      - "start"
      - "--config"
      - "/inngest.json"
      - "--postgres-uri"                                                         # specify external db
      - "postgres://inngest:password@db:5432/inngest?sslmode=disable"
      - "--redis-uri"
      - "redis://redis:6379"                                                     # specify external db

    depends_on:
      - db
      - redis

  redis:
    image: redis:7-alpine
    container_name: inngest_redis
    volumes:
      - redis_data:/data

  db:
    image: postgres:15-alpine
    container_name: inngest_db
    environment:
      - POSTGRES_USER=inngest
      - POSTGRES_PASSWORD=password
      - POSTGRES_DB=inngest
    ports:
      - "5432:5432"
    volumes:
      - pg_data:/var/lib/postgresql/data
```

For ___frontend___, since the project use vite + react, the default websocket is port 5173.
This make frontend unable to talk to inngest as inngest will open websocket connection on its port (9999)
therefore, `.env ` is set on frontend with parameter `VITE_INNGEST_BASE_URL=http://localhost:9999` (INNGEST_BASE_URL with VITE prefix), internally convert to `INNGEST_BASE_URL`

# Architecture

## Front end

```sh
frontend
├── src
│   ├── App.css
│   ├── App.jsx
│   ├── assets
│   │   └── react.svg
│   ├── index.css
│   ├── main.jsx
│   └── ragSubscription.js
├── package.json
└── .env
```

### Design Rationale

- React + vite for fast and easy of use frontend implementation
- ragSubscription.js handle the streaming output from inngest. from getting a token to calculate the current status of the work.
- **NOTE** the status that it listened to in the current state is only the embedding. Discarding all graph extraction. Since graph extraction is only for demonstration and comparison between 2 approach (Neo4j vs AGE)

### .env

config Inngest base url with vite prefix, pick up and use by useInngestSubscription()

```sh
VITE_INNGEST_BASE_URL=http://localhost:9999 
```

### services and function

##### ragSubscription.js

* get token of the channel and topics

```js
const getRefreshedToken = useCallback(async () => {
    try {
        const res = await fetch(`http://localhost:3000/ingest-file/token/${runId}`)
        if (!res.ok) {
            console.error("Token fetch failed with status:", res.status);
            return null;
        }
        const data = await res.json();
        return data.token;
    } catch (err) {
        console.error("Token fetch error", err);
        return null;
    }
}, [runId]);
```

* get current state of topics and channel

```ts
const subscriptionOptions = useMemo(() => {
    return { 
        // token: getRefreshedToken, 
        refreshToken: getRefreshedToken, // fetch token from backend
        enabled: !!runId,     // enabled hook subscription based on runId existence
    }
}, [getRefreshedToken, runId]);
```

## Back end

```sh
backend/src
├── agent                                               # agent state and graph
│   ├── agent.module.ts
│   ├── agent.service.spec.ts
│   ├── agent.service.ts
│   └── state.ts
├── app-api.module.ts
├── app-worker.module.ts                                
├── app.controller.spec.ts                              # depreceated
├── app.controller.ts                                   # depreceated
├── app.module.ts                                       # depreceated
├── app.service.ts                                      # depreceated
├── ingest-file
│   ├── ingest-file.controller.spec.ts
│   └── ingest-file.controller.ts                       # upload file ,get runId ,and get subscription token
├── inngest                                             # inngest functionalities
│   ├── functions                                       # functions that is called by Inngest
│   │   ├── deletions.ts
│   │   ├── embedding.ts
│   │   ├── graph-worker.ts
│   │   ├── hello-world.ts
│   │   └── ingestion.ts
│   ├── inngest.client.ts                               # configuration of the client
│   ├── inngest.controller.spec.ts
│   ├── inngest.controller.ts                           # serve function to Inngest server
│   ├── inngest.module.ts
│   ├── inngest.service.spec.ts
│   ├── inngest.service.ts                              # function that will be called by frontend (or by agent in the future)
│   └── realtime.ts
├── llm
│   └── llm.module.ts                                   # LLM factory
├── main.ts
├── shared
│   └── shared.module.ts                                # bundling inngest module
├── test
│   ├── test.controller.spec.ts
│   └── test.controller.ts                              # swagger
└── tools
    ├── age.service.ts                                  # AGE graph functions
    ├── graph.service.ts                                # Neo4j graph functions
    ├── tools.module.ts
    ├── tools.service.spec.ts
    └── tools.service.ts                                # agent's tool
```

### Design Rationale

1. backend is separated into app-api and app-ai. To separate the concern, and make them scale independently to each other.
   - app-api handle request from frontend, send those request to inngest server, then wait for response.
   - app-ai handle AI functions such as chunking, embedding, graph extraction.

2. The use of langgraph here is only for demonstration purpose. The function itself can achieve the same behavior with langchain.
3. Neo4j and AGE do the same things. Get the extracted nodes and edges and put on the database. The purpose are to observe the implementation of both graph databases.
4. Inngest ,in this case, is work as an orchestrator. This ensure deterministic. therefore teh other features like durable execution can be tested easily.

### App building

#### Backend app dockerfile

```dockerfile
FROM node:18-alpine AS builder

WORKDIR /app

COPY package*.json ./
COPY tsconfig*.json ./

RUN npm ci

COPY src ./src

RUN npm run build

FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci --only=production

COPY --from=builder /app/dist ./dist

EXPOSE 3000

CMD ["node", "dist/main.js"]
```

### services and function

#### tools/

- tools used by agent, with callBack to track progress
   - text splitting
   - text embedding

```ts
// tool.service.ts
async splitPdfPage(pages: Document[], onProgress?: ProgressCallback): Promise<Document[]> {
        const splitter = new RecursiveCharacterTextSplitter({...});
        
        const total = pages.length;

        for (let i = 0; i < total; i++) {
            allChunk = basic chunking mechanics
            if (onProgress) {
                const percent = Math.round(((i + 1)/total) * 30) + 10; // limit progress on splitting to be at 11-40%
                await onProgress("Splitting", percent);
            }
        }
        return allChunks;
    }
```

#### agent/

- basic langgraph agent implementation
- callBack to track progress

```js
// agent.service.ts
public buildGraph(onProgress?: ProgressCallback) {
        const graph = new StateGraph(AgentState)
        .addNode("load_pdf", async (state) => {
            if(onProgress) await onProgress("Loading PDF", 0); // publish progress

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
            return { chunks, status: "Text Split" };
        }).addNode("embed_store", async (state) => {
            await this.toolsService.embedAndStore(
                state.chunks,
                onProgress
                );
            return { status: "Embedding and Storing vector completed" }
        });
        
        graph.addEdge(START, "load_pdf");
        graph.addEdge("load_pdf", "split_text");
        graph.addEdge("split_text", "embed_store");
        graph.addEdge("embed_store", END);

        return graph.compile()
```

#### Inngest/

##### [Inngest Client](./backend/src/inngest/inngest.client.ts)

- For configuration and authentication

##### [Inngest.Controller](./backend/src/inngest/inngest.controller.ts)

- endpoint for `/api/inngest`
- serving function to inngest server

##### [functions/](./backend/src/inngest/functions/ingestion.ts)

- function that inngest server see placed here
- function could be one step or multiple steps

##### [Inngest.Service](./backend/src/inngest/inngest.service.ts)

- where inngest functions are sent to inngest server

### App-api (Gateway API Backend)

#### main.ts start up

```js
case 'api': {
    console.log('👩‍✈️ Starting in API mode...');
    app = await NestFactory.create(ApiAppModule);
    const port = process.env.API_PORT || 3000;
  
    app.enableCors({
      origin: 'http://localhost:5173',
      methods: 'Get,HEAD,PUT,POST,PATCH,DELETE',
      Credential: true,
    });
  
    // swagger for API
    const config = new DocumentBuilder()
    .setTitle('Inngest PoC API')
    .setDescription('The demonstration of Inngest concept API description')
    .build()
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  
    app.use(json({ limit: '50mb' }));
    app.use(urlencoded({ extended: true, limit: '50mb' }));
  
    await app.listen(port, '0.0.0.0');
    console.log(`app_${appRole} running on: ${await app.getUrl()}`);
  }
}
```

#### Used Module

1. Shared Module (Inngest)

   1. sending event, authenticate client

2. IngestFileController

   1. upload file, get token for subscription

### configuration

#### Backend - api container

```yaml
app:
    build: .
    container_name: app_api
    ports:
      - "3000:3000"
    volumes:
      - ./uploads:/app/uploads # for saving file

    environment:
      - APP_ROLE=api
      - API_PORT=3000

      - DATABASE_URL=postgresql://inngest:password@db:5432/inngest                    # Inngest log DB
      - VECTOR_DATABASE_URL=postgresql://rag_user:rag_password@vector_db:5432/rag_db  # App vector DB
      - GRAPH_DATABASE_URL=postgresql://age_user:password@age_db:5432/age_db          # AGE DB

      - INNGEST_DEV=0                               # strict Auth: 0, Dev mode: 1
      - INNGEST_BASE_URL=${INNGEST_BASE_URL}        # connect to local Inngest
      - INNGEST_EVENT_KEY=${INNGEST_EVENT_KEY}      # password
      - INNGEST_SIGNING_KEY=${INNGEST_SIGNING_KEY}  # symmetric encryption

    depends_on:
      - inngest
      - app_ai
```

### App-worker (AI agent Backend)

#### main.ts start up

```js
case 'worker': {
    console.log('🤖 Starting in WORKER mode...');
    app = await NestFactory.create(AppWorkerModule);
    // configService to get variables
    const configService = app.get(ConfigService);
    const port = process.env.WORKER_PORT || 3001;
  
    // Bind to 0.0.0.0 for Docker
    await app.listen(port, '0.0.0.0');
    console.log(`app_${appRole} running on: ${await app.getUrl()}`);
    break;
}
```

#### Used Module

1. Shared Module (Inngest)
   - create function, serve function, execute function

2. Agent Module
   - langgraph

3. Tool Module
   - agent tool
   - talk to LLM

4. LLM module
   - create instance to talk to LLM

### configuration

#### Backend - AI container

```yaml
app_ai:
    build: .
    container_name: app_worker
    ports:
      - "3001:3001"
    volumes:
      - ./uploads:/app/uploads                      # getting file for ingestion
    
    environment:
      - APP_ROLE=worker
      - WORKER_PORT=3001

      - INNGEST_DEV=0                               # strict Auth: 0, Dev mode: 1
      - INNGEST_BASE_URL=${INNGEST_BASE_URL}
      - INNGEST_EVENT_KEY=${INNGEST_EVENT_KEY}
      - INNGEST_SIGNING_KEY=${INNGEST_SIGNING_KEY}

      - DATABASE_URL=postgresql://inngest:password@db:5432/inngest                    # Inngest log DB
      - VECTOR_DATABASE_URL=postgresql://rag_user:rag_password@vector_db:5432/rag_db  # App vector DB
      - GRAPH_DATABASE_URL=postgresql://age_user:password@age_db:5432/age_db          # AGE DB
      
      - AZURE_OPENAI_API_KEY=${AZURE_OPENAI_API_KEY}
      - AZURE_OPENAI_API_INSTANCE_NAME=${AZURE_OPENAI_API_INSTANCE_NAME}
      - AZURE_OPENAI_API_DEPLOYMENT_NAME=${AZURE_OPENAI_API_DEPLOYMENT_NAME}
      - AZURE_OPENAI_API_EMBEDDING_DEPLOYMENT_NAME=${AZURE_OPENAI_API_EMBEDDING_DEPLOYMENT_NAME}
      - AZURE_OPENAI_API_VERSION=${AZURE_OPENAI_API_VERSION}

    depends_on:
      inngest:
        condition: service_started
      vector_db:
        condition: service_started
      neo4j:
        condition: service_healthy
      age_db:
        condition: service_healthy
```

## Neo4j

Neo4j is added as and extension to support graph data extraction from documents. This is to support Future graph RAG features. To self host neo4j theres components that needs to be considered

1. **ports**: Neo4j will have 2 ports available to connect on different purpose

   1. port 7474: browser for user to interact with database
   2. port 7687: bolt for program to connect through driver

2. **environment**: Neo4j needs Auth, other env needed to register mostly and extension.

   1. __NE4J_AUTH_FILE__: config as a secret, use the pattern `<username>/<password>`
   2. __Neo4j_PLUGINS__: Multiple plugins can be defined inside an array

      1. One of the most important plugin for neo4j which will be use is [apoc](https://neo4j.com/labs/apoc/). which will be use for handling dynamic type generated by LLM

   3. __NE4J_dbms_security_procedures__: continue from apoc, some plugins might need permission to write, or even execute. This will be block by default on Neo4j.

3. **Volumes**: At the minimum, Neo4j should config with folder to persist data, logs ,and config. However, In many case including ours, this is not enough

   1. data
   2. logs
   3. config
   4. plugins (optional)
   5. import (optional)

4. **healthcheck**: Neo4j is slow at starting up the container. Many times also needed to be in healthy state first to operates. therefore healthcheck is needed

#### Neo4j container

```yaml
neo4j:
    image: neo4j:5-bullseye
    container_name: neo4j_docker
    ports:
      - "7474:7474"   # browser
      - "7687:7687"   # bolt
    restart: always

    environment:
      - NEO4J_AUTH_FILE=/run/secrets/neo4j_auth_file
      - NEO4J_PLUGINS=["apoc"]
      - NEO4J_dbms_security_procedures_unrestricted=apoc.*
      - NEO4J_dbms_security_procedures_allowlist=apoc.*

    volumes:
      - neo4j_data:/data
      - neo4j_logs:/logs
      - neo4j_conf:/config
      - neo4j_plugins:/plugins
      - neo4j_import:/import
    secrets:
      - neo4j_auth_file
```

#### graph.service

##### setup

```typescript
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
```

### edges resolution

```typescript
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
```

#### Extraction

```typescript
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
```

#### persist and remove data

```typescript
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
```

## [Apache AGE (A Graph Extension)](https://age.apache.org/)

Same as Neo4j, AGE is also here to support GraphRAG features. unlike Neo4j, AGE is directly built on top of postgres. therefore it is not graph native and may lose some edges comparing to native graph database, trading with performance in filtering and joining offered by postgres.

### set up

since AGE is an extension and not coming with postgre right out of the box, only installing image is not enough and will need to run the installation again through `init.sql`

```yaml
age_db:
    image: apache/age:latest
    container_name: age_graph_db
    environment:
      POSTGRES_USER: age_user
      POSTGRES_PASSWORD: password
      POSTGRES_DB: age_db
    ports:
      - "5434:5432"
    volumes:
      - age_data:/var/lib/postgresql/data
      - ./init.sql:/docker-entrypoint-initdb.d/01_init.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U age_user -d age_db"]
      interval: 10s
      timeout: 5s
      retries: 5
```

## `init.sql`

the file include initialise the AGE, just like pgvector, it needs to be create if not exists. the tricky part is that the `search_part` needed to be set __twice__. First time at first start up acknowledge the part locally, then set again to make it persist.

```sql
-- 1. Load the extension
CREATE EXTENSION IF NOT EXISTS age;

-- 2. Set the search path to include age
LOAD 'age';
-- 2.1 set locally for this session
SET search_path = ag_catalog, "$user", public; 
-- 2.2 set globally for future user
ALTER DATABASE age_db SET search_path = ag_catalog, "$user", public;

-- 3. Initialize the graph
SELECT create_graph('graph_rag');
```

### setup

```typescript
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
```

### wrapper

```typescript
private async executeCypher(client: PoolClient, cypher: string, params: any = {}) {
    const wrappedQuery = `
        SELECT * FROM cypher('${this.GRAPH_NAME}', $$
            ${cypher}
        $$, $1) as (v agtype);
    `;
    return await client.query(wrappedQuery, [JSON.stringify(params)]);
}
```

### insert graph

```typescript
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
```