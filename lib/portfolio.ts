import type { StageId } from "@/world/types";

export const profile = {
  name: "Himanshu Kumar",
  role: "Software engineer",
  intro: "Software engineer and founder of DVIndex, an AI data engineer. Open to roles.",
  email: "himanshukumar8213321@gmail.com",
  github: "https://github.com/Legend398",
  linkedin: "https://www.linkedin.com/in/himanshu-kumar70",
  resume: "/Himanshu-Kumar-Resume-2026.pdf",
} as const;

export type Shot = {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption?: string;
  /** A tighter crop, so the words in the picture stay readable on a phone. */
  small?: { src: string; width: number; height: number };
  /** A recording that starts from this picture. */
  recording?: string;
};

/** A real session in a terminal: what was typed, what came back, and whether that was good news. */
export type Session = readonly (readonly ["typed" | "said" | "refused" | "passed", string])[];

/** A line that sits under the picture like a film subtitle and says what is going on in it. Times are progress through the scene, 0 to 1. */
export type Caption = { from: number; to: number; text: string };

export type Project = {
  slug: string;
  /** The place in the film where this project happens. */
  stage: StageId;
  title: string;
  /** What it does, as one sentence. This is the heading on the home page. */
  claim: string;
  /** What it is, for the list of work. */
  line: string;
  summary: string;
  /** The same for somebody who reads nothing but the home page: what it is for, what it does and how well. */
  pitch?: string;
  /** What of it is my own work. */
  part: string;
  /** What kind of thing it is, in two or three words. */
  kind: string;
  date: string;
  stack?: readonly string[];
  /** The databases it works with. */
  connects?: readonly string[];
  /** The code, where it is public. */
  repository?: string;
  live?: string;
  /** Its own website, where it is a product. */
  site?: string;
  /** Where it stands in a public test, and everything behind that number. */
  ranking?: { text: string; url: string };
  evidence?: string;
  /** The real thing, which ends its scene. Where there is no screen to show, it is seen at work in a terminal. */
  shot?: Shot;
  ending?: { session: Session; caption: string };
  captions?: readonly Caption[];
  problem: { statement: string; detail: string };
  solution: { statement: string; detail: string };
  /** Seen at work, right after it has been said what it does. */
  run?: { title: string; statement: string; session: Session; detail: string };
  /** `command` is what someone really types at that step, where the product is a command-line tool, and `reply` is what it says. */
  steps: readonly { title: string; detail: string; otherwise?: string; command?: string; reply?: string }[];
  /** What it asks for, in the order it asks. In the picture every one of them is a lantern. */
  inputs?: readonly string[];
  built: readonly { title: string; body: string }[];
  /** What came out of it in one sentence, the numbers if there are any, and what else is worth knowing. */
  results: { statement: string; figures?: readonly { value: string; label: string }[]; list: readonly string[] };
  /** Whose project this one builds on. */
  origin?: { name: string; url: string };
  /** What it learned from. */
  data?: { name: string; url: string };
  /** The real screens. The first one comes right after the solution, the others after what I built. */
  screens: readonly Shot[];
};

