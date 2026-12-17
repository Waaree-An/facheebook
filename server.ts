import express, { type Response } from "express";
import path from "path";
import { readFile } from "node:fs/promises";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { rateLimit } from "express-rate-limit";
import dotenv from "dotenv";

// Load env files before any endpoint reads process.env.
// `.env` holds shared defaults; `.env.local` holds developer secrets (e.g. GEMINI_API_KEY)
// and is gitignored, so it intentionally wins over both `.env` and any ambient shell value.
dotenv.config({ path: ".env" });
dotenv.config({ path: ".env.local", override: true });

// Model used for all AI generation. `gemini-2.5-flash` was retired for new API keys,
// so we default to the current flash model and allow overriding it via env.
//
// Gemini enforces the free-tier request quota PER MODEL. When one model's daily
// quota is exhausted, every request to that model fails with 429 RESOURCE_EXHAUSTED
// even though the key is perfectly valid. To avoid a single exhausted model taking
// the whole AI feature down, we keep an ordered fallback chain: try the primary
// model first, then the alternatives, and only fall back to canned content if every
// candidate is unavailable.
//
// GEMINI_FALLBACK_MODELS is a comma-separated list; it defaults to models that are
// reachable with the same key. Verify what your key can reach with:
//   node scripts/probe-models.mjs
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const GEMINI_FALLBACK_MODELS = (process.env.GEMINI_FALLBACK_MODELS || "gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite")
  .split(",")
  .map((m) => m.trim())
  .filter(Boolean);

// Primary model first, then the fallbacks, without duplicates.
const AI_MODEL_CHAIN: string[] = [
  ...new Set([GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS]),
];

// Every AI endpoint can fall back to an offline response when the key is missing
// or Gemini errors out. The fallback is deliberately high quality, which means a
// caller cannot tell real AI output from a canned answer by shape alone. We tag
// every response with `source` so clients and smoke tests can verify that the
// real Gemini path actually served the request.
const AI_SOURCE_AI = "ai";
const AI_SOURCE_FALLBACK = "fallback";

// Generative requests can take 30s+ under load, so the AI call budget is generous.
// The HTTP layer (and the browser client) must be allowed to wait at least this long.
// The budget covers the WHOLE model chain, so it must be comfortably larger than
// a single attempt (see AI_ATTEMPT_TIMEOUT_MS) times the number of candidates.
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS) || 120000;

// Per-attempt ceiling. The model chain can contain several candidates, so a
// single hung call must not consume the whole request budget.
const AI_ATTEMPT_TIMEOUT_MS = Number(process.env.AI_ATTEMPT_TIMEOUT_MS) || 20000;

// Gemini intermittently answers 503 UNAVAILABLE ("high demand") even for a valid key.
// Without a retry the app silently degrades to the offline fallback, which looks like
// success to the user. We retry those transient failures with a short backoff.
//
// A 429 RESOURCE_EXHAUSTED is different: on the free tier it usually means the
// *daily* quota is exhausted (the error even asks us to retry in ~17h). Retrying that
// is pointless and only burns attempts, so quota errors are classified as
// non-retryable and fail over to the fallback immediately.
const AI_MAX_ATTEMPTS = Number(process.env.AI_MAX_ATTEMPTS) || 3;
const AI_RETRY_BASE_DELAY_MS = Number(process.env.AI_RETRY_BASE_DELAY_MS) || 800;

/** True when the error is a hard quota/limit rejection that a retry cannot fix. */
function isQuotaAiError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /RESOURCE_EXHAUSTED|quota exceeded|exceeded your current quota/i.test(message);
}

/** True when an error looks like a transient upstream condition worth retrying. */
function isTransientAiError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  // Quota exhaustion is never transient: the limit resets on a daily or per-minute window.
  if (isQuotaAiError(err)) return false;
  // An aborted or timed-out attempt means the model did not answer in time. The
  // next model in the chain may still be healthy, so treat it as transient.
  if (/abort|timeout|timed out|ETIMEDOUT/i.test(message)) return true;
  return /\b(500|502|503|504)\b/.test(message) || /UNAVAILABLE|high demand|overloaded|503/i.test(message);
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) {
    reject(signal.reason);
    return;
  }
  const timer = setTimeout(() => {
    signal.removeEventListener("abort", onAbort);
    resolve();
  }, ms);
  const onAbort = () => {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
    reject(signal.reason);
  };
  signal.addEventListener("abort", onAbort, { once: true });
});

