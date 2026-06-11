export interface Note {
  id: string;
  title: string;
  category: string; // Ideas, Meetings, Journal, To-do
  summary: string;
  transcript: string;
  markdown: string;
  createdAt: string; // ISO datetime string
  timestamp: string; // e.g., "Today, 10:45 AM"
  synced: boolean;
  gdriveFileId?: string;
}

export type ViewState = "home" | "recording" | "detail" | "search" | "settings";

export interface RecordingState {
  isRecording: boolean;
  isPaused: boolean;
  durationSeconds: number;
  transcriptParts: string[];
  currentLiveText: string;
}
