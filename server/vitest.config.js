import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The first run downloads a MongoDB binary, which can take a while.
    hookTimeout: 60_000,

    coverage: {
      provider: "v8",

      include: [
        "src/modules/**/*.service.js",
        "src/modules/**/*.routes.js",
        "src/modules/**/*.middleware.js",
        "src/models/**/*.js",
        "src/db/**/*.js",
      ],

      reporter: ["text", "html"],
    },
  },
});