/**
 * Runs a Gemini generateContent call against the configured model chain.
 *
 * Two independent failure modes are handled:
 *  - Transient upstream errors (503 "high demand") are retried with backoff on
 *    the same model.
 *  - Per-model quota exhaustion (429 RESOURCE_EXHAUSTED) is NOT retryable on the
 *    same model, but another model in the chain may still have quota, so we
 *    advance to the next candidate.
 *
 * @param label short endpoint name used in log lines
 * @returns the raw JSON text produced by the model
 */
async function generateWithRetry(
  ai: GoogleGenAI,
  label: string,
  contents: string,
  signal: AbortSignal,
): Promise<{ text: string; model: string }> {
  let lastError: unknown;

  for (let m = 0; m < AI_MODEL_CHAIN.length; m++) {
    const model = AI_MODEL_CHAIN[m];

    for (let attempt = 1; attempt <= AI_MAX_ATTEMPTS; attempt++) {
      try {
        if (signal.aborted) {
          throw signal.reason instanceof Error ? signal.reason : new Error("AI request was cancelled.");
        }
        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            responseMimeType: "application/json",
            maxOutputTokens: 4_096,
            // Bound every individual call so one unresponsive model cannot consume
            // the entire request budget that the whole model chain has to share.
            httpOptions: { timeout: AI_ATTEMPT_TIMEOUT_MS },
            abortSignal: signal,
          },
        });
        const text = response.text;
        if (!text) throw new Error("No response");
        if (attempt > 1) {
          console.warn(`${label}: AI call succeeded on attempt ${attempt}/${AI_MAX_ATTEMPTS} (${model}).`);
        } else if (m > 0) {
          console.warn(`${label}: primary model ${AI_MODEL_CHAIN[0]} unavailable, served by fallback model ${model}.`);
        }
        return { text, model };
      } catch (err) {
        if (signal.aborted) {
          throw signal.reason instanceof Error ? signal.reason : new Error("AI request was cancelled.");
        }
        lastError = err;
        const canRetry = attempt < AI_MAX_ATTEMPTS && isTransientAiError(err);
        if (!canRetry) {
          if (isQuotaAiError(err)) {
            // Quota is enforced per model, so another candidate may still work.
            console.warn(
              `${label}: model ${model} is out of quota (RESOURCE_EXHAUSTED); ` +
                `trying the next model in the chain.`,
            );
          } else {
            console.error(`${label}: model ${model} failed and cannot be retried:`, (err as Error)?.message ?? err);
          }
          break; // move on to the next model in the chain
        }
        const delay = AI_RETRY_BASE_DELAY_MS * 2 ** (attempt - 1);
        console.warn(
          `${label}: transient AI failure on ${model} (attempt ${attempt}/${AI_MAX_ATTEMPTS}), retrying in ${delay}ms:`,
          (err as Error)?.message ?? err,
        );
        await sleep(delay, signal);
      }
    }
  }

  console.error(
    `${label}: every model in the chain failed; serving the offline fallback.`,
    (lastError as Error)?.message ?? lastError,
  );
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

const app = express();
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_SITE_URL = (() => {
  const configuredUrl = process.env.PUBLIC_SITE_URL?.trim();
  if (!configuredUrl) return null;
  const parsedUrl = new URL(configuredUrl);
  if (
    !["http:", "https:"].includes(parsedUrl.protocol) ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.search ||
    parsedUrl.hash ||
    (process.env.NODE_ENV === "production" && parsedUrl.protocol !== "https:") ||
    (parsedUrl.pathname !== "/" && parsedUrl.pathname !== "")
  ) {
    throw new Error("PUBLIC_SITE_URL must be a public HTTPS origin in production, without a path, credentials, query, or fragment.");
  }
  return parsedUrl.origin;
})();
const API_ALLOWED_ORIGINS = new Set([
  "https://localhost",
  "http://localhost",
  ...((process.env.API_ALLOWED_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean)),
  ...(PUBLIC_SITE_URL ? [PUBLIC_SITE_URL] : []),
]);

