// Creates the database and application user if missing, and runs the migrations
import './env';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';

const admin = process.env.DATABASE_URL_ADMIN!;
const app = new URL(process.env.DATABASE_URL!);
const dbName = new URL(admin).pathname.slice(1);

const local = ['localhost', '127.0.0.1'].includes(new URL(admin).hostname);
if (!local && decodeURIComponent(app.password).length < 20) {
  throw new Error('The golf_app password in DATABASE_URL must be long and random (openssl rand -hex 24)');
}

// A hosting provider already has the database; locally it is created from the "postgres" database
let server = new Client({ connectionString: admin });
try {
  await server.connect();
} catch (error) {
  if ((error as { code?: string }).code !== '3D000') throw error;
  const root = new URL(admin);
  root.pathname = '/postgres';
  server = new Client({ connectionString: root.href });
  await server.connect();
  await server.query(`create database ${server.escapeIdentifier(dbName)}`);
}
if (!(await server.query('select 1 from pg_roles where rolname = $1', [app.username])).rowCount) {
  await server.query(
    `create role ${server.escapeIdentifier(app.username)} login password ${server.escapeLiteral(decodeURIComponent(app.password))}`,
  );
}
await server.end();

const client = new Client({ connectionString: admin });
await client.connect();
await migrate(drizzle(client), { migrationsFolder: './drizzle' });
await client.end();
console.log('Database ready');
