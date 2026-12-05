import express from "express";
import path from "path";
import fs from "fs";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import mongoose from "mongoose";
import multer from "multer";
import {
  extractYouTubeContent,
  extractDocumentContent,
  generateStudyPackageWithAI,
  chatWithStudyMaterial,
  generateStandaloneFlashcards,
  generateStandaloneQuiz,
} from "./server/studyStudio";
import { getSimulatedAnalysis } from "./server/simulatedAnalysis";
import {
  isValidSafeId,
  sanitizeString,
  validateAttachedFile,
  validateChapterPayload,
  validateMessages,
  validateModel3DPayload,
  validateStatsPayload,
  validateStudentPayload,
  timingSafeEqualStrings,
  issueAdminToken,
  requireAdminAuth,
} from "./server/security";

dotenv.config();

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

// MongoDB Mongoose Schemas
let isMongoConnected = false;

const StudentSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    email: { type: String, required: true },
    classLevel: { type: String, required: true },
    registeredAt: { type: String, default: () => new Date().toLocaleDateString() },
    totalStudyTimeSeconds: { type: Number, default: 0 },
    completedTasksCount: { type: Number, default: 0 },
    masteredModelsCount: { type: Number, default: 0 },
    targetExam: { type: String, default: "CBSE Board" },
    status: { type: String, default: "active" },
  },
  { timestamps: true }
);

const ChapterSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    number: Number,
    title: String,
    classLevel: String,
    subject: String,
    topics: [String],
    pdfUrl: String,
    youtubeVideoUrl: String,
  },
  { timestamps: true }
);

const Model3DSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: String,
    category: String,
    description: String,
    nodes: [String],
    subject: String,
    classLevel: String,
    scannedAt: String,
    mastered: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const StudentModel: mongoose.Model<any> =
  (mongoose.models.Student as mongoose.Model<any>) ||
  mongoose.model("Student", StudentSchema);
const ChapterModel: mongoose.Model<any> =
  (mongoose.models.Chapter as mongoose.Model<any>) ||
  mongoose.model("Chapter", ChapterSchema);
const Model3DItemModel: mongoose.Model<any> =
  (mongoose.models.Model3DItem as mongoose.Model<any>) ||
  mongoose.model("Model3DItem", Model3DSchema);

async function connectMongoDB() {
  if (isMongoConnected) return;
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.log("No MONGODB_URI provided. Running in memory / local storage mode.");
    return;
  }
  try {
    await mongoose.connect(uri);
    isMongoConnected = true;
    console.log("Successfully connected to MongoDB Atlas (learnflow database).");
  } catch (err) {
    console.error("MongoDB Connection Error:", err);
  }
}

// Lazy-initialized Gemini client
let aiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (
      apiKey &&
      apiKey !== "MY_GEMINI_API_KEY" &&
      apiKey !== "YOUR_GEMINI_API_KEY" &&
      apiKey !== "undefined" &&
      apiKey !== "null" &&
      apiKey.trim() !== ""
    ) {
      try {
        aiClient = new GoogleGenAI({
          apiKey: apiKey,
          httpOptions: {
            headers: {
              "User-Agent": "aistudio-build",
            },
          },
        });
        console.log("Gemini client initialized successfully.");
      } catch (e) {
        console.error("Failed to initialize Gemini client:", e);
      }
    }
  }
  return aiClient;
}

function buildOfflineTutorFallback(params: {
  lastMessage: string;
  selectedClass: string;
  selectedSubject: string;
  currentTopic?: string;
  attachedFileName?: string;
  warningHeader?: string;
}) {
  const {
    lastMessage,
    selectedClass,
    selectedSubject,
    currentTopic,
    attachedFileName,
    warningHeader = "",
  } = params;
  const topicLabel = currentTopic || selectedSubject;

  if (attachedFileName) {
    return {
      reply:
        warningHeader +
        `I have received your file **"${attachedFileName}"**. Since my Gemini AI engine is currently running in offline mode, I can't analyze the file's contents directly.\n\nTo unlock full document/image comprehension, please configure a valid **GEMINI_API_KEY** in your server environment.`,
      tasks: [
        {
          title: "Configure GEMINI_API_KEY",
          description: "Unlock full PDF and image reading capabilities in your local workspace.",
        },
        {
          title: "Study Chapter Notes",
          description: "Use the integrated digital notes on the Bookshelf while configuring keys.",
        },
      ],
    };
  }

  const lower = lastMessage.toLowerCase();
  if (lower.includes("hello") || lower.includes("hi")) {
    return {
      reply:
        warningHeader +
        `Hello! I am your LearnFlow AR tutor for ${selectedClass}, specializing in **${selectedSubject}**. I can help explain difficult concepts, visualize 3D systems, or generate a structured task list to help you study effectively! What topic would you like to explore today?`,
      tasks: [] as Array<{ title: string; description: string }>,
    };
  }

  return {
    reply:
      warningHeader +
      `That is an excellent question about **${topicLabel}** for ${selectedClass}! Let's break this concept down:\n\n1. **Key Concept**: This topic is central to understanding the fundamentals of ${selectedSubject}.\n2. **Interactive Visualization**: You can explore the corresponding 3D model in your library to see the spatial relationships of its parts.\n3. **Actionable Study Tasks**: I have prepared a quick study task list for you. Click the button below to add them to your planner!`,
    tasks: [
      {
        title: `Read syllabus introduction to ${topicLabel}`,
        description: "Go through the textbook and summarize core definitions.",
      },
      {
        title: `Interact with 3D Model of ${topicLabel}`,
        description: "Rotate and zoom in on the main components to build spatial memory.",
      },
      {
        title: `Solve practice exercises for ${topicLabel}`,
        description: "Test your understanding with 5 conceptual questions.",
      },
    ],
  };
}

