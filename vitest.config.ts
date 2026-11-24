import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { defineConfig } from "vitest/config";

// Tests always run against .env.test (the apvid_test database), never .env.
// Values set here win over .env because dotenv does not override existing vars.
const envFile = ".env.test";
if (!existsSync(envFile)) {
  throw new Error(`${envFile} is missing. Copy .env.test.example to ${envFile} and fill it in.`);
}
// Uploads stay on disk (UPLOAD_DIR) in tests unless .env.test opts into S3; an empty
// AWS_BUCKET also stops .env's bucket from leaking in.
const testEnv = {
  AWS_BUCKET: "",
  ...parseEnv(readFileSync(envFile, "utf8")),
  NODE_ENV: "test",
} as Record<string, string>;
Object.assign(process.env, testEnv);

export default defineConfig({
  test: {
    env: testEnv,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["tests/global-setup.ts"],
          // Integration tests share one database, so run files one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
});
