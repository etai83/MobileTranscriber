import express from "express";
import path from "path";
import fs from "fs";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "10mb" }));

// In-memory / simple file-based database for notes
const NOTES_FILE_PATH = path.join(process.cwd(), "notes_db.json");

interface Note {
  id: string;
  title: string;
  category: string;
  summary: string;
  transcript: string;
  markdown: string;
  createdAt: string; // ISO string or human formatted
  timestamp: string; // e.g. "Today, 10:45 AM"
  synced: boolean;
}

// Initial default notes as shown in design reference
const getInitialNotes = (): Note[] => {
  return [
    {
      id: "note-1",
      title: "Quarterly Review Agenda",
      category: "Meetings",
      summary: "Discuss the growth metrics for the Q3 product launch and identify bottlenecks in the supply chain. Focus on the dropped customer retention rates.",
      transcript: "So, the quarterly review agenda: we need to discuss the growth metrics for the Q3 product launch and identify bottlenecks in the supply chain. Specifically focusing on customer retention rates which have dropped slightly. Let's prepare a dashboard showing this trend clearly to the steering committee, and then dive into details of operational bottlenecks in inventory delivery.",
      markdown: `# Quarterly Review Agenda\n\nDiscuss the growth metrics for the Q3 product launch and identify bottlenecks in the supply chain.\n\n### Key Focus Areas\n- **Growth Metrics:** Analyze Q3 metrics to assess marketing efficiency.\n- **Supply Chain Bottlenecks:** Target shipping delay points identified last month.\n- **Customer Retention:** Address the slight drop in post-purchase satisfaction.\n\n### Next Steps\n1. Prepare a visual dashboard highlighting these metrics.\n2. Set up a meeting with operational leads to outline solutions.\n`,
      createdAt: new Date().toISOString(),
      timestamp: "Today, 10:45 AM",
      synced: true,
    },
    {
      id: "note-2",
      title: "Grocery List & Meal Prep",
      category: "To-do",
      summary: "Pick up spinach, avocado, salmon, and wild rice. Prep overnight oats for Monday morning, and verify olive oil reserves in the pantry.",
      transcript: "Grocery list and meal prep for this week: I need to pick up spinach, avocado, salmon, and wild rice. Let's make sure to prep the overnight oats for Monday morning to save time. Also, I should double check if we still have olive oil in the pantry before ordering online. Oh, and adding some berries would be great too.",
      markdown: `# Grocery List & Meal Prep\n\nWeekly list aiming for healthy workspace nutrition.\n\n### Shopping Items\n*   [ ] Spinach (fresh baby organic)\n*   [ ] Avocado (medium, pack of 3)\n*   [ ] Salmon (fresh wild caught, 2 pieces)\n*   [ ] Wild Rice (1 bag)\n*   [ ] Berries (mixed blueberries & raspberries)\n\n### Meal Prep Task\n- [ ] Prep overnight oats on Sunday night for Monday morning breakfast.\n- [ ] Double-check olive oil levels before placing online orders.\n`,
      createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      timestamp: "Yesterday, 6:20 PM",
      synced: true,
    },
    {
      id: "note-3",
      title: "Mobile App UX Improvements",
      category: "Ideas",
      summary: "Switch to fluid spring-based animations to fix transition sluggishness on legacy devices. Discuss optimizing the decorative shader background with engineering.",
      transcript: "Regarding mobile app UX improvements: the current navigation transitions feel a bit sluggish, especially on older devices. I suggest we switch to a spring-based physics animation instead of the linear easing we are using. It will feel much snappier. Also, let's talk to the developer team about optimizing that decorative shader background we added.",
      markdown: `# Mobile App UX Improvements\n\nEnhancing UI fluidity and transition feel.\n\n### Proposed Actions\n*   **Spring Animations:** Switch from linear transitions to physical spring-based interpolation (using \`motion\` package).\n*   **Sluggishness Resolution:** Greatly improves perception of speed on hardware-constrained or older mobile devices.\n*   **Shader Optimization:** Request team audit of the background canvas shader CPU cycles.\n`,
      createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      timestamp: "Monday, 2:15 PM",
      synced: true,
    }
  ];
};

// Help load notes safely
function loadNotes(): Note[] {
  try {
    if (fs.existsSync(NOTES_FILE_PATH)) {
      const raw = fs.readFileSync(NOTES_FILE_PATH, "utf-8");
      return JSON.parse(raw);
    }
  } catch (err) {
    console.error("Failed to parse notes_db.json, loading defaults:", err);
  }
  
  // Write default set to file for persistence
  const initial = getInitialNotes();
  saveNotes(initial);
  return initial;
}

