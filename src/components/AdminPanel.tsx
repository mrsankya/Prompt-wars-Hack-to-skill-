import React, { useState, useEffect, useRef } from 'react';
import { 
  ShieldCheck, 
  Lock, 
  Users, 
  BookOpen, 
  Box, 
  Sliders, 
  Download, 
  Upload, 
  Trash2, 
  Plus, 
  Edit3, 
  Search, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Key, 
  Sparkles, 
  Cpu, 
  Clock, 
  Save, 
  X,
  Database,
  BarChart2,
  ChevronRight,
  UserPlus,
  RotateCcw
} from 'lucide-react';
import { ClassLevel, SubjectName, StudyTask, Model3D, StudentUser, AdminSettings } from '../types';
import { NcertBook, NcertChapter } from '../ncertData';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import { isSafeHttpUrl } from '../utils/safeHtml';

type SafeAdminSettings = Omit<AdminSettings, 'adminPin'>;
type AdminTabId = 'overview' | 'students' | 'curriculum' | 'models3d' | 'ai_settings' | 'backup';

type PendingConfirmAction =
  | { type: 'deleteStudent'; id: string; label: string }
  | { type: 'deleteChapter'; id: string; label: string }
  | { type: 'deleteModel'; id: string; label: string }
  | { type: 'factoryReset' };

const VALID_CLASS_LEVELS: ReadonlyArray<ClassLevel> = ['11th', '12th'];
const VALID_SUBJECTS: ReadonlyArray<SubjectName> = ['Biology', 'Physics', 'Chemistry', 'Mathematics'];
const VALID_TASK_TYPES: ReadonlyArray<StudyTask['type']> = ['syllabus', 'custom', 'scanned', 'ai-generated'];
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripDangerousKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item));
  }
  if (value !== null && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      clean[key] = stripDangerousKeys(val);
    }
    return clean;
  }
  return value;
}

function isClassLevel(v: unknown): v is ClassLevel {
  return typeof v === 'string' && VALID_CLASS_LEVELS.includes(v as ClassLevel);
}

function isSubjectName(v: unknown): v is SubjectName {
  return typeof v === 'string' && VALID_SUBJECTS.includes(v as SubjectName);
}

function sanitizeOptionalHttpUrl(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  return isSafeHttpUrl(trimmed) ? trimmed : undefined;
}

function validateImportedBooksData(
  raw: unknown,
  fallback: Record<ClassLevel, Record<SubjectName, NcertBook>>
): Record<ClassLevel, Record<SubjectName, NcertBook>> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rawObj = raw as Record<string, unknown>;
  const result = {} as Record<ClassLevel, Record<SubjectName, NcertBook>>;

  for (const grade of VALID_CLASS_LEVELS) {
    const gradeRaw = rawObj[grade];
    if (!gradeRaw || typeof gradeRaw !== 'object' || Array.isArray(gradeRaw)) {
      result[grade] = fallback[grade];
      continue;
    }
    const gradeObj = gradeRaw as Record<string, unknown>;
    result[grade] = {} as Record<SubjectName, NcertBook>;

    for (const subj of VALID_SUBJECTS) {
      const bookRaw = gradeObj[subj];
      if (!bookRaw || typeof bookRaw !== 'object' || Array.isArray(bookRaw)) {
        result[grade][subj] = fallback[grade]?.[subj];
        continue;
      }
      const bookObj = bookRaw as Record<string, unknown>;
      const rawChapters = Array.isArray(bookObj.chapters) ? bookObj.chapters : [];
      const sanitizedChapters: NcertChapter[] = [];
      for (const ch of rawChapters) {
        if (!ch || typeof ch !== 'object' || Array.isArray(ch)) continue;
        const chObj = ch as Record<string, unknown>;
        if (typeof chObj.id !== 'string' || typeof chObj.title !== 'string') continue;
        const num = typeof chObj.number === 'number' && Number.isFinite(chObj.number) ? chObj.number : sanitizedChapters.length + 1;
        const topics = Array.isArray(chObj.topics)
          ? chObj.topics.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          : [];
        sanitizedChapters.push({
          id: chObj.id.trim(),
          number: num,
          title: chObj.title.trim(),
          topics: topics.length > 0 ? topics : ['Overview & Basic Definitions'],
          pdfUrl: sanitizeOptionalHttpUrl(chObj.pdfUrl),
          youtubeVideoUrl: sanitizeOptionalHttpUrl(chObj.youtubeVideoUrl),
        });
      }
      result[grade][subj] = {
        ...(fallback[grade]?.[subj] || {}),
        title: typeof bookObj.title === 'string' ? bookObj.title : `${subj} Class ${grade}`,
        publisher: typeof bookObj.publisher === 'string' ? bookObj.publisher : 'NCERT',
        chapters: sanitizedChapters,
      } as NcertBook;
    }
  }
  return result;
}

function validateImportedModels(raw: unknown): Model3D[] | null {
  if (!Array.isArray(raw)) return null;
  const models: Model3D[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || typeof obj.name !== 'string') continue;
    if (!isSubjectName(obj.subject) || !isClassLevel(obj.classLevel)) continue;
    const nodes = Array.isArray(obj.nodes)
      ? obj.nodes.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
      : [];
    models.push({
      id: obj.id,
      name: obj.name,
      category: typeof obj.category === 'string' ? obj.category : 'General Science',
      description: typeof obj.description === 'string' ? obj.description : '',
      nodes,
      subject: obj.subject,
      classLevel: obj.classLevel,
      scannedAt: typeof obj.scannedAt === 'string' ? obj.scannedAt : 'Imported',
      mastered: typeof obj.mastered === 'boolean' ? obj.mastered : false,
    });
  }
  return models;
}

function validateImportedTasks(raw: unknown): StudyTask[] | null {
  if (!Array.isArray(raw)) return null;
  const tasks: StudyTask[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || typeof obj.title !== 'string') continue;
    if (!isSubjectName(obj.subject) || !isClassLevel(obj.classLevel)) continue;
    const taskType: StudyTask['type'] =
      typeof obj.type === 'string' && VALID_TASK_TYPES.includes(obj.type as StudyTask['type'])
        ? (obj.type as StudyTask['type'])
        : 'custom';
    tasks.push({
      id: obj.id,
      title: obj.title,
      description: typeof obj.description === 'string' ? obj.description : '',
      subject: obj.subject,
      classLevel: obj.classLevel,
      completed: typeof obj.completed === 'boolean' ? obj.completed : false,
      type: taskType,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toLocaleDateString(),
      timeSpentSeconds: typeof obj.timeSpentSeconds === 'number' && Number.isFinite(obj.timeSpentSeconds) && obj.timeSpentSeconds >= 0 ? obj.timeSpentSeconds : 0,
    });
  }
  return tasks;
}

function validateImportedStudents(raw: unknown): StudentUser[] | null {
  if (!Array.isArray(raw)) return null;
  const students: StudentUser[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== 'string' || typeof obj.name !== 'string' || typeof obj.email !== 'string') continue;
    if (!isClassLevel(obj.classLevel)) continue;
    students.push({
      id: obj.id,
      name: obj.name,
      email: obj.email,
      classLevel: obj.classLevel,
      registeredAt: typeof obj.registeredAt === 'string' ? obj.registeredAt : new Date().toLocaleDateString(),
      totalStudyTimeSeconds: typeof obj.totalStudyTimeSeconds === 'number' && Number.isFinite(obj.totalStudyTimeSeconds) && obj.totalStudyTimeSeconds >= 0 ? obj.totalStudyTimeSeconds : 0,
      completedTasksCount: typeof obj.completedTasksCount === 'number' && Number.isFinite(obj.completedTasksCount) && obj.completedTasksCount >= 0 ? obj.completedTasksCount : 0,
      masteredModelsCount: typeof obj.masteredModelsCount === 'number' && Number.isFinite(obj.masteredModelsCount) && obj.masteredModelsCount >= 0 ? obj.masteredModelsCount : 0,
      targetExam: typeof obj.targetExam === 'string' ? obj.targetExam : 'CBSE Board',
      status: obj.status === 'suspended' ? 'suspended' : 'active',
    });
  }
  return students;
}

interface AdminPanelProps {
  userName: string;
  userEmail: string;
  classLevel: ClassLevel;
  tasks: StudyTask[];
  models: Model3D[];
  totalStudyTime: number;
  booksData: Record<ClassLevel, Record<SubjectName, NcertBook>>;
  onSaveBooksData: (newData: Record<ClassLevel, Record<SubjectName, NcertBook>>) => void;
  onSaveModels: (newModels: Model3D[]) => void;
  onSaveTasks: (newTasks: StudyTask[]) => void;
}

const DEFAULT_ADMIN_SETTINGS: SafeAdminSettings = {
  systemPrompt: "You are LearnFlow AI, an expert, encouraging, and highly interactive STEM tutor for Indian high school students (Classes 11th & 12th CBSE/NEET/JEE). Provide clear, step-by-step explanations with analogies, key formulas, and practical real-world examples.",
  geminiModel: "gemini-2.5-flash",
  temperature: 0.7,
  maxTokens: 2048,
  enableAiTutor: true,
  enableArScanner: true,
  enableGuestRegistration: true,
  targetExamsList: ["CBSE Board Exams", "NEET UG", "JEE Mains", "JEE Advanced", "CUET"]
};