function parseJsonResponseArray(raw: string): any[] {
  let cleaned = (raw || "[]").trim();
  if (cleaned.startsWith("```")) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  }
  const parsed = JSON.parse(cleaned.trim());
  return Array.isArray(parsed) ? parsed : [];
}

function registerCoverRoutes(app: express.Express) {
  const coverMappings: Array<{
    routes: string[];
    candidates: string[];
    notFoundMsg: string;
  }> = [
    {
      routes: ["/learnflow.jpeg"],
      candidates: ["learnflow.jpeg"],
      notFoundMsg: "Logo file not found",
    },
    {
      routes: [
        "/chem_book_cover.png",
        "/chem_book_cover.jpeg",
        "/chem%20book%20cover%20.png",
        "/chem%20book%20cover%20.jpeg",
        "/chem book cover .png",
        "/chem book cover .jpeg",
      ],
      candidates: ["chem book cover .jpeg", "chem 12.jpeg"],
      notFoundMsg: "Chemistry cover file not found",
    },
    {
      routes: [
        "/chem_12.png",
        "/chem_12.jpeg",
        "/chem%2012.png",
        "/chem%2012.jpeg",
        "/chem 12.png",
        "/chem 12.jpeg",
        "/chem12.png",
        "/chem12.jpeg",
      ],
      candidates: ["chem 12.jpeg", "chem12.jpeg"],
      notFoundMsg: "Chemistry 12 cover file not found",
    },
    {
      routes: [
        "/11chem.png",
        "/11chem.jpeg",
        "/chem11.png",
        "/chem11.jpeg",
        "/chem_11.png",
        "/chem_11.jpeg",
      ],
      candidates: ["11chem.jpeg"],
      notFoundMsg: "Chemistry 11 cover file not found",
    },
    {
      routes: [
        "/bio12.png",
        "/bio12.jpeg",
        "/bio_12.png",
        "/bio_12.jpeg",
        "/bio%2012.png",
        "/bio%2012.jpeg",
        "/bio 12.png",
        "/bio 12.jpeg",
      ],
      candidates: ["bio12.jpeg", "bio 12.jpeg"],
      notFoundMsg: "Biology 12 cover file not found",
    },
    {
      routes: [
        "/bio11.png",
        "/bio11.jpeg",
        "/bio_11.png",
        "/bio_11.jpeg",
        "/bio%2011.png",
        "/bio%2011.jpeg",
      ],
      candidates: ["bio11.jpeg", "bio 11.jpeg"],
      notFoundMsg: "Biology 11 cover file not found",
    },
    {
      routes: [
        "/phy12.png",
        "/phy12.jpeg",
        "/phy_12.png",
        "/phy_12.jpeg",
        "/phy%2012.png",
        "/phy%2012.jpeg",
        "/phy 12.png",
        "/phy 12.jpeg",
      ],
      candidates: ["phy12.jpeg", "phy 12.jpeg"],
      notFoundMsg: "Physics 12 cover file not found",
    },
    {
      routes: [
        "/11phy.jp.png",
        "/11phy.jp.jpeg",
        "/phy11.png",
        "/phy11.jpeg",
        "/phy_11.png",
        "/phy_11.jpeg",
      ],
      candidates: ["11phy.jp.jpeg", "phy11.jpeg", "phy 11.jpeg"],
      notFoundMsg: "Physics 11 cover file not found",
    },
    {
      routes: [
        "/maths_12.png",
        "/maths_12.jpeg",
        "/maths%2012.png",
        "/maths%2012.jpeg",
        "/maths 12.png",
        "/maths 12.jpeg",
        "/math_12.png",
        "/math_12.jpeg",
        "/math%2012.png",
        "/math%2012.jpeg",
        "/math 12.png",
        "/math 12.jpeg",
        "/math12.png",
        "/math12.jpeg",
        "/maths12.png",
        "/maths12.jpeg",
      ],
      candidates: ["maths 12.jpeg", "math 12.jpeg", "maths12.jpeg", "math12.jpeg"],
      notFoundMsg: "Maths 12 cover file not found",
    },
    {
      routes: [
        "/math11.png",
        "/math11.jpeg",
        "/maths11.png",
        "/maths11.jpeg",
        "/maths_11.png",
        "/maths_11.jpeg",
      ],
      candidates: ["math11.jpeg", "maths11.jpeg", "maths 11.jpeg"],
      notFoundMsg: "Maths 11 cover file not found",
    },
  ];

  for (const mapping of coverMappings) {
    const handler = (_req: express.Request, res: express.Response) => {
      for (const candidate of mapping.candidates) {
        const filePath = path.join(process.cwd(), candidate);
        if (fs.existsSync(filePath)) {
          return res.sendFile(filePath);
        }
      }
      return res.status(404).send(mapping.notFoundMsg);
    };
    for (const route of mapping.routes) {
      app.get(route, handler);
    }
  }
}