/** The big one. Everything said here is on its own website, in its demo or in the public benchmark; its code is private. */
export const dvindex = {
  slug: "dvindex",
  stage: "dvindex",
  title: "DVIndex",
  claim: "DVIndex answers questions no single source can.",
  line: "An AI data engineer that works across your databases and shows its work",
  summary:
    "My own product, an AI data engineer for data teams. Connect your databases and ask in plain words. It finds the right data, runs the analysis and shows how it got the answer.",
  pitch:
    "My own product: an AI data engineer for data teams. Ask it in plain words. It finds the right tables across your databases, writes and runs the SQL and Python, and shows its work. Before it changes anything, it lists what could be touched and waits for your yes.",
  part: "Founder. I design and build it, from the interface and the agent to how results are checked",
  kind: "Founder",
  date: "Since August 2026, now in beta",
  stack: ["LangChain", "hybrid RAG with reranking", "SQL and Python tools"],
  connects: ["Snowflake", "PostgreSQL", "MongoDB", "DuckDB", "SQLite"],
  site: "https://dvindex.co.in",
  ranking: {
    text: "Ranked 5th of 44 on DataAgentBench, 2\u00a0October\u00a02026",
    url: "https://github.com/ucbepic/DataAgentBench/blob/6ad9d689393ff13b51a6bdcc0b98d1d4d8209f36/README.md#-leaderboard",
  },
  evidence: "https://github.com/Legend398/dvindex-benchmark-evidence",
  captions: [
    { from: 0.147, to: 0.24, text: "You ask: which high-value customers might leave this month?" },
    { from: 0.253, to: 0.347, text: "Two databases can help. One knows what they pay, the other if they still log in." },
    { from: 0.36, to: 0.44, text: "Each one holds only part of the answer." },
    { from: 0.46, to: 0.505, text: "So DVIndex writes one query across both and joins the results." },
    { from: 0.52, to: 0.61, text: "Together they answer it. In the demo, 38 customers are at high risk." },
    { from: 0.645, to: 0.745, text: "Before anything changes, it lists the tables and dashboards the change could touch." },
    { from: 0.765, to: 0.88, text: "Nothing is changed until you say yes." },
  ],
  shot: {
    src: "/work/dvindex-answer.webp",
    width: 726,
    height: 352,
    alt: "DVIndex answering “Which high-value customers are at churn risk this month?” It plans to combine billing history from Snowflake with product usage from MongoDB and says no single source can answer it.",
    caption: "DVIndex with demo data. “This needs both sources”, it says. “No single source can answer it.”",
    small: { src: "/work/dvindex-answer-small.webp", width: 604, height: 284 },
  },
  problem: {
    statement: "One question, and the answer is spread over several databases.",
    detail:
      "Which high-value customers might leave this month? Billing knows what they pay. Product usage knows if they still log in. Neither can answer alone, and table names don’t explain how a company works.",
  },
  solution: {
    statement: "Say what you need. DVIndex finds the data, runs the analysis and shows its work.",
    detail:
      "That can be a question to answer, a change to check or an idea to test. It reads how your databases are built, picks the tables that matter, then writes and runs the SQL and Python.",
  },
  steps: [
    { title: "Ask in plain language", detail: "“Which high-value customers are at churn risk this month?” No table names and no SQL." },
    { title: "See the plan", detail: "It says which sources it needs, and why. Here that is billing history from Snowflake and product usage from MongoDB." },
    {
      title: "Leave out the rest",
      detail: "Of the six datasets in the demo it takes four. The staff table and the website’s articles can’t answer a question about customers leaving, so it leaves them out.",
    },
    { title: "Run one query across both", detail: "It writes the query and runs it over both databases. In the demo it scores 214 customers and finds 38 at high risk. The query stays next to the answer, so anybody can check it." },
    {
      title: "See what a change could touch",
      detail: "To keep the result, a table has to be added. First DVIndex lists what could change with it: in the demo a new table, an updated one, a dashboard and about 12,600 rows.",
    },
    { title: "Say yes", detail: "Nothing is changed until somebody approves it. A snapshot is kept, so it can be undone." },
  ],
  /** What the change in the demo touches. In the picture these are the three towers that were dark. */
  inputs: ["Risk score", "Customer health", "Dashboard"],
  built: [
    { title: "The workspace", body: "Chat, lineage, pipelines and connections in one place. The plan, the query and the result stay visible." },
    { title: "The agent", body: "It plans the steps, then calls SQL and Python tools across the connected databases. Every tool has limited permissions, and its results are typed, so a later step can use them again." },
    {
      title: "The company’s own knowledge",
      body: "Teams add their business rules, metric definitions, documentation and known data issues. Hybrid RAG, built with LangChain, searches them by word and by meaning, then reranks what it finds. Each definition is linked to the tables it is about.",
    },
    {
      title: "The checks",
      body: "Every finding shows where it came from. For changes in dbt, it traces which columns and tables depend on them, and points out missing checks before anything is applied.",
    },
    {
      title: "The evaluation",
      body: "54 questions, five tries each. All 270 runs keep their steps, prompts and settings, so a wrong answer can be traced and the test can be repeated.",
    },
  ],
  results: {
    statement: "5th of 44 on DataAgentBench, a public test for AI data agents, in October 2026.",
    figures: [
      { value: "87.68%", label: "accuracy, averaged over 12 datasets" },
      { value: "238 of 270", label: "answers right: 54 questions, five tries each" },
    ],
    list: [
      "It ran in OpenCode on GPT-6 Astra, with a second model, Jev 1.13.0, for one dataset. It used the hints that come with the test and prompts that I tuned, and I reran seven questions after fixes. Every answer, prompt and rerun is public.",
      "The ranking is from 2\u00a0October\u00a02026, ahead of Sarvam Code and Altimate Code. Anybody can ask to join the beta.",
    ],
  },
  screens: [
    {
      src: "/work/dvindex-demo.webp",
      width: 1280,
      height: 633,
      alt: "DVIndex planning its answer to “Which high-value customers are at churn risk this month?” It takes subscriptions from Snowflake, and usage events and support tickets from MongoDB. “This needs both sources”, it says. “No single source can answer it.”",
      caption: "From the question to the finished change, in a 48-second video. The data is made up.",
      small: { src: "/work/dvindex-demo-small.webp", width: 604, height: 299 },
      recording: "/work/dvindex-demo.mp4",
    },
    {
      src: "/work/dvindex-combine.webp",
      width: 1082,
      height: 571,
      alt: "DVIndex combining the data. It scanned six datasets and selected four; the staff table and the website articles are marked “not needed”. Next to it are the map of the columns, the query it wrote and the first rows of the result.",
      caption: "It looked at six datasets and took four. The other two can’t answer the question.",
      small: { src: "/work/dvindex-combine-small.webp", width: 562, height: 212 },
    },
    {
      src: "/work/dvindex-approve.webp",
      width: 1082,
      height: 474,
      alt: "DVIndex before a change: what is new, updated and refreshed, which tables and which dashboard depend on it, and a button, “Approve changes”. Below it: “Nothing runs until you approve. 3 tables, about 12.6K rows, reversible.”",
      caption: "What the change could touch. It waits until somebody says yes.",
      small: { src: "/work/dvindex-approve-small.webp", width: 288, height: 278 },
    },
  ],
} as const satisfies Project;

