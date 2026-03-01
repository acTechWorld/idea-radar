import { defineConfig } from "cypress";
import codeCoverageTask from "@cypress/code-coverage/task";

export default defineConfig({
  expose: {
    codeCoverage: {
      checkCoverage: true,
    },
  },
  e2e: {
    baseUrl: "http://127.0.0.1:5173",
    specPattern: "cypress/e2e/**/*.cy.ts",
    supportFile: "cypress/support/e2e.ts",
    setupNodeEvents(on, config) {
      codeCoverageTask(on, config);
      return config;
    },
  },
  video: false,
  screenshotOnRunFailure: true,
  downloadsFolder: "cypress/downloads",
  screenshotsFolder: "cypress/screenshots",
  viewportWidth: 1440,
  viewportHeight: 1000,
});
