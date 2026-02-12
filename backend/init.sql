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

-- 4. Create dummy data using Cypher queries inside SQL
-- We use cypher() function to run graph queries
-- SELECT * FROM cypher('graph_network', $$
--     CREATE (n:Person {name: 'Alice', age: 25}),
--            (m:Person {name: 'Bob', age: 30}),
--            (n)-[:KNOWS {since: 2021}]->(m)
-- $$) as (v agtype);

-- -- 5. Add a few more connections
-- SELECT * FROM cypher('graph_network', $$
--     MATCH (a:Person {name: 'Alice'})
--     CREATE (c:Person {name: 'Charlie', age: 22})
--     CREATE (a)-[:KNOWS {since: 2023}]->(c)
-- $$) as (v agtype);

-- SELECT * FROM cypher('graph_network', $$
--     MATCH (b:Person {name: 'Bob'})
--     CREATE (d:Person {name: 'Dan', age: 27})
--     CREATE (b)-[:KNOWS {since: 2020}]->(d)
-- $$) as (v agtype);

-- SELECT * FROM cypher('graph_network', $$
--     MATCH (c:Person {name: 'Charlie'})
--     CREATE (e:Person {name: 'Eves', age: 25})
--     CREATE (c)-[:KNOWS {since: 2023}]->(e)
-- $$) as (v agtype);

-- SELECT * FROM cypher('graph_network', $$
--     MATCH (d:Person {name: 'Dan'})
--     CREATE (f:Person {name: 'Frank', age: 35})
--     CREATE (d)-[:BLOCK {since: 2021}]->(f)
-- $$) as (v agtype);

-- SELECT * FROM cypher('graph_network', $$
--     MATCH (e:Person {name: 'Eves'})
--     CREATE (g:Person {name: 'Grace', age: 25})
--     CREATE (e)-[:FRIEND {since: 2019}]->(g)
-- $$) as (v agtype);