app.use("/api", (req, res, next) => {
  const origin = req.get("Origin");
  if (!origin) return next();

  const requestOrigin = `${req.protocol}://${req.get("host")}`;
  if (origin === requestOrigin) return next();
  if (!API_ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: "This origin is not allowed to access the API." });
  }

  res.set("Access-Control-Allow-Origin", origin);
  res.set("Vary", "Origin");
  res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.set("Access-Control-Max-Age", "86400");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

const aiApiLimiter = rateLimit({
  // Process-local store is suitable for the current single-instance Render service.
  // Use a shared store if the service is scaled to multiple instances.
  windowMs: 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many AI requests. Please wait a minute and try again." });
  },
});

app.use(
  ["/api/study-summary", "/api/ai-study-tip", "/api/ai-generate-quiz"],
  (req, res, next) => req.method === "POST" ? aiApiLimiter(req, res, next) : next(),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ limit: "100kb", extended: true, parameterLimit: 100 }));

// Lazy-initialized Google GenAI client
let genAiClient: GoogleGenAI | null = null;
function getGenAi(): GoogleGenAI | null {
  if (!genAiClient && process.env.GEMINI_API_KEY) {
    genAiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return genAiClient;
}

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readTextField(body: JsonRecord, key: string, maxLength: number, required = false): string | null {
  const value = body[key];
  if ((value === undefined || value === null) && !required) return "";
  if (typeof value !== "string") return null;
  const text = value.trim();
  if ((required && !text) || text.length > maxLength) return null;
  return text;
}

function readTextArrayField(body: JsonRecord, key: string, maxItems: number, maxItemLength: number): string[] | null {
  const value = body[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) return null;
  if (!value.every((item) => typeof item === "string" && item.trim().length <= maxItemLength)) return null;
  return value.map((item: string) => item.trim()).filter(Boolean);
}

function boundedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

function normalizeStudySummary(value: unknown) {
  if (!isJsonRecord(value)) return null;
  const summary = boundedText(value.summary, 4_000);
  const studyTip = boundedText(value.studyTip, 2_000);
  if (!summary || !studyTip || !Array.isArray(value.keyTakeaways) || !Array.isArray(value.flashcards)) return null;
  if (value.keyTakeaways.length < 1 || value.keyTakeaways.length > 8 || value.flashcards.length < 1 || value.flashcards.length > 10) return null;

  const keyTakeaways = value.keyTakeaways.map((item) => boundedText(item, 1_000));
  const flashcards = value.flashcards.map((item) => {
    if (!isJsonRecord(item)) return null;
    const front = boundedText(item.front, 1_000);
    const back = boundedText(item.back, 2_000);
    return front && back ? { front, back } : null;
  });
  if (keyTakeaways.some((item) => !item) || flashcards.some((item) => !item)) return null;
  return { summary, keyTakeaways, flashcards, studyTip };
}

function normalizeStudyTip(value: unknown) {
  if (!isJsonRecord(value)) return null;
  const title = boundedText(value.title, 160);
  const content = boundedText(value.content, 3_000);
  if (!title || !content || !Array.isArray(value.tags) || value.tags.length > 10) return null;
  const tags = value.tags.map((tag) => boundedText(tag, 40));
  if (tags.some((tag) => !tag)) return null;
  return { title, content, tags };
}

function normalizeQuiz(value: unknown) {
  if (!isJsonRecord(value) || !Array.isArray(value.questions) || value.questions.length < 1 || value.questions.length > 10) return null;
  const questions = [];
  for (const item of value.questions) {
    if (!isJsonRecord(item)) return null;
    const type = item.type;
    const question = boundedText(item.question, 1_000);
    const correctAnswer = typeof item.correctAnswer === "string" || typeof item.correctAnswer === "number"
      ? String(item.correctAnswer).trim()
      : "";
    const explanation = item.explanation === undefined ? "" : boundedText(item.explanation, 2_000);
    const difficulty = item.difficulty;
    const points = item.points;
    if (!question || !correctAnswer || explanation === null
      || !["multiple_choice", "true_false", "short_answer"].includes(String(type))
      || !["easy", "medium", "hard"].includes(String(difficulty))
      || typeof points !== "number" || !Number.isFinite(points) || points < 1 || points > 30) return null;

    let options: string[] | undefined;
    if (type === "multiple_choice") {
      if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 6) return null;
      options = item.options.map((option) => boundedText(option, 500) ?? "");
      if (options.some((option) => !option)) return null;
      const answerIndex = /^\d+$/.test(correctAnswer)
        ? Number(correctAnswer)
        : options.findIndex((option) => option.toLowerCase() === correctAnswer.toLowerCase());
      if (answerIndex < 0 || answerIndex >= options.length) return null;
    } else if (type === "true_false" && !["true", "false", "0", "1", "a", "b"].includes(correctAnswer.toLowerCase())) {
      return null;
    }

    questions.push({
      type: type as "multiple_choice" | "true_false" | "short_answer",
      question,
      options,
      correctAnswer,
      explanation,
      difficulty: difficulty as "easy" | "medium" | "hard",
      points,
    });
  }
  return { questions };
}

