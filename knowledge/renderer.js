'use strict';

const $ = selector => document.querySelector(selector);
const library = $('#library');
const detail = $('#detail');
const category = $('#category');
const search = $('#search');
const cards = $('#cards');
let listRequest = 0;
let detailRequest = 0;

function node(tag, text = '', className = '') {
  const item = document.createElement(tag);
  item.textContent = text;
  if (className) item.className = className;
  return item;
}

function illustration(item, className = '') {
  const image = node('img', '', className);
  image.src = `illustrations/${item.id}.svg`;
  image.alt = item.imageAlt;
  return image;
}

function reportError(message = '') {
  const error = $('#error');
  error.textContent = message;
  error.hidden = !message;
}

function card(item) {
  const entry = node('li');
  const button = node('button', '', 'card');
  button.type = 'button';
  button.dataset.item = item.id;
  const tags = node('span', '', 'tags');
  tags.append(node('span', item.category, 'tag'));
  if (item.completedAt) tags.append(node('span', '已完成', 'tag done'));
  button.append(illustration(item), tags, node('strong', item.name),
    node('span', item.region, 'muted'), node('span', item.intro));
  button.addEventListener('click', () => showDetail(item.id));
  entry.append(button);
  return entry;
}

async function loadCards() {
  const request = ++listRequest;
  try {
    const data = await window.heritage.list({ query: search.value, category: category.value });
    if (request !== listRequest) return;
    if (category.options.length === 1) {
      for (const name of data.categories) category.add(new Option(name, name));
    }
    const { completed, total } = data.progress;
    $('#progress-bar').max = total;
    $('#progress-bar').value = completed;
    $('#progress-text').textContent = `${completed} / ${total}`;
    $('#list-status').textContent = data.items.length
      ? `${data.items.length} 张知识卡片`
      : '没找到匹配的卡片。换个关键词试试。';
    cards.replaceChildren(...data.items.map(card));
  } catch {
    if (request === listRequest) reportError('暂时无法读取百科。请关闭窗口后重新打开。');
  }
}

function panel(title, ...paragraphs) {
  const section = node('section', '', 'panel');
  section.append(node('h2', title), ...paragraphs.map(text => node('p', text)));
  return section;
}

function progressText({ latest, attempts, completedAt }) {
  if (!latest) return '还没有答题记录';
  return `${completedAt ? '已完成' : '学习中'} · 已答 ${attempts} 次 · 最近一次 ${latest.score} / ${latest.total}`;
}

function quizForm(item, progress) {
  const form = node('form', '', 'panel');
  const result = node('p', '', 'result');
  result.setAttribute('role', 'status');
  result.hidden = true;
  const submit = node('button', '提交答案', 'primary');
  submit.type = 'submit';
  const retry = node('button', '再做一次', 'secondary');
  retry.type = 'button';
  retry.hidden = true;

  const questions = item.questions.map((question, index) => {
    const field = node('fieldset', '', 'question');
    const feedback = node('p', '', 'feedback');
    feedback.hidden = true;
    field.append(node('legend', `${index + 1}. ${question.prompt}`));
    question.options.forEach((option, choice) => {
      const input = node('input');
      input.type = 'radio';
      input.name = question.id;
      input.value = choice;
      input.required = true;
      const label = node('label', '', 'option');
      label.append(input, node('span', option));
      field.append(label);
    });
    field.append(feedback);
    return { field, feedback };
  });
  form.append(node('h2', '知识小测'), node('p', '答对全部题目，即可完成这项学习。', 'muted'),
    ...questions.map(({ field }) => field), result, submit, retry);

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || submit.hidden) return;
    submit.disabled = true;
    reportError();
    try {
      const fields = new FormData(form);
      const answers = item.questions.map(question => fields.get(question.id));
      if (answers.includes(null)) throw new Error('Incomplete quiz');
      const grade = await window.heritage.submit(item.id, answers.map(Number));
      grade.feedback.forEach((answer, i) => {
        const { field, feedback } = questions[i];
        const correct = answer.selected === answer.answer;
        feedback.classList.toggle('correct', correct);
        const label = correct ? '答对了！' : `正确答案：${item.questions[i].options[answer.answer]}。`;
        feedback.textContent = label + answer.explanation;
        feedback.hidden = false;
        field.disabled = true;
      });
      result.textContent = `答对 ${grade.score} / ${grade.total} 题。${grade.firstCompletion ? '这项非遗学习已完成！' : ''}`;
      result.hidden = false;
      progress.textContent = progressText(grade.progress);
      submit.hidden = true;
      retry.hidden = false;
      retry.focus({ preventScroll: true });
    } catch {
      result.textContent = '本次答题记录未能保存，请重试。';
      result.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  retry.addEventListener('click', () => {
    form.reset();
    for (const { field, feedback } of questions) {
      field.disabled = false;
      feedback.hidden = true;
    }
    result.hidden = true;
    submit.hidden = false;
    retry.hidden = true;
    questions[0].field.querySelector('input').focus();
  });
  return form;
}

async function showDetail(id) {
  const request = ++detailRequest;
  reportError();
  try {
    const item = await window.heritage.detail(id);
    if (request !== detailRequest) return;
    const back = node('button', '← 返回知识卡片', 'secondary');
    back.type = 'button';
    back.addEventListener('click', async () => {
      detail.hidden = true;
      library.hidden = false;
      reportError();
      await loadCards();
      (cards.querySelector(`[data-item="${id}"]`) ?? search).focus();
    });

    const hero = node('div', '', 'detail-hero');
    const title = node('h1', item.name);
    title.id = 'item-title';
    title.tabIndex = -1;
    const progress = node('p', progressText(item.progress), 'muted');
    const titleGroup = node('div');
    titleGroup.append(node('span', item.category, 'tag'), title, node('p', item.region, 'muted'),
      node('p', item.intro), progress);
    hero.append(titleGroup, illustration(item, 'art'));

    const subjects = panel('学科小练习', ...item.subjects.map(subject => `${subject.name} · ${subject.activity}`));
    const review = item.reviewStatus === 'source-checked' ? '资料已核对' : '待审核';
    const sources = panel('知识来源', `${review} · 配图为教学示意`);
    const source = node('button', item.source.name, 'source');
    source.type = 'button';
    source.addEventListener('click', () => {
      window.heritage.openSource(item.id).catch(() => {
        sources.append(node('p', '暂时不能打开来源网页。', 'error'));
      });
    });
    sources.append(source);
    detail.replaceChildren(back, hero, panel('历史背景', item.history), panel('技艺与特色', item.features),
      subjects, quizForm(item, progress), sources);
    library.hidden = true;
    detail.hidden = false;
    window.scrollTo(0, 0);
    title.focus({ preventScroll: true });
  } catch {
    if (request === detailRequest) reportError('暂时无法打开这张卡片，请重试。');
  }
}

search.addEventListener('input', loadCards);
category.addEventListener('change', loadCards);
loadCards();
