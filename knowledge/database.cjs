const { DatabaseSync } = require('node:sqlite');
const catalog = require('./catalog.json');

function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrate(db) {
  transaction(db, () => {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version === 1) return;
    if (version !== 0) throw new Error('Unsupported encyclopedia database version');
    db.exec(`
      CREATE TABLE heritage (
        id TEXT PRIMARY KEY, position INTEGER NOT NULL, name TEXT NOT NULL,
        category TEXT NOT NULL, region TEXT NOT NULL, content TEXT NOT NULL,
        review_status TEXT NOT NULL CHECK (review_status IN ('source-checked', 'pending'))
      ) STRICT;
      CREATE TABLE questions (
        item_id TEXT NOT NULL REFERENCES heritage(id), id TEXT NOT NULL,
        position INTEGER NOT NULL, prompt TEXT NOT NULL, options TEXT NOT NULL,
        correct INTEGER NOT NULL CHECK (correct >= 0), explanation TEXT NOT NULL,
        PRIMARY KEY (item_id, id)
      ) STRICT;
      CREATE TABLE attempts (
        id INTEGER PRIMARY KEY, item_id TEXT NOT NULL REFERENCES heritage(id),
        submitted_at TEXT NOT NULL, score INTEGER NOT NULL, total INTEGER NOT NULL,
        CHECK (total > 0 AND score BETWEEN 0 AND total)
      ) STRICT;
      CREATE INDEX attempts_by_item ON attempts(item_id, id DESC);
      CREATE TABLE answers (
        attempt_id INTEGER NOT NULL REFERENCES attempts(id), question_id TEXT NOT NULL,
        selected INTEGER NOT NULL CHECK (selected >= 0),
        correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
        PRIMARY KEY (attempt_id, question_id)
      ) STRICT;
      CREATE TABLE completions (
        item_id TEXT PRIMARY KEY REFERENCES heritage(id), completed_at TEXT NOT NULL
      ) STRICT;
    `);
    const addItem = db.prepare('INSERT INTO heritage VALUES (?, ?, ?, ?, ?, ?, ?)');
    const addQuestion = db.prepare('INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?)');
    catalog.forEach(({ id, name, category, region, reviewStatus, questions, ...content }, position) => {
      addItem.run(id, position, name, category, region, JSON.stringify(content), reviewStatus ?? 'pending');
      questions.forEach((question, order) => {
        addQuestion.run(id, question.id, order, question.prompt, JSON.stringify(question.options),
          question.answer, question.explanation);
      });
    });
    db.exec('PRAGMA user_version = 1');
  });
}

function openKnowledgeDatabase(filename) {
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA trusted_schema = OFF;');
    migrate(db);

    const items = db.prepare(`
      SELECT h.id, h.name, h.category, h.region, h.content, h.review_status AS reviewStatus,
        c.completed_at AS completedAt
      FROM heritage h LEFT JOIN completions c ON c.item_id = h.id
      WHERE (? = '' OR h.category = ?)
        AND instr(lower(h.name || ' ' || h.category || ' ' || h.region || ' ' ||
          json_extract(h.content, '$.intro') || ' ' || json_extract(h.content, '$.features')), lower(?)) > 0
      ORDER BY h.position
    `);
    const lookup = db.prepare(`
      SELECT id, name, category, region, content, review_status AS reviewStatus FROM heritage WHERE id = ?
    `);
    const questions = db.prepare('SELECT id, prompt, options, correct, explanation FROM questions WHERE item_id = ? ORDER BY position');
    const latest = db.prepare('SELECT score, total, submitted_at AS submittedAt FROM attempts WHERE item_id = ? ORDER BY id DESC LIMIT 1');
    const attempted = db.prepare('SELECT count(*) AS count FROM attempts WHERE item_id = ?');
    const completed = db.prepare('SELECT completed_at AS completedAt FROM completions WHERE item_id = ?');
    const totals = db.prepare('SELECT (SELECT count(*) FROM heritage) AS total, (SELECT count(*) FROM completions) AS completed');
    const categories = db.prepare('SELECT DISTINCT category FROM heritage ORDER BY category').all().map(row => row.category);
    const addAttempt = db.prepare('INSERT INTO attempts (item_id, submitted_at, score, total) VALUES (?, ?, ?, ?)');
    const addAnswer = db.prepare('INSERT INTO answers VALUES (?, ?, ?, ?)');
    const complete = db.prepare('INSERT INTO completions VALUES (?, ?) ON CONFLICT(item_id) DO NOTHING');

    function getItem(id) {
      if (typeof id !== 'string' || !/^[a-z-]{1,40}$/.test(id)) throw new Error('Invalid heritage ID');
      const row = lookup.get(id);
      if (!row) throw new Error('Unknown heritage item');
      const { content, ...item } = row;
      return { ...item, ...JSON.parse(content) };
    }

    function progress(id) {
      return {
        attempts: attempted.get(id).count,
        completedAt: completed.get(id)?.completedAt ?? null,
        latest: latest.get(id) ?? null
      };
    }

    return {
      list({ query = '', category = '' } = {}) {
        if (typeof query !== 'string' || typeof category !== 'string') throw new Error('Invalid search filter');
        return {
          items: items.all(category, category, query.trim().slice(0, 80)).map(({ content, ...item }) => {
            const { intro, imageAlt } = JSON.parse(content);
            return { ...item, intro, imageAlt };
          }),
          categories,
          progress: totals.get()
        };
      },
      detail(id) {
        return {
          ...getItem(id), progress: progress(id),
          questions: questions.all(id).map(({ id, prompt, options }) => ({ id, prompt, options: JSON.parse(options) }))
        };
      },
      submit(id, selections) {
        getItem(id);
        const quiz = questions.all(id);
        if (!quiz.length || !Array.isArray(selections) || selections.length !== quiz.length) {
          throw new Error('Answer every question before submitting');
        }
        const feedback = quiz.map((question, index) => {
          const selected = selections[index];
          if (!Number.isInteger(selected) || selected < 0 || selected >= JSON.parse(question.options).length) {
            throw new Error('Invalid answer choice');
          }
          return { id: question.id, selected, answer: question.correct, explanation: question.explanation };
        });
        const score = feedback.filter(answer => answer.answer === answer.selected).length;
        return transaction(db, () => {
          const timestamp = new Date().toISOString();
          const { lastInsertRowid } = addAttempt.run(id, timestamp, score, quiz.length);
          for (const answer of feedback) {
            addAnswer.run(lastInsertRowid, answer.id, answer.selected, Number(answer.answer === answer.selected));
          }
          const firstCompletion = score === quiz.length && complete.run(id, timestamp).changes === 1;
          return { score, total: quiz.length, feedback, firstCompletion, progress: progress(id) };
        });
      },
      sourceUrl(id) { return getItem(id).source.url; },
      close() { db.close(); }
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

module.exports = { openKnowledgeDatabase };