export const projects: readonly Project[] = [
  dvindex,
  {
    slug: "loop-engineering",
    stage: "loop",
    title: "Loop Engineering",
    claim: "Loop Engineering cancels a test pass when the code changes.",
    line: "Keeps coding agents honest about tests",
    summary:
      "My extension to an open-source coding-agent project. If a file changes after the tests pass, the pass is cancelled and the tests must run again.",
    part: "The task commands, the check for stale tests, and picking up work where it stopped",
    kind: "Open-source tool",
    date: "April to July 2026",
    stack: ["TypeScript", "Node.js", "MCP", "Git"],
    repository: "https://github.com/Legend398/loop-engineering",
    captions: [
      { from: 0.13, to: 0.455, text: "A coding agent finishes its work, and the tests pass." },
      { from: 0.47, to: 0.6, text: "Then someone changes a file. The pass is cancelled." },
      { from: 0.615, to: 0.955, text: "The changed code goes round again. Only then can the task finish." },
    ],
    ending: {
      session: [
        ["typed", "loop task finish \"…\""],
        ["refused", "Workspace changed after verification. Record the implementation again and rerun verification."],
        ["typed", "loop task finish \"…\""],
        ["passed", "Completed task: Checkout retry handling fixed and verified"],
      ],
      caption: "The real tool: refused after a change, finished after fresh tests.",
    },
    problem: {
      statement: "A passing test stops counting the moment the code changes.",
      detail:
        "Long coding tasks also lose their context. An agent needs enough saved state to pick the work up again, while the files, the diff and fresh checks stay the source of truth.",
    },
    solution: {
      statement: "Tie every test result to the exact Git workspace it ran on.",
      detail:
        "When the tests pass, the tool takes a SHA-256 fingerprint of everything Git can see: the commit, the full diff and all new files. It takes another one before the review and before the finish. If they differ, the pass is thrown away.",
    },
    run: {
      title: "A real run",
      statement: "The tests had passed, and so had the review. Then one file changed.",
      session: [
        ["typed", "loop task finish \"Checkout retry handling fixed and verified\""],
        ["refused", "Workspace changed after verification. Record the implementation again and rerun verification."],
        ["typed", "loop task verify -- npm test"],
        ["said", "not ok 1 - a declined card is not tried again"],
        ["refused", "Verification FAIL; task moved to implement/active."],
      ],
      detail: "The late change would have tried declined cards again. Without this check, the old pass would have let it through. This is the tool’s own output, shortened, from a small example project.",
    },
    steps: [
      {
        title: "Start the task",
        detail: "Put the goal on record in one sentence.",
        command: "loop task start \"Fix checkout retry handling\"",
        reply: "Started task: Fix checkout retry handling",
      },
      {
        title: "Save the plan",
        detail: "Eight short steps at most, so a new session can read them and carry on.",
        command: "loop task plan \"Inspect the retry path and tests\" …",
        reply: "Plan recorded; task is ready for implementation.",
      },
      {
        title: "Implement",
        detail: "Change the code, then say what was done and which files were touched.",
        command: "loop task implemented \"Fixed retry classification\" --file src/checkout.ts",
        reply: "Implementation recorded; iteration 1 is ready for verification.",
      },
      {
        title: "Run fresh checks",
        detail: "The tool runs the tests itself and keeps the result. Saying that they passed is not enough.",
        command: "loop task verify -- npm test",
        reply: "Verification PASS; independent checker evidence is required.",
        otherwise: "If a file changes after this, the pass is cancelled and the task goes back a step.",
      },
      {
        title: "Independent check",
        detail: "Somebody else reviews the change. The tool writes down who, but it can’t prove that they are independent.",
        command: "loop task check pass \"Tests and diff review passed\" --checker reviewer-1",
      },
      {
        title: "Finish",
        detail: "This works only while the pass still belongs to the code as it is now.",
        command: "loop task finish \"Checkout retry handling fixed and verified\"",
        reply: "Completed task: Checkout retry handling fixed and verified",
      },
    ],
    built: [
      {
        title: "The task commands",
        body: "Start, plan, implement, verify, check and finish. None of them can be run out of turn.",
      },
      {
        title: "A short memory",
        body: "One small file keeps the goal, the plan, the changed files and the last results, so a new session can carry on. What is in the repository always wins over what is in the file.",
      },
      {
        title: "Finding the right code first",
        body: "Codebase Memory, an index of the repository, points the agent to the files that matter, and only those are read. Without it, a text search does the job.",
      },
    ],
    results: {
      statement: "An agent can no longer finish on a test result that is out of date.",
      figures: [
        { value: "54", label: "tests cover the parts I added" },
        { value: "9", label: "of them change a file after the tests have passed. The pass is cancelled every time" },
      ],
      list: [
        "It needs Git to notice a change. Without Git the workflow still runs, but it can’t tell.",
        "The original project’s own commands stay as they were, and the repository says which parts are original and which are mine.",
      ],
    },
    origin: { name: "Cobus Greyling’s project", url: "https://github.com/cobusgreyling/loop-engineering" },
    screens: [],
  },
  {
    slug: "stocklane",
    stage: "stocklane",
    title: "Stocklane",
    claim: "Stocklane won’t promise the same stock twice.",
    line: "Never promises the same stock twice",
    summary:
      "An inventory app that stops two orders claiming the same stock. An order reserves every item, or nothing changes.",
    part: "The interface, the order rules, the database and the tests",
    kind: "Web app",
    date: "January 2026",
    stack: ["Next.js", "React", "TypeScript", "SQLite", "Zod"],
    repository: "https://github.com/Legend398/stocklane",
    captions: [
      { from: 0.22, to: 0.34, text: "Two orders come in. Both want the last box." },
      { from: 0.37, to: 0.53, text: "The first gets everything on its list, all at once." },
      { from: 0.555, to: 0.84, text: "The second is one box short, so it takes nothing at all." },
    ],
    shot: {
      src: "/work/stocklane-refused.webp",
      width: 832,
      height: 442,
      alt: "Stocklane’s new order page, turning an order down: “Some quantities are no longer available. 2 × Laptop stand now has only 0 available.”",
      caption: "The real app, turning down the second order.",
      small: { src: "/work/stocklane-refused-small.webp", width: 390, height: 406 },
    },
    problem: {
      statement: "Two orders can race for the last units.",
      detail:
        "Update inventory row by row and one line can succeed before another fails. The result is an oversold product or a half-reserved order.",
    },
    solution: {
      statement: "Check the whole order first. Then reserve all of it, or none of it.",
      detail:
        "Both happen in one SQLite transaction, which locks the database for writing before it reads the stock. A second order has to wait its turn, and then sees what is really left.",
    },
    steps: [
      { title: "Receive the order", detail: "Collect every product and quantity before any stock changes." },
      { title: "Check every line", detail: "Look up the product, the quantity and what is available now." },
      {
        title: "Reserve together",
        detail: "Every line is reserved in the same moment.",
        otherwise: "If any line is short, everything is undone and no quantity changes.",
      },
      { title: "Show what is reserved", detail: "On hand, reserved and available appear side by side." },
      { title: "Fulfil or cancel", detail: "Fulfilling consumes the units. Cancelling releases them." },
    ],
    built: [
      {
        title: "Reservation service",
        body: "One function that checks and reserves a complete order. Nothing else in the app can reserve stock.",
      },
      {
        title: "Inventory and order screens",
        body: "Forms and tables that show on-hand, reserved and available stock, and explain an order’s state before you act on it.",
      },
      {
        title: "Order rules",
        body: "Fulfilment, cancellation, restocking and blocked repeats, so the same action can’t change stock twice.",
      },
    ],
    results: {
      statement: "When two orders want the last unit, one gets it and the other changes nothing.",
      figures: [
        { value: "20", label: "tests cover the order rules and what people can type in" },
        { value: "8", label: "of them run against a real SQLite database" },
      ],
      list: [
        "One sends two orders after the last unit. The first gets it, and the second leaves no trace.",
        "Another goes through the real screens in a browser: reserve, fulfil, cancel, and ask for too much.",
        "It leaves out accounts, payments and shipping on purpose, so the stock logic stays easy to follow.",
      ],
    },
    screens: [
      {
        src: "/work/stocklane-reserved.webp",
        width: 1000,
        height: 760,
        alt: "Stocklane’s page for an order: reservation complete, six units reserved. A table shows six laptop stands requested, none available now and six reserved for this order, with buttons to fulfil or cancel it.",
        caption: "The first order in the real app. It asked for six laptop stands and got all six.",
        small: { src: "/work/stocklane-reserved-small.webp", width: 390, height: 555 },
      },
      {
        src: "/work/stocklane-shelf.webp",
        width: 934,
        height: 478,
        alt: "Stocklane’s stock list with on-hand, reserved and available quantities for every item. Six laptop stands are on hand, six are reserved and none are available.",
        caption: "The shelf after that: six laptop stands on hand, all six reserved, none available.",
        small: { src: "/work/stocklane-shelf-small.webp", width: 390, height: 475 },
      },
      {
        src: "/work/stocklane-lines.webp",
        width: 1000,
        height: 629,
        alt: "Stocklane turning an order down: “Some quantities are no longer available. 2 × Laptop stand now has only 0 available.” Below it are the lines of that order, one desk lamp and two laptop stands. The list still shows six laptop stands available.",
        caption: "The second order wanted two of them and a desk lamp. Its page still said six available. The app turned down all of it, the lamp too.",
        small: { src: "/work/stocklane-refused-small.webp", width: 390, height: 406 },
      },
    ],
  },
  {
    slug: "credit-risk-explorer",
    stage: "credit",
    title: "Credit Risk Explorer",
    claim: "Credit Risk Explorer says when to look again.",
    line: "Scores a loan application out of 100",
    summary:
      "Enter eight loan and applicant details. Get a relative risk score out of 100, a band, and a flag if it needs a second look. A learning project, not a lending tool.",
    pitch:
      "Will this loan be paid back? Enter eight details, and a model that learned from 800 real loans gives a risk score out of 100, a band, and a flag when it needs a second look. Tested on 200 other loans, it found 43 of the 60 bad ones. For learning, not for lending.",
    part: "The form, the data preparation, the training and the tests",
    kind: "Machine-learning app",
    date: "November 2025",
    stack: ["Python", "XGBoost", "scikit-learn", "Streamlit", "pytest"],
    repository: "https://github.com/Legend398/credit-risk-explorer",
    live: "https://creditrscoring.streamlit.app/",
    captions: [
      { from: 0.22, to: 0.385, text: "Every lantern is one detail about a loan: how much, for how long, what for." },
      { from: 0.4, to: 0.58, text: "A model that has learned from 800 real loans weighs all eight." },
      { from: 0.61, to: 0.73, text: "This loan comes to 72 out of 100. The higher, the riskier." },
      { from: 0.75, to: 0.88, text: "From 50 up, the app asks for a second look." },
    ],
    inputs: ["Amount", "Duration", "Purpose", "Instalment rate", "Checking account", "Savings", "Employment", "Credit history"],
    shot: {
      src: "/work/credit-risk-result.png",
      width: 408,
      height: 539,
      alt: "Credit Risk Explorer result: risk score 72 out of 100, risk band high, additional model review suggested. It notes that the score does not explain cause or guarantee an outcome.",
      caption: "A real result from the app.",
    },
    problem: {
      statement: "Most loans are paid back. The hard part is spotting the ones that won’t be.",
      detail:
        "A number alone doesn’t help much with that. You also need to know what went into it, how often it is wrong and when to look again. And a new loan has to be prepared exactly like the ones in training, or the number means nothing.",
    },
    solution: {
      statement: "Eight details go in. A score, a band and a flag for a second look come out.",
      detail:
        "Between them is one saved pipeline. It encodes the categories and runs the XGBoost model, for a new loan just as it did in training. The app turns the result into a number from 0 to 100, calls it low, medium or high, and says plainly that it is for learning.",
    },
    steps: [
      { title: "Fill in eight details", detail: "Four about the loan: amount, duration, purpose and instalment rate, the share of income that goes on instalments. Four about the person: checking account, savings, employment and credit history." },
      { title: "Check the values", detail: "Anything missing, unknown or out of range is turned down before the model sees it. A loan can run for 4 to 72 months, for example, and nothing else." },
      { title: "Prepare the data", detail: "A model only reads numbers. So an answer like “savings below 100 marks” gets a code, and the saved encoder turns it into the columns the model learned from." },
      { title: "Run XGBoost", detail: "A hundred small decision trees add up to one score. Bad loans counted 2.33 times as much in training, because there are fewer of them." },
      { title: "Read the result", detail: "Below 33 the risk is low, and from 66 it is high. From 50 the app asks for a second look. The 72 in the picture is high, but it isn’t a 72% chance of trouble." },
    ],
    built: [
      {
        title: "Streamlit interface",
        body: "The form and result view for the eight inputs, with clear messages for invalid values and a missing model.",
      },
      {
        title: "One saved pipeline",
        body: "Preprocessing and XGBoost in a single scikit-learn pipeline, so training and the live app transform data the same way.",
      },
      {
        title: "Repeatable training",
        body: "A fixed stratified split, model training, a saved model file, and evaluation for accuracy, ROC-AUC and bad-credit recall.",
      },
    ],
    results: {
      statement: "It catches about seven in ten bad loans, and wrongly flags about one good loan in three.",
      figures: [
        { value: "43 of 60", label: "bad loans found, in 200 kept for testing" },
        { value: "45 of 140", label: "good loans flagged by mistake" },
        { value: "0.756", label: "ROC-AUC, where 0.5 is guessing and 1 is perfect" },
      ],
      list: [
        "Flagged means a score of 50 or more. Calling every loan good would be right 140 times out of 200 and find no bad ones. The model is right 138 times and finds 43, so accuracy is the wrong number to look at here.",
        "Nine tests cover the path from the form to the score. The loans are from Germany, 1973 to 1975, and old data can carry unfair patterns. So this is for learning, not for lending.",
      ],
    },
    data: { name: "South German Credit, 1,000 loans", url: "https://archive.ics.uci.edu/dataset/573/south%2Bgerman%2Bcredit%2B" },
    screens: [
      {
        src: "/work/credit-risk-form.webp",
        width: 1040,
        height: 742,
        alt: "The Credit Risk Explorer form, filled in: credit duration, amount and purpose, then checking account, savings and employment.",
        caption: "Six of the eight inputs.",
        small: { src: "/work/credit-risk-form-small.webp", width: 528, height: 630 },
      },
      {
        src: "/work/credit-risk-result.png",
        width: 408,
        height: 539,
        alt: "Risk score 72 out of 100, risk band high, additional model review suggested.",
        caption: "The result keeps the score, the band and its limits together.",
      },
    ],
  },
];

