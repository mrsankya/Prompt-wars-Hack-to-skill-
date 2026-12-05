import { describe, it, expect } from 'vitest';
import { NCERT_BOOKS, extractYouTubeId } from '../src/ncertData';
import { getChapterDetails } from '../src/chapterContentData';

describe('Curriculum & Chapter Content Integrity', () => {
  it('contains valid NCERT books for 11th and 12th across all 4 STEM subjects', () => {
    const classes = ['11th', '12th'] as const;
    const subjects = ['Biology', 'Physics', 'Chemistry', 'Mathematics'] as const;

    for (const cls of classes) {
      for (const subj of subjects) {
        const book = NCERT_BOOKS[cls][subj];
        expect(book).toBeDefined();
        expect(book.chapters.length).toBeGreaterThan(0);
        const ids = new Set(book.chapters.map((c) => c.id));
        expect(ids.size).toBe(book.chapters.length);
      }
    }
  });

  it('extracts YouTube video IDs safely and rejects injection/non-YouTube hosts', () => {
    expect(extractYouTubeId('https://www.youtube.com/watch?v=abc123XYZ90')).toBe('abc123XYZ90');
    expect(extractYouTubeId('https://youtu.be/abc123XYZ90')).toBe('abc123XYZ90');
    expect(extractYouTubeId('https://www.youtube.com/embed/abc123XYZ90')).toBe('abc123XYZ90');
    expect(extractYouTubeId('https://www.youtube.com/shorts/abc123XYZ90')).toBe('abc123XYZ90');
    expect(extractYouTubeId('abc123XYZ90')).toBe('abc123XYZ90');
    expect(extractYouTubeId('javascript:alert(1)')).toBeNull();
    expect(extractYouTubeId('https://evilyoutube.com/watch?v=abc123XYZ90')).toBeNull();
    expect(extractYouTubeId('https://www.youtube.com/watch?v=../../admin')).toBeNull();
    expect(extractYouTubeId(undefined)).toBeNull();
  });

  it('provides chapter details with shortNotes, formulas, and quiz items', () => {
    const firstChap = NCERT_BOOKS['11th'].Biology.chapters[0];
    const details = getChapterDetails(firstChap.id, firstChap.title, 'Biology');
    expect(details).toBeDefined();
    expect(details.shortNotes.length).toBeGreaterThan(0);
    expect(details.quiz.length).toBeGreaterThan(0);
  });
});
