import assert from "node:assert/strict";
import { fetchTbank, probeTbankTls } from "../lib/server/tbank/fetchTbank";
async function main() {
  const post = { method: "POST", body: "{}" };
  for (const url of ["https://example.com/v2/Init", "http://securepay.tinkoff.ru/v2/Init", "https://securepay.tinkoff.ru/v2/Other", "https://securepay.tinkoff.ru/v2/Init?redirect=1"]) {
    await assert.rejects(fetchTbank(url, post), /Unsupported T-Bank request/);
  }
  await assert.rejects(fetchTbank("https://securepay.tinkoff.ru/v2/Init", { method: "GET" }), /Unsupported T-Bank request/);
  console.log("PASS: disallowed hosts, paths and methods rejected");
  const response = await probeTbankTls();
  assert.ok(response.status >= 200 && response.status < 600);
  console.log("PASS: verified TLS connection; HTTP status", response.status, "(no payment created)");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