export async function createApp(options?: { enableVite?: boolean; connectDb?: boolean }) {
  const enableVite = options?.enableVite ?? process.env.NODE_ENV !== "production";
  const connectDb = options?.connectDb ?? true;

  if (connectDb) {
    await connectMongoDB();
  }

  const app = express();
  app.disable("x-powered-by");

  // Security Headers via Helmet
  app.use(
    helmet({
      contentSecurityPolicy:
        process.env.NODE_ENV === "production"
          ? {
              directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "'unsafe-inline'"],
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
                imgSrc: ["'self'", "data:", "blob:", "https://i.ytimg.com", "https://github.com"],
                frameSrc: ["'self'", "https://www.youtube.com", "https://www.youtube-nocookie.com"],
                connectSrc: ["'self'"],
                mediaSrc: ["'self'", "blob:"],
              },
            }
          : false,
      crossOriginEmbedderPolicy: false,
    })
  );

  // Scoped CORS allowlist
  const allowedOrigins = new Set<string>(
    [
      process.env.APP_URL,
      "https://learn-flow.pages.dev",
      "http://localhost:3000",
      "http://localhost:5173",
      "http://localhost:7676",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:7676",
    ].filter((v): v is string => Boolean(v && v.trim()))
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin) || origin.endsWith(".learn-flow.pages.dev")) {
          return callback(null, true);
        }
        return callback(new Error("CORS policy: origin not allowed."));
      },
      credentials: true,
    })
  );

  // Rate limiting (skipped during automated test runs)
  const isTest = process.env.NODE_ENV === "test" || process.env.VITEST === "true";
  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTest,
    message: { error: "Too many requests, please try again later." },
  });
  const aiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTest,
    message: { error: "AI request rate limit reached. Please wait a few minutes." },
  });
  app.use("/api/", apiLimiter);

  // Strict JSON body limit by default (1mb); attachment routes opt into 15mb
  const defaultJsonParser = express.json({ limit: "1mb" });
  const largeJsonParser = express.json({ limit: "15mb" });

  app.use((req, res, next) => {
    if (
      req.path === "/api/tutor/chat" ||
      req.path === "/api/scan/analyze" ||
      req.path === "/api/scan/simulate" ||
      req.path === "/api/study/generate"
    ) {
      return largeJsonParser(req, res, next);
    }
    return defaultJsonParser(req, res, next);
  });

  // Multer upload configuration with extension & MIME allowlist
  const ALLOWED_DOC_EXTENSIONS = new Set([".pdf", ".ppt", ".pptx", ".docx", ".txt", ".md", ".csv"]);
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      if (ALLOWED_DOC_EXTENSIONS.has(ext)) {
        return cb(null, true);
      }
      return cb(new Error("Unsupported file type. Allowed: PDF, PPT, PPTX, DOCX, TXT, MD, CSV."));
    },
  });

  // API Health Check
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      geminiAvailable: Boolean(getGeminiClient()),
      mongoConnected: isMongoConnected,
    });
  });

  // Admin PIN verification endpoint (compares against process.env.ADMIN_PIN using timing-safe check)
  app.post("/api/admin/verify", aiLimiter, (req, res) => {
    const pin = sanitizeString(req.body?.pin, 100);
    const configuredPin = (process.env.ADMIN_PIN || "").trim();

    if (!configuredPin) {
      return res.status(503).json({
        configured: false,
        error: "Server ADMIN_PIN is not configured. Set ADMIN_PIN in environment variables.",
      });
    }

    if (!pin || !timingSafeEqualStrings(pin, configuredPin)) {
      return res.status(401).json({ configured: true, error: "Invalid Admin PIN." });
    }

    return res.json({
      configured: true,
      authenticated: true,
      token: issueAdminToken(),
    });
  });

  // MongoDB Student Accounts API (admin-protected read, validated writes)
  app.get("/api/students", requireAdminAuth, async (_req, res) => {
    if (!isMongoConnected) {
      return res.json([]);
    }
    try {
      const students = await StudentModel.find().sort({ createdAt: -1 }).limit(200).lean();
      res.json(students);
    } catch (e) {
      console.error("Failed to fetch students:", e);
      res.status(500).json({ error: "Failed to retrieve student records." });
    }
  });

  app.post("/api/students", async (req, res) => {
    const validation = validateStudentPayload(req.body);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ error: validation.error });
    }
    if (!isMongoConnected) {
      return res.json({ status: "skipped_no_mongo", student: validation.data });
    }
    try {
      const { id, name, email, classLevel, targetExam } = validation.data;
      const updated = await StudentModel.findOneAndUpdate(
        { email },
        { $set: { id, name, email, classLevel, targetExam } },
        { upsert: true, new: true, runValidators: true }
      ).lean();
      res.json(updated);
    } catch (e) {
      console.error("Failed to save student:", e);
      res.status(500).json({ error: "Failed to save student profile." });
    }
  });

  app.post("/api/students/stats", async (req, res) => {
    const validation = validateStatsPayload(req.body);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ error: validation.error });
    }
    if (!isMongoConnected) return res.json({ status: "ok" });
    try {
      const { email, addStudyTimeSeconds, completedTasksCount, masteredModelsCount } =
        validation.data;
      const updateObj: Record<string, any> = {};
      if (addStudyTimeSeconds) updateObj.$inc = { totalStudyTimeSeconds: addStudyTimeSeconds };
      const setObj: Record<string, any> = {};
      if (completedTasksCount !== undefined) setObj.completedTasksCount = completedTasksCount;
      if (masteredModelsCount !== undefined) setObj.masteredModelsCount = masteredModelsCount;
      if (Object.keys(setObj).length > 0) updateObj.$set = setObj;

      if (Object.keys(updateObj).length === 0) {
        return res.status(400).json({ error: "No stats fields provided." });
      }

      const student = await StudentModel.findOneAndUpdate({ email }, updateObj, {
        new: true,
        runValidators: true,
      }).lean();
      res.json(student);
    } catch (e) {
      console.error("Failed to update student stats:", e);
      res.status(500).json({ error: "Failed to update student statistics." });
    }
  });

  // MongoDB Curriculum Chapters API
  app.get("/api/curriculum", async (_req, res) => {
    if (!isMongoConnected) return res.json([]);
    try {
      const chapters = await ChapterModel.find().sort({ number: 1 }).limit(500).lean();
      res.json(chapters);
    } catch (e) {
      console.error("Failed to fetch curriculum:", e);
      res.status(500).json({ error: "Failed to retrieve curriculum chapters." });
    }
  });

  app.post("/api/curriculum/chapter", requireAdminAuth, async (req, res) => {
    const validation = validateChapterPayload(req.body);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ error: validation.error });
    }
    if (!isMongoConnected) return res.json({ status: "skipped_no_mongo" });
    try {
      const data = validation.data;
      const updated = await ChapterModel.findOneAndUpdate(
        { id: data.id },
        { $set: data },
        { upsert: true, new: true, runValidators: true }
      ).lean();
      res.json(updated);
    } catch (e) {
      console.error("Failed to upsert chapter:", e);
      res.status(500).json({ error: "Failed to save curriculum chapter." });
    }
  });

  app.delete("/api/curriculum/chapter/:id", requireAdminAuth, async (req, res) => {
    if (!isValidSafeId(req.params.id)) {
      return res.status(400).json({ error: "Invalid chapter ID." });
    }
    if (!isMongoConnected) return res.json({ status: "skipped_no_mongo" });
    try {
      await ChapterModel.deleteOne({ id: req.params.id.trim() });
      res.json({ status: "deleted" });
    } catch (e) {
      console.error("Failed to delete chapter:", e);
      res.status(500).json({ error: "Failed to delete curriculum chapter." });
    }
  });

  // MongoDB 3D Models API
  app.get("/api/models3d", async (_req, res) => {
    if (!isMongoConnected) return res.json([]);
    try {
      const models = await Model3DItemModel.find().sort({ createdAt: -1 }).limit(200).lean();
      res.json(models);
    } catch (e) {
      console.error("Failed to fetch 3D models:", e);
      res.status(500).json({ error: "Failed to retrieve 3D models." });
    }
  });

  app.post("/api/models3d", requireAdminAuth, async (req, res) => {
    const validation = validateModel3DPayload(req.body);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ error: validation.error });
    }
    if (!isMongoConnected) return res.json({ status: "skipped_no_mongo" });
    try {
      const created = await Model3DItemModel.create(validation.data);
      res.json(created);
    } catch (e) {
      console.error("Failed to create 3D model:", e);
      res.status(500).json({ error: "Failed to create 3D model." });
    }
  });

  app.delete("/api/models3d/:id", requireAdminAuth, async (req, res) => {
    if (!isValidSafeId(req.params.id)) {
      return res.status(400).json({ error: "Invalid model ID." });
    }
    if (!isMongoConnected) return res.json({ status: "skipped_no_mongo" });
    try {
      await Model3DItemModel.deleteOne({ id: req.params.id.trim() });
      res.json({ status: "deleted" });
    } catch (e) {
      console.error("Failed to delete 3D model:", e);
      res.status(500).json({ error: "Failed to delete 3D model." });
    }
  });

  registerCoverRoutes(app);

  // 1. AI Tutor Chat Endpoint
  app.post("/api/tutor/chat", aiLimiter, async (req, res) => {
    try {
      const messages = validateMessages(req.body?.messages);
      if (!messages) {
        return res.status(400).json({ error: "Please provide a valid non-empty messages array." });
      }
      const selectedClass = sanitizeString(req.body?.selectedClass, 10) || "11th";
      const selectedSubject = sanitizeString(req.body?.selectedSubject, 30) || "Biology";
      const currentTopic = sanitizeString(req.body?.currentTopic, 160);

      const fileValidation = validateAttachedFile(req.body?.attachedFile);
      if (!fileValidation.valid) {
        return res.status(400).json({ error: fileValidation.error });
      }
      const attachedFile = fileValidation.file;
      const lastMessage = messages[messages.length - 1]?.content || "";

      const client = getGeminiClient();
      if (!client) {
        const offline = buildOfflineTutorFallback({
          lastMessage,
          selectedClass,
          selectedSubject,
          currentTopic,
          attachedFileName: attachedFile?.name,
        });
        return res.json({ ...offline, isMock: true });
      }

      const lowerPrompt = lastMessage.toLowerCase();
      const offTopicWords = [
        "movie",
        "film",
        "actor",
        "actress",
        "celebrity",
        "gossip",
        "politics",
        "politician",
        "election",
        "hacking",
        "hack",
        "cracked",
        "illegal",
        "pirate",
        "joke",
        "funny story",
        "standup",
        "entertainment",
        "pop star",
        "gaming console",
        "cheat code",
      ];

      const isOffTopic = offTopicWords.some((word) => new RegExp(`\\b${word}\\b`, "i").test(lowerPrompt));
      if (
        isOffTopic &&
        !lowerPrompt.includes("science") &&
        !lowerPrompt.includes("math") &&
        !lowerPrompt.includes("physics") &&
        !lowerPrompt.includes("history")
      ) {
        return res.json({
          reply:
            "This assistant is dedicated to educational and study-related topics only. Please ask a question related to your learning material.",
          tasks: [],
          isMock: true,
        });
      }

      const systemInstruction = `You are LearnFlow's advanced AI Tutor, a highly engaging and personalized study co-pilot for high-school students in ${selectedClass} studying ${selectedSubject}.
Your goal is to explain educational concepts clearly, encourage critical and spatial thinking, and guide the student towards correct understanding.

CRITICAL SAFETY & EDUCATIONAL COMPLIANCE:
You are strictly an educational tutor. You are forbidden from discussing non-educational or off-topic subjects such as movies, celebrities, politics, entertainment, personal opinions, jokes, hacking, or illegal activities.
If the student's prompt or question is off-topic or unrelated to standard academic school subjects (such as NCERT, CBSE, Science, Mathematics, Biology, Chemistry, Physics, English, Computer Science, general homework, assignments, or competitive exams), you MUST ignore the query and respond exactly with:
"This assistant is dedicated to educational and study-related topics only. Please ask a question related to your learning material."

For all valid academic questions, explain clearly. Highlight key terms with markdown bold.
Whenever the student asks about a concept, topic, or how to study something, you MUST include a JSON block at the very end of your message in the following format so the application can automatically convert your study guide into actionable planner tasks for the student:
[TASK_LIST]: [{"title": "Task title here", "description": "Short description of what the student should do"}]`;

      const contents =
        attachedFile && attachedFile.base64
          ? {
              parts: [
                { inlineData: { mimeType: attachedFile.mimeType, data: attachedFile.base64 } },
                { text: lastMessage },
              ],
            }
          : lastMessage;

      const response = await client.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
        contents,
        config: { systemInstruction, temperature: 0.7 },
      });

      const fullText = response.text || "";
      let cleanedText = fullText;
      let tasks: any[] = [];

      const taskListIndex = fullText.indexOf("[TASK_LIST]:");
      if (taskListIndex !== -1) {
        try {
          const jsonStr = fullText.substring(taskListIndex + 12).trim();
          cleanedText = fullText.substring(0, taskListIndex).trim();
          tasks = JSON.parse(jsonStr);
        } catch (e) {
          console.error("Failed to parse task list from Gemini output:", e);
        }
      }

      res.json({ reply: cleanedText, tasks, isMock: false });
    } catch (error: any) {
      console.error("Error in /api/tutor/chat:", error);
      const errorMessage = error?.message || "";
      const isApiKeyError =
        errorMessage.includes("API_KEY") ||
        errorMessage.includes("API key") ||
        errorMessage.includes("403") ||
        errorMessage.includes("400");

      if (isApiKeyError) {
        const messages = validateMessages(req.body?.messages) || [];
        const offline = buildOfflineTutorFallback({
          lastMessage: messages[messages.length - 1]?.content || "",
          selectedClass: sanitizeString(req.body?.selectedClass, 10) || "11th",
          selectedSubject: sanitizeString(req.body?.selectedSubject, 30) || "Biology",
          currentTopic: sanitizeString(req.body?.currentTopic, 160),
          attachedFileName: sanitizeString(req.body?.attachedFile?.name, 255),
          warningHeader:
            "⚠️ **GEMINI_API_KEY Config Warning**: The configured API Key is invalid, expired, or lacks quota. Serving offline study guide:\n\n---\n\n",
        });
        return res.json({ ...offline, isMock: true, apiKeyWarning: true });
      }

      res.status(500).json({ error: "An error occurred during AI Tutor generation." });
    }
  });

  // Chapter-specific Task Planner generation Endpoint
  app.post("/api/planner/generate", aiLimiter, async (req, res) => {
    const classLevel = sanitizeString(req.body?.classLevel, 10) || "11th";
    const subject = sanitizeString(req.body?.subject, 30) || "Biology";
    const chapterNumber = Number(req.body?.chapterNumber) || 1;
    const chapterTitle = sanitizeString(req.body?.chapterTitle, 200) || "Core Chapter";
    const topics = Array.isArray(req.body?.topics)
      ? req.body.topics.filter((t: unknown): t is string => typeof t === "string").slice(0, 20)
      : [];

    const buildStandardStudyPlan = () => [
      {
        title: `Read NCERT: Chapter ${chapterNumber} - ${chapterTitle}`,
        description: `Thoroughly read and study the core explanations for ${chapterTitle}.`,
        type: "syllabus",
      },
      ...topics.slice(0, 3).map((topic: string) => ({
        title: `Concept: Master ${topic}`,
        description: `Create key reference notes, formulas, or structures for "${topic}".`,
        type: "syllabus",
      })),
      {
        title: `Textbook Questions: ${chapterTitle}`,
        description: `Solve the back-of-the-chapter NCERT exercise questions for ${chapterTitle}.`,
        type: "syllabus",
      },
      {
        title: `Doubt Solver Quiz: ${chapterTitle}`,
        description: `Enter the AI Tutor tab to ask doubts and attempt a mock concept check quiz on ${chapterTitle}.`,
        type: "syllabus",
      },
    ];

    try {
      const client = getGeminiClient();
      if (!client) {
        return res.json({ tasks: buildStandardStudyPlan(), isMock: true });
      }

      const systemInstruction = `You are LearnFlow's academic curriculum planner. Output ONLY a raw JSON array of 4 to 6 sequential study tasks for the NCERT chapter, each with "title" (max 80 chars) and "description".`;
      const userPrompt = `Class ${classLevel} ${subject} — Chapter ${chapterNumber}: ${chapterTitle}. Subtopics: ${
        topics.length ? topics.join(", ") : "Main concepts"
      }.`;

      const response = await client.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
        contents: userPrompt,
        config: { systemInstruction, temperature: 0.7, responseMimeType: "application/json" },
      });

      const tasks = parseJsonResponseArray(response.text || "[]");
      const formattedTasks = tasks.map((t: any) => ({
        title: sanitizeString(t?.title, 120) || "Study Goal",
        description: sanitizeString(t?.description, 400) || "Review and practice concepts.",
        type: "syllabus",
      }));

      return res.json({ tasks: formattedTasks, isMock: false });
    } catch (error) {
      console.error("Failed to generate plan via Gemini, using standard fallback:", error);
      return res.json({ tasks: buildStandardStudyPlan(), isMock: true });
    }
  });

  // 2. Scan & Learn AI Document Analyzer Endpoint
  app.post("/api/scan/analyze", aiLimiter, async (req, res) => {
    const pageDescription = sanitizeString(req.body?.pageDescription, 2000);
    const selectedClass = sanitizeString(req.body?.selectedClass, 10) || "11th";
    const selectedSubject = sanitizeString(req.body?.selectedSubject, 30) || "Biology";
    const fileValidation = validateAttachedFile(req.body?.attachedFile);
    if (!fileValidation.valid) {
      return res.status(400).json({ error: fileValidation.error });
    }
    const attachedFile = fileValidation.file;

    try {
      const client = getGeminiClient();
      if (!client) {
        const simulatedData = getSimulatedAnalysis(
          selectedSubject,
          pageDescription,
          selectedClass,
          attachedFile?.name
        );
        return res.json({ workspace: simulatedData, isMock: true });
      }

      const systemInstruction = `You are LearnFlow's AI-powered Document Scanner, OCR Parser & Interactive Study Workspace Generator.
Return strictly valid JSON with title, summary, importantPoints, definitions, keyConcepts, formulas, memoryTricks, faqs, vivaQuestions, mcqs, shortAnswers, longAnswers, revisionNotes, examTips, diagrams, and model. If non-educational, return {"error": "This assistant is dedicated to educational and study-related topics only."}.`;

      const contents =
        attachedFile && attachedFile.base64
          ? {
              parts: [
                { inlineData: { mimeType: attachedFile.mimeType, data: attachedFile.base64 } },
                {
                  text: `Class ${selectedClass} ${selectedSubject}. Description: ${
                    pageDescription || "Analyze this study material and generate a complete study workspace."
                  }`,
                },
              ],
            }
          : `Class ${selectedClass} ${selectedSubject}. Topic: ${
              pageDescription || "Chapter 1 of " + selectedSubject
            }`;

      const response = await client.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
        contents,
        config: { systemInstruction, responseMimeType: "application/json", temperature: 0.7 },
      });

      let cleanText = (response.text || "{}").trim();
      if (cleanText.startsWith("```")) {
        cleanText = cleanText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      }
      const workspaceData = JSON.parse(cleanText.trim());
      if (workspaceData.error) {
        return res.json({ error: workspaceData.error, isMock: false });
      }
      res.json({ workspace: workspaceData, isMock: false });
    } catch (error) {
      console.error("Error in /api/scan/analyze:", error);
      const simulatedData = getSimulatedAnalysis(
        selectedSubject,
        pageDescription,
        selectedClass,
        attachedFile?.name
      );
      res.json({ workspace: simulatedData, isMock: true, errorOccurred: true });
    }
  });

  // =========================================================================
  // AI STUDY STUDIO ENDPOINTS
  // =========================================================================

  app.post("/api/study/extract-youtube", aiLimiter, async (req, res) => {
    try {
      const url = sanitizeString(req.body?.url, 500);
      if (!url) {
        return res.status(400).json({ error: "Please provide a YouTube video URL." });
      }
      const extracted = await extractYouTubeContent(url);
      const wordCount = extracted.text.split(/\s+/).filter(Boolean).length;
      res.json({
        ...extracted,
        wordCount,
        charCount: extracted.text.length,
      });
    } catch (error: any) {
      console.error("YouTube extract error:", error);
      res.status(400).json({ error: error?.message || "Failed to extract YouTube video content." });
    }
  });

  app.post("/api/study/extract-document", aiLimiter, upload.single("file"), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Please upload a PDF, PPT, PPTX, DOCX, or TXT file." });
      }
      const extracted = await extractDocumentContent(file.buffer, file.originalname, file.mimetype);
      res.json(extracted);
    } catch (error: any) {
      console.error("Document extract error:", error);
      res.status(400).json({ error: error?.message || "Failed to extract text from document." });
    }
  });

  app.post("/api/study/generate", aiLimiter, upload.single("file"), async (req, res) => {
    try {
      const client = getGeminiClient();
      const rawDiff = sanitizeString(req.body?.difficulty, 20);
      const difficulty: "easy" | "intermediate" | "advanced" =
        rawDiff === "intermediate" || rawDiff === "advanced" ? rawDiff : "easy";
      const rawType = sanitizeString(req.body?.sourceType, 20);
      let sourceType: "youtube" | "document" | "text" =
        rawType === "youtube" || rawType === "document" ? rawType : "text";

      let text = typeof req.body?.text === "string" ? req.body.text.slice(0, 120000) : "";
      let title = sanitizeString(req.body?.title, 200);
      let pdfBase64 = typeof req.body?.pdfBase64 === "string" ? req.body.pdfBase64 : "";
      let sourceMeta: Record<string, any> = {};

      if (req.body?.sourceMeta) {
        try {
          const parsedMeta =
            typeof req.body.sourceMeta === "string"
              ? JSON.parse(req.body.sourceMeta)
              : req.body.sourceMeta;
          if (parsedMeta && typeof parsedMeta === "object" && !Array.isArray(parsedMeta)) {
            sourceMeta = parsedMeta;
          }
        } catch {
          sourceMeta = {};
        }
      }

      if (req.file) {
        sourceType = "document";
        const extracted = await extractDocumentContent(
          req.file.buffer,
          req.file.originalname,
          req.file.mimetype
        );
        text = text ? `${extracted.text}\n\nAdditional Notes:\n${text}` : extracted.text;
        pdfBase64 = extracted.pdfBase64 || "";
        title = title || req.file.originalname.replace(/\.[^/.]+$/, "");
        sourceMeta = {
          label: req.file.originalname,
          fileName: extracted.fileName,
          fileType: extracted.fileType,
          wordCount: extracted.wordCount,
          charCount: extracted.charCount,
          extractionNote: extracted.extractionNote,
        };
      } else if (sourceType === "youtube" && typeof req.body?.youtubeUrl === "string" && !text.trim()) {
        const yt = await extractYouTubeContent(req.body.youtubeUrl);
        text = yt.text;
        title = title || yt.title;
        sourceMeta = {
          label: yt.title,
          url: yt.url,
          videoId: yt.videoId,
          thumbnail: yt.thumbnail,
          author: yt.author,
          transcriptAvailable: yt.transcriptAvailable,
          extractionNote: yt.extractionNote,
          wordCount: yt.text.split(/\s+/).filter(Boolean).length,
          charCount: yt.text.length,
        };
      }

      if (!text.trim() && !pdfBase64) {
        return res.status(400).json({
          error:
            "No study content provided. Please enter a YouTube link, upload a document (PDF/PPT/DOCX), or paste study notes.",
        });
      }

      const finalTitle =
        title.trim() ||
        sanitizeString(sourceMeta?.label, 120) ||
        text.trim().split(/\n+/)[0].slice(0, 60) ||
        "Custom Study Kit";

      const words = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
      const finalMeta = {
        ...sourceMeta,
        label: sanitizeString(sourceMeta?.label, 200) || finalTitle,
        wordCount: words,
        charCount: text.length,
      };

      const studyPackage = await generateStudyPackageWithAI({
        client,
        text,
        title: finalTitle,
        sourceType,
        sourceMeta: finalMeta,
        difficulty,
        pdfBase64: pdfBase64 || undefined,
      });

      res.json({ studyPackage });
    } catch (error) {
      console.error("Error in /api/study/generate:", error);
      res.status(500).json({ error: "Failed to generate study material." });
    }
  });

  app.post("/api/study/chat", aiLimiter, async (req, res) => {
    try {
      const question = sanitizeString(req.body?.question, 2000);
      const sourceText =
        typeof req.body?.sourceText === "string" ? req.body.sourceText.slice(0, 60000) : "";
      if (!question) {
        return res.status(400).json({ error: "Please enter a question." });
      }
      if (!sourceText.trim()) {
        return res.status(400).json({ error: "No study material context provided for chat." });
      }

      const client = getGeminiClient();
      const result = await chatWithStudyMaterial({
        client,
        sourceText,
        title: sanitizeString(req.body?.title, 200) || "Study Material",
        notesOverview: sanitizeString(req.body?.notesOverview, 3000),
        messages: validateMessages(req.body?.messages) || [],
        question,
      });

      res.json(result);
    } catch (error) {
      console.error("Error in /api/study/chat:", error);
      res.status(500).json({ error: "Failed to answer question." });
    }
  });

  app.post("/api/flashcards/generate", aiLimiter, async (req, res) => {
    try {
      const subject = sanitizeString(req.body?.subject, 30) || "Biology";
      const classLevel = sanitizeString(req.body?.classLevel, 10) || "11th";
      const topic =
        sanitizeString(req.body?.topic, 4000) ||
        `Key high-yield concepts for Class ${classLevel} ${subject}`;
      const rawCount = Number(req.body?.count);
      const count = Number.isInteger(rawCount) && rawCount >= 1 && rawCount <= 15 ? rawCount : 5;

      const client = getGeminiClient();
      const result = await generateStandaloneFlashcards({
        client,
        topic,
        subject,
        classLevel,
        count,
      });
      res.json(result);
    } catch (error) {
      console.error("Error in /api/flashcards/generate:", error);
      res.status(500).json({ error: "Failed to generate flashcards." });
    }
  });

  app.post("/api/quiz/generate", aiLimiter, async (req, res) => {
    try {
      const subject = sanitizeString(req.body?.subject, 30) || "Biology";
      const classLevel = sanitizeString(req.body?.classLevel, 10) || "11th";
      const topic =
        sanitizeString(req.body?.topic, 4000) ||
        `Important exam concepts for Class ${classLevel} ${subject}`;
      const rawCount = Number(req.body?.count);
      const count = Number.isInteger(rawCount) && rawCount >= 1 && rawCount <= 15 ? rawCount : 5;

      const client = getGeminiClient();
      const result = await generateStandaloneQuiz({
        client,
        topic,
        subject,
        classLevel,
        count,
      });
      res.json(result);
    } catch (error) {
      console.error("Error in /api/quiz/generate:", error);
      res.status(500).json({ error: "Failed to generate quiz." });
    }
  });

  // Legacy route for backward compatibility
  app.post("/api/scan/simulate", aiLimiter, async (req, res) => {
    const pageDescription = sanitizeString(req.body?.pageDescription, 2000);
    const selectedClass = sanitizeString(req.body?.selectedClass, 10) || "11th";
    const selectedSubject = sanitizeString(req.body?.selectedSubject, 30) || "Biology";
    const fileValidation = validateAttachedFile(req.body?.attachedFile);
    if (!fileValidation.valid) {
      return res.status(400).json({ error: fileValidation.error });
    }
    const attachedFile = fileValidation.file;

    try {
      const client = getGeminiClient();
      if (!client) {
        const simulatedData = getSimulatedAnalysis(
          selectedSubject,
          pageDescription,
          selectedClass,
          attachedFile?.name
        );
        return res.json({ model: simulatedData.model, isMock: true });
      }

      const systemInstruction = `You are a 3D textbook scan processor. Return strictly valid JSON with "name", "category", "description", "nodes", and "tasks".`;
      const contents =
        attachedFile && attachedFile.base64
          ? {
              parts: [
                { inlineData: { mimeType: attachedFile.mimeType, data: attachedFile.base64 } },
                {
                  text: `Class ${selectedClass} ${selectedSubject}. ${
                    pageDescription || "Generate an interactive 3D concept."
                  }`,
                },
              ],
            }
          : `Class ${selectedClass} ${selectedSubject}. Textbook description: ${
              pageDescription || "Core topic in Chapter 1"
            }`;

      const response = await client.models.generateContent({
        model: DEFAULT_GEMINI_MODEL,
        contents,
        config: { systemInstruction, responseMimeType: "application/json", temperature: 0.7 },
      });

      let cleanText = (response.text || "{}").trim();
      if (cleanText.startsWith("```")) {
        cleanText = cleanText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      }
      const modelData = JSON.parse(cleanText.trim());
      res.json({ model: modelData, isMock: false });
    } catch (error) {
      console.error("Error in /api/scan/simulate:", error);
      const simulatedData = getSimulatedAnalysis(
        selectedSubject,
        pageDescription,
        selectedClass,
        attachedFile?.name
      );
      res.json({ model: simulatedData.model, isMock: true });
    }
  });

  // Multer & validation error handler
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof multer.MulterError || err?.message?.includes("Unsupported file type")) {
      return res.status(400).json({ error: err.message });
    }
    if (err?.message?.includes("CORS policy")) {
      return res.status(403).json({ error: "Origin not allowed." });
    }
    next(err);
  });

  // Vite middleware for development vs static dist for production
  if (enableVite) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (process.env.NODE_ENV !== "test") {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, { dotfiles: "deny" }));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  return app;
}

export async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const app = await createApp({
    enableVite: process.env.NODE_ENV !== "production",
    connectDb: true,
  });

  return app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

const isTestEnv = process.env.NODE_ENV === "test" || process.env.VITEST === "true";
if (!isTestEnv) {
  startServer();
}
