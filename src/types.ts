export type ClassLevel = '11th' | '12th';

export type SubjectName = 'Biology' | 'Physics' | 'Chemistry' | 'Mathematics';

export interface StudyTask {
  id: string;
  title: string;
  description: string;
  subject: SubjectName;
  classLevel: ClassLevel;
  completed: boolean;
  type: 'syllabus' | 'custom' | 'scanned' | 'ai-generated';
  createdAt: string;
  timeSpentSeconds: number;
}

export interface Model3D {
  id: string;
  name: string;
  category: string;
  description: string;
  nodes: string[];
  subject: SubjectName;
  classLevel: ClassLevel;
  scannedAt: string;
  mastered: boolean;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  timestamp: string;
  tasksToImport?: Array<{ title: string; description: string }>;
  attachedFile?: { name: string; mimeType: string };
}

export interface StudentUser {
  id: string;
  name: string;
  email: string;
  classLevel: ClassLevel;
  registeredAt: string;
  totalStudyTimeSeconds: number;
  completedTasksCount: number;
  masteredModelsCount: number;
  targetExam?: string;
  status: 'active' | 'suspended';
}

export interface AdminSettings {
  systemPrompt: string;
  geminiModel: string;
  temperature: number;
  maxTokens: number;
  adminPin: string;
  enableAiTutor: boolean;
  enableArScanner: boolean;
  enableGuestRegistration: boolean;
  targetExamsList: string[];
}

export type StudySourceType = 'youtube' | 'document' | 'text';

export interface StudySourceMeta {
  label: string;
  url?: string;
  videoId?: string;
  thumbnail?: string;
  author?: string;
  fileName?: string;
  fileType?: string;
  wordCount: number;
  charCount: number;
  transcriptAvailable?: boolean;
  extractionNote?: string;
}

export interface StudyNoteSection {
  heading: string;
  explanation: string;
  bulletPoints: string[];
  analogyOrExample?: string;
}

export interface StudyNotes {
  overview: string;
  keyTakeaways: string[];
  sections: StudyNoteSection[];
  glossary: Array<{ term: string; definition: string }>;
  formulasOrRules: Array<{ name: string; expression: string; usage: string }>;
  quickRevisionCheatSheet: string;
}

export interface GeneratedFlashcard {
  id: string;
  concept: string;
  category: string;
  frontQuestion: string;
  backAnswer: string;
  formulaOrEquation?: string;
  memoryTrick?: string;
  examTip?: string;
  mastered?: boolean;
}

export interface GeneratedQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  difficulty?: 'Easy' | 'Medium' | 'Hard';
}

export interface StudyChatMessage {
  id: string;
  sender: 'user' | 'ai';
  content: string;
  timestamp: string;
}

export interface StudyMaterialPackage {
  id: string;
  title: string;
  sourceType: StudySourceType;
  sourceMeta: StudySourceMeta;
  sourceText: string;
  difficulty: 'easy' | 'intermediate' | 'advanced';
  notes: StudyNotes;
  flashcards: GeneratedFlashcard[];
  quiz: GeneratedQuizQuestion[];
  suggestedQuestions: string[];
  createdAt: string;
  isMock?: boolean;
}

