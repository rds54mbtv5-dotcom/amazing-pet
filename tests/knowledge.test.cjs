const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const catalog = require('../knowledge/catalog.json');
const { openKnowledgeDatabase } = require('../knowledge/database.cjs');

test('each sourced card has an offline illustration and three gradeable questions', () => {
  const db = openKnowledgeDatabase(':memory:');
  try {
    assert.equal(db.list().progress.total, 10);
    assert.deepEqual(db.list({ category: '民俗' }).items.map(item => item.id), ['dragon-boat']);
    assert.deepEqual(db.list({ query: ' 南通 ', category: '传统技艺' }).items.map(item => item.id), ['nantong-indigo']);
    assert.equal(db.list({ query: '南通', category: '传统美术' }).items.length, 0);
    assert.equal(db.list({ query: "' OR 1=1 --" }).items.length, 0);
    for (const row of catalog) {
      const item = db.detail(row.id);
      assert.equal(item.reviewStatus, 'source-checked');
      assert.ok(['ich.unesco.org', 'www.ihchina.cn'].includes(new URL(item.source.url).host));
      assert.ok(item.history && item.features && item.intro && item.subjects.length);
      assert.ok(existsSync(join(__dirname, '../knowledge/illustrations', `${item.id}.svg`)));
      assert.equal(item.questions.length, 3);
      for (const question of item.questions) {
        assert.equal(new Set(question.options).size, 3);
        assert.ok(!('answer' in question) && !('explanation' in question));
      }
      const result = db.submit(item.id, row.questions.map(question => question.answer));
      assert.equal(result.score, 3);
      assert.equal(result.firstCompletion, true);
      assert.ok(result.feedback.every(answer => answer.explanation));
    }
    assert.equal(db.list().progress.completed, 10);
  } finally {
    db.close();
  }
});

function testFile(t) {
  const directory = mkdtempSync(join(tmpdir(), 'amazing-pet-db-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'heritage.sqlite');
}

test('grading records each answer, rejects incomplete submissions and persists only one completion', t => {
  const file = testFile(t);
  let db = openKnowledgeDatabase(file);
  try {
    assert.throws(() => db.submit('paper-cut', [1, 0]), /every question/);
    assert.throws(() => db.submit('paper-cut', [1, 0, 99]), /Invalid answer/);
    assert.throws(() => db.submit('unknown', [1, 0, 2]), /Unknown heritage item/);
    assert.equal(db.detail('paper-cut').progress.attempts, 0);
    assert.equal(db.submit('paper-cut', [0, 0, 2]).score, 2);
    assert.equal(db.detail('paper-cut').progress.completedAt, null);
    assert.equal(db.submit('paper-cut', [1, 0, 2]).firstCompletion, true);
    assert.equal(db.submit('paper-cut', [1, 0, 2]).firstCompletion, false);
  } finally {
    db.close();
  }
  db = openKnowledgeDatabase(file);
  try {
    assert.equal(db.list().progress.completed, 1);
    const { progress } = db.detail('paper-cut');
    assert.equal(progress.attempts, 3);
    assert.equal(progress.latest.score, 3);
    assert.ok(progress.completedAt);
  } finally {
    db.close();
  }
  const sqlite = new DatabaseSync(file);
  try {
    assert.equal(sqlite.prepare('SELECT count(*) AS count FROM answers').get().count, 9);
  } finally {
    sqlite.close();
  }
});

test('version-zero migration keeps unrelated tables and protects databases from older clients', t => {
  const file = testFile(t);
  let raw = new DatabaseSync(file);
  raw.exec("CREATE TABLE previous_notes (note TEXT); INSERT INTO previous_notes VALUES ('kept');");
  raw.close();
  openKnowledgeDatabase(file).close();
  raw = new DatabaseSync(file);
  assert.equal(raw.prepare('SELECT note FROM previous_notes').get().note, 'kept');
  assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 1);
  raw.exec('PRAGMA user_version = 2;');
  raw.close();
  assert.throws(() => openKnowledgeDatabase(file), /Unsupported encyclopedia database version/);
});
