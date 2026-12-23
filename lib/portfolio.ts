import type { StageId } from "@/world/types";

export const profile = {
  name: "Himanshu Kumar",
  role: "Software engineer",
  intro: "Founder of DVIndex, the AI data engineer that hit rank\u00a05 on a UC\u00a0Berkeley benchmark.",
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
  /** Its poster line, short enough to be set large. This is the heading on the home page. */
  claim: string;
  /** What it is, for the list of work. */
  line: string;
  summary: string;
  /** For somebody who reads nothing but the home page: what it is and what it does. The claim doesn’t say whose it is, so the name belongs in here. */
  pitch: string;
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
  /** How high it got in a public test, where and when, and the list as it stood then. Lists move on, so the month is always with it. */
  ranking?: { place: string; where: string; when: string; url: string };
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
  claim: "All your databases. One IDE.",
  line: "The AI data engineer for all your databases",
  summary:
    "All your databases in one IDE, with the AI data engineer that hit rank\u00a05 on UC Berkeley’s DataAgentBench. Ask one question. It queries across them as if they were one, and shows you where every answer came from.",
  pitch:
    "DVIndex puts an AI data engineer to work across Snowflake, PostgreSQL, MongoDB, DuckDB and SQLite as if they were one. Ask in plain words. It hunts down the right tables, writes the SQL and Python, and brings back the answer. Nothing changes until you say yes.",
  part: "Founder. I build it end to end: the interface, the agent and the checks on every answer",
  kind: "Founder",
  date: "Since August 2026, now in beta",
  stack: ["LangChain", "hybrid RAG with reranking", "SQL and Python tools"],
  connects: ["Snowflake", "PostgreSQL", "MongoDB", "DuckDB", "SQLite"],
  site: "https://dvindex.co.in",
  ranking: {
    place: "Rank 5",
    where: "UC Berkeley’s DataAgentBench",
    when: "October 2026",
    url: "https://github.com/ucbepic/DataAgentBench/blob/6ad9d689393ff13b51a6bdcc0b98d1d4d8209f36/README.md#-leaderboard",
  },
  evidence: "https://github.com/Legend398/dvindex-benchmark-evidence",
  captions: [
    { from: 0.147, to: 0.24, text: "One question goes out into the dark." },
    { from: 0.253, to: 0.347, text: "MongoDB answers. So does Snowflake." },
    { from: 0.36, to: 0.44, text: "But each one only knows half the story." },
    { from: 0.46, to: 0.505, text: "One query across both, and it all snaps together." },
    { from: 0.52, to: 0.61, text: "Something this big was in your data the whole time." },
    { from: 0.645, to: 0.745, text: "Three more are waiting in the dark." },
    { from: 0.765, to: 0.88, text: "Now all five answer to you." },
  ],
  shot: {
    src: "/work/dvindex-answer.webp",
    width: 726,
    height: 352,
    alt: "DVIndex answering “Which high-value customers are at churn risk this month?” It plans to combine billing history from Snowflake with product usage from MongoDB and says no single source can answer it.",
    caption: "From the DVIndex demo: one question, two databases, one plan.",
    small: { src: "/work/dvindex-answer-small.webp", width: 604, height: 284 },
  },
  problem: {
    statement: "You already have the answer, split across databases that never talk.",
    detail:
      "Take one question: which customers might leave this month? Billing sits in Snowflake and knows what they pay. Product usage sits in MongoDB and knows if they still log in. Neither can answer alone, and table names don’t explain how a company works.",
  },
  solution: {
    statement: "Say what you need, and DVIndex gets your databases talking.",
    detail:
      "A question to answer, a change to check or an idea to test: DVIndex reads how your databases are built, picks the tables that matter, then writes and runs the SQL and Python.",
  },
  steps: [
    { title: "Ask in plain language", detail: "“Which high-value customers are at churn risk this month?” No table names and no SQL." },
    { title: "See the plan", detail: "It says which sources it needs, and why. Here that is billing history from Snowflake and product usage from MongoDB." },
    {
      title: "Leave out the rest",
      detail: "Of the six datasets in the demo it takes four. The staff table and the website’s articles can’t answer a question about customers leaving, so it leaves them out.",
    },
    { title: "Run one query across both", detail: "It writes the query and runs it over both databases. In the demo it scores 214 customers and finds 38 at high risk. The query stays right next to the answer." },
    {
      title: "See what a change could touch",
      detail: "To keep the result, a table has to be added. First DVIndex lists what could change with it: in the demo a new table, an updated one, a dashboard and about 12,600 rows.",
    },
    { title: "Say yes", detail: "Nothing is changed until somebody approves it. A snapshot is kept, so it can be undone." },
  ],
  built: [
    { title: "The workspace", body: "Chat, lineage, pipelines and connections in one place. The plan, the query and the result stay visible." },
    { title: "The agent", body: "It plans the steps, then calls SQL and Python tools across the connected databases. Every tool has scoped permissions and typed results, so each step builds on the last." },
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
      body: "DVIndex went through UC Berkeley’s whole benchmark five times over: 54 questions, 270 runs, with every step, prompt and setting on record.",
    },
  ],
  results: {
    statement: "Started in August. Rank\u00a05 in the world on UC\u00a0Berkeley’s benchmark by October.",
    figures: [
      { value: "87.68%", label: "accuracy on DataAgentBench, October 2026" },
      { value: "100%", label: "on five whole datasets: not one wrong answer" },
      { value: "270", label: "runs, and every one of them is public" },
    ],
    list: [
      "DVIndex finished 5.6 points clear of Sarvam Code and 11.8 clear of Altimate Code.",
      "DataAgentBench tests exactly what DVIndex is built for: every dataset in it is split across at least two databases.",
      "Want in? The beta is taking requests.",
    ],
  },
  screens: [
    {
      src: "/work/dvindex-demo.webp",
      width: 1280,
      height: 633,
      alt: "DVIndex planning its answer to “Which high-value customers are at churn risk this month?” It takes subscriptions from Snowflake, and usage events and support tickets from MongoDB. “This needs both sources”, it says. “No single source can answer it.”",
      caption: "The 48-second demo: from the question to the finished change.",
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
    claim: "Make the\u00a0AI prove it.",
    line: "Keeps AI coding agents honest",
    summary:
      "The command-line tool that holds coding agents to their word, built on top of an open-source project. Plan the work, pass real tests, survive a second check. No proof, no finish.",
    pitch:
      "Coding agents love to say they’re done. Loop Engineering, my extension to an open-source coding-agent project, won’t take their word for it. It runs the tests itself, locks every pass to the code that earned it, and tears it up if one file changes.",
    part: "Everything shown here: the task commands, the lock on every pass, and the memory between sessions",
    kind: "Open-source tool",
    date: "2026",
    stack: ["TypeScript", "Node.js", "MCP", "Git"],
    repository: "https://github.com/Legend398/loop-engineering",
    captions: [
      { from: 0.13, to: 0.455, text: "The tests pass, and the agent thinks it’s home." },
      { from: 0.47, to: 0.6, text: "One changed file later, that pass is worth nothing." },
      { from: 0.615, to: 0.955, text: "Round it goes again, until the pass is real." },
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
      statement: "The most dangerous test result is a pass that’s out of date.",
      detail:
        "An agent gets its pass, then touches one more file. The screen still says passed, so nobody looks again. And on a long task it loses the thread, so the plan can’t live only in the chat.",
    },
    solution: {
      statement: "Every pass is locked to the exact code that earned it.",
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
      detail: "The late change would have tried declined cards again. The old pass would have let it through. Loop Engineering didn’t.",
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
        detail: "Short, clear steps on record, so a new session can read them and carry on.",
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
        detail: "Somebody else goes over the change, and their name goes on the record.",
        command: "loop task check pass \"Tests and diff review passed\" --checker reviewer-1",
      },
      {
        title: "Finish",
        detail: "The task is done when the pass matches the code, and not a moment before.",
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
        title: "A memory in one file",
        body: "The goal, the plan, the changed files and the last results, all in one place, so a new session picks up right where the last one stopped. What is in the repository always wins over what is in the file.",
      },
      {
        title: "Finding the right code first",
        body: "I taught the agent to ask Codebase Memory, an index of the repository, before it opens a single file. It goes straight to the ones that matter.",
      },
    ],
    results: {
      statement: "An out-of-date pass doesn’t stand a chance.",
      figures: [
        { value: "54", label: "tests stand behind it" },
        { value: "9", label: "of them try to sneak a late change past it. Every one gets caught" },
      ],
      list: [
        "npm test, pytest, cargo test: it runs your project’s own tests, whatever the language.",
        "Close the session and open a new one, and the agent carries on at the step where it stopped.",
      ],
    },
    origin: { name: "Cobus Greyling’s project", url: "https://github.com/cobusgreyling/loop-engineering" },
    screens: [],
  },
  {
    slug: "stocklane",
    stage: "stocklane",
    title: "Stocklane",
    claim: "Nothing gets sold twice.",
    line: "The inventory app that refuses to oversell",
    summary:
      "An inventory app that takes overselling personally. Every order is reserved whole, in one database transaction, or the stock doesn’t move at all.",
    pitch:
      "Stocklane runs inventory and orders on one hard rule: an order gets everything on its list, or nothing at all. However many orders race for the last unit, exactly one wins.",
    part: "All of it: the interface, the order rules, the database and the tests",
    kind: "Web app",
    date: "2026",
    stack: ["Next.js", "React", "TypeScript", "SQLite", "Zod"],
    repository: "https://github.com/Legend398/stocklane",
    captions: [
      { from: 0.22, to: 0.34, text: "Two orders walk in, both after the last box." },
      { from: 0.37, to: 0.53, text: "One of them takes its whole list in a single move." },
      { from: 0.555, to: 0.84, text: "The other is one box short, so it gets nothing at all." },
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
      statement: "Sell the last one twice and somebody gets an apology.",
      detail:
        "Update inventory row by row and one line can succeed before another fails. The result is an oversold product or a half-reserved order.",
    },
    solution: {
      statement: "Check it all and take it all in one move, or take nothing.",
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
        body: "The one gate to the stock. Every order goes through it whole, and nothing else in the app can reserve a unit.",
      },
      {
        title: "Inventory and order screens",
        body: "Forms and tables that show on-hand, reserved and available stock, and explain an order’s state before you act on it.",
      },
      {
        title: "Order rules",
        body: "Fulfilment, cancellation and restocking. An order can be fulfilled or cancelled only once, so it can’t change the stock twice.",
      },
    ],
    results: {
      statement: "Two orders went after the last unit. Exactly one got it.",
      figures: [
        { value: "20", label: "tests cover the order rules and what people can type in" },
        { value: "Zero", label: "units sold twice, in any of them" },
      ],
      list: [
        "The last unit has a test of its own: the second order is turned down and leaves no trace.",
        "One more test drives the real screens in a browser: reserve, fulfil, cancel, and ask for too much.",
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
        caption: "The second order came from an out-of-date page: two of them and a desk lamp. The app caught it and turned down all of it, the lamp too.",
        small: { src: "/work/stocklane-refused-small.webp", width: 390, height: 406 },
      },
    ],
  },
  {
    slug: "credit-risk-explorer",
    stage: "credit",
    title: "Credit Risk Explorer",
    claim: "Bad loans leave clues.",
    line: "Sniffs out bad loans before anybody signs",
    summary:
      "A model trained on 800 real loans goes looking for the next bad one, and in testing it caught more than 7\u00a0in\u00a010. Give it eight details, and it scores the risk out of 100.",
    pitch:
      "Tell Credit Risk Explorer eight things about a loan, and a model that studied 800 real ones puts a number on the risk. On loans it had never seen, it caught more than 7\u00a0in\u00a010 of the bad ones.",
    part: "All of it: the form, the data preparation, the model and the tests",
    kind: "Machine-learning app",
    date: "2025",
    stack: ["Python", "XGBoost", "scikit-learn", "Streamlit", "pytest"],
    repository: "https://github.com/Legend398/credit-risk-explorer",
    live: "https://creditrscoring.streamlit.app/",
    captions: [
      { from: 0.22, to: 0.385, text: "Eight facts about one loan, and each one is a clue." },
      { from: 0.4, to: 0.58, text: "A model that has seen 800 real loans reads all eight at once." },
      { from: 0.61, to: 0.73, text: "72 out of 100. The higher it climbs, the riskier the loan." },
      { from: 0.75, to: 0.88, text: "From 50 up, look again before you cross." },
    ],
    inputs: ["Amount", "Duration", "Purpose", "Instalment rate", "Checking account", "Savings", "Employment", "Credit history"],
    shot: {
      src: "/work/credit-risk-score.webp",
      width: 398,
      height: 221,
      alt: "Credit Risk Explorer result: risk score 72 out of 100, risk band high, additional model review suggested.",
      caption: "A real result from the app.",
    },
    problem: {
      statement: "Bad loans look a lot like good ones on the day they’re signed.",
      detail:
        "The clues are there, but none of them gives it away alone: how much, how long, what for, what is in the bank. Somebody has to read them all together. And a new loan has to be prepared exactly like the ones in training, or the score means nothing.",
    },
    solution: {
      statement: "Eight clues go in. One score tells you how worried to be.",
      detail:
        "Between them is one saved pipeline. It encodes the categories and runs the XGBoost model, for a new loan just as it did in training. The app turns the result into a number from 0 to 100, calls it low, medium or high, and says when to look again.",
    },
    steps: [
      { title: "Fill in eight details", detail: "Four about the loan: amount, duration, purpose and instalment rate, the share of income that goes on instalments. Four about the person: checking account, savings, employment and credit history." },
      { title: "Check the values", detail: "Anything missing, unknown or out of range is turned down before the model sees it. A loan can run for 4 to 72 months, for example, and nothing else." },
      { title: "Prepare the data", detail: "A model only reads numbers. So an answer like “new car” gets a code, and the saved encoder turns it into the columns the model learned from." },
      { title: "Run XGBoost", detail: "A hundred decision trees add up to one score. Bad loans counted 2.33 times as much in training, because there are fewer of them." },
      { title: "Read the result", detail: "Below 33 the risk is low, and from 66 it is high. From 50 the app asks for a second look, so the 72 in the picture gets one." },
    ],
    built: [
      {
        title: "Streamlit interface",
        body: "The form and the verdict, live on the web for anybody to try, with a clear message for every invalid value.",
      },
      {
        title: "One saved pipeline",
        body: "Preprocessing and XGBoost in a single scikit-learn pipeline, so training and the live app transform data the same way.",
      },
      {
        title: "Repeatable training",
        body: "A fixed stratified split, model training, a saved model file, and evaluation by ROC-AUC and bad-credit recall.",
      },
    ],
    results: {
      statement: "It caught more than 7\u00a0in\u00a010 bad loans it had never seen before.",
      figures: [
        { value: "71.7%", label: "of the bad loans caught" },
        { value: "0.756", label: "ROC-AUC on 200 held-out loans" },
        { value: "800", label: "real loans it learned from" },
      ],
      list: [
        "It’s built to hunt the bad ones: in training they counted more than twice as much as the good ones.",
        "The whole way is tested, from the form to the score.",
      ],
    },
    data: { name: "South German Credit, 1,000 loans", url: "https://archive.ics.uci.edu/dataset/573/south%2Bgerman%2Bcredit%2B" },
    screens: [
      {
        src: "/work/credit-risk-form-top.webp",
        width: 1040,
        height: 523,
        alt: "The Credit Risk Explorer form, filled in, and its verdict: a risk score of 72 out of 100, risk band high, additional model review suggested.",
        caption: "Tell it about the loan, and the model takes it from there.",
        small: { src: "/work/credit-risk-form-small.webp", width: 528, height: 630 },
      },
      {
        src: "/work/credit-risk-score.webp",
        width: 398,
        height: 221,
        alt: "Risk score 72 out of 100, risk band high, additional model review suggested.",
        caption: "The verdict on one card: the score, the risk band, and what to do next.",
      },
    ],
  },
];

