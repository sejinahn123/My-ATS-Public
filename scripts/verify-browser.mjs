import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { loadLocalEnv } from './load-local-env.mjs';

loadLocalEnv();
const root = fileURLToPath(new URL('..', import.meta.url));
const base = process.env.LOCAL_TEST_BASE_URL || `http://localhost:${process.env.WEB_PORT || 5173}`;
const browserPath = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(existsSync);
if (!browserPath) throw new Error('Set CHROME_PATH to a Chromium browser executable.');
await mkdir(path.join(root, 'tmp'), { recursive: true });
const profile = await mkdtemp(path.join(root, 'tmp', 'myats-browser-'));
const browser = spawn(browserPath, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true, stdio: 'ignore' });
const require = createRequire(new URL('../lib/db/package.json', import.meta.url));
const { Client } = require('pg');
const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const password = randomBytes(18).toString('hex');
const email = `browser-qa-${Date.now()}@example.test`;
let userId;
let ws;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
try {
  let port;
  for (let n = 0; n < 100; n++) {
    try { port = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await sleep(100); }
  }
  assert.ok(port, 'Browser did not start');
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  let nextId = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
  });
  function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 30_000);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  async function waitFor(expression) {
    for (let n = 0; n < 200; n++) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(100);
    }
    throw new Error(`UI did not become ready: ${expression}`);
  }
  async function navigate(route, ready) {
    await cdp('Page.navigate', { url: `${base}${route}` });
    await waitFor(`location.pathname === ${JSON.stringify(new URL(route, base).pathname)} && (${ready})`);
  }
  async function screenshot(name) {
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(path.join(root, 'tmp', name), Buffer.from(data, 'base64'));
  }
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: `${base}/dashboard` });
  await waitFor("location.pathname === '/login' && document.querySelector('input[type=password]')");
  const styles = await evaluate(`(() => {
    const container = document.querySelector('.min-h-screen');
    const heading = document.querySelector('h2');
    return { display: getComputedStyle(container).display, minHeight: getComputedStyle(container).minHeight,
      fontSize: getComputedStyle(heading).fontSize, background: getComputedStyle(container).backgroundColor };
  })()`);
  assert.equal(styles.display, 'flex');
  assert.equal(styles.minHeight, '900px');
  assert.equal(styles.fontSize, '30px');
  await screenshot('myats-login-desktop.png');
  console.log('PASS: protected route redirects to login; Tailwind computed styles', JSON.stringify(styles));

  const registration = await fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, name: '브라우저 검증' }),
  });
  assert.equal(registration.status, 201);
  userId = (await registration.json()).id;
  await evaluate(`(() => {
    const inputs = document.querySelectorAll('form input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    [${JSON.stringify(email)}, ${JSON.stringify(password)}].forEach((value, index) => {
      setter.call(inputs[index], value);
      inputs[index].dispatchEvent(new Event('input', { bubbles: true }));
    });
  })()`);
  await sleep(200);
  await evaluate("document.querySelector('form').requestSubmit()");
  await waitFor("location.pathname === '/dashboard' && document.body.innerText.includes('최근 면접')");
  assert.ok((await evaluate('document.body.innerText')).includes('FREE'));
  await screenshot('myats-dashboard-desktop.png');
  console.log('PASS: login form reaches dashboard with FREE status and empty recent lists');


  await navigate('/projects', "document.querySelector('h1')?.textContent === '프로젝트 자료'");
  await waitFor("document.body.innerText.includes('아직 등록한 프로젝트가 없습니다.')");
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === '프로젝트 등록').click()");
  await waitFor("document.querySelector('#project-name')");
  await evaluate(`(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const input = document.querySelector('#project-name'); setter.call(input, '브라우저 프로젝트'); input.dispatchEvent(new Event('input', {bubbles:true}));
    const area = document.querySelector('#project-description'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, '실제 UI 증빙 관리 검증'); area.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
  await sleep(100);
  await evaluate("document.querySelector('[role=dialog] form').requestSubmit()");
  await waitFor("/^\\/projects\\/\\d+$/.test(location.pathname) && document.body.innerText.includes('증빙 파일')");
  const projectRoute = await evaluate('location.pathname');
  const fixture = path.join(root, 'tmp', `browser-evidence-${Date.now()}.txt`);
  await writeFile(fixture, 'Browser evidence line 1\n<script>window.evidenceExecuted=true</script>\nBrowser evidence line 3. Browser evidence 프로젝트 구현을 담당했습니다.');
  const { root: domRoot } = await cdp('DOM.getDocument');
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: domRoot.nodeId, selector: 'input[type=file]' });
  await cdp('DOM.setFileInputFiles', { nodeId, files: [fixture] });
  await waitFor("document.body.innerText.includes('추출 완료') && document.querySelector('pre')?.textContent.includes('Browser evidence line 1')");
  assert.equal(await evaluate('window.evidenceExecuted === true'), false);
  assert.ok(await evaluate("document.querySelector('pre').textContent.includes('<script>')"));
  assert.ok(await evaluate("document.body.innerText.includes('1–3줄')"));
  await screenshot('myats-project-evidence-desktop.png');
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent === '수정').click()");
  await waitFor("document.querySelector('#project-name')");
  await evaluate(`(() => { const input=document.querySelector('#project-name'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'수정된 브라우저 프로젝트'); input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await sleep(100);
  await evaluate("document.querySelector('[role=dialog] form').requestSubmit()");
  await waitFor("document.querySelector('h1')?.textContent === '수정된 브라우저 프로젝트'");
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await screenshot('myats-project-evidence-mobile.png');
  const projectWidth = await evaluate('({viewport:innerWidth,content:document.documentElement.scrollWidth})');
  assert.ok(projectWidth.content <= projectWidth.viewport, `Project mobile overflow: ${JSON.stringify(projectWidth)}`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate('/analyses', "document.body.innerText.includes('기존 서류 심사')");
  const evidenceTab = await evaluate("(() => { const r=[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent==='증빙 기반 상세 피드백').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()");
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...evidenceTab });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...evidenceTab });
  await waitFor("document.querySelector('#feedback-source')");
  await evaluate(`(() => {
    const select = document.querySelector('#feedback-source');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'manual');
    select.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await waitFor("document.querySelector('#feedback-document')");
  await evaluate(`(() => {
    const field=document.querySelector('#feedback-document');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Browser evidence 프로젝트에 참여했습니다. 결과를 개선했습니다.');
    field.dispatchEvent(new Event('input',{bubbles:true}));
    const label=[...document.querySelectorAll('label')].find(l=>l.textContent.includes('수정된 브라우저 프로젝트'));
    label.querySelector('input[type=checkbox]').click();
  })()`);
  await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='분석 준비 및 저장' && !b.disabled)");
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='상세 피드백 생성').disabled"),true);
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='분석 준비 및 저장').click()");
  await waitFor("location.pathname.startsWith('/analyses/evidence/') && document.querySelector('[data-testid=feedback-original]')");
  assert.equal(await evaluate("document.querySelector('[data-testid=feedback-original]').textContent"),'Browser evidence 프로젝트에 참여했습니다. 결과를 개선했습니다.');
  assert.ok(await evaluate("document.body.innerText.includes('AI 피드백이 생성되지 않았습니다.')"));
  await evaluate("document.querySelector('details summary').click()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='현재 원문 확인').click()");
  await waitFor("document.querySelector('[role=dialog] pre')?.textContent.includes('Browser evidence line 1')");
  assert.equal(await evaluate('window.evidenceExecuted === true'),false);
  await evaluate("document.querySelector('[role=dialog] button').click()");
  await waitFor("!document.querySelector('[role=dialog]')");
  await screenshot('myats-evidence-feedback-prepared.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  const feedbackWidth = await evaluate('({viewport:innerWidth,content:document.documentElement.scrollWidth})');
  assert.ok(feedbackWidth.content <= feedbackWidth.viewport, `Feedback mobile overflow: ${JSON.stringify(feedbackWidth)}`);
  await screenshot('myats-evidence-feedback-mobile.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='분석 기록 삭제').click()");
  await waitFor("document.querySelector('[role=alertdialog]')");
  await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b=>b.textContent==='삭제').click()");
  await waitFor("location.pathname==='/analyses' && document.body.innerText.includes('저장된 상세 피드백 기록이 없습니다.')");
  console.log('PASS: evidence-feedback tab, manual input, project selection, private preparation/storage, live source view, no fake AI, mobile and deletion');
  // Seed only this QA user's resume. The existing resume-create API starts
  // automatic paid career analysis, which this browser check must not invoke.
  const interviewResume = (await db.query('INSERT INTO resumes(user_id,title,content) VALUES($1,$2,$3) RETURNING id', [userId, '브라우저 면접 이력서', '<p>경영학과 3학년 재학생입니다.</p><p>Browser evidence 프로젝트 구현을 담당했습니다.</p><p>신규사업 기획 업무를 수행했습니다.</p>'])).rows[0].id;
  if (process.env.VERIFY_SALARY_UI === '1') {
    const reportRoute = `/resumes/${interviewResume}/report`;
    await navigate('/resumes', "document.body.innerText.includes('전체 리포트 보기')");
    await evaluate(`document.querySelector('a[href="${reportRoute}"]').click()`);
    await waitFor("document.querySelector('[data-testid=career-report-page] [role=tab]')");
    const goTab = async label => {
      await evaluate(`[...document.querySelectorAll('[role=tab]')].find(node=>node.textContent.trim()===${JSON.stringify(label)})
        .dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0}))`);
      await waitFor(`document.querySelector('[role=tab][aria-selected=true]').textContent.trim()===${JSON.stringify(label)}`);
    };
    await goTab('연봉 분석');
    const occupation = "[id^=salary-occupation-]";
    await waitFor(`document.querySelector(${JSON.stringify(occupation)})?.querySelector('option[value="3"]')`);
    await evaluate(`(() => {
      const select = document.querySelector(${JSON.stringify(occupation)});
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'3');
      select.dispatchEvent(new Event('change',{bubbles:true}));
      const field = document.querySelector('[id^=salary-target-]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'경영기획');
      field.dispatchEvent(new Event('input',{bubbles:true}));
      [...document.querySelectorAll('label')].find(l=>l.textContent.includes('인정할 근무 경력이 없는 신입')).querySelector('input').click();
    })()`);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='선택 저장 및 산정').click()");
    await waitFor("document.body.innerText.includes('예상 연봉') && document.body.innerText.includes('1년미만')");
    assert.equal(await evaluate("document.querySelectorAll('[data-testid^=wage-band-]').length"), 5);
    await evaluate("[...document.querySelectorAll('summary')].find(node => node.textContent === '연봉 산정 기준').click()");
    assert.ok(await evaluate("document.body.innerText.includes('SHA-256') && document.body.innerText.includes('월임금총액')"));
    await goTab('직무 역량');
    await evaluate(`(() => {
      const field=document.querySelector('input[aria-label="NCS 세분류 이름 또는 코드"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'경영기획');
      field.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='직무 검색').click()");
    await waitFor("document.querySelector('[data-testid=career-ncs]')?.innerText.includes('경영기획') && document.body.innerText.includes('확인된 직무 경험')");
    assert.equal(await evaluate("document.body.innerText.includes('02010101')"), false);
    await goTab('종합 분석');
    await evaluate("[...document.querySelectorAll('summary')].find(node => node.textContent === '비교할 프로젝트 자료 선택').click()");
    await waitFor("[...document.querySelectorAll('label')].some(label => label.textContent.includes('수정된 브라우저 프로젝트'))");
    await evaluate("[...document.querySelectorAll('label')].find(label => label.textContent.includes('수정된 브라우저 프로젝트')).querySelector('input').click()");
    await evaluate("[...document.querySelectorAll('button')].find(node=>node.textContent === '이력서 심층 분석').click()");
    await waitFor("document.querySelector('[data-testid=career-report-overview]') && document.querySelector('[data-testid=career-finding]')");
    await evaluate("document.querySelector('[data-testid=career-finding] summary').click()");
    assert.ok(await evaluate("document.querySelector('[data-testid=career-finding]').innerText.includes('프로젝트 증빙')"));
    await screenshot('myats-career-report.png');
    await goTab('8주 계획');
    await evaluate(`(() => {
      const set = (label, value) => {
        const input = [...document.querySelectorAll('label')].find(node => node.textContent.startsWith(label)).querySelector('input,select');
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
        input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      };
      set('로드맵 목표 직무', '경영기획');
      set('현재 상태', 'student');
      set('주당 가능 시간', '1.25');
    })()`);
    await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='8주 로드맵 생성').click()");
    await waitFor("document.querySelectorAll('[data-testid=roadmap-week]').length === 8");
    await evaluate("document.querySelector('[data-testid=roadmap-week] input[type=checkbox]').click()");
    await waitFor("document.body.innerText.includes('완료 과제 1 / 8개')");
    await evaluate("document.querySelector('[data-testid=roadmap-week] summary').click()");
    assert.ok(await evaluate("document.querySelector('[data-testid=roadmap-week] blockquote')?.innerText.includes('이력서')"));
    await cdp('Page.reload');
    await waitFor("document.body.innerText.includes('완료 과제 1 / 8개')");
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    assert.ok(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'));
    await screenshot('myats-career-report-mobile.png');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await goTab('면접 준비');
    await evaluate("[...document.querySelectorAll('a')].find(node=>node.textContent === '프로젝트 검증 면접에서 연습하기').click()");
    await waitFor("location.pathname === '/interviews' && document.querySelector('#project-interview-resume') && [...document.querySelectorAll('label')].some(label => label.textContent.includes('수정된 브라우저 프로젝트') && label.querySelector('input')?.checked)");
    assert.equal(await evaluate("document.querySelector('#project-interview-resume').value"), String(interviewResume));
    const companyId = (await db.query('INSERT INTO companies(user_id,name,job_description) VALUES($1,$2,$3) RETURNING id', [userId, 'Browser Salary QA', '전략기획 담당'])).rows[0].id;
    const analysisId = (await db.query("INSERT INTO analyses(user_id,resume_id,company_id,status) VALUES($1,$2,$3,'failed') RETURNING id", [userId, interviewResume, companyId])).rows[0].id;
    await navigate(`/analyses/${analysisId}`, "document.body.innerText.includes('직업군별 참고 연봉') && document.body.innerText.includes('경력 확인 후 계산')");
    assert.ok(await evaluate("document.body.innerText.includes('AI 심사를 완료하지 못했습니다')"));
    console.log('PASS: tabbed career report, exact evidence, wage chart, NCS, saved tasks, mobile, interview preselection, independent company salary scope');
  }
  await navigate('/interviews', "document.body.innerText.includes('기존 면접 연습')");
  const interviewTab = await evaluate("(() => { const r=[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent==='프로젝트 검증 면접').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()");
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...interviewTab });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...interviewTab });
  await waitFor("document.querySelector('#project-interview-resume') && document.body.innerText.includes('수정된 브라우저 프로젝트')");
  await evaluate(`(() => {
    const select=document.querySelector('#project-interview-resume');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,${JSON.stringify(String(interviewResume))});
    select.dispatchEvent(new Event('change',{bubbles:true}));
    const count=document.querySelector('#project-interview-count');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(count,'3'); count.dispatchEvent(new Event('change',{bubbles:true}));
    const depth=document.querySelector('#project-interview-depth');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(depth,'1'); depth.dispatchEvent(new Event('change',{bubbles:true}));
    [...document.querySelectorAll('label')].find(l=>l.textContent.includes('수정된 브라우저 프로젝트')).querySelector('input[type=checkbox]').click();
  })()`);
  await waitFor("[...document.querySelectorAll('button')].some(b=>b.textContent==='면접 준비 및 저장' && !b.disabled) && document.body.innerText.includes('첨부 자료 확인')");
  assert.equal(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='프로젝트 검증 면접 시작').disabled"), true);
  await screenshot('myats-project-interview-setup.png');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='면접 준비 및 저장').click()");
  await waitFor("location.pathname.startsWith('/interviews/project/') && document.body.innerText.includes('첫 질문이 아직 생성되지 않았습니다.')");
  const interviewRoute = await evaluate('location.pathname');
  assert.ok(await evaluate("document.body.innerText.includes('질문 0 / 3개') && document.body.innerText.includes('최대 1단계')"));
  assert.equal(await evaluate("document.querySelector('#project-interview-answer')"), null);
  await evaluate("[...document.querySelectorAll('summary')].find(s=>s.textContent==='준비 당시 검색된 자료').click()");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='현재 원문 확인').click()");
  await waitFor("document.querySelector('[role=dialog] pre')?.textContent.includes('Browser evidence line 1')");
  assert.equal(await evaluate('window.evidenceExecuted === true'), false);
  await evaluate("document.querySelector('[role=dialog] button').click()");
  await waitFor("!document.querySelector('[role=dialog]')");
  await screenshot('myats-project-interview-prepared.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(350);
  const interviewWidth = await evaluate(`(() => { const main=document.querySelector('main'), r=main.getBoundingClientRect(); return {viewport:innerWidth, content:document.documentElement.scrollWidth, mainLeft:r.left, mainWidth:r.width, margin:getComputedStyle(main).marginLeft, body:getComputedStyle(document.body).cssText, direction:getComputedStyle(main.parentElement).flexDirection}; })()`);
  assert.ok(interviewWidth.content <= interviewWidth.viewport, `Interview mobile overflow: ${JSON.stringify(interviewWidth)}`);
  assert.ok(interviewWidth.mainLeft < 30 && interviewWidth.mainWidth >= 350, `Interview mobile content width: ${JSON.stringify(interviewWidth)}`);
  await screenshot('myats-project-interview-mobile.png');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='면접 종료').click()");
  await waitFor("document.querySelector('[role=alertdialog]')");
  await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b=>b.textContent==='종료').click()");
  await waitFor("document.body.innerText.includes('면접을 종료했습니다.')");
  await navigate('/interviews', "document.body.innerText.includes('기존 면접 연습')");
  await evaluate("history.replaceState(null,'','/interviews?mode=project')");
  await cdp('Page.reload');
  await waitFor("[...document.querySelectorAll('a')].some(a=>a.getAttribute('href')===" + JSON.stringify(interviewRoute) + ")");
  await evaluate(`[...document.querySelectorAll('a')].find(a=>a.getAttribute('href')===${JSON.stringify(interviewRoute)}).click()`);
  await waitFor("document.body.innerText.includes('면접을 종료했습니다.')");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='면접 기록 삭제').click()");
  await waitFor("document.querySelector('[role=alertdialog]')");
  await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b=>b.textContent==='삭제').click()");
  await waitFor("location.pathname==='/interviews' && document.body.innerText.includes('저장된 프로젝트 검증 면접이 없습니다.')");
  console.log('PASS: project-interview tab, saved resume, optional company, project/files/count/depth selection, keyless preparation, real source dialog, no fake questions, manual end, previous history, deletion and mobile');
  await navigate(projectRoute, "document.body.innerText.includes('증빙 파일')");
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.includes('파일 삭제')).click()");
  await waitFor("document.querySelector('[role=alertdialog]')");
  await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b => b.textContent === '삭제').click()");
  await waitFor("!document.querySelector('pre') && document.body.innerText.includes('프로젝트를 설명하는 문서나 코드를 추가해주세요.')");
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.includes('프로젝트 삭제')).click()");
  await waitFor("document.querySelector('[role=alertdialog]')");
  await evaluate("[...document.querySelectorAll('[role=alertdialog] button')].find(b => b.textContent === '삭제').click()");
  await waitFor("location.pathname === '/projects' && document.body.innerText.includes('아직 등록한 프로젝트가 없습니다.')");
  await rm(fixture, { force: true });
  console.log('PASS: project UI create/edit/delete, file upload/extraction/delete, location display, escaped text and mobile layout');

  for (const [route, text] of [
    ['/resumes', '이력서'], ['/companies', '회사'], ['/analyses', '심사'],
    ['/interviews', '면접'], ['/cover-letter', '자기소개서'], ['/subscription', '구독'],
  ]) {
    await navigate(route, `document.body.innerText.includes(${JSON.stringify(text)})`);
    await sleep(250);
    assert.ok(await evaluate("document.querySelector('main')?.innerText.trim().length > 0"));
    console.log(`PASS: browser page ${route}`);
  }
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await navigate('/dashboard', "document.body.innerText.includes('최근 면접')");
  const widths = await evaluate('({viewport:innerWidth,content:document.documentElement.scrollWidth})');
  assert.ok(widths.content <= widths.viewport, `Mobile overflow: ${JSON.stringify(widths)}`);
  await screenshot('myats-dashboard-mobile.png');
  assert.deepEqual(errors, [], 'Uncaught browser exceptions');
  console.log('PASS: mobile dashboard has no horizontal overflow; no uncaught browser exceptions');
} finally {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ id: 999999, method: 'Browser.close' }));
    ws.close();
  } else browser.kill();
  await sleep(500);
  if (userId) {
    const storage = path.resolve(process.env.EVIDENCE_STORAGE_DIR || path.join(root, '.local/project-evidence'));
    const owned = path.resolve(storage, String(userId));
    assert.ok(owned.startsWith(storage + path.sep) && path.basename(owned) === String(userId));
    await rm(owned, { recursive: true, force: true });
    await db.query('DELETE FROM project_interview_sessions WHERE user_id=$1', [userId]);
    await db.query('DELETE FROM analyses WHERE user_id=$1', [userId]);
    await db.query('DELETE FROM companies WHERE user_id=$1', [userId]);
    await db.query('DELETE FROM resumes WHERE user_id=$1', [userId]);
    await db.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1", [String(userId)]);
    await db.query('DELETE FROM users WHERE id = $1', [userId]);
  }
  await db.end();
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
