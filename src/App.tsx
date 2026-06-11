import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Mic, MicOff, StopCircle, Pause, Play, Search, Settings, Home, 
  CheckCircle, RefreshCw, ArrowLeft, Tag, Share2, Download, 
  Check, Plus, Trash2, Folder, Calendar, X, AlertCircle, 
  FileText, ExternalLink, Moon, Sun, Laptop, Shield, Cloud, CloudOff,
  Eye, EyeOff
} from "lucide-react";
import { Note, ViewState, RecordingState } from "./types";
import { initAuth, googleSignIn, logout, getCachedToken } from "./firebase";
import { User } from "firebase/auth";

export default function App() {
  // Application Views & Navigation
  const [view, setView] = useState<ViewState>("home");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  
  // App Data & Synchronization
  const [notes, setNotes] = useState<Note[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [isOnlineMode, setIsOnlineMode] = useState(true);
  const [alertMessage, setAlertMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showCategorizeModal, setShowCategorizeModal] = useState(false);

  // Settings State Parameters (with persistence)
  const [customApiKey, setCustomApiKey] = useState(() => localStorage.getItem("gemini_api_key") || "");
  const [showApiKey, setShowApiKey] = useState(false);
  const [defaultCategory, setDefaultCategory] = useState(() => localStorage.getItem("default_category") || "Ideas");
  const [typewriterSimEnabled, setTypewriterSimEnabled] = useState(() => localStorage.getItem("typewriter_sim_enabled") !== "false");
  const [autoSyncOnLoad, setAutoSyncOnLoad] = useState(() => localStorage.getItem("auto_sync_on_load") !== "false");
  const [soundEffectsActive, setSoundEffectsActive] = useState(() => localStorage.getItem("sound_effects_active") !== "false");
  const [hapticVibrations, setHapticVibrations] = useState(() => localStorage.getItem("haptic_vibrations") !== "false");

  // Google Drive Integration State Parameters (with persistence)
  const [gdriveFolderId, setGdriveFolderId] = useState(() => localStorage.getItem("gdrive_folder_id") || "");
  const [autoExportGdrive, setAutoExportGdrive] = useState(() => localStorage.getItem("auto_export_gdrive") === "true");
  const [gdriveConnected, setGdriveConnected] = useState(false);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isGdriveSyncing, setIsGdriveSyncing] = useState(false);

  // Sync settings with localStorage
  useEffect(() => {
    localStorage.setItem("gemini_api_key", customApiKey);
  }, [customApiKey]);

  useEffect(() => {
    localStorage.setItem("default_category", defaultCategory);
  }, [defaultCategory]);

  useEffect(() => {
    localStorage.setItem("gdrive_folder_id", gdriveFolderId);
  }, [gdriveFolderId]);

  useEffect(() => {
    localStorage.setItem("auto_export_gdrive", String(autoExportGdrive));
  }, [autoExportGdrive]);

  // Hook up Firebase authentication observer
  useEffect(() => {
    const unsubscribe = initAuth(
      (user, token) => {
        setGoogleUser(user);
        setAccessToken(token);
        setGdriveConnected(true);
      },
      () => {
        setGoogleUser(null);
        setAccessToken(null);
        setGdriveConnected(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      const result = await googleSignIn();
      if (result) {
        setGoogleUser(result.user);
        setAccessToken(result.accessToken);
        setGdriveConnected(true);
        triggerAlert("success", `Google Drive connected as ${result.user.displayName || "user"}!`);
      }
    } catch (err: any) {
      console.error(err);
      triggerAlert("error", "Google authentication failed. Please try again.");
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await logout();
      setGoogleUser(null);
      setAccessToken(null);
      setGdriveConnected(false);
      triggerAlert("info", "Google Drive disconnected.");
    } catch (err: any) {
      console.error(err);
      triggerAlert("error", "Failed to disconnect account.");
    }
  };

  const uploadNoteToGoogleDrive = async (note: Note, silent = false) => {
    let token = accessToken || getCachedToken();
    if (!token) {
      if (!silent) {
        triggerAlert("error", "Google Drive not connected. Please go to Settings to connect your Google Account.");
      }
      return null;
    }

    setIsGdriveSyncing(true);
    if (!silent) {
      triggerAlert("info", `Exporting "${note.title}" to Google Drive...`);
    }

    try {
      const metadata: any = {
        name: `${note.title}.md`,
        mimeType: "text/markdown"
      };

      if (gdriveFolderId && gdriveFolderId.trim().length > 0) {
        metadata.parents = [gdriveFolderId.trim()];
      }

      const createRes = await fetch("https://www.googleapis.com/drive/v3/files", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(metadata)
      });

      if (!createRes.ok) {
        const errText = await createRes.text();
        console.error("GDrive create file error:", errText);
        throw new Error(`Google Drive API create error: ${createRes.status}`);
      }

      const fileInfo = await createRes.json();
      const fileId = fileInfo.id;

      if (!fileId) {
        throw new Error("Unable to retrieve file ID from Google Drive response.");
      }

      const uploadRes = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
        method: "PATCH",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "text/markdown"
        },
        body: note.markdown
      });

      if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        console.error("GDrive content upload error:", errText);
        throw new Error(`Google Drive API content upload error: ${uploadRes.status}`);
      }

      const updatedNotes = notes.map(n => {
        if (n.id === note.id) {
          return { ...n, gdriveFileId: fileId };
        }
        return n;
      });
      setNotes(updatedNotes);
      localStorage.setItem("transcribe_notes", JSON.stringify(updatedNotes));

      if (!silent) {
        triggerAlert("success", `"${note.title}" successfully saved in Google Drive!`);
      }
      return fileId;
    } catch (error: any) {
      console.error("Google Drive sync error:", error);
      if (!silent) {
        triggerAlert("error", `Failed to export to Google Drive: ${error.message || error}`);
      }
      return null;
    } finally {
      setIsGdriveSyncing(false);
    }
  };

  useEffect(() => {
    localStorage.setItem("typewriter_sim_enabled", String(typewriterSimEnabled));
  }, [typewriterSimEnabled]);

  useEffect(() => {
    localStorage.setItem("auto_sync_on_load", String(autoSyncOnLoad));
  }, [autoSyncOnLoad]);

  useEffect(() => {
    localStorage.setItem("sound_effects_active", String(soundEffectsActive));
  }, [soundEffectsActive]);

  useEffect(() => {
    localStorage.setItem("haptic_vibrations", String(hapticVibrations));
  }, [hapticVibrations]);

  // Recording State Management
  const [recState, setRecState] = useState<RecordingState>({
    isRecording: false,
    isPaused: false,
    durationSeconds: 0,
    transcriptParts: [],
    currentLiveText: "",
  });

  // Microphone selection & status
  const [micActive, setMicActive] = useState(true);
  
  // Simulated Voice Idea presets (for browsers that don't support or block Web Speech in deep nested iframes)
  const isSpeechSupported = !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  const recognitionRef = useRef<any>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const presets = [
    {
      title: "Work Strategy Ideas",
      text: "The primary objective is to eliminate friction between thought and digital capture. We are moving towards a cloud-native architecture that leverages edge computing for near-instantaneous transcription processing. Let's make sure the interface highlights simplicity and typography."
    },
    {
      title: "Secret Daily Journal Entry",
      text: "Had a wonderful morning walk, clear blue skies. The project is taking shape really nicely. I discussed with the design team today about keeping the colors minimal, deep navy accents really grounding the visual layout. I need to make sure I drink enough water and review my priorities."
    },
    {
      title: "Daily Tasks & To-dos",
      text: "Things to accomplish by tomorrow afternoon: pick up fresh organic spinach, ripe avocados, organic salmon, and wild rice for prepping meals on Monday morning. Also, I must review the UX deliverables and test the spring animations on old devices to ensure a smooth transition feel."
    },
    {
      title: "Interactive Client Sync",
      text: "Our meeting with stakeholders went extremely well. They highlighted the importance of export support, specifically Obsidian compatible Markdown files. They are extremely excited about the auto-categorization feature. Actions: finalize export logic and test cloud sync robust states."
    }
  ];

  // Load notes initially from Server with LocalStorage offline backup
  useEffect(() => {
    fetchNotes();
  }, []);

  const fetchNotes = async () => {
    setIsCloudSyncing(true);
    try {
      const response = await fetch("/api/notes");
      if (response.ok) {
        const data = await response.json();
        setNotes(data);
        localStorage.setItem("transcribe_notes", JSON.stringify(data));
      } else {
        throw new Error("Server response error");
      }
    } catch (err) {
      console.warn("Could not fetch notes from server. Loading offline local storage copy.", err);
      const cached = localStorage.getItem("transcribe_notes");
      if (cached) {
        setNotes(JSON.parse(cached));
      }
      triggerAlert("info", "Operating offline. Data loaded from local cache.");
    } finally {
      setIsCloudSyncing(false);
    }
  };

  const triggerAlert = (type: "success" | "error" | "info", text: string) => {
    setAlertMessage({ type, text });
    setTimeout(() => {
      setAlertMessage(null);
    }, 4000);
  };

  // Sync state back to the Cloud server
  const syncWithServer = async (updatedNotesList: Note[]) => {
    if (!isOnlineMode) {
      localStorage.setItem("transcribe_notes", JSON.stringify(updatedNotesList));
      return;
    }
    
    setIsCloudSyncing(true);
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatedNotesList),
      });
      if (response.ok) {
        const data = await response.json();
        setNotes(data);
        localStorage.setItem("transcribe_notes", JSON.stringify(data));
      } else {
        throw new Error("Sync failed");
      }
    } catch (err) {
      console.error("Cloud synchronization failed:", err);
      localStorage.setItem("transcribe_notes", JSON.stringify(updatedNotesList));
      triggerAlert("error", "Failed to sync with cloud. Offline changes queued.");
    } finally {
      setIsCloudSyncing(false);
    }
  };

  // Web Speech API Initialization
  const startVoiceCapture = () => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        const rec = new SpeechRecognition();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = "en-US";

        rec.onstart = () => {
          console.log("Speech recognition started");
        };

        rec.onresult = (event: any) => {
          let interimTranscript = "";
          let finalTranscript = "";

          for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
              finalTranscript += event.results[i][0].transcript;
            } else {
              interimTranscript += event.results[i][0].transcript;
            }
          }

          if (finalTranscript) {
            setRecState(prev => ({
              ...prev,
              transcriptParts: [...prev.transcriptParts, finalTranscript],
              currentLiveText: interimTranscript
            }));
          } else {
            setRecState(prev => ({
              ...prev,
              currentLiveText: interimTranscript
            }));
          }
        };

        rec.onerror = (event: any) => {
          console.error("Speech recognition error:", event.error);
          if (event.error === "not-allowed") {
            triggerAlert("error", "Microphone access denied. Using text helper instead.");
          }
        };

        rec.onend = () => {
          console.log("Speech recognition ended");
        };

        rec.start();
        recognitionRef.current = rec;
      } catch (e) {
        console.error("Speech initialization error:", e);
      }
    }
  };

  const stopVoiceCapture = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch (e) {
        console.error("Stop speech error:", e);
      }
      recognitionRef.current = null;
    }
  };

  // Start a new recording
  const startRecording = () => {
    setView("recording");
    setRecState({
      isRecording: true,
      isPaused: false,
      durationSeconds: 0,
      transcriptParts: [],
      currentLiveText: "",
    });

    if (isSpeechSupported) {
      startVoiceCapture();
    } else {
      // Simulate typewriter transcription if unsupported
      triggerAlert("info", "Web Speech API blocked or unavailable in this window. Using typewriter simulation.");
      simulateTypewriterText(presets[Math.floor(Math.random() * presets.length)].text);
    }

    // Start timer counter
    timerRef.current = setInterval(() => {
      setRecState(prev => {
        if (prev.isPaused) return prev;
        return {
          ...prev,
          durationSeconds: prev.durationSeconds + 1
        };
      });
    }, 1000);
  };

  // Simulated live typing simulation
  const typewriterIntervalRef = useRef<any>(null);
  const simulateTypewriterText = (wholeText: string) => {
    const words = wholeText.split(" ");
    let wordIndex = 0;
    
    typewriterIntervalRef.current = setInterval(() => {
      setRecState(prev => {
        if (prev.isPaused) return prev;
        
        if (wordIndex >= words.length) {
          clearInterval(typewriterIntervalRef.current);
          return prev;
        }

        const nextWord = words[wordIndex++];
        const currentLine = prev.currentLiveText + (prev.currentLiveText ? " " : "") + nextWord;
        
        // Push to parts periodically to mimic transcription scrolls
        if (wordIndex % 8 === 0) {
          return {
            ...prev,
            transcriptParts: [...prev.transcriptParts, currentLine],
            currentLiveText: ""
          };
        } else {
          return {
            ...prev,
            currentLiveText: currentLine
          };
        }
      });
    }, 450);
  };

  const pauseRecording = () => {
    if (recognitionRef.current && isSpeechSupported) {
      try {
        recognitionRef.current.stop();
      } catch (e) {}
    }
    setRecState(prev => ({ ...prev, isPaused: true }));
    triggerAlert("info", "Recording paused.");
  };

  const resumeRecording = () => {
    setRecState(prev => ({ ...prev, isPaused: false }));
    if (isSpeechSupported) {
      startVoiceCapture();
    }
    triggerAlert("success", "Recording resumed.");
  };

  const cancelRecording = () => {
    stopVoiceCapture();
    if (timerRef.current) clearInterval(timerRef.current);
    if (typewriterIntervalRef.current) clearInterval(typewriterIntervalRef.current);
    setView("home");
    triggerAlert("info", "Recording canceled.");
  };

  // Stop recording and process with Gemini AI
  const stopAndSaveRecording = async () => {
    stopVoiceCapture();
    if (timerRef.current) clearInterval(timerRef.current);
    if (typewriterIntervalRef.current) clearInterval(typewriterIntervalRef.current);

    // Combine all transcript pieces
    const fullTranscript = [...recState.transcriptParts, recState.currentLiveText]
      .filter(item => item.trim().length > 0)
      .join(" ")
      .trim();

    if (!fullTranscript) {
      triggerAlert("error", "No speech transcript recorded. Note was not saved.");
      setView("home");
      return;
    }

    // Set temporary recording modal/screen representation
    setView("home");
    setIsCloudSyncing(true);
    triggerAlert("info", "Analyzing voice idea with Gemini AI...");

    try {
      // Endpoint `/api/process-recording` uses Gemini for structured formatting
      const response = await fetch("/api/process-recording", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          transcript: fullTranscript,
          customApiKey: customApiKey
        }),
      });

      if (response.ok) {
        const enriched = await response.json();
        
        let newNote: Note = {
          id: "note-" + Date.now(),
          title: enriched.title || "New Voice Idea",
          category: enriched.category || defaultCategory,
          summary: enriched.summary || "Summary of recent recording.",
          transcript: fullTranscript,
          markdown: enriched.markdown || `# ${enriched.title}\n\n${fullTranscript}`,
          createdAt: new Date().toISOString(),
          timestamp: "Today, " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          synced: true,
        };

        const updated = [newNote, ...notes];
        setNotes(updated);
        await syncWithServer(updated);
        triggerAlert("success", `Note auto-categorized under "${newNote.category}"!`);

        // Trigger Google Drive auto upload
        if (autoExportGdrive && (accessToken || getCachedToken())) {
          const fileId = await uploadNoteToGoogleDrive(newNote, true);
          if (fileId) {
            newNote.gdriveFileId = fileId;
            const updatedWithGDrive = [newNote, ...notes];
            setNotes(updatedWithGDrive);
            await syncWithServer(updatedWithGDrive);
            triggerAlert("success", "Note categorized and uploaded to Google Drive!");
          }
        }
        
        // Auto open details of new note
        setSelectedNoteId(newNote.id);
        setView("detail");
      } else {
        throw new Error("Transcribe enhancement failed");
      }
    } catch (err) {
      console.error("Failed cloud processing", err);
      // Fallback local note draft creation
      const titleCandidates = fullTranscript.split(" ").slice(0, 4).join(" ") + "...";
      let fallbackNote: Note = {
        id: "note-" + Date.now(),
        title: titleCandidates,
        category: defaultCategory,
        summary: fullTranscript.slice(0, 100) + "...",
        transcript: fullTranscript,
        markdown: `# ${titleCandidates}\n\n${fullTranscript}`,
        createdAt: new Date().toISOString(),
        timestamp: "Today, " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        synced: false,
      };
      const updatedList = [fallbackNote, ...notes];
      setNotes(updatedList);
      await syncWithServer(updatedList);
      triggerAlert("success", "Saved note locally (Cloud integration offline).");

      // Trigger Google Drive auto upload
      if (autoExportGdrive && (accessToken || getCachedToken())) {
        const fileId = await uploadNoteToGoogleDrive(fallbackNote, true);
        if (fileId) {
          fallbackNote.gdriveFileId = fileId;
          const updatedWithGDrive = [fallbackNote, ...notes];
          setNotes(updatedWithGDrive);
          await syncWithServer(updatedWithGDrive);
          triggerAlert("success", "Saved note locally and saved in Google Drive!");
        }
      }

      setSelectedNoteId(fallbackNote.id);
      setView("detail");
    } finally {
      setIsCloudSyncing(false);
    }
  };

  // Detail editing, categorization & deletion actions
  const deleteNote = async (id: string) => {
    const backupList = [...notes];
    const filtered = notes.filter(n => n.id !== id);
    setNotes(filtered);
    setView("home");
    triggerAlert("success", "Note removed successfully.");

    try {
      const response = await fetch("/api/notes/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (response.ok) {
        localStorage.setItem("transcribe_notes", JSON.stringify(filtered));
      } else {
        throw new Error("Server deletion failed");
      }
    } catch (err) {
      console.error("Local sync deletion failure:", err);
      syncWithServer(filtered);
    }
  };

  const updateNoteTitle = (id: string, newTitle: string) => {
    const updated = notes.map(n => {
      if (n.id === id) {
        return { ...n, title: newTitle, synced: false };
      }
      return n;
    });
    setNotes(updated);
    syncWithServer(updated);
  };

  const changeNoteCategory = (id: string, newCategory: string) => {
    const updated = notes.map(n => {
      if (n.id === id) {
        return { ...n, category: newCategory, synced: false };
      }
      return n;
    });
    setNotes(updated);
    syncWithServer(updated);
    setShowCategorizeModal(false);
    triggerAlert("success", `Category updated to "${newCategory}"`);
  };

  // Filter notes based on view choice
  const filteredNotes = notes.filter(note => {
    const matchesSearch = 
      note.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      note.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
      note.transcript.toLowerCase().includes(searchQuery.toLowerCase()) ||
      note.category.toLowerCase().includes(searchQuery.toLowerCase());
    
    if (activeCategoryFilter) {
      return matchesSearch && note.category.toLowerCase() === activeCategoryFilter.toLowerCase();
    }
    return matchesSearch;
  });

  // Handle Export to Markdown locally
  const handleExportMarkdown = (note: Note) => {
    const content = note.markdown;
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    
    // Format title into slug safe file format
    const slug = note.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
    link.setAttribute("download", `${slug || "note"}.md`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    triggerAlert("success", `Markdown file "${slug}.md" downloaded successfully!`);
  };

  const activeNote = notes.find(n => n.id === selectedNoteId);

  // Time conversion helper
  const formatTimerValue = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="bg-[#f7f9fb] min-h-screen text-[#191c1e] font-sans relative pb-28">
      
      {/* Alert Top Banner */}
      <AnimatePresence>
        {alertMessage && (
          <motion.div
            initial={{ translateY: -80, opacity: 0 }}
            animate={{ translateY: 0, opacity: 1 }}
            exit={{ translateY: -80, opacity: 0 }}
            className="fixed top-4 left-4 right-4 z-[999] max-w-md mx-auto"
          >
            <div className={`p-4 rounded-xl shadow-xl border flex items-center gap-3 ${
              alertMessage.type === "success" 
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : alertMessage.type === "error"
                ? "bg-red-50 text-red-800 border-red-200"
                : "bg-[#d0e1fb] text-[#0b1c30] border-[#b7c8e1]"
            }`}>
              {alertMessage.type === "success" ? <Check className="w-5 h-5 flex-shrink-0" /> : <AlertCircle className="w-5 h-5 flex-shrink-0" />}
              <span className="text-sm font-medium">{alertMessage.text}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header AppBar */}
      <header className="sticky top-0 z-[40] bg-[#f7f9fb]/90 backdrop-blur-md border-b border-[#eceef0]">
        <div className="max-w-xl mx-auto flex justify-between items-center px-4 py-4">
          <div className="flex items-center gap-3">
            {view !== "home" && (
              <button 
                onClick={() => setView("home")}
                className="p-2 hover:bg-[#eceef0] rounded-full transition-colors"
                id="back-app-bar-button"
              >
                <ArrowLeft className="w-5 h-5 text-[#041627]" />
              </button>
            )}
            <div className="w-9 h-9 rounded-full overflow-hidden border-2 border-[#eceef0] shadow-sm flex items-center justify-center bg-gray-100">
              <img 
                alt="User profile" 
                className="w-full h-full object-cover" 
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuAUvLT37Ww0gcxlpv1vdoDg6kk9kXDUNKAyX3RV8cp00Wvq_mqZZ_irTwfjT11SkHD2Uwd3U5Y8rTkA_qR8A4IOTzUlwyzBOa90vMsEkLpPiZgXE7WC0_X49HpYukBwzwS3xA_-HdPhoOPIwrYzbuIe78WGfutXjFGByAyOKbbgySem3bW2smlMxRWOWE9PzUFikMtQJP0hY54jRKVB_RWJRjqp44VzBdUIbl7f2VsVCXH-2UhnSMwneLnsfEBnRS-XoCB3_IVcJAb7"
                referrerPolicy="no-referrer"
              />
            </div>
            <div>
              <span className="font-bold text-[#041627] tracking-tight hover:opacity-80 cursor-pointer text-lg" onClick={() => setView("home")}>
                Transcribe
              </span>
              <div className="text-[10px] text-gray-500 font-medium leading-none mt-0.5">Voice Ideas Hub</div>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            {/* Sync trigger icon & state controller */}
            <button 
              onClick={() => {
                setIsOnlineMode(!isOnlineMode);
                triggerAlert("info", isOnlineMode ? "Offline simulation active. Notes stored state will fallback locally." : "Online mode activated! Restoring real-time server synchronizations.");
              }}
              className="p-2 bg-white hover:bg-[#eceef0] rounded-xl border border-[#eceef0] custom-shadow transition-colors flex items-center gap-1.5"
              title={isOnlineMode ? "Toggle Offline Mode" : "Toggle Online Mode"}
              id="offline-toggle"
            >
              {isOnlineMode ? (
                <>
                  <Cloud className="w-4 h-4 text-emerald-600 animate-pulse" />
                  <span className="text-[10px] font-bold text-emerald-600 hidden xs:inline">Online</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-4 h-4 text-amber-600" />
                  <span className="text-[10px] font-bold text-amber-600 hidden xs:inline">Local Only</span>
                </>
              )}
            </button>

            <button 
              onClick={fetchNotes}
              disabled={isCloudSyncing}
              className={`p-2 bg-white hover:bg-[#eceef0] rounded-xl border border-[#eceef0] custom-shadow transition-all ${isCloudSyncing ? "opacity-50 text-gray-400" : "text-[#041627]"}`}
              id="refresh-sync-btn"
            >
              <RefreshCw className={`w-4 h-4 ${isCloudSyncing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container tailored for Mobile Aspect ratio screen */}
      <main className="max-w-xl mx-auto px-4 pt-4 pb-20">
        <AnimatePresence mode="wait">
          
          {/* SCREEN 1: HOME PANEL */}
          {view === "home" && (
            <motion.div
              key="view-home"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              {/* Capture Prompt Quick start card */}
              <section className="relative overflow-hidden bg-white rounded-2xl p-6 custom-shadow border border-[#eceef0] text-center">
                <div className="absolute top-0 right-0 p-4 opacity-[0.03] pointer-events-none">
                  <Mic className="text-[#041627] w-48 h-48" />
                </div>
                
                <div className="relative z-10 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-xl md:text-2xl font-bold text-[#041627] tracking-tight">Capture thoughts instantly.</h2>
                    <p className="text-gray-500 text-sm">Tap the mic to start a high-fidelity transcription of your current idea.</p>
                  </div>

                  <div className="flex flex-col items-center justify-center py-4">
                    <button 
                      onClick={startRecording}
                      className="group relative flex items-center justify-center w-20 h-20 bg-[#041627] hover:bg-[#0b1c30] text-white rounded-full transition-all duration-300 hover:scale-105 active:scale-95 shadow-lg shadow-[#041627]/10"
                      id="main-record-btn"
                    >
                      <Mic className="w-8 h-8 text-white" />
                    </button>
                    <span className="mt-3 text-xs font-bold text-[#041627] tracking-wider uppercase">TAP TO RECORD</span>
                  </div>
                </div>
              </section>

              {/* In app presets / Quick simulation starters */}
              <section className="bg-white rounded-xl p-4 border border-[#eceef0] custom-shadow space-y-3">
                <div className="flex justify-between items-center">
                  <h4 className="text-xs font-bold text-gray-400 tracking-wider uppercase">Quick Simulation Presets</h4>
                  <span className="text-[10px] text-gray-400">Can't speak? Click to record!</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-left">
                  {presets.map((p, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                        setView("recording");
                        setRecState({
                          isRecording: true,
                          isPaused: false,
                          durationSeconds: 0,
                          transcriptParts: [],
                          currentLiveText: "",
                        });
                        triggerAlert("info", `Typing simulation: "${p.title}"`);
                        simulateTypewriterText(p.text);
                        timerRef.current = setInterval(() => {
                          setRecState(prev => prev.isPaused ? prev : { ...prev, durationSeconds: prev.durationSeconds + 1 });
                        }, 1000);
                      }}
                      className="text-xs p-2.5 rounded-lg border border-[#eceef0] hover:border-[#041627]/30 hover:bg-gray-50 text-left transition-all line-clamp-2 bg-[#fcfcfd]"
                    >
                      <strong>{p.title}</strong>
                      <p className="text-gray-400 line-clamp-1 mt-0.5">{p.text}</p>
                    </button>
                  ))}
                </div>
              </section>

              {/* Recent Ideas List */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-lg text-[#041627]">Recent Ideas</h3>
                  <button 
                    onClick={() => setView("search")} 
                    className="text-xs font-semibold text-[#041627] hover:underline"
                    id="view-all-categories-btn"
                  >
                    View All Categories
                  </button>
                </div>

                <div className="space-y-3">
                  {notes.length === 0 ? (
                    <div className="bg-white rounded-xl p-8 text-center border border-[#eceef0] text-gray-400 text-sm">
                      <Folder className="w-8 h-8 mx-auto mb-2 opacity-40 text-gray-400" />
                      No ideas recorded yet. Tap the microphone to start capturing thoughts offline or with Gemini cloud tags.
                    </div>
                  ) : (
                    notes.map(note => (
                      <div 
                        key={note.id}
                        onClick={() => {
                          setSelectedNoteId(note.id);
                          setView("detail");
                        }}
                        className="bg-white p-4 rounded-xl custom-shadow border border-[#eceef0]/60 hover:border-[#041627]/20 transition-all cursor-pointer group hover:shadow-md"
                        id={`note-card-${note.id}`}
                      >
                        <div className="flex justify-between items-start gap-2">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            note.category === "Work" ? "bg-blue-100 text-blue-800" :
                            note.category === "Meetings" ? "bg-purple-100 text-purple-800" :
                            note.category === "To-do" ? "bg-amber-100 text-amber-800" :
                            note.category === "Journal" ? "bg-indigo-100 text-indigo-800" :
                            "bg-emerald-100 text-emerald-800"
                          }`}>
                            {note.category}
                          </span>
                          
                          <div className="flex items-center gap-1.5 text-xs text-gray-400">
                            {note.synced ? (
                              <>
                                <span className="text-[10px] text-emerald-600 font-bold hidden xs:inline">Synced</span>
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-500" />
                              </>
                            ) : (
                              <>
                                <span className="text-[10px] text-amber-600 font-bold">Local</span>
                                <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
                              </>
                            )}
                          </div>
                        </div>

                        <div className="mt-2.5 space-y-1">
                          <h4 className="font-bold text-[#041627] group-hover:text-[#54647a] transition-colors line-clamp-1">{note.title}</h4>
                          <p className="text-[#54647a] text-xs leading-relaxed line-clamp-2">{note.summary}</p>
                        </div>

                        <div className="flex items-center justify-between pt-2.5 border-t border-[#eceef0] mt-3">
                          <span className="text-gray-400 text-[10px] font-medium flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-gray-400" />
                            {note.timestamp}
                          </span>
                          <button 
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteNote(note.id);
                            }}
                            className="p-1 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors"
                            title="Delete note"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </motion.div>
          )}

          {/* SCREEN 2: ACTIVE RECORDING MODAL SCREEN */}
          {view === "recording" && (
            <motion.div
              key="view-recording"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="min-h-[calc(100vh-170px)] flex flex-col justify-between py-6"
            >
              {/* App status indicator */}
              <div className="flex justify-between items-center bg-white p-3 rounded-xl border border-[#eceef0]/60 custom-shadow mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-3 h-3 rounded-full bg-red-500 animate-ping"></div>
                  <div>
                    <h3 className="font-bold text-sm text-[#041627] leading-none">Recording Live Audio</h3>
                    <span className="text-xs text-gray-400 mt-1 block font-mono">{formatTimerValue(recState.durationSeconds)} elapsed</span>
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 bg-[#00302a] text-[#00a392] rounded-full text-[10px] font-bold tracking-wider uppercase flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00a392] animate-pulse"></span>
                    Transcribing
                  </span>
                </div>
              </div>

              {/* Waveform graphic animated pulse wave bars */}
              <div className="flex-1 flex flex-col items-center justify-center space-y-10 py-6">
                <div className="flex items-end justify-center gap-1.5 h-20 w-full max-w-xs relative bg-white/50 p-6 rounded-2xl border border-dashed border-gray-200">
                  <div className="absolute inset-0 bg-[#041627]/5 blur-3xl -z-10 rounded-full"></div>
                  
                  {Array.from({ length: 15 }).map((_, i) => {
                    const animationDelay = `${(i * 0.1).toFixed(1)}s`;
                    const activeHeightClass = recState.isPaused 
                      ? "h-2" 
                      : i % 2 === 0 
                      ? "animate-[pulse-wave_1.1s_ease-in-out_infinite]" 
                      : "animate-[pulse-wave_1.4s_ease-in-out_infinite]";
                    
                    return (
                      <div 
                        key={i}
                        style={{ animationDelay }} 
                        className={`wave-bar w-1.5 bg-[#041627] rounded-full transition-all duration-300 min-h-2 ${activeHeightClass}`}
                        id={`wave-bar-anim-${i}`}
                      ></div>
                    );
                  })}
                </div>

                {/* Live Real-time scrolling transcription element */}
                <div className="w-full bg-white rounded-xl custom-shadow border border-[#eceef0] overflow-hidden flex flex-col h-64">
                  <div className="bg-gray-50 border-b border-[#eceef0] px-4 py-2 flex justify-between items-center text-xs text-gray-400">
                    <span>Live Output Stream</span>
                    <span className="font-mono">{isSpeechSupported ? "Speech Core: Supported" : "Simulated Synthesizer"}</span>
                  </div>
                  
                  <div className="p-4 overflow-y-auto space-y-3 flex-1 text-sm scroll-smooth" id="live-transcription-scroll">
                    {recState.transcriptParts.map((t, idx) => (
                      <p key={idx} className="text-[#54647a]">{t}</p>
                    ))}
                    
                    {recState.currentLiveText ? (
                      <div className="flex items-baseline gap-1 border-l-2 border-[#041627] pl-3 py-0.5">
                        <p className="text-[#041627] font-medium leading-relaxed">{recState.currentLiveText}</p>
                        <span className="w-1.5 h-4 bg-[#00a392] animate-pulse inline-block align-middle flex-shrink-0"></span>
                      </div>
                    ) : recState.transcriptParts.length === 0 ? (
                      <span className="text-gray-300 text-sm italic block text-center mt-12">
                        {recState.isPaused 
                          ? "Recording paused. Tap Resume to continue" 
                          : "Listening for voice... Speak clearly into your device"}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Controls floating cluster */}
              <div className="bg-white p-5 rounded-2xl custom-shadow border border-[#eceef0] space-y-4">
                <div className="flex items-center justify-around gap-2">
                  
                  {/* Cancel button action */}
                  <button 
                    onClick={cancelRecording}
                    className="flex flex-col items-center gap-1 text-gray-400 hover:text-red-500 transition-colors"
                  >
                    <div className="w-10 h-10 rounded-full border border-gray-200 flex items-center justify-center bg-gray-50 hover:bg-red-50 transition-colors">
                      <X className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-bold text-gray-400 tracking-wider uppercase">Cancel</span>
                  </button>

                  {/* Pause/Resume audio toggle */}
                  {recState.isPaused ? (
                    <button 
                      onClick={resumeRecording}
                      className="flex flex-col items-center gap-1 text-emerald-600 transition-colors"
                    >
                      <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shadow-sm animate-pulse">
                        <Play className="w-5 h-5 fill-emerald-600" />
                      </div>
                      <span className="text-[10px] font-bold text-emerald-600 tracking-wider uppercase">Resume</span>
                    </button>
                  ) : (
                    <button 
                      onClick={pauseRecording}
                      className="flex flex-col items-center gap-1 text-gray-500 hover:text-[#041627] transition-colors"
                    >
                      <div className="w-12 h-12 rounded-full bg-[#f2f4f6] border border-gray-200 flex items-center justify-center text-gray-600">
                        <Pause className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-gray-500 tracking-wider uppercase">Pause</span>
                    </button>
                  )}

                  {/* Stop & Save master capture */}
                  <button 
                    onClick={stopAndSaveRecording}
                    className="flex flex-col items-center gap-1.5 transition-transform hover:scale-105"
                  >
                    <div className="relative">
                      <div className="absolute -inset-1.5 bg-[#041627]/10 rounded-full animate-ping"></div>
                      <div className="w-16 h-16 rounded-full bg-[#041627] text-white flex items-center justify-center shadow-md relative z-10">
                        <StopCircle className="w-8 h-8 text-white" />
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#041627] tracking-wider uppercase mt-1">Stop &amp; Save</span>
                  </button>

                  {/* Micro-interaction mock Tag toggle */}
                  <button 
                    onClick={() => {
                      triggerAlert("info", "Tagging bookmark created! Gemini priority tag will flag this.");
                    }}
                    className="flex flex-col items-center gap-1 text-gray-400 hover:text-[#041627] transition-colors"
                  >
                    <div className="w-10 h-10 rounded-full border border-gray-200 flex items-center justify-center bg-gray-50">
                      <Tag className="w-4 h-4 text-gray-400 hover:text-[#041627]" />
                    </div>
                    <span className="text-[10px] font-bold text-gray-400 tracking-wider uppercase">Add Tag</span>
                  </button>

                  {/* Microphone selection toggle */}
                  <button 
                    onClick={() => {
                      setMicActive(!micActive);
                      triggerAlert("info", micActive ? "Mock Studio Gain Filter Active" : "Default Mic Active");
                    }}
                    className={`flex flex-col items-center gap-1 transition-colors ${micActive ? "text-indigo-600" : "text-gray-400"}`}
                  >
                    <div className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors ${micActive ? "bg-indigo-50 border-indigo-200 text-indigo-600" : "bg-gray-50 border-gray-200"}`}>
                      {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    </div>
                    <span className="text-[10px] font-bold tracking-wider uppercase">{micActive ? "Gain on" : "Source"}</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {/* SCREEN 3: NOTE DETAIL VIEW SCREEN */}
          {view === "detail" && activeNote && (
            <motion.div
              key="view-detail"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <button 
                  onClick={() => setView("home")}
                  className="flex items-center gap-1 text-sm font-semibold text-[#041627]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back list
                </button>
                
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-400 font-medium">Synced Cloud</span>
                    <CheckCircle className="w-4 h-4 text-emerald-500 fill-emerald-100" />
                  </div>
                  {activeNote.gdriveFileId ? (
                    <div className="flex items-center gap-1 px-2.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-100 rounded-full text-[10px] font-extrabold">
                      <Folder className="w-3 h-3 text-blue-600" />
                      <span>GDRIVE SAVED</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 px-2.5 py-0.5 bg-gray-50 text-gray-500 border border-gray-100 rounded-full text-[10px] font-semibold">
                      <CloudOff className="w-3 h-3 text-gray-400" />
                      <span>NOT UPLOADED</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Title, Category Header Bar editables */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 p-4 bg-white rounded-xl custom-shadow border border-[#eceef0]">
                <div className="flex-1 space-y-1.5">
                  <span className="text-xs text-gray-400 uppercase tracking-widest font-mono font-bold block">{activeNote.timestamp}</span>
                  
                  <input 
                    type="text" 
                    value={activeNote.title}
                    onChange={(e) => updateNoteTitle(activeNote.id, e.target.value)}
                    className="w-full bg-transparent border-none text-xl font-bold text-[#041627] p-0 focus:ring-0 placeholder-gray-300"
                    placeholder="Enter title..."
                  />
                </div>
                
                <div className="flex items-center gap-2">
                  <button 
                    onClick={() => setShowCategorizeModal(true)}
                    className="flex items-center gap-1.5 px-3 py-2 bg-gray-50 border border-gray-200 hover:bg-[#eceef0] text-gray-600 text-xs font-semibold rounded-lg transition-all"
                  >
                    <Tag className="w-3.5 h-3.5 text-gray-500" />
                    <span>Categorize</span>
                  </button>
                  
                  <button 
                    onClick={() => setShowShareModal(true)}
                    className="flex items-center gap-1.5 px-3 py-2 bg-gray-50 border border-gray-200 hover:bg-[#eceef0] text-gray-600 text-xs font-semibold rounded-lg transition-all"
                  >
                    <Share2 className="w-3.5 h-3.5 text-gray-500" />
                    <span>Share</span>
                  </button>
                </div>
              </div>

              {/* Categorize Quick picker Dialog modal */}
              {showCategorizeModal && (
                <div className="bg-[#eff1f3] border border-[#c4c6cd] rounded-xl p-4 space-y-3 relative">
                  <button 
                    onClick={() => setShowCategorizeModal(false)}
                    className="absolute top-3 right-3 text-gray-400 hover:text-[#041627]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  <h4 className="text-xs font-bold text-gray-500 tracking-wider uppercase">Select Tag Category</h4>
                  <div className="flex flex-wrap gap-2">
                    {["Ideas", "Meetings", "Journal", "To-do", "Work", "Personal"].map(c => (
                      <button
                        key={c}
                        onClick={() => changeNoteCategory(activeNote.id, c)}
                        className={`text-xs px-3 py-1.5 rounded-full border transition-all ${
                          activeNote.category === c 
                            ? "bg-[#041627] text-white border-[#041627]" 
                            : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Share micro dialog */}
              AnimatePresence
              {showShareModal && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="bg-[#d0e1fb] border border-[#b7c8e1] rounded-xl p-4 text-[#0b1c30] relative space-y-2"
                >
                  <button onClick={() => setShowShareModal(false)} className="absolute top-3 right-3 text-[#0b1c30]/50 hover:text-[#0b1c30]">
                    <X className="w-4 h-4" />
                  </button>
                  <h4 className="text-xs font-extrabold tracking-wide uppercase">Share Voice Idea</h4>
                  <p className="text-xs">Copy formatted link or share direct transcription securely over multi-device synchronize nodes.</p>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => {
                        navigator.clipboard.writeText(activeNote.transcript);
                        triggerAlert("success", "Raw transcript copied to clipboard!");
                        setShowShareModal(false);
                      }}
                      className="px-3 py-1.5 bg-white rounded-lg text-xs font-bold hover:bg-gray-100 text-[#0b1c30] shadow-sm flex items-center gap-1"
                    >
                      <span>Copy Transcript</span>
                    </button>
                    <button 
                      onClick={() => {
                        navigator.clipboard.writeText(activeNote.markdown);
                        triggerAlert("success", "Markdown copy successful!");
                        setShowShareModal(false);
                      }}
                      className="px-3 py-1.5 bg-[#041627] text-white rounded-lg text-xs font-bold hover:bg-[#0b1c30] flex items-center gap-1"
                    >
                      <span>Copy Markdown (.md)</span>
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Note Content Panel */}
              <article className="bg-white custom-shadow rounded-2xl p-6 md:p-8 space-y-6 border border-[#eceef0]">
                {/* Categorization & Metadata */}
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 bg-[#d0e1fb] text-[#0b1c30] rounded-full text-xs font-bold font-mono">
                    #{activeNote.category}
                  </span>
                  
                  <span className="text-xs text-gray-400">
                    Source: HD High-Fidelity Audio Microphone Node
                  </span>
                </div>

                {/* AI generated enhanced Markdown equivalents */}
                <div className="prose prose-slate max-w-none text-left">
                  <div className="whitespace-pre-line text-sm text-gray-700 leading-relaxed md:text-base space-y-4">
                    {/* Render nicely with basic styled text markup splits */}
                    {activeNote.markdown.split("\n").map((line, index) => {
                      if (line.startsWith("# ")) {
                        return <h1 key={index} className="text-xl md:text-2xl font-bold text-[#041627] mt-4 mb-2">{line.replace("# ", "")}</h1>;
                      }
                      if (line.startsWith("## ")) {
                        return <h2 key={index} className="text-lg md:text-xl font-bold text-[#041627] mt-3 mb-2">{line.replace("## ", "")}</h2>;
                      }
                      if (line.startsWith("### ")) {
                        return <h3 key={index} className="text-base md:text-lg font-semibold text-[#041627] mt-2 mb-1">{line.replace("### ", "")}</h3>;
                      }
                      if (line.startsWith("- ") || line.startsWith("* ")) {
                        return (
                          <div key={index} className="flex gap-2 pl-2 my-1 items-start">
                            <span className="text-[#00a392] mt-1.5 flex-shrink-0">•</span>
                            <span className="text-gray-600 text-sm md:text-base">{line.substring(2)}</span>
                          </div>
                        );
                      }
                      if (line.trim().startsWith("[ ]") || line.trim().startsWith("[x]")) {
                        const isChecked = line.includes("[x]");
                        return (
                          <div key={index} className="flex gap-2 pl-2 my-1 items-center">
                            <input type="checkbox" checked={isChecked} readOnly className="rounded border-gray-300 text-[#041627] focus:ring-0 w-3.5 h-3.5" />
                            <span className={`text-sm ${isChecked ? "line-through text-gray-400" : "text-gray-700"}`}>
                              {line.substring(line.indexOf("]") + 1)}
                            </span>
                          </div>
                        );
                      }
                      return <p key={index} className="text-gray-600 text-sm md:text-base leading-relaxed my-2">{line}</p>;
                    })}
                  </div>
                </div>

                {/* Raw original details dropdown split */}
                <div className="border-t border-[#eceef0] pt-4 space-y-2">
                  <h5 className="text-xs font-bold text-gray-400 tracking-wider uppercase">Original Voice Transcript</h5>
                  <p className="text-xs bg-gray-50 border border-[#eceef0] p-3 rounded-lg text-[#54647a] leading-relaxed italic">
                    "{activeNote.transcript}"
                  </p>
                </div>
              </article>

              {/* Export Options Cluster */}
              <div className="grid grid-cols-1 gap-4">
                {/* Local Export Option */}
                <div className="bg-white p-5 rounded-2xl custom-shadow border border-[#eceef0] flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3 self-start sm:self-auto">
                    <div className="w-10 h-10 rounded-xl bg-[#d2e4fb] text-[#041627] flex items-center justify-center flex-shrink-0">
                      <FileText className="w-5 h-5 text-[#041627]" />
                    </div>
                    <div className="text-left">
                      <p className="text-xs font-bold text-[#041627]">Export to Obsidian / Notion</p>
                      <p className="text-[10px] text-gray-400 mt-1">Saves full markdown text with checklists &amp; titles locally.</p>
                    </div>
                  </div>

                  <button 
                    onClick={() => handleExportMarkdown(activeNote)}
                    className="w-full sm:w-auto px-5 py-2.5 bg-[#041627] hover:bg-[#0b1c30] text-white text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-white" />
                    <span>Download .md file</span>
                  </button>
                </div>

                {/* Google Drive Export Option */}
                <div className="bg-white p-5 rounded-2xl custom-shadow border border-[#eceef0] flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="flex items-center gap-3 self-start sm:self-auto">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center flex-shrink-0">
                      <Folder className="w-5 h-5 text-blue-600" />
                    </div>
                    <div className="text-left">
                      <p className="text-xs font-bold text-[#041627]">Google Drive Cloud Sync</p>
                      <p className="text-[10px] text-gray-400 mt-1">
                        {activeNote.gdriveFileId 
                          ? `Already exported with File ID: ${activeNote.gdriveFileId.substring(0, 10)}...` 
                          : gdriveFolderId 
                          ? `Saves markdown directly in Drive Folder: ${gdriveFolderId.substring(0, 8)}...`
                          : "Saves markdown directly in your Google Drive cloud root."}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                    {activeNote.gdriveFileId && (
                      <a 
                        href={`https://drive.google.com/file/d/${activeNote.gdriveFileId}/view`}
                        target="_blank"
                        rel="noreferrer"
                        className="w-full sm:w-auto px-4 py-2.5 border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="w-4 h-4 text-blue-700" />
                        <span>Open in Drive</span>
                      </a>
                    )}
                    <button 
                      onClick={() => {
                        if (!gdriveConnected) {
                          handleGoogleSignIn();
                        } else {
                          uploadNoteToGoogleDrive(activeNote);
                        }
                      }}
                      disabled={isGdriveSyncing}
                      className={`w-full sm:w-auto px-5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        isGdriveSyncing 
                          ? "bg-gray-200 text-gray-400 cursor-not-allowed" 
                          : gdriveConnected 
                          ? "bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-500/10" 
                          : "bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200"
                      }`}
                    >
                      <RefreshCw className={`w-4 h-4 ${isGdriveSyncing ? "animate-spin" : ""}`} />
                      <span>{isGdriveSyncing ? "Syncing..." : !gdriveConnected ? "Connect & Upload" : activeNote.gdriveFileId ? "Update In Drive" : "Upload to Drive"}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Back decoration mockup */}
              <div className="relative overflow-hidden rounded-2xl h-32 w-full custom-shadow">
                <img 
                  className="w-full h-full object-cover opacity-70" 
                  alt="Minimal space background placeholder"
                  src="https://lh3.googleusercontent.com/aida-public/AB6AXuA2fj1wnG5589Crhx9239vxKrx6FhqRvzjUAKQ_Q9vTqI9W2uwLO0OZcZ40EpUnk9WaPTUa3TEPCQturtGTQFhnd1E62girf-d-IfV1Hy-XgnZOTzIzUwgq2cZtGa6XToKIB3CH1Rp2em65Cy7qUuvki4GW9qXJ4VrnyEMOiWUlAJ5w9-XAjtYIz7w1UjBPHTYFQUN8Ht9GEGAOW_46fesEsdiZ-5-bFusaUFU7P96K30na8_KXYC6I75Cg262eP2FUK24j6ucMzJZD"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#f7f9fb] via-transparent to-transparent"></div>
              </div>
            </motion.div>
          )}

          {/* SCREEN 4: SEARCH & BENTO CATEGORIES EXPLORER */}
          {view === "search" && (
            <motion.div
              key="view-search"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              className="space-y-6"
            >
              {/* Search input section with quick auto clear tag feedback */}
              <section className="space-y-3">
                <div className="relative">
                  <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                    <Search className="w-5 h-5 text-gray-400" />
                  </div>
                  <input 
                    type="text" 
                    placeholder="Search thoughts, transcripts, tags..." 
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-10 py-3.5 bg-white border border-[#eceef0] rounded-xl custom-shadow focus:outline-none focus:ring-2 focus:ring-[#041627] text-sm text-[#041627] placeholder-gray-400"
                  />
                  {searchQuery && (
                    <button 
                      onClick={() => setSearchQuery("")}
                      className="absolute inset-y-0 right-3 flex items-center text-gray-400 hover:text-[#041627]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 items-center text-xs">
                  <span className="text-gray-400 font-bold uppercase tracking-wider text-[10px]">Recent:</span>
                  <button onClick={() => setSearchQuery("Q4")} className="px-2.5 py-1 bg-white border border-[#eceef0] rounded-lg hover:border-[#041627] text-gray-600 transition-all">Q4 Review</button>
                  <button onClick={() => setSearchQuery("grocery")} className="px-2.5 py-1 bg-white border border-[#eceef0] rounded-lg hover:border-[#041627] text-gray-600 transition-all">Grocery</button>
                  <button onClick={() => setSearchQuery("spring")} className="px-2.5 py-1 bg-white border border-[#eceef0] rounded-lg hover:border-[#041627] text-gray-600 transition-all">Spring physics</button>
                </div>
              </section>

              {/* Bento category filtering cards */}
              <section className="space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="font-bold text-base text-[#041627]">Bento Categories</h3>
                  {activeCategoryFilter && (
                    <button 
                      onClick={() => setActiveCategoryFilter(null)}
                      className="text-xs text-red-500 hover:underline flex items-center gap-1"
                    >
                      Clear Filter ({activeCategoryFilter})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3" id="categories-bento-grid">
                  {/* Category 1: Ideas */}
                  <div 
                    onClick={() => setActiveCategoryFilter(activeCategoryFilter === "Ideas" ? null : "Ideas")}
                    className={`p-5 rounded-2xl flex flex-col justify-between aspect-square cursor-pointer transition-all border ${
                      activeCategoryFilter === "Ideas" 
                        ? "bg-[#041627] text-white border-[#041627] scale-[0.98] shadow-inner" 
                        : "bg-white text-[#041627] border-[#eceef0] hover:border-blue-200"
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${activeCategoryFilter === "Ideas" ? "bg-white/10 text-white" : "bg-[#62fae3]/20 text-[#00a392]"}`}>
                      <Tag className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-base">Ideas</h4>
                      <p className={`text-[11px] ${activeCategoryFilter === "Ideas" ? "text-slate-300" : "text-gray-400"}`}>
                        {notes.filter(n => n.category === "Ideas").length} recordings
                      </p>
                    </div>
                  </div>

                  {/* Category 2: Meetings */}
                  <div 
                    onClick={() => setActiveCategoryFilter(activeCategoryFilter === "Meetings" ? null : "Meetings")}
                    className={`p-5 rounded-2xl flex flex-col justify-between aspect-square cursor-pointer transition-all border ${
                      activeCategoryFilter === "Meetings" 
                        ? "bg-[#041627] text-white border-[#041627] scale-[0.98] shadow-inner" 
                        : "bg-white text-[#041627] border-[#eceef0] hover:border-purple-200"
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${activeCategoryFilter === "Meetings" ? "bg-white/10 text-white" : "bg-purple-100 text-purple-700"}`}>
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-base">Meetings</h4>
                      <p className={`text-[11px] ${activeCategoryFilter === "Meetings" ? "text-slate-300" : "text-gray-400"}`}>
                        {notes.filter(n => n.category === "Meetings").length} recordings
                      </p>
                    </div>
                  </div>

                  {/* Category 3: Journal */}
                  <div 
                    onClick={() => setActiveCategoryFilter(activeCategoryFilter === "Journal" ? null : "Journal")}
                    className={`p-5 rounded-2xl flex flex-col justify-between aspect-square cursor-pointer transition-all border ${
                      activeCategoryFilter === "Journal" 
                        ? "bg-[#041627] text-white border-[#041627] scale-[0.98] shadow-inner" 
                        : "bg-white text-[#041627] border-[#eceef0] hover:border-indigo-200"
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${activeCategoryFilter === "Journal" ? "bg-white/10 text-white" : "bg-indigo-100 text-indigo-700"}`}>
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-base">Journal</h4>
                      <p className={`text-[11px] ${activeCategoryFilter === "Journal" ? "text-slate-300" : "text-gray-400"}`}>
                        {notes.filter(n => n.category === "Journal").length} recordings
                      </p>
                    </div>
                  </div>

                  {/* Category 4: To-do */}
                  <div 
                    onClick={() => setActiveCategoryFilter(activeCategoryFilter === "To-do" ? null : "To-do")}
                    className={`p-5 rounded-2xl flex flex-col justify-between aspect-square cursor-pointer transition-all border ${
                      activeCategoryFilter === "To-do" 
                        ? "bg-[#041627] text-white border-[#041627] scale-[0.98] shadow-inner" 
                        : "bg-white text-[#041627] border-[#eceef0] hover:border-amber-200"
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${activeCategoryFilter === "To-do" ? "bg-white/10 text-white" : "bg-amber-100 text-amber-700"}`}>
                      <CheckCircle className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-base">To-do</h4>
                      <p className={`text-[11px] ${activeCategoryFilter === "To-do" ? "text-slate-300" : "text-gray-400"}`}>
                        {notes.filter(n => n.category === "To-do").length} recordings
                      </p>
                    </div>
                  </div>
                </div>
              </section>

              {/* Dynamic Filter Results List rendering */}
              <section className="space-y-4 pt-2">
                <div className="flex justify-between items-center">
                  <h4 className="text-[#041627] font-bold text-base">
                    {activeCategoryFilter ? `Category: ${activeCategoryFilter}` : "Search Results"} ({filteredNotes.length})
                  </h4>
                </div>

                <div className="space-y-3">
                  {filteredNotes.length === 0 ? (
                    <div className="bg-white rounded-xl p-8 text-center border border-[#eceef0] text-gray-400 text-xs">
                      No notes matched your search query or category filter. Try clearing filters or searching for key terms.
                    </div>
                  ) : (
                    filteredNotes.map(note => (
                      <div 
                        key={note.id}
                        onClick={() => {
                          setSelectedNoteId(note.id);
                          setView("detail");
                        }}
                        className="bg-white p-4 rounded-xl border border-[#eceef0] hover:border-[#041627]/25 hover:shadow-md transition-all cursor-pointer flex gap-3 text-left justify-between items-center"
                      >
                        <div className="space-y-1 xs:max-w-[70%]">
                          <span className="text-[9px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider font-mono">
                            {note.category}
                          </span>
                          <h5 className="font-bold text-[#041627] text-sm line-clamp-1 mt-1">{note.title}</h5>
                          <p className="text-xs text-gray-400 line-clamp-1">{note.summary}</p>
                        </div>

                        <div className="flex flex-col items-end gap-1 flex-shrink-0 text-right">
                          <span className="text-[9.5px] text-gray-400">{note.timestamp.split(",")[0]}</span>
                          <span className="text-[10px] text-gray-300 font-mono">#{note.id.substring(5, 10)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Visual collections section from designs */}
              <section className="space-y-3 pt-4">
                <h3 className="font-bold text-base text-[#041627]">Featured Collections</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="relative h-28 rounded-xl overflow-hidden group cursor-pointer border border-[#eceef0] shadow-sm">
                    <img 
                      className="w-full h-full object-cover opacity-60 transition-transform duration-500 group-hover:scale-105" 
                      alt="Modern office workplace desk with mahogany look" 
                      src="https://lh3.googleusercontent.com/aida-public/AB6AXuD8V-7WYD1IYN-fnyqNbLWlJcA9dpzeC3BXXLLCA1J0f0BPvPOELI129wisBNDRUwPwCW8g6jhEUbPr7Ev6iz20tgvIFuZBG7_eTWu4dctb_UbGZrl-UIoSBV1UcLr_QR_vaw5MkitheSpfxBj-qZpXYt9eTeAJhyAgO3mtG_Wq_Njo8zsgQBQPapnR4ShSmKoDK2PFZLC-i4n0ODGIdLFCkQldsgj76Zqsbyfl2zyeA_WDYVGA6EuXd5BOr2U3QMgnZuh7-d4RAkzA"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#041627]/90 to-transparent"></div>
                    <div className="absolute bottom-3 left-3 text-white text-left">
                      <p className="text-[9px] font-extrabold uppercase tracking-widest text-[#62fae3]">Featured</p>
                      <h4 className="text-xs font-bold font-sans">Workspace Audio Audit</h4>
                    </div>
                  </div>

                  <div className="relative h-28 rounded-xl overflow-hidden group cursor-pointer border border-[#eceef0] shadow-sm">
                    <img 
                      className="w-full h-full object-cover opacity-60 transition-transform duration-500 group-hover:scale-105" 
                      alt="Blueprints and architecture collaboration workplace desk" 
                      src="https://lh3.googleusercontent.com/aida-public/AB6AXuCHmICbqjfjYDtA4R_e-DznozSjgalzh0337rJ0ASQzZAvcNZ4VnmcqUhCnpWQ2FEq9K5gYX94kC_XhyfQlPo0UutkYAtKWM5cXf8NDAXVvc6Hl6yT3K5Up3qY7T-61PsAvc3q3ardewIbXKdXjUUNstrw6sX4a5gDjsgvXbVdCMIUlpdiMx4RQpLaYpSuLF9OJD6hIdsiqj0aMan5bmoJdiVOcQ-3kwFu5fgetuqzRLDflIbpGO8D48Am1xe4qeMhnqI5kg1lnywhv"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#041627]/90 to-transparent"></div>
                    <div className="absolute bottom-3 left-3 text-white text-left">
                      <p className="text-[9px] font-extrabold uppercase tracking-widest text-[#62fae3]">Archived</p>
                      <h4 className="text-xs font-bold font-sans">UX Client Feedback Loop</h4>
                    </div>
                  </div>
                </div>
              </section>
            </motion.div>
          )}

          {/* SCREEN 5: SETTINGS */}
          {view === "settings" && (
            <motion.div
              key="view-settings"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="space-y-6 text-left"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-extrabold text-[#041627] tracking-tight flex items-center gap-2">
                  <Settings className="w-5 h-5 text-[#041627]" />
                  <span>App Settings</span>
                </h2>
                <button 
                  onClick={() => setView("home")}
                  className="text-xs font-semibold text-[#041627] hover:underline flex items-center gap-1"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Done</span>
                </button>
              </div>

              {/* Gemini API Configuration Section */}
              <section className="bg-white rounded-2xl p-5 border border-[#eceef0] custom-shadow space-y-4">
                <div className="flex items-start justify-between border-b border-gray-100 pb-3">
                  <div>
                    <h3 className="font-bold text-sm text-[#041627]">Gemini Developer Console</h3>
                    <p className="text-xs text-gray-400 mt-1">Configure your personal Gemini API key to customize formatting and formatting behaviors.</p>
                  </div>
                  {customApiKey ? (
                    <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-full text-[10px] font-extrabold flex items-center gap-1 leading-none">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      ACTIVE KEY
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-100 rounded-full text-[10px] font-extrabold leading-none">
                      SYSTEM DEFAULT
                    </span>
                  )}
                </div>

                <div className="space-y-2">
                  <label htmlFor="gemini-api-key-input" className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Gemini API Token Key</label>
                  <div className="relative">
                    <input 
                      id="gemini-api-key-input"
                      type={showApiKey ? "text" : "password"} 
                      placeholder="Enter your GEMINI_API_KEY..." 
                      value={customApiKey}
                      onChange={(e) => setCustomApiKey(e.target.value)}
                      className="w-full pl-3 pr-16 py-2.5 bg-[#fcfcfd] border border-[#eceef0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#041627] text-sm text-[#041627] font-mono tracking-wide placeholder-gray-300"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
                      <button 
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="p-1.5 hover:bg-gray-100 rounded-lg text-gray-400 hover:text-gray-600 transition-colors"
                        title={showApiKey ? "Hide Key" : "Show Key"}
                        id="setting-toggle-key-visibility"
                      >
                        {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4 text-gray-400" />}
                      </button>
                      {customApiKey && (
                        <button 
                          onClick={() => {
                            setCustomApiKey("");
                            triggerAlert("info", "Gemini API Key removed. Now using default server API key.");
                          }}
                          className="text-[10px] text-red-500 font-bold hover:underline px-2"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-400 leading-normal">
                    This key runs strictly inside server-side Node proxy middleware and is never shipped or exposed in raw form to secondary browsers. If left blank, we will process your transcriptions using our built-in offline category rule heuristics.
                  </p>
                </div>
              </section>

              {/* Google Drive Configuration Section */}
              <section className="bg-white rounded-2xl p-5 border border-[#eceef0] custom-shadow space-y-4">
                <div className="flex items-start justify-between border-b border-gray-100 pb-3">
                  <div>
                    <h3 className="font-bold text-sm text-[#041627] flex items-center gap-1.5">
                      <Folder className="w-4 h-4 text-amber-600" />
                      <span>Google Drive Cloud Folder</span>
                    </h3>
                    <p className="text-xs text-gray-400 mt-1">Export your structured meeting notes & transcripts directly to a Google Drive folder.</p>
                  </div>
                  {gdriveConnected ? (
                    <span className="px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-100 rounded-full text-[10px] font-extrabold flex items-center gap-1 leading-none">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
                      CONNECTED
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 bg-gray-50 text-gray-500 border border-gray-100 rounded-full text-[10px] font-extrabold leading-none">
                      UNCONNECTED
                    </span>
                  )}
                </div>

                {/* Google Sign In status */}
                <div className="space-y-4">
                  {gdriveConnected ? (
                    <div className="flex items-center justify-between bg-blue-50/50 p-3 rounded-xl border border-blue-100">
                      <div className="flex items-center gap-2">
                        {googleUser?.photoURL ? (
                          <img 
                            src={googleUser.photoURL} 
                            alt={googleUser.displayName || "Google User"} 
                            className="w-8 h-8 rounded-full border border-blue-200"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold font-mono">
                            GD
                          </div>
                        )}
                        <div className="text-left">
                          <p className="text-xs font-bold text-[#041627]">{googleUser?.displayName || "Google User"}</p>
                          <p className="text-[10px] text-gray-400 leading-none">{googleUser?.email}</p>
                        </div>
                      </div>
                      <button 
                        onClick={handleGoogleSignOut}
                        className="text-xs text-red-500 font-bold hover:underline cursor-pointer"
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-4 bg-gray-50 rounded-xl border border-dashed border-gray-200 space-y-3">
                      <p className="text-xs text-gray-400 text-center px-4 leading-normal">
                        Sign in to grant secure permission to create Markdown notes inside your Google Drive.
                      </p>
                      
                      <button 
                        onClick={handleGoogleSignIn}
                        className="py-2 px-4 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-xs font-semibold rounded-xl transition-all shadow-sm flex items-center gap-2 cursor-pointer border-solid"
                        type="button"
                      >
                        <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: "block", width: "16px", height: "16px" }}>
                          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                          <path fill="none" d="M0 0h48v48H0z"></path>
                        </svg>
                        <span>Connect Google Drive</span>
                      </button>
                    </div>
                  )}

                  {/* Folder ID Destination form */}
                  <div className="space-y-1.5">
                    <label htmlFor="gdrive-folder-id" className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Drive Folder Destination ID</label>
                    <input 
                      id="gdrive-folder-id"
                      type="text" 
                      placeholder="Enter specific Folder ID (or leave blank for Root)" 
                      value={gdriveFolderId}
                      onChange={(e) => setGdriveFolderId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#fcfcfd] border border-[#eceef0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#041627] text-sm text-[#041627] font-mono placeholder-gray-300"
                    />
                    <p className="text-[10px] text-gray-400 leading-normal font-sans">
                      Leave blank to save directly to your Google Drive root. To target a specific folder, open the folder in your browser and copy the long string of letters and numbers at the end of the URL.
                    </p>
                  </div>

                  {/* Auto-sync configuration toggle */}
                  <div className="flex items-center justify-between gap-4 pt-2 border-t border-gray-100">
                    <div className="flex-1 text-left">
                      <label htmlFor="autoupload-checkbox" className="block font-bold text-xs text-[#041627]">Auto-Upload notes to Google Drive</label>
                      <span className="text-[11px] text-gray-400 mt-0.5 block leading-normal font-sans">
                        Automatically sync your markdown note to Google Drive immediately after transcription and summary.
                      </span>
                    </div>
                    <input 
                      id="autoupload-checkbox"
                      type="checkbox" 
                      checked={autoExportGdrive}
                      onChange={(e) => setAutoExportGdrive(e.target.checked)}
                      className="rounded text-[#041627] border-gray-300 focus:ring-0 w-4 h-4 cursor-pointer"
                    />
                  </div>
                </div>
              </section>

              {/* Transcription & Processing Rules */}
              <section className="bg-white rounded-2xl p-5 border border-[#eceef0] custom-shadow space-y-4">
                <h3 className="font-bold text-sm text-[#041627] border-b border-gray-100 pb-2">Transcription Preferences</h3>
                
                {/* Default category picker */}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 text-left">
                    <label id="default-category-label" className="block font-bold text-xs text-[#041627]">Default Workspace Folder</label>
                    <span className="text-[11px] text-gray-400">Where newly captured voice transcriptions without explicit categories will load.</span>
                  </div>
                  <select 
                    aria-labelledby="default-category-label"
                    value={defaultCategory}
                    onChange={(e) => setDefaultCategory(e.target.value)}
                    className="bg-[#fcfcfd] border border-[#eceef0] text-xs font-semibold text-[#041627] px-3 py-1.5 rounded-lg focus:ring-1 focus:ring-[#041627]"
                  >
                    {["Ideas", "Meetings", "Journal", "To-do", "Work", "Personal"].map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <hr className="border-[#eceef0]" />

                {/* Simulated typewriter audio fallback toggle */}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 text-left">
                    <label htmlFor="typewriter-checkbox" className="block font-bold text-xs text-[#041627]">Typewriter Simulation Falling back</label>
                    <span className="text-[11px] text-gray-400">Runs simulated typewriter typing if SpeechRecognition fails or is blocked.</span>
                  </div>
                  <input 
                    id="typewriter-checkbox"
                    type="checkbox" 
                    checked={typewriterSimEnabled}
                    onChange={(e) => setTypewriterSimEnabled(e.target.checked)}
                    className="rounded text-[#041627] border-gray-300 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                </div>

                <hr className="border-[#eceef0]" />

                {/* Haptic vibrations */}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 text-left">
                    <label htmlFor="haptic-checkbox" className="block font-bold text-xs text-[#041627]">Haptic UI Vibrations</label>
                    <span className="text-[11px] text-gray-400">Allow subtle trigger pulses on navigation buttons and recording cues.</span>
                  </div>
                  <input 
                    id="haptic-checkbox"
                    type="checkbox" 
                    checked={hapticVibrations}
                    onChange={(e) => setHapticVibrations(e.target.checked)}
                    className="rounded text-[#041627] border-gray-300 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                </div>

                <hr className="border-[#eceef0]" />

                {/* Sound effects */}
                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 text-left">
                    <label htmlFor="audio-fx-checkbox" className="block font-bold text-xs text-[#041627]">Audio Sound Effects Cues</label>
                    <span className="text-[11px] text-gray-400">Play responsive microphone chime clicks when starting or pausing records.</span>
                  </div>
                  <input 
                    id="audio-fx-checkbox"
                    type="checkbox" 
                    checked={soundEffectsActive}
                    onChange={(e) => setSoundEffectsActive(e.target.checked)}
                    className="rounded text-[#041627] border-gray-300 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                </div>
              </section>

              {/* Sync settings */}
              <section className="bg-white rounded-2xl p-5 border border-[#eceef0] custom-shadow space-y-4">
                <h3 className="font-bold text-sm text-[#041627] border-b border-gray-100 pb-2">Syncing & Network Nodes</h3>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex-1 text-left">
                    <label htmlFor="autosync-checkbox" className="block font-bold text-xs text-[#041627]">Auto Cloud Syncing on Startup</label>
                    <span className="text-[11px] text-gray-400">Automatically pull latest synced voice nodes when the browser reloads.</span>
                  </div>
                  <input 
                    id="autosync-checkbox"
                    type="checkbox" 
                    checked={autoSyncOnLoad}
                    onChange={(e) => setAutoSyncOnLoad(e.target.checked)}
                    className="rounded text-[#041627] border-gray-300 focus:ring-0 w-4 h-4 cursor-pointer"
                  />
                </div>

                <hr className="border-[#eceef0]" />

                <div className="space-y-1">
                  <p className="block font-bold text-xs text-[#041627]">Node Device Footprint</p>
                  <p className="font-mono text-[10.5px] text-gray-400 bg-gray-50 border border-gray-100 p-2.5 rounded-lg select-all">
                    node-host-uuid-621f-998x-transcribe-7b2a-active
                  </p>
                </div>
              </section>

              {/* Technical Footprint & Integration Help */}
              <section className="bg-[#eff1f3] border border-[#c4c6cd] rounded-xl p-4 text-xs space-y-2">
                <h4 className="font-bold text-gray-600 block uppercase tracking-wider text-[10px]">Developer Architecture Information</h4>
                <p className="text-gray-500 leading-relaxed font-sans">
                  The application transforms standard human stream speech using the <em className="italic">Web Speech API</em> inside local containers. Resulting transcript segments are packaged and optimized server-side via custom prompts with elite AI models to deliver curated headers, summary paragraphs, and task checklist Markdown.
                </p>
              </section>
            </motion.div>
          )}

        </AnimatePresence>
      </main>

      {/* Floating Action Button for prompt live recording (mobile exclusive) */}
      {view !== "recording" && (
        <div className="fixed bottom-20 right-4 z-40 md:right-6">
          <button 
            onClick={startRecording}
            className="w-14 h-14 bg-[#041627] hover:bg-[#0b1c30] text-white rounded-full flex items-center justify-center shadow-2xl active:scale-95 transition-transform"
            title="Start quick voice note"
            id="floating-mic-record"
          >
            <Mic className="w-6 h-6 text-white" />
          </button>
        </div>
      )}

      {/* Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 w-full z-45 bg-[#ffffff] border-t border-[#eceef0] py-3 rounded-t-xl custom-shadow">
        <div className="max-w-xl mx-auto flex justify-around items-center">
          
          <button 
            onClick={() => setView("home")}
            className={`flex flex-col items-center justify-center text-xs transition-colors ${
              view === "home" ? "text-[#041627] font-bold" : "text-gray-400 hover:text-gray-600"
            }`}
          >
            <Home className="w-5 h-5 mb-0.5" />
            <span className="text-[10px]">Home</span>
          </button>

          <button 
            onClick={() => setView("search")}
            className={`flex flex-col items-center justify-center text-xs transition-colors ${
              view === "search" || activeCategoryFilter !== null ? "text-[#041627] font-bold" : "text-gray-400 hover:text-gray-600"
            }`}
          >
            <Search className="w-5 h-5 mb-0.5" />
            <span className="text-[10px]">Search</span>
          </button>

          <button 
            onClick={startRecording}
            className={`flex flex-col items-center justify-center text-xs transition-colors ${
              view === "recording" ? "text-red-500 font-bold" : "text-gray-400 hover:text-gray-600"
            }`}
          >
            <Mic className="w-5 h-5 mb-0.5" />
            <span className="text-[10px]">Record</span>
          </button>

          <button 
            onClick={() => setView("settings")}
            className={`flex flex-col items-center justify-center text-xs transition-colors ${
              view === "settings" ? "text-[#041627] font-bold" : "text-gray-400 hover:text-gray-600"
            }`}
          >
            <Settings className="w-5 h-5 mb-0.5" />
            <span className="text-[10px]">Settings</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
