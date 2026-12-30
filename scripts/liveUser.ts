// makes the database user of the live service and prints its address, once. running it again changes the password
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import { setUpLiveRole, whatLiveRoleReaches } from "../packages/database/liveRole";

const NAME = "girae_live";
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const password = randomBytes(32).toString("base64url");
  await setUpLiveRole(client, NAME, password);
  const url = new URL(process.env.DATABASE_URL!);
  url.username = NAME;
  url.password = password;

  const reaches = await whatLiveRoleReaches(client, NAME);
  if (reaches.length) {
    console.error(`${NAME} was made, but it can reach more than it should. Take these away from PUBLIC before using it:\n- ${reaches.join("\n- ")}`);
    process.exitCode = 1;
  } else {
    console.log(`LIVE_DATABASE_URL=${url.href}\n\nIt's only shown now. Give it to the live service and to nothing else.`);
  }
} finally {
  await client.end();
}
