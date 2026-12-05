import React, { useState, useRef, useEffect } from 'react';
import {
  Youtube,
  Upload,
  FileText,
  Sparkles,
  BookOpen,
  Layers,
  Brain,
  MessageSquare,
  CheckCircle2,
  XCircle,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Printer,
  Copy,
  Check,
  Send,
  Lightbulb,
  Trash2,
  Clock,
  Award,
  RotateCcw,
  Eye,
  FileSpreadsheet,
  AlertCircle,
  Loader2,
  BookmarkPlus,
  LayoutGrid,
  Compass,
  FolderOpen
} from 'lucide-react';
import {
  ClassLevel,
  SubjectName,
  StudySourceType,
  StudyMaterialPackage,
  StudyChatMessage
} from '../types';
import VoiceAssistant from './VoiceAssistant';
import { escapeHtml } from '../utils/safeHtml';
import { printHtmlSafely } from '../utils/safePrint';
import { fetchWithTimeout } from '../utils/fetchWithTimeout';
import { extractYouTubeId } from '../ncertData';

interface StudyStudioProps {
  selectedSubject: SubjectName;
  classLevel: ClassLevel;
  onSyncFlashcardsCount?: (addedCount: number) => void;
  onQuizCompleted?: (score: number, total: number, title: string) => void;
}

type OutputTab = 'notes' | 'flashcards' | 'quiz' | 'chat';

const STORAGE_KEY = 'learnflow_study_kits';

const SAMPLE_YOUTUBE_LINKS = [
  {
    label: 'Neural Networks Explained (3Blue1Brown)',
    url: 'https://www.youtube.com/watch?v=aircAruvnKk'
  },
  {
    label: 'Mitochondria & ATP Respiration',
    url: 'https://www.youtube.com/watch?v=4Eo7JtRA7lg'
  }
];

const SAMPLE_LECTURE_TEXT = `Photosynthesis: How Plants Convert Light Into Chemical Energy

Photosynthesis is the biological process by which green plants, algae, and certain bacteria convert light energy into chemical energy stored in glucose. It occurs primarily inside chloroplasts using the green pigment chlorophyll.

Overall Chemical Equation:
6CO2 + 6H2O + Light Energy -> C6H12O6 + 6O2

Stage 1: Light-Dependent Reactions (Thylakoid Membranes)
- Chlorophyll absorbs photons of red and blue light, exciting electrons to a higher energy state.
- Water splitting (Photolysis) breaks H2O into oxygen gas (O2), protons (H+), and electrons.
- The electron transport chain generates ATP and NADPH, which act as energy carriers for the next stage.

Stage 2: Calvin Cycle / Light-Independent Reactions (Stroma)
- Carbon Fixation: The enzyme RuBisCO attaches CO2 to a 5-carbon sugar called RuBP.
- Reduction: ATP and NADPH from the light reactions convert 3-PGA into G3P sugar molecules.
- Regeneration: Remaining G3P molecules recycle into RuBP so the cycle can continue.

Key Factors Affecting Rate of Photosynthesis:
1. Light Intensity: Increases rate up to a saturation point.
2. Carbon Dioxide Concentration: Acts as a limiting factor at low levels.
3. Temperature: Controls enzyme activity (especially RuBisCO); extreme heat denatures enzymes.`;

