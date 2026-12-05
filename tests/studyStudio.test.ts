import { describe, it, expect } from 'vitest';
import AdmZip from 'adm-zip';
import {
  extractYouTubeVideoId,
  extractDocumentContent,
  buildLocalStudyPackage,
  chatWithStudyMaterial,
  generateStandaloneFlashcards,
  generateStandaloneQuiz,
} from '../server/studyStudio';
import {
  isSafeHttpUrl,
  isSafeYouTubeCaptionUrl,
  validateStudentPayload,
  validateChapterPayload,
  timingSafeEqualStrings,
  issueAdminToken,
  verifyAdminToken,
} from '../server/security';

describe('Study Studio Extraction & Local Synthesis', () => {
  it('extracts YouTube video IDs from standard, short, embed, and shorts URLs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=aircAruvnKk')).toBe('aircAruvnKk');
    expect(extractYouTubeVideoId('https://youtu.be/4Eo7JtRA7lg')).toBe('4Eo7JtRA7lg');
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('aircAruvnKk')).toBe('aircAruvnKk');
    expect(extractYouTubeVideoId('https://example.com/not-youtube')).toBeNull();
    expect(extractYouTubeVideoId('')).toBeNull();
  });

  it('extracts slide text and speaker notes from PPTX archives', async () => {
    const zip = new AdmZip();
    zip.addFile(
      'ppt/slides/slide1.xml',
      Buffer.from(
        '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Photosynthesis Basics</a:t></a:r></a:p><a:p><a:r><a:t>Chlorophyll absorbs light energy.</a:t></a:r></a:p></p:sld>'
      )
    );
    zip.addFile(
      'ppt/notesSlides/notesSlide1.xml',
      Buffer.from(
        '<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>Mention thylakoid membranes.</a:t></a:r></a:p></p:notes>'
      )
    );

    const extracted = await extractDocumentContent(
      zip.toBuffer(),
      'biology-lecture.pptx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation'
    );

    expect(extracted.fileType).toBe('PPTX');
    expect(extracted.pageOrSlideCount).toBe(1);
    expect(extracted.text).toContain('Photosynthesis Basics');
    expect(extracted.text).toContain('Chlorophyll absorbs light energy.');
    expect(extracted.text).toContain('Mention thylakoid membranes.');
    expect(extracted.wordCount).toBeGreaterThan(5);
  });

  it('rejects unsupported file formats and invalid magic bytes', async () => {
    await expect(
      extractDocumentContent(Buffer.from('<html>bad</html>'), 'malicious.html', 'text/html')
    ).rejects.toThrow(/Unsupported file format/);

    await expect(
      extractDocumentContent(Buffer.from('not-a-pdf'), 'fake.pdf', 'application/pdf')
    ).rejects.toThrow(/Invalid PDF file signature/);
  });

  it('builds structured notes, flashcards, quiz, and grounded chat offline', async () => {
    const sampleText =
      'Thermodynamics is the branch of physics dealing with heat, work, and temperature.\n\nEntropy: A measure of disorder in a thermodynamic system.\n\nConservation of Energy states that total energy in an isolated system remains constant.';

    const kit = buildLocalStudyPackage({
      text: sampleText,
      title: 'Thermodynamics Basics',
      sourceType: 'text',
      sourceMeta: { label: 'Notes', wordCount: 35, charCount: sampleText.length },
      difficulty: 'easy',
    });

    expect(kit.title).toBe('Thermodynamics Basics');
    expect(kit.notes.overview.length).toBeGreaterThan(20);
    expect(kit.notes.sections.length).toBeGreaterThan(0);
    expect(kit.notes.glossary.length).toBeGreaterThan(0);
    expect(kit.flashcards.length).toBeGreaterThan(0);
    expect(kit.quiz.length).toBeGreaterThan(0);
    expect(kit.quiz[0].options.length).toBe(4);
    expect(kit.quiz[0].correctAnswer).toBeGreaterThanOrEqual(0);
    expect(kit.quiz[0].correctAnswer).toBeLessThan(4);

    const chat = await chatWithStudyMaterial({
      client: null,
      sourceText: sampleText,
      title: 'Thermodynamics Basics',
      messages: [],
      question: 'What is Entropy?',
    });
    expect(chat.isMock).toBe(true);
    expect(chat.reply.toLowerCase()).toContain('disorder');

    const fc = await generateStandaloneFlashcards({
      client: null,
      topic: sampleText,
      subject: 'Physics',
      classLevel: '11th',
      count: 3,
    });
    expect(fc.flashcards.length).toBeGreaterThan(0);

    const q = await generateStandaloneQuiz({
      client: null,
      topic: sampleText,
      subject: 'Physics',
      classLevel: '11th',
      count: 3,
    });
    expect(q.questions.length).toBeGreaterThan(0);
  });
});

describe('Security Helpers & Input Validators', () => {
  it('validates safe HTTP URLs and YouTube caption URLs against SSRF/XSS', () => {
    expect(isSafeHttpUrl('https://ncert.nic.in/textbook.pdf')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);

    expect(isSafeYouTubeCaptionUrl('https://www.youtube.com/api/timedtext?v=123')).toBe(true);
    expect(isSafeYouTubeCaptionUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeYouTubeCaptionUrl('https://evil.example.com/caption')).toBe(false);
  });

  it('rejects NoSQL injection objects in student and chapter payloads', () => {
    const badStudent = validateStudentPayload({
      name: 'Alice',
      email: { $ne: null },
      classLevel: '11th',
    });
    expect(badStudent.valid).toBe(false);

    const badChapter = validateChapterPayload({
      id: { $gt: '' },
      number: 1,
      title: 'Test',
      classLevel: '11th',
      subject: 'Physics',
    });
    expect(badChapter.valid).toBe(false);

    const badUrlChapter = validateChapterPayload({
      id: 'chap_1',
      number: 1,
      title: 'Test',
      classLevel: '11th',
      subject: 'Physics',
      pdfUrl: 'javascript:alert(1)',
    });
    expect(badUrlChapter.valid).toBe(false);
  });

  it('issues and verifies signed HMAC admin tokens', () => {
    const token = issueAdminToken();
    expect(verifyAdminToken(token)).toBe(true);
    expect(verifyAdminToken(token + 'tampered')).toBe(false);
    expect(timingSafeEqualStrings('secret123', 'secret123')).toBe(true);
    expect(timingSafeEqualStrings('secret123', 'secret124')).toBe(false);
  });
});