export function getProject(slug: string): Project | undefined {
  return projects.find((project) => project.slug === slug);
}

export const enlab = {
  title: "Enlab",
  kind: "Founding team",
  line: "Taught an AI to understand hardware",
  role: "Software developer, founding team, February to August 2026",
  body: [
    "Enlab makes an AI coding assistant for embedded development teams.",
    "I wrote the parsers that read STM32Cube, PlatformIO, Arduino, ESP-IDF and Zephyr projects, so the assistant knows the board and can build, flash and debug for it.",
    "I also built circuit-board tools that pick components and check pins, footprints and manufacturer rules.",
  ],
} as const;

export const about = {
  heading: "Hello, I’m Himanshu.",
  body: "In 2026 alone I joined a founding team, finished my degree, founded DVIndex and took it to rank\u00a05 in the world on DataAgentBench. My name means moon, hence the moonlight.",
  /** While the storm still hides who it is, and on the way out of it. */
  captions: {
    storm: [{ from: 0, to: 0.2, text: "Every hard problem starts out like this." }],
    window: [{ from: 0.25, to: 1, text: "I don’t stop until it works." }],
  },
  degree: "B.Tech in computer science and engineering, Lovely Professional University, 2022 to 2026.",
  /** These glow on the beams of the room. */
  tools: "Python, TypeScript and SQL. Pandas, NumPy, LangChain and XGBoost. PostgreSQL, DuckDB and React.",
  also: "I build AI agents with hybrid RAG, reranking, tool calling, MCP and LLM evaluation. Next.js and Git, too.",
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
  {
    title: "Excel Skills for Business",
    issuer: "Macquarie University",
    date: "May 2024",
    url: "https://coursera.org/share/1009d3c01cdd68aef1addeee59c77509",
  },
] as const;

export const contact = {
  heading: "Bring me your hardest problem.",
  body: "I’m open to roles in AI engineering, software and data science. If you’re building something big, write to me.",
} as const;

export const credits = {
  ridge:
    "The mountains are the Dhauladhar range, drawn from real elevation data. SRTM data courtesy of the U.S. Geological Survey, via Terrain Tiles on AWS (Mapzen). Moon map: NASA’s Scientific Visualization Studio.",
} as const;