async function runAiRequest<T>(res: Response, operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("AI generation timed out.")), AI_TIMEOUT_MS);
  const abortOnDisconnect = () => {
    if (!res.writableEnded) controller.abort(new Error("Client disconnected."));
  };
  res.once("close", abortOnDisconnect);
  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timeout);
    res.off("close", abortOnDisconnect);
  }
}

function makeStudySummaryFallback(title: string, subject: string, notes: string) {
  return {
    summary: `Academic synthesis for ${title}: Review foundational definitions, clarify key mechanisms, and summarize takeaways in your own words.`,
    keyTakeaways: [
      `Understand core formulas and definitions in ${title}.`,
      `Contrast theoretical models with real-world student practice problems.`,
      `Practice active recall by testing memory without opening the notes.`,
    ],
    flashcards: [{
      front: `What is the primary theorem or mechanism in ${title}?`,
      back: notes.slice(0, 140) || `Core concept emphasizing structured problem solving in ${subject || "general studies"}.`,
    }],
    studyTip: "Set a 25-minute Pomodoro timer and write out the main mechanism from memory on a blank sheet.",
    source: AI_SOURCE_FALLBACK,
  };
}

function makeStudyTipFallback(topic: string) {
  return {
    title: "Micro-Interleaving Method",
    content: `Alternate between two related subjects while studying ${topic || "complex material"}. Switching contexts forces the brain to re-categorize information and can improve test-day retention.`,
    tags: ["Interleaving", "Focus", "Retention"],
    source: AI_SOURCE_FALLBACK,
  };
}

function makeQuizFallback(title: string, subject: string, takeaways: string[]) {
  const questions = takeaways.slice(0, 3).map((takeaway) => ({
    type: "multiple_choice",
    question: `What is a key concept from "${title}"?`,
    options: [
      takeaway.slice(0, 80),
      "This is not directly related to the material",
      "A general concept that may not apply here",
      "An unrelated topic from a different subject",
    ],
    correctAnswer: "0",
    explanation: takeaway,
    difficulty: "medium",
    points: 10,
  }));
  if (!questions.length) {
    questions.push({
      type: "multiple_choice",
      question: `What is the main topic of "${title}"?`,
      options: [subject || "General Studies", "Mathematics", "History", "Literature"],
      correctAnswer: "0",
      explanation: `This material covers ${title} in the subject area of ${subject || "general studies"}.`,
      difficulty: "easy",
      points: 10,
    });
  }
  return { questions, source: AI_SOURCE_FALLBACK };
}

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    app: "FacheeBook",
    time: new Date().toISOString(),
    // Reports AI readiness without ever echoing the secret. `model` mirrors the
    // value the server actually uses, so a misconfigured GEMINI_MODEL is visible.
    ai: {
      configured: Boolean(process.env.GEMINI_API_KEY),
      model: GEMINI_MODEL,
      // The full candidate chain used when a model is out of quota or overloaded.
      modelChain: AI_MODEL_CHAIN,
    },
  });
});