function sanitizeSettingsFromStorage(raw: unknown): SafeAdminSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return DEFAULT_ADMIN_SETTINGS;
  }
  const obj = raw as Record<string, unknown>;
  const temp = typeof obj.temperature === 'number' && Number.isFinite(obj.temperature)
    ? Math.min(1, Math.max(0, obj.temperature))
    : DEFAULT_ADMIN_SETTINGS.temperature;
  const maxTok = typeof obj.maxTokens === 'number' && Number.isFinite(obj.maxTokens)
    ? Math.min(8192, Math.max(512, Math.round(obj.maxTokens)))
    : DEFAULT_ADMIN_SETTINGS.maxTokens;
  return {
    systemPrompt: typeof obj.systemPrompt === 'string' ? obj.systemPrompt : DEFAULT_ADMIN_SETTINGS.systemPrompt,
    geminiModel: typeof obj.geminiModel === 'string' ? obj.geminiModel : DEFAULT_ADMIN_SETTINGS.geminiModel,
    temperature: temp,
    maxTokens: maxTok,
    enableAiTutor: typeof obj.enableAiTutor === 'boolean' ? obj.enableAiTutor : DEFAULT_ADMIN_SETTINGS.enableAiTutor,
    enableArScanner: typeof obj.enableArScanner === 'boolean' ? obj.enableArScanner : DEFAULT_ADMIN_SETTINGS.enableArScanner,
    enableGuestRegistration: typeof obj.enableGuestRegistration === 'boolean' ? obj.enableGuestRegistration : DEFAULT_ADMIN_SETTINGS.enableGuestRegistration,
    targetExamsList: Array.isArray(obj.targetExamsList)
      ? obj.targetExamsList.filter((item): item is string => typeof item === 'string')
      : DEFAULT_ADMIN_SETTINGS.targetExamsList,
  };
}

