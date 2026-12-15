import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {authority} from "./hrTestAuthority.mjs";
import { rmSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {gateway,signature} from '../hrGateway.mjs';
import {randomBytes} from 'node:crypto';
import puppeteer from 'puppeteer';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const webDir = path.resolve(apiDir, '..', 'web');
const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-recruitment-browser-'));
async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

const apiPort = await freePort();
let webPort = await freePort();
while (webPort === apiPort) webPort = await freePort();
const apiUrl = `http://127.0.0.1:${apiPort}/api/v1`;
const webUrl = `http://127.0.0.1:${webPort}`;
const env = {
  ...process.env,
  USE_SQLITE: 'true', DATABASE_URL: '', PORT: String(apiPort), HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory, KIYOVN_DB_PATH: path.join(directory, 'test.sqlite'), KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'recruitment-browser@example.test', SEED_ADMIN_PASSWORD: 'Recruitment-Browser-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'RECRUITMENT-BROWSER-ADMIN', JWT_SECRET: 'recruitment-browser-isolated-test-secret',
};
const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);
const api = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const secret=randomBytes(32).toString('hex');
const ca=authority(directory);
const xml=process.env.TEST_HR_XML==='1';
const bridge=gateway({company:'demo',erp:apiUrl,file:path.join(directory,'events.db'),partners:{mock:{format:xml?'xml':'cms',type:'insurance',secret:randomBytes(32).toString('hex'),enabled:false,endpoint:'https://example.invalid/submit',...ca.policy},portal:{secret,type:'cv',jobs:{qa:'job-browser-qa'}}}});
await new Promise(ok=>bridge.listen(0,'127.0.0.1',ok));
const bridgeUrl='http://127.0.0.1:'+bridge.address().port;
const vite = spawn(process.execPath, [path.join(webDir, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(webPort), '--strictPort', '--host', '127.0.0.1'], {
  cwd: webDir, env: { ...process.env, VITE_API_URL: '/api/v1', KIYO_HR_BRIDGE_TARGET:bridgeUrl,KIYO_API_TARGET:new URL(apiUrl).origin }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
for (const child of [api, vite]) {
  child.stdout.on('data', chunk => { logs = (logs + chunk).slice(-10000); });
  child.stderr.on('data', chunk => { logs = (logs + chunk).slice(-10000); });
}

let browser;
let page;
let publicContext;
let publicPage;
const pageErrors = [];
const apiErrors = [];
try {
  for (const [url, child] of [[`${apiUrl}/health`, api], [webUrl, vite]]) {
    let ready = false;
    for (let attempt = 0; attempt < 450; attempt++) {
      try { ready = (await fetch(url)).ok; } catch {}
      if (ready) break;
      if (child.exitCode !== null) throw new Error(logs);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!ready) throw new Error(`Test server did not become ready: ${url}\n${logs}`);
  }

  const loginResponse = await fetch(`${apiUrl}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }),
  });
  const admin = await loginResponse.json();
  assert.equal(loginResponse.status, 200, JSON.stringify(admin));
  const token = admin.token || admin.access_token;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const suffix = Date.now().toString(36).toUpperCase();
  const jobKey='job-browser-qa';
  const jobResponse = await fetch(`${apiUrl}/collections/hr_job_openings`, {
    method: 'POST', headers,
    body: JSON.stringify({ record: { key: jobKey, jobCode: `TD-${suffix}`, title: 'Browser Status Regression', department: 'QA', level: 'Junior', headcountNeeded: 1, deadline: new Date(Date.now()+864000000).toISOString().slice(0,10), status: 'Đang tuyển dụng' } }),
  });
  assert.equal(jobResponse.status, 201, await jobResponse.text());
  const chrome = process.env.TEST_CHROME_PATH || (existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : await puppeteer.executablePath());
  browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: ['--no-sandbox', '--disable-gpu'] });
  page = await browser.newPage();
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && /\/collections\/hr_(job_openings|recruitment_candidates)/.test(response.url())) apiErrors.push(`HTTP ${response.status()} ${response.url()}`);
    if (response.status() >= 400 && response.url().includes('/files/')) apiErrors.push(`HTTP ${response.status()} ${response.url()}`);
    if (response.status() >= 400 && response.url().includes('/public/recruitment/')) apiErrors.push(`HTTP ${response.status()} ${response.url()}`);
  });
  await page.setViewport({ width: 1440, height: 1000 });
  await page.evaluateOnNewDocument(({ value, user }) => {
    localStorage.setItem('kiyovn_ui_mode','classic');
    localStorage.setItem('minepanel_token', value);
    localStorage.setItem('minepanel_user', JSON.stringify(user));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__publicRecruitmentLink = text; } } });
  }, { value: token, user: admin.user });
  await page.setContent('<h1>CV QA</h1><p>KIYOVN test candidate</p>');
  const pdf=Buffer.from(await page.pdf({format:'A4'}));
  const payload=JSON.stringify({company:'demo',event:'cv1',job:'qa',name:'QA CV',email:'qa-cv@example.test',phone:'0900000123',dataConsent:true,cv:{name:'test.pdf',contentBase64:pdf.toString('base64')}});
  const time=String(Math.floor(Date.now()/1000));
  const route='/api/v1/hr-bridge/apply/portal';
  const cv=await fetch(bridgeUrl+route,{method:'POST',headers:{'content-type':'application/json','x-hr-time':time,'x-hr-signature':signature(secret,route,time,payload)},body:payload});
  assert.equal(cv.status,200,await cv.text());
  const create=async(route,body)=>{
    const result=await fetch(apiUrl+route,{method:'POST',headers,body:JSON.stringify(body)});
    const json=await result.json();assert.equal(result.status,201,JSON.stringify(json));return json;
  };
  const {user:staff}=await create('/users',{name:'QA Insured',email:'qa-insured@example.test',employeeCode:'QA-INS',role:'USER',password:'Test-Insured-2026!Demo'});
  await create('/collections/insurance_adjustments',{record:{key:'QA-1',d02Code:'QA-1',employeeId:staff.id,adjustType:'Báo tăng mới',effectiveMonth:'2026-09',filingDate:'2026-09-05',workRegion:'I',newSalary:10000000}});
  await page.goto(webUrl+'/admin/ai',{waitUntil:'domcontentloaded'});
  const click=async text=>{
    const selector=await page.waitForFunction(label=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label&&b.getBoundingClientRect().width&&!b.disabled),{timeout:16000},text);
    await selector.asElement().click();
  };
  const check=async text=>{
    console.log('checking',text);
    await page.waitForFunction(label=>document.body.innerText.includes(label),{timeout:18000},text);
  };
  const input='textarea[placeholder*="Hỏi Vico"]';
  await page.waitForSelector(input,{timeout:45000});
  await page.focus(input);
  await page.keyboard.sendCharacter('mở BHXH');
  await page.keyboard.press('Enter');
  await check('Nhân sự · Đối chiếu BHXH');
  await check('Làm mới dữ liệu');
  await click('Tổng quan bảo hiểm');
  await check('Tổng quan bảo hiểm xã hội');
  await page.evaluate(()=>[...document.querySelectorAll('summary')].find(n=>n.textContent.includes('Kết nối BHXH')).click());
  await click('Kiểm tra đầu nối');
  await check('chỉ kiểm tra');
  await page.select('select[aria-label="Đầu nối BHXH"]','mock');
  await page.select('select[aria-label="Hồ sơ BHXH"]','D02:QA-1');
  const prepared=page.waitForResponse(r=>r.url().endsWith('/prepare/mock'));
  await click('Tải bản để ký');
  const packet=await (await prepared).json();
  assert.equal(packet.format,xml?'xml':'cms');
  const signed=xml?execFileSync(process.env.HR_PYTHON||'python3',['-c',`
import sys
from xml_token import sign,x509
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.asymmetric import padding
cert=x509.load_pem_x509_certificate(open(sys.argv[1],'rb').read())
key=serialization.load_pem_private_key(open(sys.argv[2],'rb').read(),password=None)
sys.stdout.buffer.write(sign(sys.stdin.buffer.read(),cert,lambda data:key.sign(data,padding.PKCS1v15(),hashes.SHA256())))
`,ca.policy.signerFile,path.join(path.dirname(ca.policy.signerFile),'leaf.key')],{cwd:path.join(apiDir,'hr'),input:Buffer.from(packet.payload,'base64')}):ca.sign(Buffer.from(packet.payload,'base64'));
  const pathSigned=path.join(directory,xml?'QA.xml':'QA.p7m');
  writeFileSync(pathSigned,signed);
  await (await page.$(xml?'input[accept=".xml"]':'input[accept*=".p7m"]')).uploadFile(pathSigned);
  await click('Xác thực chữ ký');
  await check(xml?'Chữ ký XML hợp lệ':'Chữ ký CMS hợp lệ');
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.disabled&&b.textContent.includes('Gửi qua đối tác'))));
  page.on('dialog',dialog=>dialog.accept());
  await page.screenshot({path:path.join(directory,'insurance.png')});
  await click('Bảng lương');
  await check('Tính lương tự động');
  await click('Kho CV');
  await check('qa-cv@example.test');
  await page.evaluate(()=>[...document.querySelectorAll('summary')].find(n=>n.textContent.includes('Đồng bộ từ website')).click());
  await click('Kiểm tra đầu nối');
  await check('Đơn vị demo');
  await check('Đã nhập CV');
  await check('Browser Status Regression · portal');
  await page.screenshot({path:path.join(directory,'inbox.png')});
  await click('Xem PDF');
  await page.waitForFunction(()=>{
    const el=document.querySelector('canvas[aria-label="CV trang 1"]:not([hidden])');
    if(!el||el.width<400)return false;
    const pixels=el.getContext('2d').getImageData(0,0,el.width,el.height).data;
    let ink=0;
    for(let i=0;i<pixels.length;i+=4) if(pixels[i]<60&&pixels[i+3]===255&&++ink>200)return true;
    return false;
  },{timeout:20000});
  await page.screenshot({path:path.join(directory,'cv.png')});
  assert.deepEqual(pageErrors,[]);
  assert.deepEqual(apiErrors,[]);
  console.log('PASS',directory);
} catch (error) {
  if (page) {
    console.error((await page.$eval('body', node => node.innerText).catch(() => '')).slice(-3000));
    await page.screenshot({ path: path.join(directory, 'failure.png'), fullPage: true }).catch(() => {});
    console.error('Browser errors:', JSON.stringify(pageErrors));
    console.error('Collection API errors:', JSON.stringify(apiErrors));
  }
  throw error;
} finally {
  bridge.close();rmSync(path.dirname(ca.policy.caFile),{force:true,recursive:true});
  if (browser) await browser.close();
  for (const child of [vite, api]) {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill();
      await exited;
    }
  }
}
