import { test as base, type BrowserContext, type Page } from "@playwright/test";

/** Waits until React handles the page's controls, so nothing typed is lost. */
async function waitForHydration(page: Page) {
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll("button, input, select")].every(
          (element) =>
            element.closest("nextjs-portal") !== null ||
            Object.keys(element).some((key) => key.startsWith("__reactProps$")),
        ),
      undefined,
      { timeout: 10_000 },
    )
    // Pages with other scripts' controls, or none of ours, carry on.
    .catch(() => undefined);
}

function makeGotoReady(page: Page) {
  const goto = page.goto.bind(page);
  page.goto = async (url, options) => {
    let response;
    try {
      response = await goto(url, options);
    } catch (cause) {
      // Firefox and WebKit drop a navigation that overlaps a router refresh.
      if (
        !/NS_BINDING_ABORTED|Cannot find web frame|interrupted by another navigation/.test(
          String(cause),
        )
      ) {
        throw cause;
      }
      response = await goto(url, options);
    }
    if (response?.ok()) await waitForHydration(page);
    return response;
  };
}

/** Playwright's WebKit has no push service and hangs when asked about one. */
async function removeBrokenPush(context: BrowserContext) {
  if (context.browser()?.browserType().name() !== "webkit") return;
  await context.addInitScript(() =>
    Reflect.deleteProperty(window, "PushManager"),
  );
}

export const test = base.extend({
  context: async ({ context }, run) => {
    await removeBrokenPush(context);
    context.on("page", makeGotoReady);
    await run(context);
  },
});

/** For contexts a test opens itself. */
export async function newReadyPage(context: BrowserContext): Promise<Page> {
  await removeBrokenPush(context);
  const page = await context.newPage();
  makeGotoReady(page);
  return page;
}

export { expect } from "@playwright/test";
