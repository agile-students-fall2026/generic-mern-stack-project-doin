
const assert = require("node:assert/strict");
const path = require("node:path");

async function main() {
  const { createServer } = await import("vite");

  const { chromium } = require(
    process.env.PLAYWRIGHT_MODULE ?? "playwright"
  );

  const root = path.resolve(__dirname, "..");

  const server = await createServer({
    root,
    configFile: path.join(root, "vite.config.js"),
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: true
    }
  });

  let browser;

  const errors = [];
  let passed = 0;

  try {
    await server.listen();

    const { port } = server.httpServer.address();

    const url =
      `http://127.0.0.1:${port}/test/fixtures/toast.html`;

    browser = await chromium.launch();

    const page = await browser.newPage({
      viewport: { width: 393, height: 852 }
    });

    page.on("pageerror", (error) =>
      errors.push(error.message)
    );

    const button = (name) =>
      page.getByRole("button", {
        name,
        exact: true
      });

    const stack = page.getByRole("region", {
      name: "Notification"
    });

    const cards = page.locator(".doin-toast-card");

    const success = page.locator(".doin-toast--success");
    const error = page.locator(".doin-toast--error");

    async function check(name, test) {
      await page.goto(url);
      await test();

      passed++;
      console.log("PASS " + name);
    }

    await check(
      "[Maurice] Success notification appears and auto-dismisses",
      async () => {
        await button("Show success").click();

        await success.waitFor();

        assert.equal(
          await success.locator("p").innerText(),
          "Changes saved."
        );

        await page.getByRole("status")
          .getByText("Changes saved.", { exact: true })
          .waitFor({ state: "attached" });

        await stack.waitFor({
          state: "hidden",
          timeout: 5000
        });
      }
    );

    await check(
      "[Maurice] Error notification persists and can be dismissed",
      async () => {
        await button("Show error").click();

        await error.waitFor();

        await page.locator(
          '.doin-toast-error-announcement[aria-live="assertive"]'
        ).getByText("Could not save changes.", {
          exact: true
        }).waitFor({ state: "attached" });

        await page.waitForTimeout(3500);

        assert.equal(await error.isVisible(), true);

        await error.getByRole("button", {
          name: "Dismiss notification"
        }).click();

        await stack.waitFor({ state: "hidden" });
      }
    );

    await check(
      "[Maurice] Notifications stack and duplicates are prevented",
      async () => {
        await button("Show stacked notifications").click();

        await success.waitFor();
        await error.waitFor();

        assert.equal(await cards.count(), 2);
        assert.equal(await success.count(), 1);
        assert.equal(await error.count(), 1);

        await error.getByRole("button", {
          name: "Dismiss notification"
        }).click();

        assert.equal(await error.count(), 0);
        assert.equal(await success.count(), 1);
      }
    );

    await check(
      "[Maurice] Deduplication distinguishes notification types",
      async () => {
        await button("Show different types").click();

        await success.waitFor();
        await error.waitFor();

        assert.equal(await cards.count(), 2);

        assert.equal(
          await success.locator("p").innerText(),
          "Request completed."
        );

        assert.equal(
          await error.locator("p").innerText(),
          "Request completed."
        );
      }
    );

    
await check(
  "[Maurice] Keyboard dismissal restores focus",
  async () => {
    const trigger = button("Show success");

    await trigger.focus();
    await trigger.press("Enter");

    await success.waitFor();

    const dismiss = success.getByRole("button", {
      name: "Dismiss notification"
    });

    let previousFocus;

    for (let i = 0; i < 8; i++) {
      if (await dismiss.evaluate(
        (node) => node === document.activeElement
      )) break;

      previousFocus = await page.evaluateHandle(
        () => document.activeElement
      );

      await page.keyboard.press("Tab");
    }

    assert.equal(await dismiss.evaluate(
      (node) => node === document.activeElement
    ), true);

    // Verify that keyboard focus pauses the timer.
    await page.waitForTimeout(3500);

    assert.equal(await success.isVisible(), true);

    await page.keyboard.press("Enter");

    await stack.waitFor({ state: "hidden" });

    // Focus returns to the previously focused control.
    assert.equal(await page.evaluate(
      (element) => document.activeElement === element,
      previousFocus
    ), true);
  }
);


    for (const width of [320, 375, 393, 430, 1280]) {
      await check(
        `[Maurice] Stacked notifications fit at ${width}px`,
        async () => {
          await page.setViewportSize({
            width,
            height: 852
          });

          await button("Show stacked notifications").click();

          await success.waitFor();
          await error.waitFor();

          const bounds = await stack.boundingBox();

          const successBounds = await success.boundingBox();
          const errorBounds = await error.boundingBox();

          const navbar = await page.locator(
            ".navbar"
          ).boundingBox();

          assert(bounds.x >= 0);
          assert(bounds.y >= 0);
          assert(bounds.x + bounds.width <= width + 1);

          // Stack must remain above bottom navigation.
          assert(bounds.y + bounds.height <= navbar.y);

          // Individual notifications must not overlap.
          assert(
            successBounds.y + successBounds.height <=
            errorBounds.y
          );
        }
      );
    }

    assert.deepEqual(errors, []);

    console.log(
      `${passed} toast notification scenarios passed.`
    );
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
