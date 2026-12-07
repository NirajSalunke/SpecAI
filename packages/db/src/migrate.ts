import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { connectDatabase } from "./index.js";

const url = process.env.DIRECT_DATABASE_URL;
if (!url || !/^postgres(?:ql)?:\/\//.test(url)) {
  throw new Error("Set DIRECT_DATABASE_URL to the migration database connection.");
}
const connection = connectDatabase(url);
try {
  await migrate(connection.db, { migrationsFolder: fileURLToPath(new URL("../drizzle/", import.meta.url)) });
} finally {
  await connection.close();
}
