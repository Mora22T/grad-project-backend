import js from "@eslint/js";
import globals from "globals";
import { defineConfig, globalIgnores } from "eslint/config";

// Node ES modules: the API (src/), scripts, loaders and migrations.
export default defineConfig([
  globalIgnores(["node_modules", "logs", "graphify-out", ".venv"]),
  {
    files: ["**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
    rules: {
      // `_name` marks a value that is unpacked on purpose and not used.
      "no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
]);
