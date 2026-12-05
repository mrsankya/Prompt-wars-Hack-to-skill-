// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LandingPage from '../src/components/LandingPage';
import AIFlashcards from '../src/components/AIFlashcards';
import AIQuizGenerator from '../src/components/AIQuizGenerator';
import StudyStudio from '../src/components/StudyStudio';
import PDFExporter, { buildChapterSummaryHtml } from '../src/components/PDFExporter';
import FormattedText from '../src/components/FormattedText';
import ErrorBoundary from '../src/components/ErrorBoundary';
import Leaderboard from '../src/components/Leaderboard';
import TaskPlanner from '../src/components/TaskPlanner';
import VoiceAssistant from '../src/components/VoiceAssistant';
import AdminPanel from '../src/components/AdminPanel';
import { NCERT_BOOKS } from '../src/ncertData';

describe('UI Components, Accessibility & XSS Safety', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders LandingPage with skip link, landmarks, AI Study Studio alignment, accessible demo modal, and registration', () => {
    const onRegister = vi.fn();
    render(<LandingPage onRegister={onRegister} />);

    expect(screen.getByText(/Skip to main content/i)).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /Primary navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /Footer navigation/i })).toBeInTheDocument();

    // Open and close Demo modal via Escape key
    fireEvent.click(screen.getByRole('button', { name: /Live Demo/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Get Started/i })[0]);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Sanket Bhende' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'sanket@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Application/i }));

    expect(onRegister).toHaveBeenCalledWith('Sanket Bhende', 'sanket@example.com', '11th');
  });

  it('supports keyboard flipping on AIFlashcards with zero nested interactive controls', () => {
    render(<AIFlashcards selectedSubject="Biology" classLevel="11th" />);

    const card = screen.getByRole('button', { name: /Flashcard:/i });
    expect(card).toHaveAttribute('aria-pressed', 'false');
    // Verify no nested buttons live inside the flashcard flip surface
    expect(card.querySelector('button')).toBeNull();

    fireEvent.keyDown(card, { key: 'Enter' });
    expect(card).toHaveAttribute('aria-pressed', 'true');
  });

  it('calculates AIQuizGenerator score accurately with accessible progressbar and aria-pressed options', () => {
    render(<AIQuizGenerator selectedSubject="Physics" classLevel="11th" />);

    expect(screen.getByRole('progressbar', { name: /Quiz progress/i })).toBeInTheDocument();

    const correctIndices = [1, 2, 1];
    correctIndices.forEach((optIdx, idx) => {
      const optionLetters = ['A', 'B', 'C', 'D'];
      const buttons = screen.getAllByRole('button').filter((b) =>
        b.textContent?.startsWith(optionLetters[optIdx])
      );
      fireEvent.click(buttons[0]);
      expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: /Check Answer/i }));
      const nextBtn = screen.getByRole('button', {
        name: idx < 2 ? /Next Question/i : /Finish Quiz/i,
      });
      fireEvent.click(nextBtn);
    });

    expect(screen.getByText('Quiz Complete!')).toBeInTheDocument();
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    const savedHistory = JSON.parse(localStorage.getItem('learnflow_quiz_history') || '[]');
    expect(savedHistory[0].score).toBe(3);
  });

  it('allows switching StudyStudio tabs, generating a study kit with cheat sheet, and flipping flashcards safely', async () => {
    const mockPackage = {
      id: 'kit_test_1',
      title: 'Photosynthesis Notes',
      sourceType: 'text',
      sourceMeta: { label: 'Notes', wordCount: 42, charCount: 250 },
      sourceText: 'Photosynthesis converts light energy into glucose.',
      difficulty: 'easy',
      notes: {
        overview: 'Plants convert sunlight into chemical energy.',
        keyTakeaways: ['Occurs in chloroplasts'],
        sections: [{ heading: 'Light Reactions', explanation: 'Produces ATP.', bulletPoints: ['Water splits'] }],
        glossary: [{ term: 'Chlorophyll', definition: 'Green pigment' }],
        formulasOrRules: [{ name: 'Photosynthesis Equation', expression: '6CO2 + 6H2O -> C6H12O6 + 6O2', usage: 'Core plant metabolism' }],
        quickRevisionCheatSheet: '## Fast Facts\n- Light reactions occur in thylakoids',
      },
      flashcards: [
        { id: 'fc1', concept: 'ATP', category: 'Bio', frontQuestion: 'What stores energy?', backAnswer: 'ATP' },
      ],
      quiz: [
        {
          id: 'q1',
          question: 'Where does photosynthesis occur?',
          options: ['Chloroplast', 'Nucleus', 'Ribosome', 'Golgi'],
          correctAnswer: 0,
          explanation: 'Chloroplasts house chlorophyll.',
        },
      ],
      suggestedQuestions: ['Explain ATP'],
      createdAt: 'Today',
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ studyPackage: mockPackage }),
    } as Response);

    render(<StudyStudio selectedSubject="Biology" classLevel="11th" />);

    fireEvent.click(screen.getByRole('tab', { name: /Paste Study Content/i }));
    fireEvent.click(screen.getByRole('button', { name: /Load Sample Lecture Notes/i }));
    fireEvent.click(screen.getByRole('button', { name: /Generate Notes, Flashcards & Quiz/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Photosynthesis Notes' })).toBeInTheDocument();
    });
    expect(screen.getByText(/Plants convert sunlight into chemical energy/i)).toBeInTheDocument();
    expect(screen.getByText(/2-Minute Quick Revision Cheat Sheet/i)).toBeInTheDocument();

    // Switch to Flashcards tab and confirm no nested button inside card
    fireEvent.click(screen.getByRole('tab', { name: /Flashcards/i }));
    const flipCard = screen.getByRole('button', { name: /Flashcard 1 of 1/i });
    expect(flipCard.querySelector('button')).toBeNull();
  });

  it('escapes HTML safely in PDFExporter without inline <script> tags and renders FormattedText safely', () => {
    const html = buildChapterSummaryHtml(
      { id: 'c1', number: 1, title: '<script>alert(1)</script>', topics: ['<img onerror=alert(1)>'] },
      'Biology',
      '11th',
      ['<b>note</b>']
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;note&lt;/b&gt;');
    expect(html).toContain('<h2 class="section-title">');

    render(
      <PDFExporter
        chapter={{ id: 'c1', number: 1, title: 'Cell Structure', topics: ['Mitochondria'] }}
        subject="Biology"
        classLevel="11th"
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Export PDF Summary/i }));
    const printIframe = document.querySelector('iframe[aria-hidden="true"]') as HTMLIFrameElement | null;
    expect(printIframe).not.toBeNull();
    expect(printIframe?.srcdoc).not.toContain('<script>');
    printIframe?.remove();

    const { container } = render(<FormattedText text={'Hello **world** <script>evil()</script>'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('strong')?.textContent).toBe('world');
  });

  it('renders ErrorBoundary fallback with role="alert" when a child component throws', () => {
    const Bomb = () => {
      throw new Error('Simulated crash');
    };
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary fallbackTitle="Test Recovery">
        <Bomb />
      </ErrorBoundary>
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Test Recovery')).toBeInTheDocument();
    expect(screen.getByText('Simulated crash')).toBeInTheDocument();
    consoleSpy.mockRestore();
  });

  it('renders Leaderboard and TaskPlanner with accessible tabs, progressbars, and labeled task controls', () => {
    render(
      <Leaderboard
        currentUserName="Sanket"
        currentClass="11th"
        totalXP={500}
        userLevel={3}
        streakDays={5}
        completedTasksCount={4}
        masteredModelsCount={2}
        totalStudyTimeSeconds={3600}
      />
    );
    expect(screen.getByRole('tablist', { name: /Leaderboard views/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Badges/i }));
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0);

    const onToggleTask = vi.fn();
    render(
      <TaskPlanner
        tasks={[
          {
            id: 't1',
            title: 'Read Cell Biology',
            description: 'Chapter 1 notes',
            subject: 'Biology',
            classLevel: '11th',
            completed: false,
            type: 'syllabus',
            createdAt: 'Today',
            timeSpentSeconds: 0,
          },
        ]}
        selectedSubject="Biology"
        classLevel="11th"
        chapters={NCERT_BOOKS['11th'].Biology.chapters}
        onAddTask={vi.fn()}
        onToggleTask={onToggleTask}
        onDeleteTask={vi.fn()}
        onUpdateStudyTime={vi.fn()}
        totalStudyTime={0}
      />
    );
    expect(screen.getByRole('tablist', { name: /Task planner views/i })).toBeInTheDocument();
    const checkbox = screen.getByRole('checkbox', { name: /Mark "Read Cell Biology"/i });
    fireEvent.click(checkbox);
    expect(onToggleTask).toHaveBeenCalledWith('t1');
  });

  it('renders AdminPanel PIN lock without storing plaintext PIN in localStorage and VoiceAssistant with status live region', () => {
    render(
      <AdminPanel
        userName="Sanket"
        userEmail="sanket@example.com"
        classLevel="11th"
        tasks={[]}
        models={[]}
        totalStudyTime={0}
        booksData={NCERT_BOOKS}
        onSaveBooksData={vi.fn()}
        onSaveModels={vi.fn()}
        onSaveTasks={vi.fn()}
      />
    );
    expect(screen.getByLabelText(/Admin Security PIN/i)).toBeInTheDocument();
    expect(localStorage.getItem('learnflow_admin_settings')).toBeNull();

    render(<VoiceAssistant textToSpeak="Hello student" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
