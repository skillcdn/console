// The `console` command as a function, for whoever runs it without a process of its own: a test
// against a console, or a program that hands it an environment, streams and a store of its own.
// What the command is made of stands in `src/cli/` and is nobody else's to call.

export { type CliIo, EXIT, runCli } from "./cli/cli.js";