function saveNotes(notes: Note[]) {
  try {
    fs.writeFileSync(NOTES_FILE_PATH, JSON.stringify(notes, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed to write to notes_db.json:", err);
  }
}

// REST API Endpoints
app.get("/api/notes", (req, res) => {
  const notes = loadNotes();
  res.json(notes);
});

app.post("/api/notes", (req, res) => {
  const incomingNotes = req.body as Note[];
  if (!Array.isArray(incomingNotes)) {
    res.status(400).json({ error: "Invalid data format. Expected array of notes." });
    return;
  }
  
  // Merge incoming local notes with server notes
  const serverNotes = loadNotes();
  const serverNotesMap = new Map<string, Note>();
  serverNotes.forEach(n => serverNotesMap.set(n.id, n));
  
  incomingNotes.forEach(n => {
    // Force synced to true since it has now made it to the server
    serverNotesMap.set(n.id, { ...n, synced: true });
  });

  const merged = Array.from(serverNotesMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  saveNotes(merged);
  res.json(merged);
});

app.post("/api/notes/delete", (req, res) => {
  const { id } = req.body;
  if (!id) {
    res.status(400).json({ error: "Note ID required" });
    return;
  }
  let notes = loadNotes();
  notes = notes.filter(n => n.id !== id);
  saveNotes(notes);
  res.json({ success: true, notes });
});

// AI Transcription Processing with Gemini
app.post("/api/process-recording", async (req, res) => {
  const { transcript, customApiKey } = req.body;
  if (!transcript || typeof transcript !== "string" || transcript.trim().length === 0) {
    res.status(400).json({ error: "Transcript is empty or missing." });
    return;
  }

  const headerApiKey = req.headers["x-gemini-api-key"] as string | undefined;
  const rawApiKey = customApiKey || headerApiKey || process.env.GEMINI_API_KEY;
  const apiKey = (rawApiKey && rawApiKey !== "MY_GEMINI_API_KEY" && rawApiKey.trim().length > 0) ? rawApiKey.trim() : null;

  if (!apiKey) {
    console.warn("GEMINI_API_KEY is not defined or is placeholder. Falling back to local procedural analyzer.");
    
    // Procedural smart fallback
    const words = transcript.split(" ");
    const titleCandidates = words.slice(0, 4).join(" ") + "...";
    const category = transcript.toLowerCase().includes("buy") || transcript.toLowerCase().includes("list") || transcript.toLowerCase().includes("grocery") 
          ? "To-do" 
          : transcript.toLowerCase().includes("meeting") || transcript.toLowerCase().includes("agenda")
          ? "Meetings"
          : transcript.toLowerCase().includes("journal") || transcript.toLowerCase().includes("diary") || transcript.toLowerCase().includes("today")
          ? "Journal"
          : "Ideas";

    const summary = transcript.length > 120 ? transcript.slice(0, 117) + "..." : transcript;
    const fallbackMarkdown = `# ${titleCandidates}\n\nProcessed locally (offline-model fallback).\n\n### Transcript\n${transcript}\n\n### Key Terms Identified\n- Generated: Today\n- Word Count: ${words.length}\n`;

    res.json({
      title: titleCandidates,
      category,
      summary,
      markdown: fallbackMarkdown
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    const prompt = `Analyze this voice transcription and organize it into a structured note. Define:
1. An elegant, professional title (maximum 5 words).
2. A single tag/category out of: "Ideas", "Meetings", "Journal", "To-do".
3. A beautiful, high-quality 2-sentence summary that highlights the main takeaway.
4. A masterfully formatted Markdown document representing the note details (with professional headers, bullet points, checklists if appropriate, next steps, and insights).

Voice transcription:
"${transcript}"`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description: "Elegant title of the note (max 5 words)."
            },
            category: {
              type: Type.STRING,
              description: "One correct category: Ideas, Meetings, Journal, or To-do."
            },
            summary: {
              type: Type.STRING,
              description: "2-sentence high-level summary."
            },
            markdown: {
              type: Type.STRING,
              description: "Thoroughly polished, beautiful structured Markdown representation."
            }
          },
          required: ["title", "category", "summary", "markdown"]
        }
      }
    });

    const parsedData = JSON.parse(response.text || "{}");
    res.json({
      title: parsedData.title || "Untitled Audio Note",
      category: parsedData.category || "Ideas",
      summary: parsedData.summary || "No description provided.",
      markdown: parsedData.markdown || `# Note\n\n${transcript}`
    });

  } catch (error) {
    console.error("Gemini invocation failed:", error);
    res.status(500).json({ error: "Failed to process audio note with Gemini.", details: String(error) });
  }
});

// Vite & Static file configurations
async function startServer() {
  const distPath = path.join(process.cwd(), "dist");
  const hasDist = fs.existsSync(path.join(distPath, "index.html"));

  console.log(`[BOOT] NODE_ENV: ${process.env.NODE_ENV}, dist/index.html exists: ${hasDist}`);

  if (process.env.NODE_ENV !== "production" || !hasDist) {
    console.log("[BOOT] Starting with Vite middleware mode...");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    console.log(`[BOOT] Serving production static assets from: ${distPath}`);
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

startServer();
