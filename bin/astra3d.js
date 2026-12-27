#!/usr/bin/env node
import { main } from "../src/main.js";

// Requests still on their way after Ctrl+C would keep the program open.
process.exit(await main(process.argv.slice(2)));
