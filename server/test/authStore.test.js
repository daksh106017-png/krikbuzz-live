import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const databaseDirectory = mkdtempSync(path.join(tmpdir(), "krikbuzz-auth-test-"));
process.env.DATABASE_DIR = databaseDirectory;
delete process.env.DATABASE_URL;

const { default: db } = await import("../src/config/database.js");
const auth = await import("../src/config/authStore.js");

test("SQLite fallback creates users and completes one-time password resets", async () => {
  const created = await auth.createAuthUser({
    username: "TestFan",
    email: "testfan@example.com",
    password_hash: "old-hash",
    role: "fan"
  });
  assert.ok(created.id > 0);

  const found = await auth.findAuthUser("testfan@example.com");
  assert.equal(found.username, "TestFan");
  assert.equal(found.password_hash, "old-hash");

  await auth.createPasswordResetToken(created.id, "hashed-reset-token");
  const reset = await auth.findValidPasswordResetToken("hashed-reset-token");
  assert.ok(reset);

  await auth.completePasswordReset(reset, "new-hash");
  const updated = await auth.findAuthUser("testfan@example.com");
  assert.equal(updated.password_hash, "new-hash");
  assert.equal(await auth.findValidPasswordResetToken("hashed-reset-token"), null);
});

after(() => {
  db.close();
  rmSync(databaseDirectory, { recursive: true, force: true });
});
