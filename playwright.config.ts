import { defineConfig, devices } from "@playwright/test";

const port = 3200;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: true,
  retries: 0,
  workers: 2,
  timeout: 60_000,
  reporter: "line",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    launchOptions: {
      // set CHROMIUM_PATH to test with a Chromium that is already on the machine
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: [
        // drawing in software makes every machine behave the same: the page then shows its stills unless a test asks for the film
        "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
        // the browser finds nothing but this machine, so no test counts as a visit or bothers another site
        "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      ],
    },
  },
  // the exported site, answered the way GitHub Pages answers it
  webServer: {
    command: `node scripts/serve-pages.mjs ${port}`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
