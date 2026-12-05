// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import LandingPage from '../src/components/LandingPage';
import AIFlashcards from '../src/components/AIFlashcards';
import AIQuizGenerator from '../src/components/AIQuizGenerator';
import StudyStudio from '../src/components/StudyStudio';
import PDFExporter from '../src/components/PDFExporter';
import FormattedText from '../src/components/FormattedText';

describe('UI Components, Accessibility & XSS Safety', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders LandingPage with skip link, landmarks, and submits registration', () => {
    const onRegister = vi.fn();
    render(<LandingPage onRegister={onRegister} />);

    expect(screen.getByText(/Skip to main content/i)).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /Get Started/i })[0]);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Sanket Bhende' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'sanket@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Application/i }));

    expect(onRegister).toHaveBeenCalledWith('Sanket Bhende', 'sanket@example.com', '11th');
  });

  it('supports keyboard flipping on AIFlashcards without triggering Read Aloud', () => {
    render(<AIFlashcards selectedSubject="Biology" classLevel="11th" />);

    const card = screen.getByRole('button', { name: /Flashcard:/i });
    expect(card).toHaveAttribute('aria-pressed', 'false');

    fireEvent.keyDown(card, { key: 'Enter' });
    expect(card).toHaveAttribute('aria-pressed', 'true');
  });

  it('calculates AIQuizGenerator score accurately without double-counting final question', () => {
    render(<AIQuizGenerator selectedSubject="Physics" classLevel="11th" />);

    // Answer all 3 default Physics questions (correct indices: 1, 2, 1)
    const correctIndices = [1, 2, 1];
    correctIndices.forEach((optIdx, idx) => {
      const optionLetters = ['A', 'B', 'C', 'D'];
      const buttons = screen.getAllByRole('button').filter((b) =>
        b.textContent?.startsWith(optionLetters[optIdx])
      );
      fireEvent.click(buttons[0]);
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

  it('allows switching StudyStudio input tabs and generating a study kit via API', async () => {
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
        formulasOrRules: [],
        quickRevisionCheatSheet: '# Summary',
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
  });

  it('escapes HTML safely in PDFExporter and FormattedText prevents script injection', () => {
    const writeSpy = vi.fn();
    const closeSpy = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      opener: window,
      document: { write: writeSpy, close: closeSpy },
    } as unknown as Window);

    render(
      <PDFExporter
        chapter={{ id: 'c1', number: 1, title: '<script>alert(1)</script>', topics: ['<img onerror=alert(1)>'] }}
        subject="Biology"
        classLevel="11th"
        customNotes={['<b>note</b>']}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Export PDF Summary/i }));
    const writtenHtml = writeSpy.mock.calls[0][0] as string;
    expect(writtenHtml).not.toContain('<script>alert(1)</script>');
    expect(writtenHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(writtenHtml).toContain('&lt;img onerror=alert(1)&gt;');

    const { container } = render(<FormattedText text={'Hello **world** <script>evil()</script>'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('strong')?.textContent).toBe('world');
  });
});