export default function AdminPanel({
  userName,
  userEmail,
  classLevel,
  tasks,
  models,
  totalStudyTime,
  booksData,
  onSaveBooksData,
  onSaveModels,
  onSaveTasks
}: AdminPanelProps) {
  // Lock / Authentication state (strictly verified against server session)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isVerifyingSession, setIsVerifyingSession] = useState<boolean>(() => {
    return Boolean(sessionStorage.getItem('learnflow_admin_token'));
  });
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  // Active Admin Sub-tab
  const [adminTab, setAdminTab] = useState<AdminTabId>('overview');

  // Admin Settings State (adminPin is never stored client-side)
  const [settings, setSettings] = useState<SafeAdminSettings>(() => {
    const saved = localStorage.getItem('learnflow_admin_settings');
    if (saved) {
      try {
        const parsed = stripDangerousKeys(JSON.parse(saved));
        const sanitized = sanitizeSettingsFromStorage(parsed);
        // Strip legacy adminPin from localStorage if present
        if (parsed && typeof parsed === 'object' && 'adminPin' in (parsed as Record<string, unknown>)) {
          localStorage.setItem('learnflow_admin_settings', JSON.stringify(sanitized));
        }
        return sanitized;
      } catch (e) {
        console.error("Failed to parse admin settings", e);
      }
    }
    return DEFAULT_ADMIN_SETTINGS;
  });

  // Toast feedback state & timeout cleanup
  const [toastMsg, setToastMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Inline confirmation state (replaces blocking window.confirm)
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMsg({ text, type });
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
      toastTimerRef.current = null;
    }, 3500);
  };

  // Cleanup pending timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    };
  }, []);

  // Verify active server session on mount when a token is present
  useEffect(() => {
    const token = sessionStorage.getItem('learnflow_admin_token');
    if (!token) {
      sessionStorage.removeItem('learnflow_admin_auth');
      setIsAuthenticated(false);
      setIsVerifyingSession(false);
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await fetchWithTimeout(
          '/api/admin/session',
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
          },
          10000
        );
        const data = (await res.json().catch(() => ({}))) as { authenticated?: boolean };
        if (cancelled) return;
        if (res.ok && data.authenticated) {
          setIsAuthenticated(true);
        } else {
          sessionStorage.removeItem('learnflow_admin_token');
          sessionStorage.removeItem('learnflow_admin_auth');
          setIsAuthenticated(false);
        }
      } catch {
        if (!cancelled) {
          sessionStorage.removeItem('learnflow_admin_token');
          sessionStorage.removeItem('learnflow_admin_auth');
          setIsAuthenticated(false);
        }
      } finally {
        if (!cancelled) setIsVerifyingSession(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Student Users list state
  const [students, setStudents] = useState<StudentUser[]>(() => {
    const saved = localStorage.getItem('learnflow_students_list');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error("Failed to parse students list", e);
      }
    }
    // Bootstrap initial active user + mock users
    return [
      {
        id: 'usr_current',
        name: userName || 'Student User',
        email: userEmail || 'student@learnflow.edu',
        classLevel: classLevel,
        registeredAt: new Date().toLocaleDateString(),
        totalStudyTimeSeconds: totalStudyTime,
        completedTasksCount: tasks.filter(t => t.completed).length,
        masteredModelsCount: models.filter(m => m.mastered).length,
        targetExam: 'CBSE Board & NEET',
        status: 'active'
      },
      {
        id: 'usr_demo_1',
        name: 'Aarav Sharma',
        email: 'aarav.s@school.edu',
        classLevel: '12th',
        registeredAt: '2026-07-15',
        totalStudyTimeSeconds: 14200,
        completedTasksCount: 18,
        masteredModelsCount: 4,
        targetExam: 'JEE Mains',
        status: 'active'
      },
      {
        id: 'usr_demo_2',
        name: 'Ananya Patel',
        email: 'ananya.p@school.edu',
        classLevel: '11th',
        registeredAt: '2026-07-20',
        totalStudyTimeSeconds: 8400,
        completedTasksCount: 9,
        masteredModelsCount: 2,
        targetExam: 'NEET UG',
        status: 'active'
      }
    ];
  });

  // Save student list helper
  const saveStudentsList = (updated: StudentUser[]) => {
    setStudents(updated);
    localStorage.setItem('learnflow_students_list', JSON.stringify(updated));
  };

  // Search & Filter state
  const [studentSearch, setStudentSearch] = useState('');
  const [studentGradeFilter, setStudentGradeFilter] = useState<'all' | ClassLevel>('all');

  // Add Student Modal State
  const [isAddStudentOpen, setIsAddStudentOpen] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentEmail, setNewStudentEmail] = useState('');
  const [newStudentGrade, setNewStudentGrade] = useState<ClassLevel>('11th');
  const [newStudentExam, setNewStudentExam] = useState('CBSE Board');

  // Curriculum Editor States
  const [selectedCurriculumClass, setSelectedCurriculumClass] = useState<ClassLevel>('11th');
  const [selectedCurriculumSubject, setSelectedCurriculumSubject] = useState<SubjectName>('Biology');
  const [curriculumSearch, setCurriculumSearch] = useState('');
  const [isAddChapterOpen, setIsAddChapterOpen] = useState(false);
  const [newChapterNum, setNewChapterNum] = useState('');
  const [newChapterTitle, setNewChapterTitle] = useState('');
  const [newChapterTopics, setNewChapterTopics] = useState('');
  const [newChapterPdf, setNewChapterPdf] = useState('');
  const [newChapterYoutube, setNewChapterYoutube] = useState('');

  // Edit Chapter Modal State
  const [editingChapter, setEditingChapter] = useState<NcertChapter | null>(null);
  const [editChapterTitle, setEditChapterTitle] = useState('');
  const [editChapterTopics, setEditChapterTopics] = useState('');
  const [editChapterPdf, setEditChapterPdf] = useState('');
  const [editChapterYoutube, setEditChapterYoutube] = useState('');

  // 3D Model Editor States
  const [modelSearch, setModelSearch] = useState('');
  const [modelSubjectFilter, setModelSubjectFilter] = useState<'all' | SubjectName>('all');
  const [isAddModelOpen, setIsAddModelOpen] = useState(false);
  const [newModelName, setNewModelName] = useState('');
  const [newModelCategory, setNewModelCategory] = useState('');
  const [newModelDescription, setNewModelDescription] = useState('');
  const [newModelNodes, setNewModelNodes] = useState('');
  const [newModelSubject, setNewModelSubject] = useState<SubjectName>('Biology');
  const [newModelGrade, setNewModelGrade] = useState<ClassLevel>('11th');

  // Modal accessibility: Escape handler + focus-on-open & focus restore
  const activeModalRef = useRef<HTMLDivElement | null>(null);
  const previousModalFocusRef = useRef<HTMLElement | null>(null);
  const anyModalOpen = isAddStudentOpen || isAddChapterOpen || Boolean(editingChapter) || isAddModelOpen;

  useEffect(() => {
    if (!anyModalOpen) return;

    previousModalFocusRef.current = document.activeElement as HTMLElement | null;
    activeModalRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddStudentOpen(false);
        setIsAddChapterOpen(false);
        setEditingChapter(null);
        setIsAddModelOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousModalFocusRef.current?.focus();
    };
  }, [anyModalOpen]);

  // Authentication Login Handler (verifies strictly server-side via /api/admin/verify)
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinInput.trim();
    if (!trimmed) {
      setPinError('Please enter your Admin Security PIN.');
      return;
    }

    try {
      const res = await fetchWithTimeout(
        '/api/admin/verify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: trimmed }),
        },
        15000
      );
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        token?: string;
        configured?: boolean;
        error?: string;
      };

      if (res.ok && data.authenticated && data.token) {
        sessionStorage.setItem('learnflow_admin_token', data.token);
        sessionStorage.removeItem('learnflow_admin_auth');
        setIsAuthenticated(true);
        setPinInput('');
        setPinError('');
        showToast('Admin Console unlocked successfully', 'success');
        return;
      }

      if (res.status === 503 && data.configured === false) {
        setPinError(data.error || 'Server ADMIN_PIN is not configured. Set ADMIN_PIN in environment variables to enable Admin login.');
        return;
      }

      setPinError(data.error || 'Invalid Admin PIN.');
    } catch {
      setPinError('Unable to verify Admin PIN right now. Please try again.');
    }
  };

  const handleLogoutAdmin = async () => {
    const token = sessionStorage.getItem('learnflow_admin_token');
    setIsAuthenticated(false);
    setPendingConfirm(null);
    sessionStorage.removeItem('learnflow_admin_auth');
    sessionStorage.removeItem('learnflow_admin_token');

    if (token) {
      try {
        await fetchWithTimeout(
          '/api/admin/logout',
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          },
          10000
        );
      } catch {
        // Session cleared client-side even if server logout fails
      }
    }

    showToast('Admin Console locked', 'info');
  };

  // Save Settings Handler
  const handleSaveSettings = () => {
    const sanitized = sanitizeSettingsFromStorage(settings);
    setSettings(sanitized);
    localStorage.setItem('learnflow_admin_settings', JSON.stringify(sanitized));
    showToast('AI & Admin settings saved successfully', 'success');
  };

  // Student Actions
  const handleAddStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentName.trim() || !newStudentEmail.trim()) return;

    const newUsr: StudentUser = {
      id: `usr_${Date.now()}`,
      name: newStudentName.trim(),
      email: newStudentEmail.trim(),
      classLevel: newStudentGrade,
      registeredAt: new Date().toLocaleDateString(),
      totalStudyTimeSeconds: 0,
      completedTasksCount: 0,
      masteredModelsCount: 0,
      targetExam: newStudentExam,
      status: 'active'
    };

    saveStudentsList([newUsr, ...students]);
    setIsAddStudentOpen(false);
    setNewStudentName('');
    setNewStudentEmail('');
    showToast(`Added student account for ${newUsr.name}`, 'success');
  };

  const executeDeleteStudent = (id: string, name: string) => {
    const updated = students.filter(s => s.id !== id);
    saveStudentsList(updated);
    setPendingConfirm(null);
    showToast(`Removed student "${name}"`, 'info');
  };

  const handleResetStudentStats = (id: string, name: string) => {
    const updated = students.map(s => {
      if (s.id === id) {
        return {
          ...s,
          totalStudyTimeSeconds: 0,
          completedTasksCount: 0,
          masteredModelsCount: 0
        };
      }
      return s;
    });
    saveStudentsList(updated);
    showToast(`Reset study stats for ${name}`, 'success');
  };

  // Curriculum Actions
  const handleAddChapterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChapterTitle.trim()) return;

    const trimmedPdf = newChapterPdf.trim();
    const trimmedYoutube = newChapterYoutube.trim();

    if (trimmedPdf && !isSafeHttpUrl(trimmedPdf)) {
      showToast('Invalid PDF link. Please enter a valid http:// or https:// URL.', 'error');
      return;
    }
    if (trimmedYoutube && !isSafeHttpUrl(trimmedYoutube)) {
      showToast('Invalid YouTube link. Please enter a valid http:// or https:// URL.', 'error');
      return;
    }

    const topicArr = newChapterTopics
      .split(',')
      .map(t => t.trim())
      .filter(t => t.length > 0);

    const existingChapters = booksData[selectedCurriculumClass]?.[selectedCurriculumSubject]?.chapters || [];
    const nextNum = parseInt(newChapterNum, 10) || existingChapters.length + 1;

    const newChap: NcertChapter = {
      id: `chap_${selectedCurriculumClass}_${selectedCurriculumSubject.toLowerCase()}_${Date.now()}`,
      number: nextNum,
      title: newChapterTitle.trim(),
      topics: topicArr.length > 0 ? topicArr : ['Overview & Basic Definitions'],
      pdfUrl: trimmedPdf || undefined,
      youtubeVideoUrl: trimmedYoutube || undefined
    };

    const updatedBooks = JSON.parse(JSON.stringify(booksData)) as Record<ClassLevel, Record<SubjectName, NcertBook>>;
    if (!updatedBooks[selectedCurriculumClass]) {
      updatedBooks[selectedCurriculumClass] = {} as Record<SubjectName, NcertBook>;
    }
    if (!updatedBooks[selectedCurriculumClass][selectedCurriculumSubject]) {
      updatedBooks[selectedCurriculumClass][selectedCurriculumSubject] = {
        title: `${selectedCurriculumSubject} Class ${selectedCurriculumClass}`,
        publisher: 'NCERT',
        chapters: []
      } as NcertBook;
    }

    updatedBooks[selectedCurriculumClass][selectedCurriculumSubject].chapters.push(newChap);
    onSaveBooksData(updatedBooks);

    setIsAddChapterOpen(false);
    setNewChapterTitle('');
    setNewChapterTopics('');
    setNewChapterPdf('');
    setNewChapterYoutube('');
    setNewChapterNum('');
    showToast(`Added Chapter "${newChap.title}" to ${selectedCurriculumSubject} (${selectedCurriculumClass})`, 'success');
  };

  const executeDeleteChapter = (chapterId: string, title: string) => {
    const updatedBooks = JSON.parse(JSON.stringify(booksData)) as Record<ClassLevel, Record<SubjectName, NcertBook>>;
    if (updatedBooks[selectedCurriculumClass]?.[selectedCurriculumSubject]) {
      updatedBooks[selectedCurriculumClass][selectedCurriculumSubject].chapters =
        updatedBooks[selectedCurriculumClass][selectedCurriculumSubject].chapters.filter((c: NcertChapter) => c.id !== chapterId);
      onSaveBooksData(updatedBooks);
      setPendingConfirm(null);
      showToast(`Deleted chapter "${title}"`, 'info');
    }
  };

  const handleOpenEditChapter = (chap: NcertChapter) => {
    setEditingChapter(chap);
    setEditChapterTitle(chap.title);
    setEditChapterTopics(chap.topics.join(', '));
    setEditChapterPdf(chap.pdfUrl || '');
    setEditChapterYoutube(chap.youtubeVideoUrl || '');
  };

  const handleSaveEditedChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChapter || !editChapterTitle.trim()) return;

    const trimmedPdf = editChapterPdf.trim();
    const trimmedYoutube = editChapterYoutube.trim();

    if (trimmedPdf && !isSafeHttpUrl(trimmedPdf)) {
      showToast('Invalid PDF link. Please enter a valid http:// or https:// URL.', 'error');
      return;
    }
    if (trimmedYoutube && !isSafeHttpUrl(trimmedYoutube)) {
      showToast('Invalid YouTube link. Please enter a valid http:// or https:// URL.', 'error');
      return;
    }

    const topicArr = editChapterTopics
      .split(',')
      .map(t => t.trim())
      .filter(t => t.length > 0);

    const updatedBooks = JSON.parse(JSON.stringify(booksData)) as Record<ClassLevel, Record<SubjectName, NcertBook>>;
    const chapList: NcertChapter[] = updatedBooks[selectedCurriculumClass]?.[selectedCurriculumSubject]?.chapters || [];
    
    const idx = chapList.findIndex(c => c.id === editingChapter.id);
    if (idx !== -1) {
      chapList[idx] = {
        ...chapList[idx],
        title: editChapterTitle.trim(),
        topics: topicArr.length > 0 ? topicArr : chapList[idx].topics,
        pdfUrl: trimmedPdf || undefined,
        youtubeVideoUrl: trimmedYoutube || undefined
      };
      onSaveBooksData(updatedBooks);
      showToast(`Updated chapter "${editChapterTitle.trim()}"`, 'success');
    }
    setEditingChapter(null);
  };

  // 3D Model Actions
  const handleAddModelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModelName.trim()) return;

    const nodesArr = newModelNodes.split(',').map(n => n.trim()).filter(n => n.length > 0);
    const newM: Model3D = {
      id: `model_admin_${Date.now()}`,
      name: newModelName.trim(),
      category: newModelCategory.trim() || 'General Science',
      description: newModelDescription.trim() || 'Interactive 3D model visualizer.',
      nodes: nodesArr.length > 0 ? nodesArr : ['Core Component A', 'Structural Node B'],
      subject: newModelSubject,
      classLevel: newModelGrade,
      scannedAt: 'Added by Admin',
      mastered: false
    };

    onSaveModels([newM, ...models]);
    setIsAddModelOpen(false);
    setNewModelName('');
    setNewModelCategory('');
    setNewModelDescription('');
    setNewModelNodes('');
    showToast(`Created 3D model "${newM.name}"`, 'success');
  };

  const executeDeleteModel = (modelId: string, name: string) => {
    onSaveModels(models.filter(m => m.id !== modelId));
    setPendingConfirm(null);
    showToast(`Deleted 3D model "${name}"`, 'info');
  };

  // Backup & Restore Handlers
  const handleExportBackup = () => {
    const safeSettings = sanitizeSettingsFromStorage(settings);
    const backupData = {
      app: 'LearnFlow AR',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
      adminSettings: safeSettings,
      studentsList: students,
      booksData: booksData,
      models: models,
      tasks: tasks
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `learnflow_ar_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported system backup JSON file', 'success');
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const rawParsed = JSON.parse(event.target?.result as string) as unknown;
        const cleaned = stripDangerousKeys(rawParsed);
        if (!cleaned || typeof cleaned !== 'object' || Array.isArray(cleaned)) {
          throw new Error('Invalid backup structure');
        }
        const parsed = cleaned as Record<string, unknown>;

        let importedAny = false;

        if (parsed.booksData !== undefined) {
          const validBooks = validateImportedBooksData(parsed.booksData, booksData);
          if (validBooks) {
            onSaveBooksData(validBooks);
            importedAny = true;
          }
        }
        if (parsed.models !== undefined) {
          const validModels = validateImportedModels(parsed.models);
          if (validModels) {
            onSaveModels(validModels);
            importedAny = true;
          }
        }
        if (parsed.tasks !== undefined) {
          const validTasks = validateImportedTasks(parsed.tasks);
          if (validTasks) {
            onSaveTasks(validTasks);
            importedAny = true;
          }
        }
        if (parsed.studentsList !== undefined) {
          const validStudents = validateImportedStudents(parsed.studentsList);
          if (validStudents) {
            saveStudentsList(validStudents);
            importedAny = true;
          }
        }
        if (parsed.adminSettings && typeof parsed.adminSettings === 'object' && !Array.isArray(parsed.adminSettings)) {
          const sanitizedSettings = sanitizeSettingsFromStorage({
            ...settings,
            ...(parsed.adminSettings as Record<string, unknown>),
          });
          setSettings(sanitizedSettings);
          localStorage.setItem('learnflow_admin_settings', JSON.stringify(sanitizedSettings));
          importedAny = true;
        }

        if (!importedAny) {
          throw new Error('Backup file contained no recognized LearnFlow data');
        }
        showToast('Successfully imported system backup data!', 'success');
      } catch {
        showToast('Failed to parse invalid backup JSON file', 'error');
      }
    };
    reader.readAsText(file);
  };

  const executeFactoryReset = () => {
    localStorage.removeItem('cbse_custom_books');
    localStorage.removeItem('learnflow_admin_settings');
    localStorage.removeItem('learnflow_students_list');
    localStorage.removeItem('learnflow_models');
    localStorage.removeItem('learnflow_tasks');
    setPendingConfirm(null);
    showToast('Reset system to factory defaults. Reloading...', 'info');
    if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    reloadTimerRef.current = setTimeout(() => {
      window.location.reload();
    }, 1500);
  };

  // Lock Screen view
  if (!isAuthenticated) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900/95 border border-indigo-500/30 rounded-3xl p-8 shadow-2xl backdrop-blur-xl relative overflow-hidden">
          {/* Ambient Glows */}
          <div className="absolute -top-20 -left-20 w-40 h-40 bg-indigo-500/20 rounded-full blur-3xl" aria-hidden="true"></div>
          <div className="absolute -bottom-20 -right-20 w-40 h-40 bg-purple-500/20 rounded-full blur-3xl" aria-hidden="true"></div>

          <div className="relative z-10 text-center">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 text-indigo-400 mb-6 shadow-lg shadow-indigo-500/10">
              <ShieldCheck className="w-10 h-10 animate-pulse" aria-hidden="true" />
            </div>

            <h2 className="text-2xl font-bold text-white mb-2">LearnFlow Admin Console</h2>
            <p className="text-slate-400 text-sm mb-6">
              {isVerifyingSession
                ? 'Verifying active admin session...'
                : 'Enter your Security PIN or Password to access system administration tools.'}
            </p>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="admin_pin_input" className="sr-only">
                  Admin Security PIN or Password
                </label>
                <div className="relative">
                  <Key className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
                  <input
                    id="admin_pin_input"
                    type="password"
                    aria-label="Admin Security PIN or Password"
                    placeholder="Enter Admin PIN or Password"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    disabled={isVerifyingSession}
                    className="w-full pl-12 pr-4 py-3.5 bg-slate-800/90 border border-slate-700 rounded-xl text-white placeholder-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500 transition-all font-mono tracking-widest text-center text-lg"
                    autoFocus
                  />
                </div>
                {pinError && (
                  <p role="alert" className="text-rose-400 text-xs mt-2 text-left flex items-center gap-1 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {pinError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isVerifyingSession}
                className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 hover:shadow-indigo-600/50 transition-all flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                {isVerifyingSession ? 'Checking Session...' : 'Unlock Admin Console'}
              </button>
            </form>

            <div className="mt-6 pt-6 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
              <span>LearnFlow AR v2.0</span>
              <span className="font-mono bg-slate-800 px-2 py-0.5 rounded text-slate-300">Protected by ADMIN_PIN</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Filtered Students
  const filteredStudents = students.filter(s => {
    const matchesSearch = s.name.toLowerCase().includes(studentSearch.toLowerCase()) || 
                          s.email.toLowerCase().includes(studentSearch.toLowerCase());
    const matchesGrade = studentGradeFilter === 'all' || s.classLevel === studentGradeFilter;
    return matchesSearch && matchesGrade;
  });

  // Filtered 3D Models
  const filteredModels = models.filter(m => {
    const matchesSearch = m.name.toLowerCase().includes(modelSearch.toLowerCase()) ||
                          m.category.toLowerCase().includes(modelSearch.toLowerCase());
    const matchesSubj = modelSubjectFilter === 'all' || m.subject === modelSubjectFilter;
    return matchesSearch && matchesSubj;
  });

  // Active Curriculum Chapters
  const currentChapters: NcertChapter[] = booksData[selectedCurriculumClass]?.[selectedCurriculumSubject]?.chapters || [];
  const filteredChapters = currentChapters.filter(c => 
    c.title.toLowerCase().includes(curriculumSearch.toLowerCase()) ||
    c.topics.some(t => t.toLowerCase().includes(curriculumSearch.toLowerCase()))
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8 relative">
      {/* Toast Feedback Notification */}
      {toastMsg && (
        <div
          role={toastMsg.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`fixed top-6 right-6 z-50 px-5 py-3 rounded-2xl shadow-2xl border flex items-center gap-3 animate-slide-in backdrop-blur-xl ${
            toastMsg.type === 'success' 
              ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200' 
              : toastMsg.type === 'error'
              ? 'bg-rose-950/90 border-rose-500/50 text-rose-200'
              : 'bg-indigo-950/90 border-indigo-500/50 text-indigo-200'
          }`}
        >
          {toastMsg.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />}
          {toastMsg.type === 'error' && <XCircle className="w-5 h-5 text-rose-400" aria-hidden="true" />}
          {toastMsg.type === 'info' && <Sparkles className="w-5 h-5 text-indigo-400" aria-hidden="true" />}
          <span className="text-sm font-medium">{toastMsg.text}</span>
        </div>
      )}

      {/* Header Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 bg-slate-900/80 border border-slate-800 rounded-3xl p-6 backdrop-blur-xl">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 p-0.5 shadow-lg shadow-indigo-500/20">
            <div className="w-full h-full bg-slate-950 rounded-[14px] flex items-center justify-center text-indigo-400">
              <ShieldCheck className="w-7 h-7" aria-hidden="true" />
            </div>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-2xl font-bold text-white">System Admin Console</h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" aria-hidden="true"></span>
                Authenticated
              </span>
            </div>
            <p className="text-slate-400 text-sm mt-0.5">
              Manage students, curriculum books, 3D AR models, Gemini AI parameters, and platform settings.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogoutAdmin}
          className="self-start md:self-auto px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-sm font-medium border border-slate-700 transition-all flex items-center gap-2 shadow-sm focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Lock className="w-4 h-4 text-slate-400" aria-hidden="true" />
          Lock Console
        </button>
      </div>

      {/* Admin Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Admin sections"
        className="flex items-center gap-2 overflow-x-auto pb-3 mb-8 border-b border-slate-800 no-scrollbar"
      >
        {(
          [
            { id: 'overview', label: 'Overview & Stats', icon: BarChart2 },
            { id: 'students', label: `Students (${students.length})`, icon: Users },
            { id: 'curriculum', label: 'Curriculum & Books', icon: BookOpen },
            { id: 'models3d', label: `3D Models (${models.length})`, icon: Box },
            { id: 'ai_settings', label: 'AI & System Tuning', icon: Sliders },
            { id: 'backup', label: 'Backup & Restore', icon: Database },
          ] as Array<{ id: AdminTabId; label: string; icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = adminTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`admin-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`admin-panel-${tab.id}`}
              onClick={() => {
                setAdminTab(tab.id);
                setPendingConfirm(null);
              }}
              className={`px-5 py-3 rounded-2xl text-sm font-semibold transition-all flex items-center gap-2.5 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/30 border border-indigo-500'
                  : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 border border-slate-800/60'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400'}`} aria-hidden={true} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW & METRICS */}
      {adminTab === 'overview' && (
        <div
          role="tabpanel"
          id="admin-panel-overview"
          aria-labelledby="admin-tab-overview"
          className="space-y-8 animate-fade-in"
        >
          {/* Key Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 relative overflow-hidden group hover:border-indigo-500/40 transition-all">
              <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-500/10 rounded-full blur-2xl group-hover:bg-indigo-500/20 transition-all" aria-hidden="true"></div>
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-indigo-600/20 border border-indigo-500/30 rounded-2xl text-indigo-400">
                  <Users className="w-6 h-6" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
                  Active
                </span>
              </div>
              <p className="text-slate-400 text-xs font-medium uppercase tracking-wider">Registered Students</p>
              <p className="text-3xl font-extrabold text-white mt-1">{students.length}</p>
              <p className="text-slate-500 text-xs mt-2">Classes 11th & 12th enrolled</p>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 relative overflow-hidden group hover:border-purple-500/40 transition-all">
              <div className="absolute top-0 right-0 w-24 h-24 bg-purple-500/10 rounded-full blur-2xl group-hover:bg-purple-500/20 transition-all" aria-hidden="true"></div>
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-purple-600/20 border border-purple-500/30 rounded-2xl text-purple-400">
                  <Clock className="w-6 h-6" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-purple-300 bg-purple-500/10 px-2.5 py-1 rounded-full border border-purple-500/20">
                  Total Hours
                </span>
              </div>
              <p className="text-slate-400 text-xs font-medium uppercase tracking-wider">Cumulative Study Time</p>
              <p className="text-3xl font-extrabold text-white mt-1">
                {(students.reduce((acc, s) => acc + (s.totalStudyTimeSeconds || 0), 0) / 3600).toFixed(1)} hrs
              </p>
              <p className="text-slate-500 text-xs mt-2">Logged across all active sessions</p>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 relative overflow-hidden group hover:border-sky-500/40 transition-all">
              <div className="absolute top-0 right-0 w-24 h-24 bg-sky-500/10 rounded-full blur-2xl group-hover:bg-sky-500/20 transition-all" aria-hidden="true"></div>
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-sky-600/20 border border-sky-500/30 rounded-2xl text-sky-400">
                  <Box className="w-6 h-6" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-sky-400 bg-sky-500/10 px-2.5 py-1 rounded-full border border-sky-500/20">
                  AR Ready
                </span>
              </div>
              <p className="text-slate-400 text-xs font-medium uppercase tracking-wider">3D/AR Library</p>
              <p className="text-3xl font-extrabold text-white mt-1">{models.length} Models</p>
              <p className="text-slate-500 text-xs mt-2">Biology, Physics, Chemistry, Math</p>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 relative overflow-hidden group hover:border-emerald-500/40 transition-all">
              <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-full blur-2xl group-hover:bg-emerald-500/20 transition-all" aria-hidden="true"></div>
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-emerald-600/20 border border-emerald-500/30 rounded-2xl text-emerald-400">
                  <Cpu className="w-6 h-6" aria-hidden="true" />
                </div>
                <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
                  Online
                </span>
              </div>
              <p className="text-slate-400 text-xs font-medium uppercase tracking-wider">Gemini AI Tutor</p>
              <p className="text-xl font-bold text-white mt-1 truncate">{settings.geminiModel}</p>
              <p className="text-slate-500 text-xs mt-2">Temp: {settings.temperature} | Max: {settings.maxTokens}</p>
            </div>
          </div>

          {/* Quick Management Shortcuts */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <button
              type="button"
              onClick={() => setAdminTab('students')}
              className="bg-slate-900/80 border border-slate-800 rounded-3xl p-6 hover:border-indigo-500/50 cursor-pointer transition-all group text-left w-full focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-indigo-500/10 text-indigo-400 rounded-2xl group-hover:scale-110 transition-transform">
                  <UserPlus className="w-6 h-6" aria-hidden="true" />
                </div>
                <ChevronRight className="w-5 h-5 text-slate-500 group-hover:text-indigo-400 group-hover:translate-x-1 transition-all" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Student Account Management</h3>
              <p className="text-slate-400 text-sm">Add new student profiles, view study hours, reset task progress, or remove accounts.</p>
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('curriculum')}
              className="bg-slate-900/80 border border-slate-800 rounded-3xl p-6 hover:border-purple-500/50 cursor-pointer transition-all group text-left w-full focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-purple-500/10 text-purple-400 rounded-2xl group-hover:scale-110 transition-transform">
                  <BookOpen className="w-6 h-6" aria-hidden="true" />
                </div>
                <ChevronRight className="w-5 h-5 text-slate-500 group-hover:text-purple-400 group-hover:translate-x-1 transition-all" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-white mb-1">Curriculum & Chapter Manager</h3>
              <p className="text-slate-400 text-sm">Add NCERT chapters, topics, PDF reference links, and YouTube study videos dynamically.</p>
            </button>

            <button
              type="button"
              onClick={() => setAdminTab('models3d')}
              className="bg-slate-900/80 border border-slate-800 rounded-3xl p-6 hover:border-sky-500/50 cursor-pointer transition-all group text-left w-full focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="p-3 bg-sky-500/10 text-sky-400 rounded-2xl group-hover:scale-110 transition-transform">
                  <Box className="w-6 h-6" aria-hidden="true" />
                </div>
                <ChevronRight className="w-5 h-5 text-slate-500 group-hover:text-sky-400 group-hover:translate-x-1 transition-all" aria-hidden="true" />
              </div>
              <h3 className="text-lg font-bold text-white mb-1">3D / AR Asset Library</h3>
              <p className="text-slate-400 text-sm">Upload GLB/GLTF models, configure interactive node labels, and attach to subjects.</p>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: STUDENTS MANAGEMENT */}
      {adminTab === 'students' && (
        <div
          role="tabpanel"
          id="admin-panel-students"
          aria-labelledby="admin-tab-students"
          className="space-y-6 animate-fade-in"
        >
          {/* Action Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-900/90 p-5 rounded-3xl border border-slate-800">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative w-full sm:w-80">
                <label htmlFor="admin_student_search" className="sr-only">Search students by name or email</label>
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="admin_student_search"
                  type="text"
                  aria-label="Search students by name or email"
                  placeholder="Search students by name or email..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm placeholder-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <label htmlFor="admin_student_grade_filter" className="sr-only">Filter students by grade</label>
              <select
                id="admin_student_grade_filter"
                aria-label="Filter students by grade"
                value={studentGradeFilter}
                onChange={(e) => setStudentGradeFilter(e.target.value as 'all' | ClassLevel)}
                className="px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
              >
                <option value="all">All Grades</option>
                <option value="11th">Class 11th</option>
                <option value="12th">Class 12th</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsAddStudentOpen(true)}
              className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Student
            </button>
          </div>

          {/* Student Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-800/60 text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
                  <tr>
                    <th scope="col" className="py-4 px-6">Student Name</th>
                    <th scope="col" className="py-4 px-6">Grade</th>
                    <th scope="col" className="py-4 px-6">Target Exam</th>
                    <th scope="col" className="py-4 px-6">Study Time</th>
                    <th scope="col" className="py-4 px-6">Tasks Done</th>
                    <th scope="col" className="py-4 px-6">3D Models Mastered</th>
                    <th scope="col" className="py-4 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        No students found matching filters.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((st) => {
                      const isConfirmingDelete = pendingConfirm?.type === 'deleteStudent' && pendingConfirm.id === st.id;
                      return (
                        <tr key={st.id} className="hover:bg-slate-800/40 transition-colors">
                          <td className="py-4 px-6">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-indigo-500 to-purple-500 text-white font-bold flex items-center justify-center text-sm shadow" aria-hidden="true">
                                {st.name.charAt(0)}
                              </div>
                              <div>
                                <p className="font-semibold text-white">{st.name}</p>
                                <p className="text-xs text-slate-400">{st.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-4 px-6">
                            <span className="px-3 py-1 bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 rounded-lg font-medium text-xs">
                              Class {st.classLevel}
                            </span>
                          </td>
                          <td className="py-4 px-6 font-medium text-slate-300">
                            {st.targetExam || 'CBSE Board'}
                          </td>
                          <td className="py-4 px-6 text-slate-300 font-mono">
                            {(st.totalStudyTimeSeconds / 60).toFixed(0)} mins
                          </td>
                          <td className="py-4 px-6 text-slate-300">
                            <span className="px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-lg text-xs font-semibold">
                              {st.completedTasksCount} completed
                            </span>
                          </td>
                          <td className="py-4 px-6 text-slate-300">
                            <span className="px-2.5 py-1 bg-purple-500/10 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-semibold">
                              {st.masteredModelsCount} mastered
                            </span>
                          </td>
                          <td className="py-4 px-6 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {isConfirmingDelete ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => executeDeleteStudent(st.id, st.name)}
                                    className="px-2.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-indigo-400"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingConfirm(null)}
                                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-indigo-400"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleResetStudentStats(st.id, st.name)}
                                    aria-label={`Reset study stats for ${st.name}`}
                                    title="Reset study stats"
                                    className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-amber-400 rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-indigo-400"
                                  >
                                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingConfirm({ type: 'deleteStudent', id: st.id, label: st.name })}
                                    aria-label={`Delete student ${st.name}`}
                                    title="Delete user"
                                    className="p-2 bg-slate-800 hover:bg-rose-900/40 text-slate-400 hover:text-rose-400 rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-indigo-400"
                                  >
                                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CURRICULUM MANAGEMENT */}
      {adminTab === 'curriculum' && (
        <div
          role="tabpanel"
          id="admin-panel-curriculum"
          aria-labelledby="admin-tab-curriculum"
          className="space-y-6 animate-fade-in"
        >
          {/* Class & Subject Selector Bar */}
          <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-slate-900/90 p-5 rounded-3xl border border-slate-800">
            <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
              {/* Class selector */}
              <div className="flex p-1 bg-slate-800 rounded-xl border border-slate-700" role="group" aria-label="Filter by class">
                {(['11th', '12th'] as ClassLevel[]).map((grade) => (
                  <button
                    key={grade}
                    type="button"
                    aria-pressed={selectedCurriculumClass === grade}
                    onClick={() => setSelectedCurriculumClass(grade)}
                    className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                      selectedCurriculumClass === grade
                        ? 'bg-indigo-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Class {grade}
                  </button>
                ))}
              </div>

              {/* Subject selector */}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by subject">
                {(['Biology', 'Physics', 'Chemistry', 'Mathematics'] as SubjectName[]).map((subj) => (
                  <button
                    key={subj}
                    type="button"
                    aria-pressed={selectedCurriculumSubject === subj}
                    onClick={() => setSelectedCurriculumSubject(subj)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-all focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                      selectedCurriculumSubject === subj
                        ? 'bg-purple-600 text-white font-semibold shadow'
                        : 'bg-slate-800 text-slate-400 hover:text-white border border-slate-700'
                    }`}
                  >
                    {subj}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 w-full md:w-auto">
              <div className="relative w-full md:w-64">
                <label htmlFor="admin_curriculum_search" className="sr-only">Filter chapters by title or topic</label>
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="admin_curriculum_search"
                  type="text"
                  aria-label="Filter chapters by title or topic"
                  placeholder="Filter chapters..."
                  value={curriculumSearch}
                  onChange={(e) => setCurriculumSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-xs placeholder-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsAddChapterOpen(true)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs transition-all flex items-center gap-1.5 whitespace-nowrap shadow-md focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Chapter
              </button>
            </div>
          </div>

          {/* Chapter List */}
          <div className="space-y-4">
            {filteredChapters.length === 0 ? (
              <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-12 text-center text-slate-500">
                No NCERT chapters configured for Class {selectedCurriculumClass} {selectedCurriculumSubject}.
              </div>
            ) : (
              filteredChapters.map((chap) => {
                const isConfirmingDelete = pendingConfirm?.type === 'deleteChapter' && pendingConfirm.id === chap.id;
                return (
                  <div key={chap.id} className="bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-3xl p-6 transition-all">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
                      <div className="flex items-center gap-4">
                        <span className="w-10 h-10 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 font-extrabold flex items-center justify-center text-base">
                          {chap.number}
                        </span>
                        <div>
                          <h3 className="text-lg font-bold text-white">{chap.title}</h3>
                          <p className="text-xs text-slate-400">{chap.topics.length} Key Curriculum Topics</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isConfirmingDelete ? (
                          <>
                            <button
                              type="button"
                              onClick={() => executeDeleteChapter(chap.id, chap.title)}
                              className="px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold transition-all focus-visible:ring-2 focus-visible:ring-indigo-400"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingConfirm(null)}
                              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium border border-slate-700 transition-all focus-visible:ring-2 focus-visible:ring-indigo-400"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenEditChapter(chap)}
                              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-medium border border-slate-700 transition-all flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-indigo-400"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingConfirm({ type: 'deleteChapter', id: chap.id, label: chap.title })}
                              aria-label={`Delete chapter ${chap.title}`}
                              title="Delete chapter"
                              className="p-1.5 bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 rounded-xl transition-all focus-visible:ring-2 focus-visible:ring-indigo-400"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Topic Tags */}
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800/80">
                      {chap.topics.map((tp, idx) => (
                        <span key={idx} className="px-3 py-1 bg-slate-800/80 border border-slate-700/80 rounded-xl text-xs text-slate-300">
                          • {tp}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 4: 3D MODELS MANAGEMENT */}
      {adminTab === 'models3d' && (
        <div
          role="tabpanel"
          id="admin-panel-models3d"
          aria-labelledby="admin-tab-models3d"
          className="space-y-6 animate-fade-in"
        >
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-900/90 p-5 rounded-3xl border border-slate-800">
            <div className="flex items-center gap-3 w-full sm:w-auto">
              <div className="relative w-full sm:w-72">
                <label htmlFor="admin_model_search" className="sr-only">Search 3D models by name or category</label>
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="admin_model_search"
                  type="text"
                  aria-label="Search 3D models by name or category"
                  placeholder="Search 3D models..."
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <label htmlFor="admin_model_subject_filter" className="sr-only">Filter 3D models by subject</label>
              <select
                id="admin_model_subject_filter"
                aria-label="Filter 3D models by subject"
                value={modelSubjectFilter}
                onChange={(e) => setModelSubjectFilter(e.target.value as 'all' | SubjectName)}
                className="px-3.5 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
              >
                <option value="all">All Subjects</option>
                <option value="Biology">Biology</option>
                <option value="Physics">Physics</option>
                <option value="Chemistry">Chemistry</option>
                <option value="Mathematics">Mathematics</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsAddModelOpen(true)}
              className="w-full sm:w-auto px-5 py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-semibold rounded-xl text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-purple-600/20 focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add 3D Model
            </button>
          </div>

          {/* Model Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredModels.map((m) => {
              const isConfirmingDelete = pendingConfirm?.type === 'deleteModel' && pendingConfirm.id === m.id;
              return (
                <div key={m.id} className="bg-slate-900/90 border border-slate-800 hover:border-indigo-500/40 rounded-3xl p-6 transition-all relative flex flex-col justify-between group">
                  <div>
                    <div className="flex items-center justify-between mb-3 gap-2">
                      <span className="px-3 py-1 bg-purple-500/10 border border-purple-500/30 text-purple-300 rounded-lg text-xs font-semibold">
                        {m.subject} (Class {m.classLevel})
                      </span>
                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => executeDeleteModel(m.id, m.name)}
                            className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold transition-all focus-visible:ring-2 focus-visible:ring-indigo-400"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingConfirm(null)}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-medium transition-all focus-visible:ring-2 focus-visible:ring-indigo-400"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingConfirm({ type: 'deleteModel', id: m.id, label: m.name })}
                          aria-label={`Delete 3D model ${m.name}`}
                          title="Delete 3D model"
                          className="p-1.5 bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-400 rounded-xl transition-all focus-visible:ring-2 focus-visible:ring-indigo-400"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <h3 className="text-lg font-bold text-white mb-1">{m.name}</h3>
                    <p className="text-xs text-indigo-400 font-medium mb-3">{m.category}</p>
                    <p className="text-slate-400 text-xs line-clamp-3 mb-4">{m.description}</p>
                  </div>

                  <div>
                    <div className="border-t border-slate-800 pt-3">
                      <p className="text-[11px] uppercase tracking-wider text-slate-500 font-bold mb-2">Interactive Nodes ({m.nodes.length})</p>
                      <div className="flex flex-wrap gap-1.5">
                        {m.nodes.slice(0, 3).map((nd, idx) => (
                          <span key={idx} className="px-2 py-0.5 bg-slate-800 text-slate-300 rounded-md text-[11px]">
                            {nd}
                          </span>
                        ))}
                        {m.nodes.length > 3 && (
                          <span className="px-2 py-0.5 bg-slate-800 text-slate-500 rounded-md text-[11px]">
                            +{m.nodes.length - 3} more
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 5: AI & SYSTEM TUNING */}
      {adminTab === 'ai_settings' && (
        <div
          role="tabpanel"
          id="admin-panel-ai_settings"
          aria-labelledby="admin-tab-ai_settings"
          className="max-w-4xl mx-auto space-y-8 animate-fade-in"
        >
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 md:p-8 space-y-6">
            <h3 className="text-xl font-bold text-white flex items-center gap-2">
              <Sliders className="w-5 h-5 text-indigo-400" aria-hidden="true" />
              Gemini AI Tutor System Configuration
            </h3>

            {/* System Prompt */}
            <div>
              <label htmlFor="admin_system_prompt" className="block text-sm font-semibold text-slate-300 mb-2">
                AI Tutor System Instruction Persona
              </label>
              <textarea
                id="admin_system_prompt"
                rows={5}
                value={settings.systemPrompt}
                onChange={(e) => setSettings({ ...settings, systemPrompt: e.target.value })}
                className="w-full p-4 bg-slate-800/80 border border-slate-700 rounded-2xl text-slate-200 text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500 leading-relaxed font-sans"
              />
              <p className="text-xs text-slate-500 mt-1">This prompt dictates the teaching style, tone, and curriculum alignment of the AI Tutor.</p>
            </div>

            {/* Model & Server Security Status Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <label htmlFor="admin_gemini_model" className="block text-sm font-semibold text-slate-300 mb-2">
                  Active Gemini Model
                </label>
                <select
                  id="admin_gemini_model"
                  value={settings.geminiModel}
                  onChange={(e) => setSettings({ ...settings, geminiModel: e.target.value })}
                  className="w-full p-3.5 bg-slate-800/80 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                >
                  <option value="gemini-2.5-flash">Gemini 2.5 Flash (Fastest / Recommended)</option>
                  <option value="gemini-1.5-pro">Gemini 1.5 Pro (Deep Reasoning)</option>
                  <option value="gemini-1.5-flash">Gemini 1.5 Flash</option>
                </select>
              </div>

              <div>
                <p className="block text-sm font-semibold text-slate-300 mb-2">
                  Admin PIN Security Status
                </p>
                <div className="w-full p-3.5 bg-slate-800/60 border border-emerald-500/30 rounded-xl text-slate-300 text-xs leading-relaxed flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong className="text-emerald-300">Managed Server-Side:</strong>{' '}
                    <code className="font-mono text-indigo-300">ADMIN_PIN</code> is configured strictly via server environment variables and is never stored or editable in the browser.
                  </span>
                </div>
              </div>
            </div>

            {/* Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-800">
              <div>
                <div className="flex justify-between text-sm font-semibold text-slate-300 mb-2">
                  <label htmlFor="admin_temperature">Temperature (Creativity)</label>
                  <span className="text-indigo-400 font-mono">{settings.temperature}</span>
                </div>
                <input
                  id="admin_temperature"
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings.temperature}
                  aria-valuetext={`${settings.temperature.toFixed(2)} creativity`}
                  onChange={(e) => setSettings({ ...settings, temperature: parseFloat(e.target.value) })}
                  className="w-full accent-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
                />
              </div>

              <div>
                <div className="flex justify-between text-sm font-semibold text-slate-300 mb-2">
                  <label htmlFor="admin_max_tokens">Max Tokens Output</label>
                  <span className="text-indigo-400 font-mono">{settings.maxTokens}</span>
                </div>
                <input
                  id="admin_max_tokens"
                  type="range"
                  min="512"
                  max="8192"
                  step="256"
                  value={settings.maxTokens}
                  aria-valuetext={`${settings.maxTokens} maximum output tokens`}
                  onChange={(e) => setSettings({ ...settings, maxTokens: parseInt(e.target.value, 10) })}
                  className="w-full accent-indigo-500 focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
                />
              </div>
            </div>

            {/* Toggles */}
            <div className="pt-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label htmlFor="admin_enable_ai_tutor" className="flex items-center gap-3 p-3 bg-slate-800/60 rounded-xl cursor-pointer">
                <input
                  id="admin_enable_ai_tutor"
                  type="checkbox"
                  checked={settings.enableAiTutor}
                  onChange={(e) => setSettings({ ...settings, enableAiTutor: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 rounded focus-visible:ring-2 focus-visible:ring-indigo-400"
                />
                <span className="text-sm font-medium text-slate-200">Enable AI Tutor</span>
              </label>

              <label htmlFor="admin_enable_ar_scanner" className="flex items-center gap-3 p-3 bg-slate-800/60 rounded-xl cursor-pointer">
                <input
                  id="admin_enable_ar_scanner"
                  type="checkbox"
                  checked={settings.enableArScanner}
                  onChange={(e) => setSettings({ ...settings, enableArScanner: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 rounded focus-visible:ring-2 focus-visible:ring-indigo-400"
                />
                <span className="text-sm font-medium text-slate-200">Enable AR Scanner</span>
              </label>

              <label htmlFor="admin_enable_guest_reg" className="flex items-center gap-3 p-3 bg-slate-800/60 rounded-xl cursor-pointer">
                <input
                  id="admin_enable_guest_reg"
                  type="checkbox"
                  checked={settings.enableGuestRegistration}
                  onChange={(e) => setSettings({ ...settings, enableGuestRegistration: e.target.checked })}
                  className="w-4 h-4 accent-indigo-500 rounded focus-visible:ring-2 focus-visible:ring-indigo-400"
                />
                <span className="text-sm font-medium text-slate-200">Guest Registration</span>
              </label>
            </div>

            <div className="pt-6 border-t border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={handleSaveSettings}
                className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl transition-all shadow-lg shadow-indigo-600/30 flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                Save AI Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: BACKUP & RESTORE */}
      {adminTab === 'backup' && (
        <div
          role="tabpanel"
          id="admin-panel-backup"
          aria-labelledby="admin-tab-backup"
          className="max-w-3xl mx-auto space-y-8 animate-fade-in"
        >
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 md:p-8 space-y-6 text-center">
            <div className="inline-flex p-4 bg-indigo-600/20 border border-indigo-500/40 text-indigo-400 rounded-3xl mb-2">
              <Database className="w-10 h-10" aria-hidden="true" />
            </div>

            <h3 className="text-2xl font-bold text-white">System Data Backup & Factory Reset</h3>
            <p className="text-slate-400 text-sm max-w-xl mx-auto">
              Export all curriculum books, custom 3D models, student accounts, and system parameters to a portable JSON backup file.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4">
              <button
                type="button"
                onClick={handleExportBackup}
                className="p-6 bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-indigo-500/50 rounded-3xl text-left transition-all group focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <div className="p-3 bg-indigo-600/20 text-indigo-400 rounded-2xl w-fit mb-4 group-hover:scale-110 transition-transform">
                  <Download className="w-6 h-6" aria-hidden="true" />
                </div>
                <h4 className="text-lg font-bold text-white mb-1">Export Backup JSON</h4>
                <p className="text-slate-400 text-xs">Download full JSON snapshot of system state.</p>
              </button>

              <label
                htmlFor="admin_import_backup"
                className="p-6 bg-slate-800/80 hover:bg-slate-800 border border-slate-700 hover:border-purple-500/50 rounded-3xl text-left transition-all group cursor-pointer focus-within:ring-2 focus-within:ring-indigo-400"
              >
                <div className="p-3 bg-purple-600/20 text-purple-400 rounded-2xl w-fit mb-4 group-hover:scale-110 transition-transform">
                  <Upload className="w-6 h-6" aria-hidden="true" />
                </div>
                <h4 className="text-lg font-bold text-white mb-1">Import Backup JSON</h4>
                <p className="text-slate-400 text-xs">Upload JSON file to restore curriculum & models.</p>
                <input
                  id="admin_import_backup"
                  type="file"
                  aria-label="Import backup JSON file"
                  accept=".json"
                  onChange={handleImportBackup}
                  className="sr-only"
                />
              </label>
            </div>

            <div className="pt-8 border-t border-slate-800">
              {pendingConfirm?.type === 'factoryReset' ? (
                <div role="alert" className="bg-rose-950/60 border border-rose-500/40 rounded-2xl p-4 space-y-3 max-w-lg mx-auto">
                  <p className="text-xs text-rose-200 font-medium">
                    This will reset all custom curriculum, students, and 3D models to factory defaults. Proceed?
                  </p>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => setPendingConfirm(null)}
                      className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-medium focus-visible:ring-2 focus-visible:ring-indigo-400"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={executeFactoryReset}
                      className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold focus-visible:ring-2 focus-visible:ring-indigo-400"
                    >
                      Confirm Factory Reset
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setPendingConfirm({ type: 'factoryReset' })}
                  className="px-5 py-3 bg-rose-950/60 hover:bg-rose-900/80 border border-rose-500/40 text-rose-300 hover:text-rose-100 rounded-2xl text-sm font-semibold transition-all flex items-center justify-center gap-2 mx-auto focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  <AlertTriangle className="w-4 h-4 text-rose-400" aria-hidden="true" />
                  Reset System to Factory Defaults
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD STUDENT */}
      {isAddStudentOpen && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal_add_student_title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 focus-visible:outline-none"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl relative">
            <button
              type="button"
              aria-label="Close Add Student modal"
              onClick={() => setIsAddStudentOpen(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-full bg-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            <h3 id="modal_add_student_title" className="text-xl font-bold text-white mb-4">Add New Student Account</h3>

            <form onSubmit={handleAddStudent} className="space-y-4">
              <div>
                <label htmlFor="add_student_name" className="block text-xs font-semibold text-slate-400 mb-1">Student Full Name</label>
                <input
                  id="add_student_name"
                  type="text"
                  required
                  placeholder="e.g. Rohan Das"
                  value={newStudentName}
                  onChange={(e) => setNewStudentName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="add_student_email" className="block text-xs font-semibold text-slate-400 mb-1">Email Address</label>
                <input
                  id="add_student_email"
                  type="email"
                  required
                  placeholder="rohan@school.edu"
                  value={newStudentEmail}
                  onChange={(e) => setNewStudentEmail(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="add_student_grade" className="block text-xs font-semibold text-slate-400 mb-1">Class Grade</label>
                  <select
                    id="add_student_grade"
                    value={newStudentGrade}
                    onChange={(e) => setNewStudentGrade(e.target.value as ClassLevel)}
                    className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                  >
                    <option value="11th">Class 11th</option>
                    <option value="12th">Class 12th</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="add_student_exam" className="block text-xs font-semibold text-slate-400 mb-1">Target Exam</label>
                  <select
                    id="add_student_exam"
                    value={newStudentExam}
                    onChange={(e) => setNewStudentExam(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                  >
                    <option value="CBSE Board">CBSE Board</option>
                    <option value="NEET UG">NEET UG</option>
                    <option value="JEE Mains">JEE Mains</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddStudentOpen(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-medium focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold shadow-md focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Create Student
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD CHAPTER */}
      {isAddChapterOpen && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal_add_chapter_title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 focus-visible:outline-none"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 max-w-lg w-full shadow-2xl relative">
            <button
              type="button"
              aria-label="Close Add Chapter modal"
              onClick={() => setIsAddChapterOpen(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-full bg-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            <h3 id="modal_add_chapter_title" className="text-xl font-bold text-white mb-2">
              Add Chapter ({selectedCurriculumSubject} - Class {selectedCurriculumClass})
            </h3>

            <form onSubmit={handleAddChapterSubmit} className="space-y-4 mt-4">
              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label htmlFor="add_chapter_num" className="block text-xs font-semibold text-slate-400 mb-1">Chap #</label>
                  <input
                    id="add_chapter_num"
                    type="number"
                    placeholder="1"
                    value={newChapterNum}
                    onChange={(e) => setNewChapterNum(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                  />
                </div>
                <div className="col-span-3">
                  <label htmlFor="add_chapter_title" className="block text-xs font-semibold text-slate-400 mb-1">Chapter Title</label>
                  <input
                    id="add_chapter_title"
                    type="text"
                    required
                    placeholder="e.g. Thermodynamics & Heat Flow"
                    value={newChapterTitle}
                    onChange={(e) => setNewChapterTitle(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="add_chapter_topics" className="block text-xs font-semibold text-slate-400 mb-1">Topics (comma-separated)</label>
                <textarea
                  id="add_chapter_topics"
                  rows={3}
                  placeholder="First Law of Thermodynamics, Enthalpy, Heat Capacity"
                  value={newChapterTopics}
                  onChange={(e) => setNewChapterTopics(e.target.value)}
                  className="w-full p-3 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="add_chapter_pdf" className="block text-xs font-semibold text-slate-400 mb-1">Optional NCERT PDF Link</label>
                <input
                  id="add_chapter_pdf"
                  type="url"
                  placeholder="https://ncert.nic.in/pdf/..."
                  value={newChapterPdf}
                  onChange={(e) => setNewChapterPdf(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="add_chapter_youtube" className="block text-xs font-semibold text-slate-400 mb-1">Optional YouTube Video Link</label>
                <input
                  id="add_chapter_youtube"
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={newChapterYoutube}
                  onChange={(e) => setNewChapterYoutube(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div className="pt-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddChapterOpen(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-medium focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold shadow-md focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Save Chapter
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT CHAPTER */}
      {editingChapter && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal_edit_chapter_title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 focus-visible:outline-none"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 max-w-lg w-full shadow-2xl relative">
            <button
              type="button"
              aria-label="Close Edit Chapter modal"
              onClick={() => setEditingChapter(null)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-full bg-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            <h3 id="modal_edit_chapter_title" className="text-xl font-bold text-white mb-2">Edit Chapter #{editingChapter.number}</h3>

            <form onSubmit={handleSaveEditedChapter} className="space-y-4 mt-4">
              <div>
                <label htmlFor="edit_chapter_title" className="block text-xs font-semibold text-slate-400 mb-1">Chapter Title</label>
                <input
                  id="edit_chapter_title"
                  type="text"
                  required
                  value={editChapterTitle}
                  onChange={(e) => setEditChapterTitle(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="edit_chapter_topics" className="block text-xs font-semibold text-slate-400 mb-1">Topics (comma-separated)</label>
                <textarea
                  id="edit_chapter_topics"
                  rows={3}
                  value={editChapterTopics}
                  onChange={(e) => setEditChapterTopics(e.target.value)}
                  className="w-full p-3 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="edit_chapter_pdf" className="block text-xs font-semibold text-slate-400 mb-1">PDF Link</label>
                <input
                  id="edit_chapter_pdf"
                  type="url"
                  value={editChapterPdf}
                  onChange={(e) => setEditChapterPdf(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="edit_chapter_youtube" className="block text-xs font-semibold text-slate-400 mb-1">YouTube Video Link</label>
                <input
                  id="edit_chapter_youtube"
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={editChapterYoutube}
                  onChange={(e) => setEditChapterYoutube(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div className="pt-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingChapter(null)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-medium focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold shadow-md focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Update Chapter
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD 3D MODEL */}
      {isAddModelOpen && (
        <div
          ref={activeModalRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal_add_model_title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 focus-visible:outline-none"
        >
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl relative">
            <button
              type="button"
              aria-label="Close Add 3D Model modal"
              onClick={() => setIsAddModelOpen(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-full bg-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>

            <h3 id="modal_add_model_title" className="text-xl font-bold text-white mb-4">Add New 3D/AR Model</h3>

            <form onSubmit={handleAddModelSubmit} className="space-y-4">
              <div>
                <label htmlFor="add_model_name" className="block text-xs font-semibold text-slate-400 mb-1">Model Name</label>
                <input
                  id="add_model_name"
                  type="text"
                  required
                  placeholder="e.g. Mitochondria Organelle"
                  value={newModelName}
                  onChange={(e) => setNewModelName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="add_model_subject" className="block text-xs font-semibold text-slate-400 mb-1">Subject</label>
                  <select
                    id="add_model_subject"
                    value={newModelSubject}
                    onChange={(e) => setNewModelSubject(e.target.value as SubjectName)}
                    className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                  >
                    <option value="Biology">Biology</option>
                    <option value="Physics">Physics</option>
                    <option value="Chemistry">Chemistry</option>
                    <option value="Mathematics">Mathematics</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="add_model_grade" className="block text-xs font-semibold text-slate-400 mb-1">Class Level</label>
                  <select
                    id="add_model_grade"
                    value={newModelGrade}
                    onChange={(e) => setNewModelGrade(e.target.value as ClassLevel)}
                    className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-white text-sm focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                  >
                    <option value="11th">Class 11th</option>
                    <option value="12th">Class 12th</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="add_model_category" className="block text-xs font-semibold text-slate-400 mb-1">Category / Domain</label>
                <input
                  id="add_model_category"
                  type="text"
                  placeholder="Cell Biology / Anatomy"
                  value={newModelCategory}
                  onChange={(e) => setNewModelCategory(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="add_model_description" className="block text-xs font-semibold text-slate-400 mb-1">Description</label>
                <textarea
                  id="add_model_description"
                  rows={2}
                  placeholder="Detailed anatomical breakdown..."
                  value={newModelDescription}
                  onChange={(e) => setNewModelDescription(e.target.value)}
                  className="w-full p-3 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="add_model_nodes" className="block text-xs font-semibold text-slate-400 mb-1">Interactive Node Labels (comma-separated)</label>
                <input
                  id="add_model_nodes"
                  type="text"
                  placeholder="Outer Membrane, Inner Membrane, Cristae, Matrix"
                  value={newModelNodes}
                  onChange={(e) => setNewModelNodes(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus-visible:ring-2 focus-visible:ring-indigo-400 focus:border-indigo-500"
                />
              </div>

              <div className="pt-4 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModelOpen(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-xl text-xs font-medium focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-purple-600 text-white rounded-xl text-xs font-semibold shadow-md focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  Add Model
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
