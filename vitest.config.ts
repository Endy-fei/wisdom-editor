import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      name: "externalize-node-sqlite",
      enforce: "pre",
      resolveId(id) {
        if (id === "node:sqlite" || id === "sqlite") {
          return { id: "node:sqlite", external: true };
        }
        return null;
      },
    },
  ],
  test: {
    include: ["src/test/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: {
      "@wisdom/core": path.resolve(__dirname, "packages/wisdom-core/src/index.ts"),
    },
  },
});
