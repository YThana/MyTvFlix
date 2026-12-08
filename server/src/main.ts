// The `mytvflix` command (see cli.ts). From the repository:
//   npm start                      runs the Server (the same as mytvflix start)
//   npm start -- status            any other command, for example status, stop or open
// then add Media Folders and the TMDB key on the settings page (http://localhost:8800).
import { runCli } from "./cli.js";

runCli(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