// Endpoint: Generate Study Takeaways & Flashcards from Reading Material Notes
app.post("/api/study-summary", async (req, res) => {
  const body = isJsonRecord(req.body) ? req.body : null;
  const title = body && readTextField(body, "title", 200, true);
  const subject = body && readTextField(body, "subject", 160);
  const description = body && readTextField(body, "description", 8_000);
  const notes = body && readTextField(body, "notes", 60_000);
  if (!body || title === null || subject === null || description === null || notes === null) {
    return res.status(400).json({ error: "Provide a title and valid text fields within the supported size limits." });
  }

  try {
    const ai = getGenAi();
    if (!ai) {
      return res.json(makeStudySummaryFallback(title, subject, notes));
    }

    const prompt = `You are an academic learning coach for students at 'FacheeBook'.
Analyze the following reading material and produce a structured JSON response:
Title: ${title}
Subject: ${subject || 'General'}
Description: ${description || ''}
Notes/Content: ${notes || 'No detailed notes provided'}

Respond strictly with valid JSON with keys:
{
  "summary": "2-sentence high-impact academic overview",
  "keyTakeaways": ["4 clear, exam-tested bullet points"],
  "flashcards": [
    {"front": "Question/Prompt 1", "back": "Precise answer 1"},
    {"front": "Question/Prompt 2", "back": "Precise answer 2"},
    {"front": "Question/Prompt 3", "back": "Precise answer 3"}
  ],
  "studyTip": "One actionable high-retention study technique specifically for this topic"
}`;

    const { text, model } = await runAiRequest(res, (signal) => generateWithRetry(ai, "study-summary", prompt, signal));
    if (!text) throw new Error("No response");

    const parsed = normalizeStudySummary(JSON.parse(text));
    if (!parsed) throw new Error("AI study summary response failed validation.");
    return res.json({ ...parsed, source: AI_SOURCE_AI, model });
  } catch (err) {
    console.warn("AI Study Summary fallback triggered:", err instanceof Error ? err.message : err);
    if (res.destroyed || res.headersSent) return;
    return res.json(makeStudySummaryFallback(title, subject, notes));
  }
});

// Endpoint: Generate Community Study Tip
app.post("/api/ai-study-tip", async (req, res) => {
  const body = isJsonRecord(req.body) ? req.body : null;
  const topic = body && readTextField(body, "topic", 160);
  const category = body && readTextField(body, "category", 100);
  if (!body || topic === null || category === null) {
    return res.status(400).json({ error: "Topic and category must be valid text within the supported size limits." });
  }

  try {
    const ai = getGenAi();
    if (!ai) {
      return res.json({
        title: `Rapid Recall System for ${topic || 'Exams'}`,
        content: `When reviewing ${topic || 'complex reading'}, use the 'Teach-Back' rule: summarize the chapter in 60 seconds into a voice memo. Listening to your own explanation exposes gaps immediately.`,
        tags: ['Active Recall', 'Voice Notes', 'Fachee Tip'],
        source: AI_SOURCE_FALLBACK,
      });
    }

    const prompt = `Generate a practical, memorable student study tip for FacheeBook regarding "${topic || 'effective studying'}" in category "${category || 'active_recall'}".
Return JSON:
{
  "title": "Punchy Catchy Title",
  "content": "Actionable 2-3 sentence tip describing exact steps",
  "tags": ["Tag1", "Tag2", "Tag3"]
}`;
    const { text, model } = await runAiRequest(res, (signal) => generateWithRetry(ai, "ai-study-tip", prompt, signal));

    if (text) {
      const parsed = normalizeStudyTip(JSON.parse(text));
      if (!parsed) throw new Error("AI study tip response failed validation.");
      return res.json({ ...parsed, source: AI_SOURCE_AI, model });
    }
    throw new Error("Empty AI text");
  } catch (err) {
    console.warn("AI Study Tip fallback triggered:", err instanceof Error ? err.message : err);
    if (res.destroyed || res.headersSent) return;
    return res.json(makeStudyTipFallback(topic));
  }
});

