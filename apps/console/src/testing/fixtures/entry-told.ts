import { registerHooks } from "node:module";
import process from "node:process";

// Loaded before the entry point by `main.test.ts`, which starts a role as the image does and has
// it told to stop: by this process itself, since no other can signal one on every system.
//
// With `STOP_WHILE_LOADING` the signal comes while the entry point still loads: the moment it
// asks for the first module that is not what it listens with. In a container a signal nobody
// listens for then is lost, which is said here.
let waits = process.env.STOP_WHILE_LOADING === "true";
registerHooks({
  resolve(specifier, context, next) {
    if (
      waits &&
      /\/main\.ts(\?|$)/.test(context.parentURL ?? "") &&
      !/^node:|^\.\/stop\.js$/.test(specifier)
    ) {
      waits = false;
      if (!process.emit("SIGTERM", "SIGTERM")) {
        process.stderr.write("nobody listened for the signal\n");
      }
    }
    return next(specifier, context);
  },
});

// Told later, over the channel it was started with, which holds nothing: asked, it says what
// holds the process just now, and it is stopped by the word of the signal.
process.on("message", (word) => {
  if (word === "SIGTERM") {
    process.emit("SIGTERM", "SIGTERM");
  } else {
    process.send?.(process.getActiveResourcesInfo());
  }
});
process.channel?.unref();