export function getProject(slug: string): Project | undefined {
  return projects.find((project) => project.slug === slug);
}

export const enlab = {
  title: "Enlab",
  kind: "Job",
  line: "Developer on the founding team, 2026",
  role: "Software developer, founding team, February to August 2026",
  body: [
    "Enlab makes an AI coding assistant for embedded development teams.",
    "I wrote the parsers that read STM32Cube, PlatformIO, Arduino, ESP-IDF and Zephyr projects, so the assistant knows the board and can build, flash and debug for it.",
    "I also built circuit-board tools that check components, pins, footprints and manufacturer rules.",
  ],
} as const;

export const about = {
  heading: "Hello, I’m Himanshu.",
  body: "I like taking a product from an unclear problem to a working, tested app. Right now that product is DVIndex. My name means moon, hence the moonlight.",
  /** While the storm still hides who it is, and on the way out of it. */
  captions: {
    storm: [{ from: 0, to: 0.2, text: "An unclear problem looks a lot like this." }],
    window: [{ from: 0.25, to: 1, text: "I keep going until something works." }],
  },
  degree: "B.Tech in computer science and engineering, Lovely Professional University, 2022 to 2026.",
  /** These glow on the beams of the room. */
  tools: "Python, TypeScript and SQL. Pandas, NumPy, LangChain and XGBoost. PostgreSQL, DuckDB and React.",
  also: "Also hybrid RAG, reranking, tool calling, LLM evaluation, Next.js, MCP and Git.",
} as const;

