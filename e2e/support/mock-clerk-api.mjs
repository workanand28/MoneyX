// Stand-in for the one Clerk Backend API endpoint MoneyX calls, for E2E only.
// A test user's ID holds their details, so there is nothing to store.
import { createServer } from "node:http";

const PORT = 54998;

createServer((request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  const id = /^\/v1\/users\/(user_[\w-]+)$/.exec(pathname)?.[1];
  const send = (status, body) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(body));
  };
  if (pathname === "/health") return send(200, {});
  if (!id) return send(404, { errors: [] });

  const { name, email } = JSON.parse(
    Buffer.from(id.slice("user_".length), "base64url").toString(),
  );
  send(200, {
    object: "user",
    id,
    first_name: name,
    last_name: null,
    username: null,
    primary_email_address_id: "email_1",
    email_addresses: [
      {
        object: "email_address",
        id: "email_1",
        email_address: email,
        verification: { status: "verified", strategy: "email_code" },
        linked_to: [],
      },
    ],
    phone_numbers: [],
    web3_wallets: [],
    external_accounts: [],
    enterprise_accounts: [],
    created_at: 0,
    updated_at: 0,
  });
}).listen(PORT, "127.0.0.1");
