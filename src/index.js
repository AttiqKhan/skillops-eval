#!/usr/bin/env node
import { run } from "./main.js";

run().then(
  (code) => process.exit(code),
  (err) => {
    console.error(process.env.GITHUB_ACTIONS === "true" ? `::error::${err.message}` : `Error: ${err.message}`);
    process.exit(2);
  },
);
