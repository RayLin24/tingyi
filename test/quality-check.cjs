// Optional A/B probe. No remote translation or model download is allowed.
// TY_TRANSLATOR_PROFILE must be an isolated test profile with the language
// pair already installed, never a running browser's personal profile.
const path = require("node:path");
const { chromium } = require("playwright");

const groups = [
  [
    "In this course, I am going to teach you everything you need to know to get started programming in Python.",
    "Let's update the state when the button is clicked.",
    "A callback is a function that runs when the request finishes.",
    "Declare a string variable and return its value.",
    "Uh, let's go ahead and open the code editor.",
  ],
  [
    "The model was trained on 20,000 examples.",
    "A transformer uses attention to find the most important words.",
    "We first split the input into tokens.",
    "The learning rate is 0.003, not 0.03.",
    "So what we're gonna do here is take the gradient of the loss with respect to each weight.",
  ],
  [
    "Here we are at the wildlife park with the elephants.",
    "They can pick things up with their trunks.",
    "It takes less than 3.5 seconds, and it's 12% faster.",
    "This laptop costs an arm and a leg.",
    "We decided to hit the sack.",
  ],
  [
    "Before you commit, create a branch in the Git repository.",
    "Open a pull request, then merge the branch.",
    "A GPU is not a CPU.",
    "This AI training session is free.",
    "She visited the state of California.",
  ],
  [
    "Next week, we're going to bake a cake.",
    "The batter should be smooth.",
    "Let's eat our lunch.",
    "This application would kill the battery.",
    "Make sure everyone is on the same page.",
  ],
  [
    "The fisherman put his fishing rod on the ground.",
    "He walked back to the bank.",
    "You can open a bank account online.",
    "The store is 3.5 km from here.",
    "A change from 8% to 12% is an increase of four percentage points.",
  ],
];

async function run() {
  const ctx = await chromium.launchPersistentContext(process.env.TY_TRANSLATOR_PROFILE || "", {
    ...(process.env.TY_CHROME ? { executablePath: process.env.TY_CHROME } : { channel: "chrome" }),
    locale: "zh-CN", headless: true,
    ignoreDefaultArgs: ["--disable-component-update", "--disable-background-networking"],
  });
  try {
    const page = ctx.pages()[0];
    await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "<title>English → 中文</title>" }));
    await page.goto("http://localhost/");
    for (const lib of ["catalog", "languages", "translate", "dubbing"]) {
      await page.addScriptTag({ path: path.join(__dirname, "..", "lib", lib + ".js") });
    }
    const result = await page.evaluate(async (groups) => {
      const pair = { sourceLanguage: "en", targetLanguage: "zh" };
      const availability = typeof Translator === "undefined" ? "unsupported" : await Translator.availability(pair);
      if (availability !== "available") return { availability };
      const translator = await Translator.create(pair);
      const rows = [];
      for (const group of groups) {
        const session = TingyiDubbing.createSession({
          source: "en", target: "zh-CN", segments: group.map((text) => ({ text })),
          glossary: [{ source: "GPU", target: "显卡" }, { source: "AI", target: "人工智能" }],
          local: (text) => translator.translate(text),
          online: () => { throw new Error("No validated local output"); },
        });
        for (const [index, input] of group.entries()) {
          const production = await session.get(index);
          rows.push({ input, raw: await translator.translate(input), dubbed: production.text, error: production.error });
        }
        session.close();
      }
      translator.destroy?.();
      return { availability, rows };
    }, groups);
    if (!result.rows) {
      console.log("Skipped. English to Chinese pack status =", result.availability);
      return;
    }
    console.log(JSON.stringify(result.rows, null, 2));
    const missing = result.rows.filter((row) => !row.dubbed);
    console.error("Local output:", result.rows.length - missing.length, "/", result.rows.length,
      "(coverage only, review translation quality manually)");
    if (missing.length) process.exitCode = 1;
  } finally {
    await ctx.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