export default function StudyStudio({
  selectedSubject,
  classLevel,
  onSyncFlashcardsCount,
  onQuizCompleted
}: StudyStudioProps) {
  // Input state
  const [sourceMode, setSourceMode] = useState<StudySourceType>('youtube');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [ytPreview, setYtPreview] = useState<{
    videoId: string;
    url: string;
    title: string;
    author: string;
    thumbnail: string;
    transcriptAvailable: boolean;
    text: string;
    wordCount: number;
    extractionNote?: string;
  } | null>(null);
  const [isExtractingYt, setIsExtractingYt] = useState(false);

  const [docPreview, setDocPreview] = useState<{
    fileName: string;
    fileType: string;
    text: string;
    wordCount: number;
    charCount: number;
    pageOrSlideCount?: number;
    pdfBase64?: string;
    extractionNote?: string;
  } | null>(null);
  const [isExtractingDoc, setIsExtractingDoc] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pastedText, setPastedText] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [difficulty, setDifficulty] = useState<'easy' | 'intermediate' | 'advanced'>('easy');
  const [showExtractedPreview, setShowExtractedPreview] = useState(false);

  // Generation state
  const [isGenerating, setIsGenerating] = useState(false);
  const [genStep, setGenStep] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Saved kits & active kit
  const [studyKits, setStudyKits] = useState<StudyMaterialPackage[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [activeKitId, setActiveKitId] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return parsed[0]?.id || null;
    } catch {
      return null;
    }
  });

  const activeKit = studyKits.find((k) => k.id === activeKitId) || studyKits[0] || null;
  const [outputTab, setOutputTab] = useState<OutputTab>('notes');

  // Flashcards viewer state
  const [cardIndex, setCardIndex] = useState(0);
  const [isCardFlipped, setIsCardFlipped] = useState(false);
  const [flashcardGridView, setFlashcardGridView] = useState(false);
  const [savedDeckNotice, setSavedDeckNotice] = useState(false);

  // Quiz viewer state
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [answerSubmitted, setAnswerSubmitted] = useState(false);
  const [quizScore, setQuizScore] = useState(0);
  const [quizDone, setQuizDone] = useState(false);
  const [quizTimer, setQuizTimer] = useState(0);
  const [showAllQuizAnswers, setShowAllQuizAnswers] = useState(false);

  // Grounded Chat state (stored per kit in localStorage)
  const [chatsByKit, setChatsByKit] = useState<Record<string, StudyChatMessage[]>>(() => {
    try {
      const saved = localStorage.getItem('learnflow_study_chats');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [chatInput, setChatInput] = useState('');
  const [isChatSending, setIsChatSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const activeTimersRef = useRef<number[]>([]);

  const scheduleTimeout = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      activeTimersRef.current = activeTimersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    activeTimersRef.current.push(id);
  };

  useEffect(() => {
    return () => {
      activeTimersRef.current.forEach((id) => window.clearTimeout(id));
      activeTimersRef.current = [];
    };
  }, []);

  const persistKits = (next: StudyMaterialPackage[]) => {
    const bounded = next.slice(0, 12);
    setStudyKits(bounded);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(bounded));
    } catch (e) {
      if (import.meta.env.DEV) console.warn('Could not persist study kits to localStorage:', e);
    }
  };

  const persistChats = (next: Record<string, StudyChatMessage[]>) => {
    setChatsByKit(next);
    try {
      localStorage.setItem('learnflow_study_chats', JSON.stringify(next));
    } catch (e) {
      if (import.meta.env.DEV) console.warn('Could not persist study chats:', e);
    }
  };

  // Reset sub-views when switching kits
  useEffect(() => {
    setCardIndex(0);
    setIsCardFlipped(false);
    setQuizIndex(0);
    setSelectedOpt(null);
    setAnswerSubmitted(false);
    setQuizScore(0);
    setQuizDone(false);
    setQuizTimer(0);
    setSavedDeckNotice(false);
  }, [activeKit?.id]);

  // Quiz timer
  useEffect(() => {
    if (!activeKit || outputTab !== 'quiz' || quizDone || showAllQuizAnswers) return;
    const interval = setInterval(() => setQuizTimer((t) => t + 1), 1000);
    return () => clearInterval(interval);
  }, [activeKit?.id, outputTab, quizDone, showAllQuizAnswers]);

  // Scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatsByKit, activeKit?.id, isChatSending]);

  // 1. Fetch YouTube preview & transcript
  const handleFetchYouTube = async (urlOverride?: string) => {
    const targetUrl = (urlOverride ?? youtubeUrl).trim();
    if (!targetUrl) {
      setErrorMsg('Please paste a YouTube video link first.');
      return null;
    }
    setErrorMsg(null);
    setIsExtractingYt(true);
    try {
      const res = await fetchWithTimeout('/api/study/extract-youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl })
      }, 25000);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to read YouTube video');
      setYtPreview(data);
      if (!customTitle.trim() && data.title) {
        setCustomTitle(data.title);
      }
      setLiveStatus(`Extracted YouTube video: ${data.title}`);
      return data;
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not extract YouTube video.');
      return null;
    } finally {
      setIsExtractingYt(false);
    }
  };

  // 2. Upload & extract Document (PDF, PPT, PPTX, DOCX, TXT)
  const handleDocumentUpload = async (file: File) => {
    setErrorMsg(null);
    setIsExtractingDoc(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetchWithTimeout('/api/study/extract-document', {
        method: 'POST',
        body: formData
      }, 30000);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to extract document text');
      setDocPreview(data);
      if (!customTitle.trim()) {
        setCustomTitle(file.name.replace(/\.[^/.]+$/, ''));
      }
      setLiveStatus(`Extracted ${data.wordCount || 0} words from ${file.name}`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process uploaded document.');
    } finally {
      setIsExtractingDoc(false);
    }
  };

  // 3. Generate complete Study Kit
  const handleGenerateStudyKit = async () => {
    setErrorMsg(null);
    setIsGenerating(true);
    setGenStep(0);
    setLiveStatus('Generating structured notes, flashcards, and quiz...');

    const stepInterval = window.setInterval(() => {
      setGenStep((prev) => (prev < 3 ? prev + 1 : prev));
    }, 1100);

    try {
      let text = '';
      let title = customTitle.trim();
      let sourceMeta: Record<string, string | number | boolean | undefined> = {};
      let pdfBase64: string | undefined;

      if (sourceMode === 'youtube') {
        let yt = ytPreview;
        const requestedId = extractYouTubeId(youtubeUrl.trim());
        const isSameVideo = Boolean(yt && (yt.url === youtubeUrl.trim() || (requestedId && yt.videoId === requestedId)));
        if (!isSameVideo) {
          yt = await handleFetchYouTube();
        }
        if (!yt) {
          setIsGenerating(false);
          window.clearInterval(stepInterval);
          return;
        }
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
          wordCount: yt.wordCount,
          charCount: yt.text.length
        };
      } else if (sourceMode === 'document') {
        if (!docPreview) {
          throw new Error('Please upload a PDF, PPT, PPTX, DOCX, or TXT document first.');
        }
        text = docPreview.text;
        pdfBase64 = docPreview.pdfBase64;
        title = title || docPreview.fileName.replace(/\.[^/.]+$/, '');
        sourceMeta = {
          label: docPreview.fileName,
          fileName: docPreview.fileName,
          fileType: docPreview.fileType,
          wordCount: docPreview.wordCount,
          charCount: docPreview.charCount,
          extractionNote: docPreview.extractionNote
        };
      } else {
        if (!pastedText.trim() || pastedText.trim().length < 20) {
          throw new Error('Please paste at least a short paragraph of study content.');
        }
        text = pastedText.trim();
        title = title || text.split('\n')[0].slice(0, 60) || 'Pasted Study Notes';
        sourceMeta = {
          label: title,
          wordCount: text.split(/\s+/).filter(Boolean).length,
          charCount: text.length
        };
      }

      const res = await fetchWithTimeout('/api/study/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceType: sourceMode,
          text,
          title,
          difficulty,
          sourceMeta,
          pdfBase64
        })
      }, 60000);

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate study kit.');

      const kit: StudyMaterialPackage = data.studyPackage;
      const updatedKits = [kit, ...studyKits];
      persistKits(updatedKits);
      setActiveKitId(kit.id);
      setOutputTab('notes');
      setLiveStatus(`Study kit "${kit.title}" is ready.`);

      const welcomeMsg: StudyChatMessage = {
        id: `chat_init_${Date.now()}`,
        sender: 'ai',
        content: `I have read **"${kit.title}"** (${kit.sourceMeta.wordCount || 0} words analyzed). Ask me anything about this material—I can simplify tricky concepts, give real-world examples, or test you on specific parts!`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      persistChats({
        ...chatsByKit,
        [kit.id]: [welcomeMsg]
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'An error occurred while generating study material.');
    } finally {
      window.clearInterval(stepInterval);
      setIsGenerating(false);
    }
  };

  // Flashcard mastery toggle within kit
  const handleToggleCardMastered = (cardId: string) => {
    if (!activeKit) return;
    const updatedKits = studyKits.map((k) => {
      if (k.id !== activeKit.id) return k;
      return {
        ...k,
        flashcards: k.flashcards.map((c) =>
          c.id === cardId ? { ...c, mastered: !c.mastered } : c
        )
      };
    });
    persistKits(updatedKits);
  };

  // Save generated flashcards into main Revision Cards deck
  const handleSaveToMainFlashcards = () => {
    if (!activeKit || activeKit.flashcards.length === 0) return;
    try {
      const existingRaw = localStorage.getItem('learnflow_flashcards');
      const existing: Array<{ id?: string }> = existingRaw ? JSON.parse(existingRaw) : [];
      const mapped = activeKit.flashcards.map((fc) => ({
        ...fc,
        subject: selectedSubject,
        classLevel,
        chapterTitle: activeKit.title
      }));
      const existingIds = new Set(existing.map((c) => c.id));
      const fresh = mapped.filter((c) => !existingIds.has(c.id));
      localStorage.setItem('learnflow_flashcards', JSON.stringify([...fresh, ...existing]));
      onSyncFlashcardsCount?.(fresh.length);
      setSavedDeckNotice(true);
      setLiveStatus(`Saved ${fresh.length} flashcards to Revision Cards.`);
      scheduleTimeout(() => setSavedDeckNotice(false), 3500);
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to save flashcards to main deck:', e);
    }
  };

  // Quiz handlers
  const handleSubmitQuizOption = () => {
    if (!activeKit || selectedOpt === null || answerSubmitted) return;
    setAnswerSubmitted(true);
    if (selectedOpt === activeKit.quiz[quizIndex]?.correctAnswer) {
      setQuizScore((s) => s + 1);
    }
  };

  const handleNextQuizQuestion = () => {
    if (!activeKit) return;
    if (quizIndex + 1 < activeKit.quiz.length) {
      setQuizIndex((i) => i + 1);
      setSelectedOpt(null);
      setAnswerSubmitted(false);
    } else {
      setQuizDone(true);
      if (onQuizCompleted) {
        onQuizCompleted(quizScore, activeKit.quiz.length, activeKit.title);
      }
      try {
        const savedHistory = localStorage.getItem('learnflow_quiz_history');
        const historyArr = savedHistory ? JSON.parse(savedHistory) : [];
        const newResult = {
          id: `res_studio_${Date.now()}`,
          subject: selectedSubject,
          classLevel,
          chapterTitle: activeKit.title,
          score: quizScore,
          totalQuestions: activeKit.quiz.length,
          timeSpentSeconds: quizTimer,
          completedAt: new Date().toLocaleDateString()
        };
        localStorage.setItem('learnflow_quiz_history', JSON.stringify([newResult, ...historyArr]));
      } catch (e) {
        console.error(e);
      }
    }
  };

  const handleRetryQuiz = () => {
    setQuizIndex(0);
    setSelectedOpt(null);
    setAnswerSubmitted(false);
    setQuizScore(0);
    setQuizDone(false);
    setQuizTimer(0);
  };

  // Grounded Study Chat send
  const handleSendStudyChat = async (questionOverride?: string) => {
    if (!activeKit) return;
    const question = (questionOverride ?? chatInput).trim();
    if (!question || isChatSending) return;

    if (!questionOverride) setChatInput('');
    const currentMsgs = chatsByKit[activeKit.id] || [];
    const userMsg: StudyChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      content: question,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    const nextWithUser = [...currentMsgs, userMsg];
    persistChats({ ...chatsByKit, [activeKit.id]: nextWithUser });
    setIsChatSending(true);

    try {
      const res = await fetchWithTimeout('/api/study/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceText: activeKit.sourceText,
          title: activeKit.title,
          notesOverview: activeKit.notes.overview,
          messages: currentMsgs.map((m) => ({
            role: m.sender === 'user' ? 'user' : 'model',
            content: m.content
          })),
          question
        })
      }, 45000);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chat request failed');

      const aiMsg: StudyChatMessage = {
        id: `a_${Date.now()}`,
        sender: 'ai',
        content: data.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      persistChats({ ...chatsByKit, [activeKit.id]: [...nextWithUser, aiMsg] });
    } catch (err: unknown) {
      const errMsg: StudyChatMessage = {
        id: `e_${Date.now()}`,
        sender: 'ai',
        content: `⚠️ Could not answer right now: ${err instanceof Error ? err.message : 'Network error'}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      persistChats({ ...chatsByKit, [activeKit.id]: [...nextWithUser, errMsg] });
    } finally {
      setIsChatSending(false);
    }
  };

  // Print / Export PDF Notes safely without document.write or inline scripts
  const handlePrintNotesPDF = () => {
    if (!activeKit) return;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(activeKit.title)} - LearnFlow Study Notes</title>
  <style>
    body { font-family: 'Segoe UI', Roboto, Arial, sans-serif; color: #0f172a; max-width: 820px; margin: 0 auto; padding: 36px; line-height: 1.6; }
    .header { border-bottom: 3px solid #001736; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: center; }
    .logo { font-size: 22px; font-weight: 800; color: #001736; }
    .badge { background: #fff3ed; color: #fe6a34; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; border: 1px solid #fed7aa; }
    h1 { font-size: 24px; margin: 0 0 8px 0; color: #001736; }
    .meta { font-size: 12px; color: #64748b; margin-bottom: 24px; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px; margin-bottom: 18px; }
    .box h2 { font-size: 15px; color: #001736; margin: 0 0 10px 0; text-transform: uppercase; letter-spacing: 0.4px; }
    .preline { white-space: pre-line; }
    .analogy { background: #eef2ff; border-left: 3px solid #4f46e5; padding: 10px 12px; margin-top: 10px; font-size: 13px; border-radius: 4px; }
    ul { margin: 8px 0 0 0; padding-left: 20px; }
    li { margin-bottom: 6px; }
    .glossary-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .glossary-item { background: white; border: 1px solid #e2e8f0; padding: 10px; border-radius: 8px; font-size: 13px; }
    @media print { body { padding: 16px; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo">LearnFlow AI Study Studio</div>
    <div class="badge">${escapeHtml(activeKit.sourceType.toUpperCase())} STUDY GUIDE</div>
  </div>
  <h1>${escapeHtml(activeKit.title)}</h1>
  <div class="meta">Source: ${escapeHtml(activeKit.sourceMeta.label)} • Generated ${escapeHtml(activeKit.createdAt)}</div>
  <section class="box">
    <h2>Overview</h2>
    <p class="preline">${escapeHtml(activeKit.notes.overview)}</p>
  </section>
  ${activeKit.notes.keyTakeaways.length > 0 ? `
  <section class="box">
    <h2>Key Takeaways</h2>
    <ul>${activeKit.notes.keyTakeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
  </section>` : ''}
  ${activeKit.notes.sections.map((sec) => `
  <section class="box">
    <h2>${escapeHtml(sec.heading)}</h2>
    <p>${escapeHtml(sec.explanation)}</p>
    ${sec.bulletPoints?.length ? `<ul>${sec.bulletPoints.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
    ${sec.analogyOrExample ? `<div class="analogy"><strong>Example / Analogy:</strong> ${escapeHtml(sec.analogyOrExample)}</div>` : ''}
  </section>`).join('')}
  ${activeKit.notes.formulasOrRules.length > 0 ? `
  <section class="box">
    <h2>Formulas, Equations &amp; Core Rules</h2>
    <ul>${activeKit.notes.formulasOrRules.map((f) => `<li><strong>${escapeHtml(f.name)}:</strong> <code>${escapeHtml(f.expression)}</code> — ${escapeHtml(f.usage)}</li>`).join('')}</ul>
  </section>` : ''}
  ${activeKit.notes.glossary.length > 0 ? `
  <section class="box">
    <h2>Key Terms &amp; Glossary</h2>
    <div class="glossary-grid">
      ${activeKit.notes.glossary.map((g) => `<div class="glossary-item"><strong>${escapeHtml(g.term)}:</strong> ${escapeHtml(g.definition)}</div>`).join('')}
    </div>
  </section>` : ''}
  ${activeKit.notes.quickRevisionCheatSheet ? `
  <section class="box">
    <h2>2-Minute Quick Revision Cheat Sheet</h2>
    <p class="preline">${escapeHtml(activeKit.notes.quickRevisionCheatSheet)}</p>
  </section>` : ''}
</body>
</html>`;
    printHtmlSafely(html);
  };

  const handleCopyNotesMarkdown = () => {
    if (!activeKit) return;
    const md = [
      `# ${activeKit.title}`,
      '',
      '## Overview',
      activeKit.notes.overview,
      '',
      '## Key Takeaways',
      ...activeKit.notes.keyTakeaways.map((t) => `- ${t}`),
      '',
      ...activeKit.notes.sections.flatMap((s) => [
        `## ${s.heading}`,
        s.explanation,
        ...s.bulletPoints.map((b) => `- ${b}`),
        s.analogyOrExample ? `> Example: ${s.analogyOrExample}` : '',
        ''
      ]),
      ...(activeKit.notes.formulasOrRules.length > 0
        ? [
            '## Formulas & Core Rules',
            ...activeKit.notes.formulasOrRules.map((f) => `- **${f.name}**: \`${f.expression}\` — ${f.usage}`),
            ''
          ]
        : []),
      ...(activeKit.notes.glossary.length > 0
        ? ['## Glossary', ...activeKit.notes.glossary.map((g) => `- **${g.term}**: ${g.definition}`), '']
        : []),
      ...(activeKit.notes.quickRevisionCheatSheet
        ? ['## Quick Revision Cheat Sheet', activeKit.notes.quickRevisionCheatSheet]
        : [])
    ].join('\n');
    navigator.clipboard.writeText(md);
    setCopiedId('notes');
    setLiveStatus('Copied structured notes as Markdown.');
    scheduleTimeout(() => setCopiedId(null), 2000);
  };

  const handleDeleteKit = (id: string) => {
    const remaining = studyKits.filter((k) => k.id !== id);
    persistKits(remaining);
    const nextChats = { ...chatsByKit };
    delete nextChats[id];
    persistChats(nextChats);
    if (activeKitId === id) {
      setActiveKitId(remaining[0]?.id || null);
    }
    setLiveStatus('Deleted study kit.');
  };

  const activeChatMessages = activeKit ? chatsByKit[activeKit.id] || [] : [];
  const generationStages = [
    'Extracting & cleaning educational content...',
    'Structuring easy-to-understand study notes...',
    'Creating active-recall flashcards & MCQ quiz...',
    'Finalizing grounded AI study assistant...'
  ];

  // Clean inline markdown renderer (headings, bullets, bold, inline code)
  const renderInlineTokens = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={idx} className="font-bold text-primary">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={idx} className="px-1.5 py-0.5 rounded bg-surface-container font-mono text-[11px] text-indigo-800">
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={idx}>{part}</span>;
    });
  };

  const renderFormattedText = (text: string) => {
    const lines = text.split('\n');
    const nodes: React.ReactNode[] = [];
    let listBuffer: string[] = [];

    const flushList = (keyBase: number) => {
      if (listBuffer.length === 0) return;
      nodes.push(
        <ul key={`ul_${keyBase}`} className="list-disc pl-5 space-y-1 my-1.5">
          {listBuffer.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInlineTokens(item)}
            </li>
          ))}
        </ul>
      );
      listBuffer = [];
    };

    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (/^[-*•]\s+/.test(trimmed)) {
        listBuffer.push(trimmed.replace(/^[-*•]\s+/, ''));
        return;
      }
      flushList(i);
      if (trimmed === '') {
        nodes.push(<div key={i} className="h-2" aria-hidden="true" />);
      } else if (trimmed.startsWith('### ')) {
        nodes.push(
          <h5 key={i} className="text-xs font-extrabold text-primary mt-2 mb-1">
            {renderInlineTokens(trimmed.slice(4))}
          </h5>
        );
      } else if (trimmed.startsWith('## ')) {
        nodes.push(
          <h4 key={i} className="text-sm font-extrabold text-primary mt-2 mb-1">
            {renderInlineTokens(trimmed.slice(3))}
          </h4>
        );
      } else {
        nodes.push(
          <p key={i} className="mb-1.5 last:mb-0 leading-relaxed">
            {renderInlineTokens(line)}
          </p>
        );
      }
    });
    flushList(lines.length);
    return nodes;
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatus}
      </div>
      {/* HERO HEADER */}
      <div className="bg-gradient-to-r from-[#001736] via-[#0c2d59] to-[#005761] rounded-2xl p-6 md:p-7 text-white shadow-lg relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-56 h-56 bg-[#fe6a34]/20 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-[11px] font-bold tracking-wide text-amber-200">
              <Sparkles className="w-3.5 h-3.5 text-[#fe6a34]" />
              <span>AI STUDY CONTENT TRANSFORMER</span>
            </div>
            <h2 className="text-2xl md:text-3xl font-extrabold font-display tracking-tight">
              AI Study Studio
            </h2>
            <p className="text-xs md:text-sm text-white/80 max-w-2xl leading-relaxed">
              Turn any <strong>YouTube video</strong>, <strong>PDF / PPT / DOCX document</strong>, or <strong>pasted notes</strong> into structured notes, revision flashcards, MCQ quizzes with explanations, and an AI chat grounded in your material.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-mono">
            <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 flex items-center gap-1.5">
              <Youtube className="w-3.5 h-3.5 text-rose-300" /> YouTube Links
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 flex items-center gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-300" /> PDF • PPT • DOCX
            </span>
            <span className="px-3 py-1.5 rounded-lg bg-white/10 border border-white/15 flex items-center gap-1.5">
              <Brain className="w-3.5 h-3.5 text-amber-300" /> Notes • Cards • Quiz • Chat
            </span>
          </div>
        </div>
      </div>

      {/* INPUT SOURCE BUILDER CARD */}
      <div className="bg-white border border-card-border rounded-2xl p-5 md:p-6 shadow-xs space-y-5">
        {/* Source Type Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-card-border pb-4">
          <div role="tablist" aria-label="Study content source type" className="flex flex-wrap gap-2">
            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'youtube'}
              onClick={() => { setSourceMode('youtube'); setErrorMsg(null); }}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                sourceMode === 'youtube'
                  ? 'bg-[#001736] text-white shadow-sm'
                  : 'bg-surface-container-low text-charcoal/70 hover:bg-surface-container'
              }`}
              id="studio_tab_youtube"
            >
              <Youtube className={`w-4 h-4 ${sourceMode === 'youtube' ? 'text-rose-400' : 'text-rose-500'}`} aria-hidden="true" />
              <span>YouTube Video Link</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'document'}
              onClick={() => { setSourceMode('document'); setErrorMsg(null); }}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                sourceMode === 'document'
                  ? 'bg-[#001736] text-white shadow-sm'
                  : 'bg-surface-container-low text-charcoal/70 hover:bg-surface-container'
              }`}
              id="studio_tab_document"
            >
              <Upload className={`w-4 h-4 ${sourceMode === 'document' ? 'text-cyan-300' : 'text-indigo-600'}`} aria-hidden="true" />
              <span>Upload Document (PDF, PPT, DOCX)</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={sourceMode === 'text'}
              onClick={() => { setSourceMode('text'); setErrorMsg(null); }}
              className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                sourceMode === 'text'
                  ? 'bg-[#001736] text-white shadow-sm'
                  : 'bg-surface-container-low text-charcoal/70 hover:bg-surface-container'
              }`}
              id="studio_tab_text"
            >
              <FileText className={`w-4 h-4 ${sourceMode === 'text' ? 'text-amber-300' : 'text-amber-600'}`} aria-hidden="true" />
              <span>Paste Study Content</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="studio_select_difficulty" className="text-[11px] font-bold text-charcoal/70 uppercase font-mono">Depth:</label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'easy' | 'intermediate' | 'advanced')}
              className="text-xs font-bold border border-card-border rounded-lg px-3 py-2 bg-surface-container-low text-primary focus:outline-hidden focus:border-primary"
              id="studio_select_difficulty"
            >
              <option value="easy">Easy to Understand</option>
              <option value="intermediate">Intermediate (Exam Prep)</option>
              <option value="advanced">Advanced (Deep Dive)</option>
            </select>
          </div>
        </div>

        {/* MODE 1: YOUTUBE LINK */}
        {sourceMode === 'youtube' && (
          <div role="tabpanel" aria-labelledby="studio_tab_youtube" className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Youtube className="w-4 h-4 text-rose-500 absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="url"
                  aria-label="YouTube video link"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="Paste YouTube video URL (e.g. https://www.youtube.com/watch?v=... or https://youtu.be/...)"
                  className="w-full pl-10 pr-4 py-3 text-xs border border-card-border rounded-xl bg-surface-container-low focus:bg-white focus:border-primary focus:outline-hidden font-medium"
                  id="studio_input_youtube"
                />
              </div>
              <button
                type="button"
                onClick={() => handleFetchYouTube()}
                disabled={isExtractingYt || !youtubeUrl.trim()}
                className="px-4 py-3 rounded-xl border border-primary/20 bg-primary/5 hover:bg-primary/10 text-primary text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer shrink-0"
              >
                {isExtractingYt ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                <span>Preview Video</span>
              </button>
            </div>

            {/* Quick sample links */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="text-charcoal/50 font-semibold">Try sample lecture:</span>
              {SAMPLE_YOUTUBE_LINKS.map((sample) => (
                <button
                  key={sample.url}
                  type="button"
                  onClick={() => {
                    setYoutubeUrl(sample.url);
                    handleFetchYouTube(sample.url);
                  }}
                  className="px-2.5 py-1 rounded-full bg-surface-container-low hover:bg-primary/5 border border-card-border text-primary font-semibold transition-all cursor-pointer"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            {ytPreview && (
              <div className="p-4 rounded-xl bg-surface-container-low border border-card-border flex flex-col sm:flex-row gap-4 items-start">
                <img
                  src={ytPreview.thumbnail}
                  alt={`Thumbnail for ${ytPreview.title}`}
                  loading="lazy"
                  decoding="async"
                  className="w-full sm:w-44 h-28 object-cover rounded-lg border border-card-border shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        ytPreview.transcriptAvailable
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {ytPreview.transcriptAvailable
                        ? '✓ Full Transcript Extracted'
                        : 'ℹ Title & Description Context'}
                    </span>
                    <span className="text-[11px] font-mono text-charcoal/50">
                      {ytPreview.wordCount} words
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-primary truncate">{ytPreview.title}</h3>
                  <p className="text-xs text-charcoal/60">Channel: {ytPreview.author}</p>
                  {ytPreview.extractionNote && (
                    <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      {ytPreview.extractionNote}
                    </p>
                  )}
                  <button
                    type="button"
                    aria-expanded={showExtractedPreview}
                    onClick={() => setShowExtractedPreview((v) => !v)}
                    className="text-[11px] font-bold text-indigo-600 hover:underline cursor-pointer"
                  >
                    {showExtractedPreview ? 'Hide extracted transcript' : 'View extracted transcript'}
                  </button>
                  {showExtractedPreview && (
                    <pre className="mt-2 max-h-40 overflow-y-auto text-[11px] text-charcoal/80 bg-white p-3 rounded-lg border border-card-border whitespace-pre-wrap font-sans">
                      {ytPreview.text.slice(0, 3500)}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* MODE 2: UPLOAD DOCUMENT (PDF, PPT, PPTX, DOCX) */}
        {sourceMode === 'document' && (
          <div role="tabpanel" aria-labelledby="studio_tab_document" className="space-y-4">
            <div
              role="button"
              tabIndex={0}
              aria-label="Upload educational document (PDF, PPT, PPTX, DOCX, TXT, MD, CSV)"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (e.dataTransfer.files?.[0]) handleDocumentUpload(e.dataTransfer.files[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer ${
                dragActive
                  ? 'border-[#fe6a34] bg-[#fe6a34]/5'
                  : 'border-card-border bg-surface-container-low hover:border-primary/40 hover:bg-surface-container/50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                tabIndex={-1}
                aria-hidden="true"
                accept=".pdf,.ppt,.pptx,.docx,.txt,.md,.csv"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.[0]) handleDocumentUpload(e.target.files[0]);
                }}
                id="studio_input_file"
              />
              {isExtractingDoc ? (
                <div role="status" aria-live="polite" className="flex flex-col items-center gap-2">
                  <Loader2 className="w-8 h-8 text-[#fe6a34] animate-spin" aria-hidden="true" />
                  <p className="text-xs font-bold text-primary">Parsing document content...</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                    <Upload className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-bold text-primary">
                    Drop your educational document here, or click to browse
                  </p>
                  <p className="text-xs text-charcoal/55">
                    Supports <strong>PDF</strong>, <strong>PPT / PPTX</strong> (slides + speaker notes), <strong>DOCX</strong>, and <strong>TXT / MD / CSV</strong> (up to 25 MB)
                  </p>
                </div>
              )}
            </div>

            {docPreview && (
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span className="text-xs font-bold text-primary">{docPreview.fileName}</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[10px] font-mono font-bold text-emerald-700">
                      {docPreview.fileType}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-mono text-charcoal/70">
                    {docPreview.pageOrSlideCount ? (
                      <span>
                        {docPreview.pageOrSlideCount}{' '}
                        {docPreview.fileType.includes('PPT') ? 'slides' : 'pages'}
                      </span>
                    ) : null}
                    <span>{docPreview.wordCount.toLocaleString()} words extracted</span>
                    <button
                      type="button"
                      aria-expanded={showExtractedPreview}
                      onClick={() => setShowExtractedPreview((v) => !v)}
                      className="text-indigo-600 font-bold hover:underline cursor-pointer"
                    >
                      {showExtractedPreview ? 'Hide Text' : 'Preview Text'}
                    </button>
                  </div>
                </div>
                {docPreview.extractionNote && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    {docPreview.extractionNote}
                  </p>
                )}
                {showExtractedPreview && (
                  <pre className="max-h-44 overflow-y-auto text-[11px] text-charcoal/80 bg-white p-3 rounded-lg border border-card-border whitespace-pre-wrap font-sans">
                    {docPreview.text.slice(0, 4000)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {/* MODE 3: PASTE STUDY CONTENT */}
        {sourceMode === 'text' && (
          <div role="tabpanel" aria-labelledby="studio_tab_text" className="space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="studio_input_textarea" className="text-xs font-bold text-primary">
                Paste lecture notes, textbook excerpts, or study material:
              </label>
              <button
                type="button"
                onClick={() => {
                  setPastedText(SAMPLE_LECTURE_TEXT);
                  if (!customTitle.trim()) setCustomTitle('Photosynthesis & Light Reactions');
                }}
                className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-200 cursor-pointer"
              >
                Load Sample Lecture Notes
              </button>
            </div>
            <textarea
              rows={7}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="Paste any article, chapter text, lecture transcript, or study notes here..."
              className="w-full p-3.5 text-xs border border-card-border rounded-xl bg-surface-container-low focus:bg-white focus:border-primary focus:outline-hidden leading-relaxed"
              id="studio_input_textarea"
            />
            <div className="flex justify-between text-[11px] font-mono text-charcoal/50">
              <span>{pastedText.trim() ? pastedText.trim().split(/\s+/).length : 0} words</span>
              <span>{pastedText.length.toLocaleString()} characters</span>
            </div>
          </div>
        )}

        {/* Optional Title + Generate Button Row */}
        <div className="flex flex-col md:flex-row gap-3 pt-2 border-t border-card-border/70">
          <input
            type="text"
            aria-label="Optional study kit title"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Optional study kit title (auto-detected if left blank)"
            className="flex-1 px-4 py-3 text-xs border border-card-border rounded-xl bg-surface-container-low focus:bg-white focus:border-primary focus:outline-hidden font-medium"
            id="studio_input_title"
          />

          <button
            type="button"
            aria-busy={isGenerating}
            onClick={handleGenerateStudyKit}
            disabled={isGenerating}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#fe6a34] to-[#e05623] hover:from-[#e05623] hover:to-[#c94718] text-white font-extrabold text-xs md:text-sm shadow-md shadow-[#fe6a34]/25 flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-all"
            id="studio_btn_generate"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>{generationStages[genStep]}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Generate Notes, Flashcards & Quiz</span>
              </>
            )}
          </button>
        </div>

        {errorMsg && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* SAVED STUDY KITS BAR */}
      {studyKits.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-[11px] font-bold font-mono text-charcoal/50 uppercase shrink-0 flex items-center gap-1">
            <FolderOpen className="w-3.5 h-3.5" /> Study Kits ({studyKits.length}):
          </span>
          {studyKits.map((kit) => {
            const isSelected = activeKit?.id === kit.id;
            return (
              <div
                key={kit.id}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold shrink-0 transition-all ${
                  isSelected
                    ? 'bg-[#001736] text-white border-[#001736] shadow-xs'
                    : 'bg-white text-charcoal/75 border-card-border hover:border-primary/40'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setActiveKitId(kit.id)}
                  className="flex items-center gap-1.5 cursor-pointer max-w-[210px] truncate"
                >
                  {kit.sourceType === 'youtube' ? (
                    <Youtube className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : kit.sourceType === 'document' ? (
                    <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span className="truncate">{kit.title}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete study kit ${kit.title}`}
                  onClick={() => handleDeleteKit(kit.id)}
                  className={`p-0.5 rounded hover:text-rose-400 cursor-pointer ${
                    isSelected ? 'text-white/70' : 'text-charcoal/50'
                  }`}
                  title="Delete study kit"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ACTIVE STUDY KIT WORKSPACE */}
      {activeKit ? (
        <div className="bg-white border border-card-border rounded-2xl shadow-xs overflow-hidden">
          {/* Kit Header & 4-Tab Bar */}
          <div className="border-b border-card-border bg-surface-container-low/70 px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary">
                  {activeKit.sourceType}
                </span>
                <span className="text-[11px] font-mono text-charcoal/55">
                  {activeKit.sourceMeta.wordCount?.toLocaleString() || 0} words • {activeKit.flashcards.length} cards • {activeKit.quiz.length} MCQs
                </span>
                {activeKit.isMock && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                    Local Parser Mode
                  </span>
                )}
              </div>
              <h3 className="text-lg font-extrabold text-primary truncate">{activeKit.title}</h3>
              {activeKit.sourceMeta.extractionNote && (
                <p className="text-[11px] text-amber-700">{activeKit.sourceMeta.extractionNote}</p>
              )}
            </div>

            <div role="tablist" aria-label="Study kit output views" className="flex flex-wrap gap-1.5 bg-white p-1.5 rounded-xl border border-card-border shrink-0">
              <button
                type="button"
                role="tab"
                aria-selected={outputTab === 'notes'}
                onClick={() => setOutputTab('notes')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  outputTab === 'notes'
                    ? 'bg-[#001736] text-white'
                    : 'text-charcoal/70 hover:text-primary'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Structured Notes</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outputTab === 'flashcards'}
                onClick={() => setOutputTab('flashcards')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  outputTab === 'flashcards'
                    ? 'bg-[#001736] text-white'
                    : 'text-charcoal/70 hover:text-primary'
                }`}
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Flashcards ({activeKit.flashcards.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outputTab === 'quiz'}
                onClick={() => setOutputTab('quiz')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  outputTab === 'quiz'
                    ? 'bg-[#001736] text-white'
                    : 'text-charcoal/70 hover:text-primary'
                }`}
              >
                <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                <span>MCQ Quiz ({activeKit.quiz.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={outputTab === 'chat'}
                onClick={() => setOutputTab('chat')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  outputTab === 'chat'
                    ? 'bg-[#fe6a34] text-white'
                    : 'text-charcoal/70 hover:text-primary'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>AI Study Chat</span>
              </button>
            </div>
          </div>

          <div className="p-5 md:p-7">
            {/* TAB 1: STRUCTURED NOTES */}
            {outputTab === 'notes' && (
              <div role="tabpanel" aria-label="Structured Notes" className="space-y-6 animate-fade-in">
                {/* Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <VoiceAssistant
                      textToSpeak={`${activeKit.title}. ${activeKit.notes.overview}`}
                    />
                    <span className="text-xs text-charcoal/55">Listen to overview</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyNotesMarkdown}
                      className="px-3.5 py-2 rounded-xl border border-card-border bg-surface-container-low hover:bg-surface-container text-xs font-bold text-primary flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === 'notes' ? <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>{copiedId === 'notes' ? 'Copied!' : 'Copy Markdown'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintNotesPDF}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Export PDF Notes</span>
                    </button>
                  </div>
                </div>

                {/* Overview */}
                <div className="p-5 rounded-2xl bg-indigo-50/60 border border-indigo-200/80 space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    Easy-to-Understand Overview
                  </h4>
                  <p className="text-sm text-charcoal/85 leading-relaxed whitespace-pre-line">
                    {activeKit.notes.overview}
                  </p>
                </div>

                {/* Key Takeaways */}
                {activeKit.notes.keyTakeaways.length > 0 && (
                  <div className="p-5 rounded-2xl bg-emerald-50/50 border border-emerald-200/80 space-y-3">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                      Key Takeaways
                    </h4>
                    <ul className="space-y-2">
                      {activeKit.notes.keyTakeaways.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 text-xs md:text-sm text-charcoal/85">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Concept Sections */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {activeKit.notes.sections.map((sec, idx) => (
                    <div
                      key={idx}
                      className="p-5 rounded-2xl bg-surface-container-low border border-card-border space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <h5 className="text-sm font-extrabold text-primary">
                            {idx + 1}. {sec.heading}
                          </h5>
                          <button
                            onClick={() => {
                              setOutputTab('chat');
                              handleSendStudyChat(`Explain "${sec.heading}" in even simpler words with an example.`);
                            }}
                            className="text-[10px] font-bold text-[#fe6a34] hover:underline shrink-0 cursor-pointer"
                          >
                            Ask AI →
                          </button>
                        </div>
                        <p className="text-xs text-charcoal/80 leading-relaxed">{sec.explanation}</p>
                        {sec.bulletPoints?.length > 0 && (
                          <ul className="space-y-1.5 pt-1">
                            {sec.bulletPoints.map((b, bIdx) => (
                              <li key={bIdx} className="text-xs text-charcoal/75 flex items-start gap-2">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#fe6a34] mt-1.5 shrink-0" />
                                <span>{b}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {sec.analogyOrExample && (
                        <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs text-indigo-900 flex items-start gap-2 mt-2">
                          <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                          <div>
                            <strong className="font-bold">Example / Analogy: </strong>
                            {sec.analogyOrExample}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Glossary & Formulas */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {activeKit.notes.glossary.length > 0 && (
                    <div className="p-5 rounded-2xl border border-card-border bg-white space-y-3">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-primary">
                        Important Terms & Glossary
                      </h4>
                      <div className="space-y-2.5">
                        {activeKit.notes.glossary.map((g, i) => (
                          <div key={i} className="p-3 rounded-xl bg-surface-container-low border border-card-border/70">
                            <div className="text-xs font-bold text-primary">{g.term}</div>
                            <div className="text-xs text-charcoal/75 mt-0.5">{g.definition}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeKit.notes.formulasOrRules.length > 0 && (
                    <div className="p-5 rounded-2xl border border-card-border bg-white space-y-3">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-primary">
                        Formulas, Equations &amp; Core Rules
                      </h4>
                      <div className="space-y-2.5">
                        {activeKit.notes.formulasOrRules.map((f, i) => (
                          <div key={i} className="p-3 rounded-xl bg-purple-50/70 border border-purple-200/70 space-y-1">
                            <div className="text-xs font-bold text-purple-900">{f.name}</div>
                            <div className="font-mono text-xs bg-white px-2.5 py-1.5 rounded-lg border border-purple-200 text-purple-800">
                              {f.expression}
                            </div>
                            <div className="text-[11px] text-charcoal/70">{f.usage}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 2-Minute Quick Revision Cheat Sheet */}
                {activeKit.notes.quickRevisionCheatSheet && (
                  <div className="p-5 rounded-2xl border border-amber-200/90 bg-amber-50/50 space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-600" aria-hidden="true" />
                      2-Minute Quick Revision Cheat Sheet
                    </h4>
                    <div className="text-xs text-charcoal/85 space-y-1">
                      {renderFormattedText(activeKit.notes.quickRevisionCheatSheet)}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: AI FLASHCARDS */}
            {outputTab === 'flashcards' && (
              <div role="tabpanel" aria-label="AI Flashcards" className="space-y-6 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-extrabold text-primary">
                      Active-Recall Revision Deck ({activeKit.flashcards.filter((c) => c.mastered).length}/{activeKit.flashcards.length} Mastered)
                    </h4>
                    <p className="text-xs text-charcoal/60">
                      Click or press Enter/Space on any card to flip between question and answer.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={flashcardGridView}
                      onClick={() => setFlashcardGridView((v) => !v)}
                      className="px-3.5 py-2 rounded-xl border border-card-border bg-surface-container-low text-xs font-bold text-primary flex items-center gap-1.5 cursor-pointer"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{flashcardGridView ? 'Single Card View' : 'View All Cards'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveToMainFlashcards}
                      className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-light text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{savedDeckNotice ? 'Saved to Revision Cards!' : 'Save to Revision Cards'}</span>
                    </button>
                  </div>
                </div>

                {activeKit.flashcards.length === 0 ? (
                  <p className="text-xs text-charcoal/60 py-8 text-center">No flashcards generated.</p>
                ) : flashcardGridView ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeKit.flashcards.map((fc, idx) => (
                      <div key={fc.id} className="p-4 rounded-2xl border border-card-border bg-surface-container-low space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                            #{idx + 1} • {fc.concept}
                          </span>
                          <button
                            type="button"
                            aria-pressed={!!fc.mastered}
                            onClick={() => handleToggleCardMastered(fc.id)}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full cursor-pointer ${
                              fc.mastered ? 'bg-emerald-100 text-emerald-700' : 'bg-white border border-card-border text-charcoal/60'
                            }`}
                          >
                            {fc.mastered ? '✓ Mastered' : 'Mark Got It'}
                          </button>
                        </div>
                        <p className="text-xs font-bold text-primary">{fc.frontQuestion}</p>
                        <p className="text-xs text-charcoal/80 bg-white p-3 rounded-xl border border-card-border/70">
                          {fc.backAnswer}
                        </p>
                        {fc.memoryTrick && (
                          <p className="text-[11px] text-indigo-700">💡 {fc.memoryTrick}</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  (() => {
                    const card = activeKit.flashcards[cardIndex] || activeKit.flashcards[0];
                    return (
                      <div className="max-w-3xl mx-auto space-y-4">
                        {/* Sibling toolbar keeps VoiceAssistant outside the role="button" flip card */}
                        <div className="flex items-center justify-between gap-2 px-1">
                          <span className="text-xs font-bold text-charcoal/70">
                            Card {cardIndex + 1} of {activeKit.flashcards.length} • {card.concept}
                          </span>
                          <VoiceAssistant
                            textToSpeak={isCardFlipped ? card.backAnswer : card.frontQuestion}
                          />
                        </div>

                        <div
                          role="button"
                          tabIndex={0}
                          aria-pressed={isCardFlipped}
                          aria-label={`Flashcard ${cardIndex + 1} of ${activeKit.flashcards.length}: ${card.concept}. ${isCardFlipped ? 'Showing answer' : 'Showing question'}. Press Enter or Space to flip.`}
                          onClick={() => setIsCardFlipped((f) => !f)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setIsCardFlipped((f) => !f);
                            }
                          }}
                          className={`min-h-[300px] rounded-3xl p-6 sm:p-8 border-2 cursor-pointer transition-all flex flex-col justify-between shadow-lg ${
                            isCardFlipped
                              ? 'bg-gradient-to-br from-[#1e1b4b] to-[#312e81] border-purple-400/50 text-white'
                              : 'bg-gradient-to-br from-[#001736] to-[#0f294d] border-indigo-400/40 text-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-3 py-1 rounded-full bg-white/10 text-[11px] font-bold">
                              {card.concept}
                            </span>
                            <span className="px-2.5 py-1 rounded-full bg-white/10 text-[10px] font-mono">
                              {isCardFlipped ? 'ANSWER' : 'QUESTION'}
                            </span>
                          </div>

                          <div className="my-auto py-6 text-center space-y-3">
                            {!isCardFlipped ? (
                              <>
                                <h4 className="text-lg sm:text-xl font-extrabold leading-relaxed">
                                  {card.frontQuestion}
                                </h4>
                                <p className="text-xs text-white/60">Click card to flip for answer</p>
                              </>
                            ) : (
                              <div className="space-y-3 text-left max-w-xl mx-auto">
                                <p className="text-sm sm:text-base leading-relaxed whitespace-pre-line">
                                  {card.backAnswer}
                                </p>
                                {card.formulaOrEquation && (
                                  <div className="p-2.5 rounded-xl bg-white/10 font-mono text-xs text-cyan-200">
                                    {card.formulaOrEquation}
                                  </div>
                                )}
                                {card.memoryTrick && (
                                  <div className="p-2.5 rounded-xl bg-amber-400/15 border border-amber-300/30 text-xs text-amber-100">
                                    <strong>💡 Memory Trick:</strong> {card.memoryTrick}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-white/65 border-t border-white/10 pt-3">
                            <span>{card.mastered ? '✓ Mastered' : '• Review Pending'}</span>
                            <span className="flex items-center gap-1">
                              <RotateCw className="w-3 h-3" aria-hidden="true" /> Flip card
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setIsCardFlipped(false);
                              setCardIndex((i) => (i - 1 + activeKit.flashcards.length) % activeKit.flashcards.length);
                            }}
                            className="px-4 py-2.5 rounded-xl border border-card-border bg-surface-container-low text-xs font-bold text-primary flex items-center gap-1 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Previous
                          </button>

                          <button
                            type="button"
                            aria-pressed={!!card.mastered}
                            onClick={() => handleToggleCardMastered(card.id)}
                            className={`px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                              card.mastered
                                ? 'bg-emerald-600 text-white'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            <span>{card.mastered ? 'Mastered!' : 'Mark Got It'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setIsCardFlipped(false);
                              setCardIndex((i) => (i + 1) % activeKit.flashcards.length);
                            }}
                            className="px-4 py-2.5 rounded-xl border border-card-border bg-surface-container-low text-xs font-bold text-primary flex items-center gap-1 cursor-pointer"
                          >
                            Next <ChevronRight className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {/* TAB 3: MCQ QUIZ WITH ANSWERS & EXPLANATIONS */}
            {outputTab === 'quiz' && (
              <div role="tabpanel" aria-label="MCQ Knowledge Check" className="space-y-6 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <h4 className="text-sm font-extrabold text-primary">
                      MCQ Knowledge Check
                    </h4>
                    {!showAllQuizAnswers && !quizDone && (
                      <span className="text-xs font-mono text-charcoal/60 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#fe6a34]" aria-hidden="true" />
                        {Math.floor(quizTimer / 60)}m {quizTimer % 60}s
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-pressed={showAllQuizAnswers}
                    onClick={() => setShowAllQuizAnswers((v) => !v)}
                    className="px-3.5 py-2 rounded-xl border border-card-border bg-surface-container-low text-xs font-bold text-primary flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{showAllQuizAnswers ? 'Interactive Quiz Mode' : 'Show All Answers & Explanations'}</span>
                  </button>
                </div>

                {showAllQuizAnswers ? (
                  <div className="space-y-4">
                    {activeKit.quiz.map((q, qIdx) => (
                      <div key={q.id} className="p-5 rounded-2xl border border-card-border bg-surface-container-low space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <h5 className="text-sm font-bold text-primary whitespace-pre-line">
                            Q{qIdx + 1}. {q.question}
                          </h5>
                          {q.difficulty && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white border border-card-border text-charcoal/60 shrink-0">
                              {q.difficulty}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, oIdx) => (
                            <div
                              key={oIdx}
                              className={`p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                                oIdx === q.correctAnswer
                                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                                  : 'bg-white border-card-border text-charcoal/70'
                              }`}
                            >
                              <span className="font-mono font-bold">{String.fromCharCode(65 + oIdx)}.</span>
                              <span>{opt}</span>
                              {oIdx === q.correctAnswer && <CheckCircle2 className="w-4 h-4 text-emerald-600 ml-auto shrink-0" />}
                            </div>
                          ))}
                        </div>
                        <div className="p-3 rounded-xl bg-white border border-indigo-100 text-xs text-charcoal/80">
                          <strong className="text-indigo-700">Explanation: </strong>
                          {q.explanation}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : quizDone ? (
                  <div role="status" aria-live="polite" className="max-w-lg mx-auto text-center p-8 rounded-2xl bg-surface-container-low border border-card-border space-y-5">
                    <div className="w-14 h-14 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
                      <Award className="w-8 h-8" aria-hidden="true" />
                    </div>
                    <h4 className="text-xl font-extrabold text-primary">Quiz Complete!</h4>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="bg-white p-3 rounded-xl border border-card-border">
                        <span className="text-[11px] text-charcoal/55 block">Score</span>
                        <span className="text-xl font-extrabold text-primary">{quizScore}/{activeKit.quiz.length}</span>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-card-border">
                        <span className="text-[11px] text-charcoal/55 block">Accuracy</span>
                        <span className="text-xl font-extrabold text-emerald-600">
                          {Math.round((quizScore / Math.max(1, activeKit.quiz.length)) * 100)}%
                        </span>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-card-border">
                        <span className="text-[11px] text-charcoal/55 block">Time</span>
                        <span className="text-xl font-extrabold text-indigo-600">
                          {Math.floor(quizTimer / 60)}m {quizTimer % 60}s
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-center gap-3">
                      <button
                        type="button"
                        onClick={handleRetryQuiz}
                        className="px-5 py-2.5 rounded-xl border border-card-border bg-white text-xs font-bold text-primary flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Retry Quiz
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOutputTab('chat');
                          handleSendStudyChat(
                            `I scored ${quizScore}/${activeKit.quiz.length} on the "${activeKit.title}" quiz. What key concepts should I review again?`
                          );
                        }}
                        className="px-5 py-2.5 rounded-xl bg-[#fe6a34] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" /> Review with AI Chat
                      </button>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const currentQ = activeKit.quiz[quizIndex];
                    if (!currentQ) return null;
                    return (
                      <div className="max-w-3xl mx-auto space-y-5">
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs text-charcoal/65 font-mono">
                            <span>Question {quizIndex + 1} of {activeKit.quiz.length}</span>
                            <span>Score: {quizScore} / {activeKit.quiz.length}</span>
                          </div>
                          <div
                            role="progressbar"
                            aria-label="Quiz progress"
                            aria-valuenow={quizIndex + 1}
                            aria-valuemin={0}
                            aria-valuemax={activeKit.quiz.length}
                            className="w-full h-2 bg-surface-container rounded-full overflow-hidden"
                          >
                            <div
                              className="h-full bg-[#fe6a34] transition-all"
                              style={{ width: `${((quizIndex + 1) / activeKit.quiz.length) * 100}%` }}
                            />
                          </div>
                        </div>

                        <h4 className="text-base sm:text-lg font-extrabold text-primary whitespace-pre-line">
                          {currentQ.question}
                        </h4>

                        <div className="space-y-2.5">
                          {currentQ.options.map((opt, idx) => {
                            const isSelected = selectedOpt === idx;
                            const isCorrect = idx === currentQ.correctAnswer;
                            let style = 'bg-surface-container-low border-card-border text-charcoal hover:border-primary/40';
                            if (isSelected) style = 'bg-indigo-50 border-indigo-500 text-primary font-bold';
                            if (answerSubmitted) {
                              if (isCorrect) style = 'bg-emerald-50 border-emerald-500 text-emerald-900 font-bold';
                              else if (isSelected) style = 'bg-rose-50 border-rose-500 text-rose-900 font-bold';
                            }

                            return (
                              <button
                                key={idx}
                                type="button"
                                aria-pressed={isSelected}
                                disabled={answerSubmitted}
                                onClick={() => setSelectedOpt(idx)}
                                className={`w-full text-left p-3.5 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-3 transition-all cursor-pointer ${style}`}
                              >
                                <div className="flex items-center gap-3">
                                  <span className="w-7 h-7 rounded-lg bg-white border border-card-border flex items-center justify-center font-mono text-xs font-bold shrink-0">
                                    {String.fromCharCode(65 + idx)}
                                  </span>
                                  <span>{opt}</span>
                                </div>
                                {answerSubmitted && isCorrect && (
                                  <>
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                                    <span className="sr-only">Correct answer</span>
                                  </>
                                )}
                                {answerSubmitted && isSelected && !isCorrect && (
                                  <>
                                    <XCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                                    <span className="sr-only">Incorrect answer</span>
                                  </>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        <div aria-live="polite">
                          {answerSubmitted && (
                            <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-charcoal/85 space-y-1">
                              <div className="font-bold text-indigo-800 uppercase tracking-wider text-[11px]">
                                {selectedOpt === currentQ.correctAnswer ? 'Correct! ' : 'Incorrect. '}
                                Answer Explanation
                              </div>
                              <p className="leading-relaxed">{currentQ.explanation}</p>
                            </div>
                          )}
                        </div>

                        <div className="flex justify-end pt-2">
                          {!answerSubmitted ? (
                            <button
                              type="button"
                              onClick={handleSubmitQuizOption}
                              disabled={selectedOpt === null}
                              className="px-6 py-2.5 rounded-xl bg-[#001736] hover:bg-primary-light disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                            >
                              Check Answer
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleNextQuizQuestion}
                              className="px-6 py-2.5 rounded-xl bg-[#fe6a34] hover:bg-[#e05623] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <span>{quizIndex + 1 < activeKit.quiz.length ? 'Next Question' : 'Finish Quiz'}</span>
                              <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {/* TAB 4: MATERIAL-GROUNDED AI STUDY CHAT */}
            {outputTab === 'chat' && (
              <div role="tabpanel" aria-label="Material-Grounded AI Study Chat" className="space-y-4 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs">
                  <div className="flex items-center gap-2 text-indigo-900 font-semibold">
                    <Compass className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />
                    <span>
                      Grounded strictly in: <strong>{activeKit.title}</strong> ({activeKit.sourceMeta.wordCount?.toLocaleString() || 0} words)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => persistChats({ ...chatsByKit, [activeKit.id]: [] })}
                    className="text-[11px] font-bold text-charcoal/60 hover:text-rose-600 cursor-pointer"
                  >
                    Clear Chat
                  </button>
                </div>

                {/* Suggested Questions */}
                {activeKit.suggestedQuestions?.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {activeKit.suggestedQuestions.map((sq, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSendStudyChat(sq)}
                        disabled={isChatSending}
                        className="px-3 py-1.5 rounded-full bg-surface-container-low hover:bg-primary/5 border border-card-border text-[11px] font-semibold text-primary transition-all cursor-pointer text-left"
                      >
                        {sq}
                      </button>
                    ))}
                  </div>
                )}

                {/* Messages Container */}
                <div
                  role="log"
                  aria-live="polite"
                  aria-label="Study material AI chat messages"
                  className="h-[380px] overflow-y-auto p-4 rounded-2xl bg-surface-container-low border border-card-border space-y-3"
                >
                  {activeChatMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs sm:text-sm shadow-2xs ${
                          msg.sender === 'user'
                            ? 'bg-[#001736] text-white rounded-br-sm'
                            : 'bg-white border border-card-border text-charcoal rounded-bl-sm'
                        }`}
                      >
                        {msg.sender === 'user' ? (
                          <p className="leading-relaxed">{msg.content}</p>
                        ) : (
                          <div className="space-y-1">
                            {renderFormattedText(msg.content)}
                          </div>
                        )}
                        <div
                          className={`mt-1.5 flex items-center justify-between gap-3 text-[10px] ${
                            msg.sender === 'user' ? 'text-white/60' : 'text-charcoal/45'
                          }`}
                        >
                          <span>{msg.timestamp}</span>
                          {msg.sender === 'ai' && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(msg.content);
                                setCopiedId(msg.id);
                                setLiveStatus('Copied chat message.');
                                scheduleTimeout(() => setCopiedId(null), 1500);
                              }}
                              className="hover:text-primary cursor-pointer"
                            >
                              {copiedId === msg.id ? 'Copied' : 'Copy'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {isChatSending && (
                    <div role="status" className="flex justify-start">
                      <div className="bg-white border border-card-border rounded-2xl px-4 py-3 text-xs text-charcoal/70 flex items-center gap-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#fe6a34]" aria-hidden="true" />
                        <span>Searching your study material &amp; formulating answer...</span>
                      </div>
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Chat Input with optional Voice Dictation */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendStudyChat();
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="text"
                    aria-label={`Ask a question about ${activeKit.title}`}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={`Ask any question about "${activeKit.title}"...`}
                    className="flex-1 min-w-[200px] px-4 py-3 text-xs border border-card-border rounded-xl bg-surface-container-low focus:bg-white focus:border-primary focus:outline-hidden"
                    id="studio_chat_input"
                  />
                  <VoiceAssistant
                    onSpeechResult={(transcript) =>
                      setChatInput((prev) => (prev ? `${prev} ${transcript}` : transcript))
                    }
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim() || isChatSending}
                    className="px-5 py-3 rounded-xl bg-[#fe6a34] hover:bg-[#e05623] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    id="studio_chat_send"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span>Ask</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-dashed border-card-border rounded-2xl p-10 text-center space-y-2">
          <Sparkles className="w-10 h-10 text-[#fe6a34] mx-auto" aria-hidden="true" />
          <h3 className="text-base font-bold text-primary">No Study Kit Generated Yet</h3>
          <p className="text-xs text-charcoal/60 max-w-md mx-auto">
            Choose <strong>YouTube Video Link</strong>, <strong>Upload Document (PDF/PPT/DOCX)</strong>, or <strong>Paste Study Content</strong> above, then click <strong>Generate Notes, Flashcards &amp; Quiz</strong>.
          </p>
        </div>
      )}
    </div>
  );
}