// Endpoint: Generate AI Practice Quiz from Study Material
app.post("/api/ai-generate-quiz", async (req, res) => {
  const body = isJsonRecord(req.body) ? req.body : null;
  const title = body && readTextField(body, "title", 200, true);
  const subject = body && readTextField(body, "subject", 160);
  const description = body && readTextField(body, "description", 8_000);
  const notes = body && readTextField(body, "notes", 60_000);
  const takeaways = body && readTextArrayField(body, "keyTakeaways", 20, 1_000);
  if (!body || title === null || subject === null || description === null || notes === null || takeaways === null) {
    return res.status(400).json({ error: "Provide a title and valid quiz fields within the supported size limits." });
  }

  try {
    const ai = getGenAi();
    if (!ai) return res.json(makeQuizFallback(title, subject, takeaways));

    const takeawaysText = takeaways.join('\n- ');
    const prompt = `You are an academic quiz generator for FacheeBook, a student learning platform.

Generate a practice quiz with 3-5 questions based on this study material:

Title: ${title}
Subject: ${subject || 'General Studies'}
Description: ${description || ''}
Key Takeaways:
${takeawaysText || 'No key takeaways provided'}
Notes: ${notes || 'No notes provided'}

Requirements:
- Mix of question types: multiple_choice, true_false, short_answer
- Each question must have a clear correct answer
- Include explanations for why answers are correct
- Assign difficulty: easy, medium, or hard
- Assign points: 5-15 per question
- Focus on key concepts and exam-relevant content

Respond strictly with valid JSON:
{
  "questions": [
    {
      "type": "multiple_choice",
      "question": "Question text here?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": "0",
      "explanation": "Why this answer is correct",
      "difficulty": "medium",
      "points": 10
    }
  ]
}`;

    const { text, model } = await runAiRequest(res, (signal) => generateWithRetry(ai, "ai-generate-quiz", prompt, signal));
    if (!text) throw new Error("No response");

    const parsed = normalizeQuiz(JSON.parse(text));
    if (!parsed) throw new Error("AI quiz response failed validation.");
    return res.json({ ...parsed, source: AI_SOURCE_AI, model });
  } catch (err) {
    console.warn("AI Quiz generation fallback triggered:", err instanceof Error ? err.message : err);
    if (res.destroyed || res.headersSent) return;
    return res.json(makeQuizFallback(title, subject, takeaways));
  }
});

async function startServer() {
  const isProduction =
    process.env.NODE_ENV === "production" ||
    (process.argv[1] && process.argv[1].includes("dist")) ||
    (typeof __filename !== "undefined" && __filename.includes("dist"));

  // Unmatched /api/* routes must return JSON, never the SPA shell, so client
  // `res.json()` calls fail with a clear error instead of a parse exception.
  app.use("/api", (req, res) => {
    res.status(404).json({ error: `Unknown API endpoint: ${req.method} /api${req.path}` });
  });

  app.get("/", async (_req, res, next) => {
    try {
      const landingPath = path.join(process.cwd(), isProduction ? "dist" : "public", "landing.html");
      const template = await readFile(landingPath, "utf8");
      let landingPage = template
        .replaceAll("__PUBLIC_SITE_URL__", PUBLIC_SITE_URL ?? "")
        .replace("__PUBLIC_SITE_URL_JSON__", PUBLIC_SITE_URL ? JSON.stringify(PUBLIC_SITE_URL) : "null");
      if (!PUBLIC_SITE_URL) {
        landingPage = landingPage
          .replace(/\s*<meta property="og:url"[^>]*>\s*/, "\n")
          .replace(/\s*<link rel="canonical"[^>]*>\s*/, "\n");
      }
      res.type("html").send(landingPage);
    } catch (error) {
      next(error);
    }
  });

  app.get("/robots.txt", (_req, res) => {
    const sitemapLine = PUBLIC_SITE_URL ? `Sitemap: ${PUBLIC_SITE_URL}/sitemap.xml\n` : "";
    res.type("text/plain").send(`User-agent: *\nAllow: /\nDisallow: /api/\n${sitemapLine}`);
  });

  app.get("/sitemap.xml", (_req, res) => {
    if (!PUBLIC_SITE_URL) {
      return res.status(503).type("text/plain").send("Set PUBLIC_SITE_URL to the public HTTPS site origin to generate the sitemap.");
    }
    res.type("application/xml").send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${PUBLIC_SITE_URL}/</loc></url></urlset>`,
    );
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const host = isProduction ? "0.0.0.0" : "127.0.0.1";
  app.listen(PORT, host, () => {
    console.log(`FacheeBook server running on http://${host}:${PORT}`);
  });
}

startServer();
