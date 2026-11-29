import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The real "obsidian" package ships types only, so tests resolve it to a stub.
export default defineConfig({
	resolve: { alias: { obsidian: fileURLToPath(new URL("./tests/obsidian-stub.ts", import.meta.url)) } },
});