export const certificates = [
  {
    title: "AI Agents and Agentic AI Architecture in Python",
    issuer: "Vanderbilt University",
    date: "August 2025",
    url: "https://coursera.org/share/c0c916d553fe7e6a7fcb97218fba584d",
  },
  {
    title: "Supervised Machine Learning: Regression and Classification",
    issuer: "DeepLearning.AI and Stanford Online",
    date: "November 2024",
    url: "https://coursera.org/share/431044c97afc4385f04a9fdd0218d64a",
  },
  {
    title: "Dynamic Programming, Greedy Algorithms",
    issuer: "University of Colorado Boulder",
    date: "April 2024",
    url: "https://coursera.org/share/d276b8738e8d9822625ae1b15a98f0f9",
  },
  {
    title: "Excel Skills for Business",
    issuer: "Macquarie University",
    date: "May 2024",
    url: "https://coursera.org/share/1009d3c01cdd68aef1addeee59c77509",
  },
  {
    title: "R Programming",
    issuer: "Johns Hopkins University",
    date: "May 2024",
    url: "https://coursera.org/share/3e9cede70711b7fdbb69a8c01783267e",
  },
  {
    title: "Approximation Algorithms and Linear Programming",
    issuer: "University of Colorado Boulder",
    date: "May 2024",
    url: "https://coursera.org/share/a784802d0811982b65dcb1bf90edccbb",
  },
  {
    title: "Algorithms on Strings",
    issuer: "University of California San Diego",
    date: "February 2024",
    url: "https://coursera.org/share/6547c68a44057688f3f313f827ca8432",
  },
] as const;

export const contact = {
  heading: "Open to AI engineering, software and data science roles.",
  body: "If you’re building a product or putting a team together, I’d like to hear about it.",
} as const;

export const credits = {
  ridge:
    "The mountains are the Dhauladhar range, drawn from real elevation data. SRTM data courtesy of the U.S. Geological Survey, via Terrain Tiles on AWS (Mapzen). Moon map: NASA’s Scientific Visualization Studio.",
} as const;
