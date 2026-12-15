import { Config } from "@remotion/cli/config";

Config.setChromiumOpenGlRenderer("angle");
// The headless shell Remotion downloads does not start on every machine; any Chromium headless shell works
// (Playwright's, for instance): REMOTION_BROWSER=/path/to/chrome-headless-shell npm run render
if (process.env.REMOTION_BROWSER) Config.setBrowserExecutable(process.env.REMOTION_BROWSER);
