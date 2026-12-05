import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../server';

let app: Express;

beforeAll(async () => {
  process.env.NODE_ENV = 'test';
  process.env.ADMIN_PIN = 'TestPin#9911';
  delete process.env.GEMINI_API_KEY;
  app = await createApp({ enableVite: false, connectDb: false });
});

describe('Express API Security & Study Studio Endpoints', () => {
  it('returns security headers via helmet and disables x-powered-by', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('protects admin routes and issues token only on valid ADMIN_PIN', async () => {
    const unauth = await request(app).get('/api/students');
    expect(unauth.status).toBe(401);

    const badLogin = await request(app).post('/api/admin/verify').send({ pin: 'wrong-pin' });
    expect(badLogin.status).toBe(401);

    const okLogin = await request(app).post('/api/admin/verify').send({ pin: 'TestPin#9911' });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.authenticated).toBe(true);
    expect(typeof okLogin.body.token).toBe('string');

    const authGet = await request(app)
      .get('/api/students')
      .set('Authorization', `Bearer ${okLogin.body.token}`);
    expect(authGet.status).toBe(200);
    expect(Array.isArray(authGet.body)).toBe(true);
  });

  it('validates payloads and rejects malformed/injection inputs with 400', async () => {
    const res = await request(app)
      .post('/api/students')
      .send({ name: 'Test', email: { $ne: null }, classLevel: '11th' });
    expect(res.status).toBe(400);

    const emptyGen = await request(app).post('/api/study/generate').send({ sourceType: 'text', text: '' });
    expect(emptyGen.status).toBe(400);

    const emptyChat = await request(app).post('/api/study/chat').send({ question: '', sourceText: 'abc' });
    expect(emptyChat.status).toBe(400);
  });

  it('extracts uploaded txt document, generates study kit, and answers grounded chat', async () => {
    const extractRes = await request(app)
      .post('/api/study/extract-document')
      .attach('file', Buffer.from('Mitochondria produces ATP via cellular respiration. Osmosis: movement of water across a semipermeable membrane.'), 'bio.txt');

    expect(extractRes.status).toBe(200);
    expect(extractRes.body.fileType).toBe('TEXT');
    expect(extractRes.body.wordCount).toBeGreaterThan(10);

    const genRes = await request(app).post('/api/study/generate').send({
      sourceType: 'text',
      title: 'Cell Biology',
      text: extractRes.body.text,
      difficulty: 'easy',
    });
    expect(genRes.status).toBe(200);
    expect(genRes.body.studyPackage.title).toBe('Cell Biology');
    expect(genRes.body.studyPackage.notes.sections.length).toBeGreaterThan(0);
    expect(genRes.body.studyPackage.flashcards.length).toBeGreaterThan(0);
    expect(genRes.body.studyPackage.quiz.length).toBeGreaterThan(0);

    const chatRes = await request(app).post('/api/study/chat').send({
      title: 'Cell Biology',
      sourceText: extractRes.body.text,
      messages: [],
      question: 'What does Mitochondria produce?',
    });
    expect(chatRes.status).toBe(200);
    expect(chatRes.body.reply).toContain('ATP');
  });

  it('supports tutor chat, planner, scan, flashcards, and quiz offline routes', async () => {
    const tutorRes = await request(app).post('/api/tutor/chat').send({
      messages: [{ role: 'user', content: 'Explain photosynthesis' }],
      selectedClass: '11th',
      selectedSubject: 'Biology',
    });
    expect(tutorRes.status).toBe(200);
    expect(typeof tutorRes.body.reply).toBe('string');

    const plannerRes = await request(app).post('/api/planner/generate').send({
      classLevel: '11th',
      subject: 'Physics',
      chapterNumber: 1,
      chapterTitle: 'Laws of Motion',
      topics: ['Inertia', 'Momentum'],
    });
    expect(plannerRes.status).toBe(200);
    expect(plannerRes.body.tasks.length).toBeGreaterThan(2);

    const scanRes = await request(app).post('/api/scan/analyze').send({
      pageDescription: 'Carbon tetrahedral molecule',
      selectedClass: '12th',
      selectedSubject: 'Chemistry',
    });
    expect(scanRes.status).toBe(200);
    expect(scanRes.body.workspace.mcqs[0].answer).toBe('109.5°');

    const fcRes = await request(app).post('/api/flashcards/generate').send({
      topic: 'Newton Laws: Force equals mass times acceleration.',
      subject: 'Physics',
      classLevel: '11th',
    });
    expect(fcRes.status).toBe(200);
    expect(fcRes.body.flashcards.length).toBeGreaterThan(0);

    const quizRes = await request(app).post('/api/quiz/generate').send({
      topic: 'Newton Laws: Force equals mass times acceleration.',
      subject: 'Physics',
      classLevel: '11th',
    });
    expect(quizRes.status).toBe(200);
    expect(quizRes.body.questions.length).toBeGreaterThan(0);
  });
});
