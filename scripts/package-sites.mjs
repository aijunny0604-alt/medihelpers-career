import { resumePublicationMissing } from '../src/resumeReadiness.js';
import { SIGNUP_PROFESSIONS } from '../src/signupModel.js';
import { postPublicUntil } from '../src/jobPostLifecycle.js';
import { migrationControl, migrationGate } from '../src/migrationGate.js';
import { normalizeContactPhone } from '../src/contactPhone.js';
import { normalizeWebsiteUrl } from '../src/websiteUrl.js';
import { validateBusinessNumber } from '../src/businessNumber.js';
import { serviceFailure } from '../server/serviceFailure.js';
import { inspectUploadImage } from '../server/uploadImageValidation.js';
import { legacyPaymentBridge } from '../server/legacyPaymentBridge.js';
import { talent } from '../src/data.js';
import { demoTalentDetail } from '../src/talentDetailAccess.js';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { backupUploadedAt } from '../src/adminStorage.js';
import { PRIVACY_FORM_VERSION, PRIVACY_SCOPES, makeConsentSnapshot } from '../src/privacyConsent.js';
import { accountSchemaStatements, adminConsoleSchemaStatements, commerceSchemaStatements, consultationSchemaStatements, hospitalVerificationSchemaStatements, memberCenterSchemaStatements, recruitmentCrmSchemaStatements, publicContentIndexStatement } from '../db/schema.js';
import { addInclusiveExposureDays, buildExposureWindow, normalizeExposureWindow } from '../src/billingPeriods.js';

// 빌드 타깃: 기본은 OpenAI Sites(정적 파일을 Worker에 base64 인라인).
// --target=cloudflare 이면 Cloudflare Workers용으로 만든다:
//   정적 파일을 인라인하지 않고 Static Assets(env.ASSETS)로 서빙 → Worker 번들 크기 급감(제한 대응).
const target = process.argv.includes('--target=cloudflare') ? 'cloudflare' : 'sites';
const inlineAssets = target !== 'cloudflare';
const outRoot = target === 'cloudflare' ? 'dist-cf' : 'dist';

const sourceDir = 'client-build';
const html = await readFile(path.join(sourceDir, 'index.html'), 'utf8');
const cssMatch = html.match(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
const jsMatch = html.match(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
if (!cssMatch || !jsMatch) throw new Error('Vite assets were not found');
// Serve every Vite chunk, including shared modules and lazy route CSS.
// Only files produced in the build's assets directory are exposed.
const assetPrefix = jsMatch[1].slice(0, jsMatch[1].lastIndexOf('/') + 1);
const builtAssets = {};
for (const name of await readdir(path.join(sourceDir, 'assets'))) {
  const type = name.endsWith('.js') ? 'application/javascript' : name.endsWith('.css') ? 'text/css' : '';
  if (!type) continue;
  builtAssets[assetPrefix + name] = {
    body: await readFile(path.join(sourceDir, 'assets', name), 'utf8'),
    type: type + '; charset=utf-8'
  };
}
const logoSvg = await readFile(path.join(sourceDir, 'medihelpers-logo.svg'), 'utf8');
// cloudflare 타깃에서는 인라인하지 않는다(빈 문자열). 정적 파일은 Static Assets가 서빙한다.
const readBase64 = async (...segments) => inlineAssets
  ? (await readFile(path.join(sourceDir, ...segments))).toString('base64')
  : '';
const ogBase64 = await readBase64('og-medihelpers-v2.jpg');
const faviconBase64 = await readBase64('favicon.png');
const appleIconBase64 = await readBase64('apple-touch-icon.png');
const samcheonpoBrandBase64 = await readBase64('samcheonpo-jeil-brand-mark.png');
const samcheonpoHorizontalLogoBase64 = await readBase64('samcheonpo-jeil-horizontal-logo-v2.png');
const isarangBrandBase64 = await readBase64('isarang-children-brand-mark.png');
const isarangBannerBase64 = await readBase64('isarang-children-recruitment-banner-v2.png');
const recruitGeneralBannerBase64 = await readBase64('banners', 'recruit-general-v1.jpg');
const recruitSpineBannerBase64 = await readBase64('banners', 'recruit-spine-v1.jpg');
const recruitCheckupBannerBase64 = await readBase64('banners', 'recruit-checkup-v1.jpg');
const recruitWomenBannerBase64 = await readBase64('banners', 'recruit-women-v1.jpg');
const recruitDiagnosticsBannerBase64 = await readBase64('banners', 'recruit-diagnostics-v1.jpg');
const recruitPediatricBannerBase64 = await readBase64('banners', 'recruit-pediatric-v1.jpg');
const recruitWellnessBannerBase64 = await readBase64('banners', 'recruit-wellness-v1.jpg');
const medicalBlueTemplateBase64 = await readBase64('banners', 'templates', 'medical-blue-v1.jpg');
const wellnessMintTemplateBase64 = await readBase64('banners', 'templates', 'wellness-mint-v1.jpg');
const diagnosticNavyTemplateBase64 = await readBase64('banners', 'templates', 'diagnostic-navy-v1.jpg');
const careLavenderTemplateBase64 = await readBase64('banners', 'templates', 'care-lavender-v1.jpg');
const rehabCoralTemplateBase64 = await readBase64('banners', 'templates', 'rehab-coral-v1.jpg');
const surgicalTealTemplateBase64 = await readBase64('banners', 'templates', 'surgical-teal-v1.jpg');
const mediAngelBase64 = await readBase64('assets', 'medi-angel-assistant-v2.png');
const heroPosterBase64 = await readBase64('hero-medihelpers-poster.jpg');
const heroVideoBase64 = await readBase64('hero-medihelpers.mp4');

await rm(outRoot, { recursive: true, force: true });
await mkdir(`${outRoot}/server`, { recursive: true });
if (inlineAssets) {
  await mkdir(`${outRoot}/.openai`, { recursive: true });
  await cp('.openai/hosting.json', `${outRoot}/.openai/hosting.json`);
  await cp('drizzle', `${outRoot}/.openai/drizzle`, { recursive: true });
} else {
  // Cloudflare: 정적 파일을 그대로 복사해 Static Assets로 서빙한다.
  await cp(sourceDir, `${outRoot}/public`, { recursive: true });
  await cp('drizzle', `${outRoot}/drizzle`, { recursive: true });
}
// OpenAI Sites 런타임이 요구하는 named export 묶음.
// Cloudflare Workers는 default export 외의 named export도 핸들러로 해석하려 해서
// `buildId` 같은 문자열 export가 있으면 부팅 자체가 실패한다("not of type 'function or ExportedHandler'").
// 따라서 Sites 타깃일 때만 내보낸다.
const sitesOnlyExports = target === 'cloudflare' ? '' : [
  "export const buildId = 'medihelpers-static';",
  'export const hasMiddleware = false;',
  "export const pageRoutes = [{ pattern: '/', patternParts: [], isDynamic: false, params: [] }];",
  "export const vinextConfig = { basePath: '', assetPrefix: '', trailingSlash: false, redirects: [], rewrites: { beforeFiles: [], afterFiles: [], fallback: [] }, headers: [], i18n: null, images: {} };",
  'export function normalizeDataRequest(request) { return { request, normalizedPathname: new URL(request.url).pathname, isDataReq: false }; }',
  "export function matchPageRoute(url) { const pathname = new URL(url, 'https://site.local').pathname; return !pathname.includes('.') ? { route: pageRoutes[0], params: {} } : null; }",
  'export function matchApiRoute() { return null; }',
  'export async function runMiddleware() { return { continue: true }; }',
  "export async function handleApiRoute() { return new Response('Not Found', { status: 404 }); }",
  "export async function renderPage(request, url) { const pathname = new URL(url, request.url).pathname; if (pathname.includes('.')) return new Response('Not Found', { status: 404 }); return responseFor(new Request(new URL(pathname, request.url))); }",
].join('\n');
const inicisServer = (await readFile('server/inicisStandard.js', 'utf8')).replace(/^export /gm, '');
const manualRefundServer = (await readFile('server/manualInicisRefund.js', 'utf8')).replace(/^export /gm, '');
const dbInitializationServer = (await readFile('server/dbInitialization.js', 'utf8')).replace(/^export /gm, '');
const paymentExceptionsServer = (await readFile('server/paymentExceptions.js', 'utf8')).replace(/^export /gm, '');
const paymentLedgerServer = (await readFile('server/paymentLedger.js', 'utf8')).replace(/^export /gm, '');
const uploadsServer = (await readFile('server/d1Uploads.js', 'utf8')).replace(/^export /gm, '');
const retentionServer = (await readFile('server/d1Retention.js', 'utf8')).replace(/^export /gm, '');
const talentCreditsServer = (await readFile('server/talentCredits.js', 'utf8')).replace(/^export /gm, '');
const server = `${inicisServer}
${talentCreditsServer}
${manualRefundServer}
${dbInitializationServer}
const initializeDbOnce = createDbInitializer();
${paymentLedgerServer}
${paymentExceptionsServer}
${uploadsServer}
${validateBusinessNumber.toString()}
${retentionServer}
function getUploadStorage(env) {
  return env.UPLOADS || env.BACKUPS || (env.D1_UPLOADS_ENABLED === 'true' && env.DB ? createD1UploadStorage(env.DB) : null);
}
${migrationControl.toString()}
${migrationGate.toString()}
${normalizeContactPhone.toString()}
${normalizeWebsiteUrl.toString()}
${serviceFailure.toString()}
${inspectUploadImage.toString()}
${target === 'cloudflare' ? legacyPaymentBridge.toString() : ''}
const html = ${JSON.stringify(html)};
const builtAssets = ${JSON.stringify(builtAssets)};
const logoSvg = ${JSON.stringify(logoSvg)};
const ogBase64 = ${JSON.stringify(ogBase64)};
const faviconBase64 = ${JSON.stringify(faviconBase64)};
const appleIconBase64 = ${JSON.stringify(appleIconBase64)};
const samcheonpoBrandBase64 = ${JSON.stringify(samcheonpoBrandBase64)};
const samcheonpoHorizontalLogoBase64 = ${JSON.stringify(samcheonpoHorizontalLogoBase64)};
const isarangBrandBase64 = ${JSON.stringify(isarangBrandBase64)};
const isarangBannerBase64 = ${JSON.stringify(isarangBannerBase64)};
const recruitGeneralBannerBase64 = ${JSON.stringify(recruitGeneralBannerBase64)};
const recruitSpineBannerBase64 = ${JSON.stringify(recruitSpineBannerBase64)};
const recruitCheckupBannerBase64 = ${JSON.stringify(recruitCheckupBannerBase64)};
const recruitWomenBannerBase64 = ${JSON.stringify(recruitWomenBannerBase64)};
const recruitDiagnosticsBannerBase64 = ${JSON.stringify(recruitDiagnosticsBannerBase64)};
const recruitPediatricBannerBase64 = ${JSON.stringify(recruitPediatricBannerBase64)};
const recruitWellnessBannerBase64 = ${JSON.stringify(recruitWellnessBannerBase64)};
const medicalBlueTemplateBase64 = ${JSON.stringify(medicalBlueTemplateBase64)};
const wellnessMintTemplateBase64 = ${JSON.stringify(wellnessMintTemplateBase64)};
const diagnosticNavyTemplateBase64 = ${JSON.stringify(diagnosticNavyTemplateBase64)};
const careLavenderTemplateBase64 = ${JSON.stringify(careLavenderTemplateBase64)};
const rehabCoralTemplateBase64 = ${JSON.stringify(rehabCoralTemplateBase64)};
const surgicalTealTemplateBase64 = ${JSON.stringify(surgicalTealTemplateBase64)};
const mediAngelBase64 = ${JSON.stringify(mediAngelBase64)};
const heroPosterBase64 = ${JSON.stringify(heroPosterBase64)};
const heroVideoBase64 = ${JSON.stringify(heroVideoBase64)};
const accountSchemaStatements = ${JSON.stringify(accountSchemaStatements)};
const consultationSchemaStatements = ${JSON.stringify(consultationSchemaStatements)};
const memberCenterSchemaStatements = ${JSON.stringify(memberCenterSchemaStatements)};
const commerceSchemaStatements = ${JSON.stringify(commerceSchemaStatements)};
const recruitmentCrmSchemaStatements = ${JSON.stringify(recruitmentCrmSchemaStatements)};
const adminConsoleSchemaStatements = ${JSON.stringify(adminConsoleSchemaStatements)};
const hospitalVerificationSchemaStatements = ${JSON.stringify(hospitalVerificationSchemaStatements)};
const addInclusiveExposureDays = ${addInclusiveExposureDays.toString()};
const buildExposureWindow = ${buildExposureWindow.toString()};
const normalizeExposureWindow = ${normalizeExposureWindow.toString()};
const termsVersion = 'terms-v1.0-2026-07-18';
const backupUploadedAt = ${backupUploadedAt.toString()};
const PRIVACY_FORM_VERSION = ${JSON.stringify(PRIVACY_FORM_VERSION)};
const PRIVACY_SCOPES = ${JSON.stringify(PRIVACY_SCOPES)};
const makeConsentSnapshot = ${makeConsentSnapshot.toString()};
function consentEvent(env, accountId, scope, resourceId, recipient = '', granted = true) {
  return env.DB.prepare('INSERT INTO processing_consent_events (id, account_id, scope, resource_id, document_version, notice_json) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), accountId, scope, resourceId, PRIVACY_FORM_VERSION, JSON.stringify({ ...makeConsentSnapshot(scope, recipient), granted }));
}
const privacyNoticeVersion = 'privacy-v1.4-2026-10-19';
const defaultPublicOrigin = 'https://medihelpers-career.junnyai.chatgpt.site';
const publicSitemapRoutes = ['/', '/jobs', '/medical-staff', '/headhunting', '/advertise', '/terms', '/privacy', '/refund', '/withdrawal'];
function publicOrigin(request) {
  try { return new URL(request.url).origin; } catch { return defaultPublicOrigin; }
}
function htmlDocument(request) {
  const url = new URL(request.url);
  const origin = url.origin;
  const canonical = origin + (url.pathname === '/' ? '/' : url.pathname.replace(/\\\/$/, ''));
  return html
    .replace('href="' + defaultPublicOrigin + '/"', 'href="' + canonical + '"')
    .replace('property="og:url" content="' + defaultPublicOrigin + '/"', 'property="og:url" content="' + canonical + '"')
    .split(defaultPublicOrigin + '/og-medihelpers-v2.jpg').join(origin + '/og-medihelpers-v2.jpg');
}
function robotsText(request) {
  const origin = publicOrigin(request);
  return ['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /mypage', 'Disallow: /api/', 'Disallow: /signup', 'Disallow: /login', 'Disallow: /resume', 'Disallow: /request/', 'Sitemap: ' + origin + '/sitemap.xml', ''].join('\\n');
}
function sitemapXml(request) {
  const origin = publicOrigin(request);
  const urls = publicSitemapRoutes.map(route => '<url><loc>' + origin + route + '</loc><changefreq>' + (route === '/' ? 'daily' : 'weekly') + '</changefreq><priority>' + (route === '/' ? '1.0' : '0.8') + '</priority></url>').join('');
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls + '</urlset>';
}
const webManifest = JSON.stringify({ name:'메디헬퍼스', short_name:'메디헬퍼스', description:'의사·의료인 채용과 병원 헤드헌팅 서비스', start_url:'/', display:'standalone', background_color:'#ffffff', theme_color:'#0b63f6', icons:[{ src:'/favicon.png', sizes:'any', type:'image/png' }] });
function binary(base64) { return Uint8Array.from(atob(base64), value => value.charCodeAt(0)); }
function binaryAsset(request, base64, contentType, cacheControl = 'public, max-age=31536000, immutable') {
  const bytes = binary(base64);
  const headers = {
    'content-type': contentType,
    'cache-control': cacheControl,
    'accept-ranges': 'bytes',
    'x-content-type-options': 'nosniff'
  };
  const range = request.headers.get('range');
  if (!range) {
    headers['content-length'] = String(bytes.length);
    return new Response(bytes, { status: 200, headers });
  }
  const match = range.match(/^bytes=(\\d*)-(\\d*)$/);
  if (!match) {
    headers['content-range'] = 'bytes */' + bytes.length;
    return new Response(null, { status: 416, headers });
  }
  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : bytes.length - 1;
  if (!match[1] && match[2]) {
    const suffixLength = Number(match[2]);
    start = Math.max(0, bytes.length - suffixLength);
    end = bytes.length - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= bytes.length) {
    headers['content-range'] = 'bytes */' + bytes.length;
    return new Response(null, { status: 416, headers });
  }
  end = Math.min(end, bytes.length - 1);
  headers['content-range'] = 'bytes ' + start + '-' + end + '/' + bytes.length;
  headers['content-length'] = String(end - start + 1);
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}
function unreadableResponseText(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return false;
  if (text.includes('\uFFFD')) return true;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(text)) return true;
  const compact = text.replace(/\\s/g, '');
  if (compact.length >= 3 && /^[?？□○◯●ㆍ·._\\-]+$/u.test(compact)) return true;
  const markers = text.match(/[ÃÂâðìëêí]/g) || [];
  return markers.length >= 2 && !/[가-힣]/u.test(text);
}
function sanitizeResponseData(value) {
  if (typeof value === 'string') return unreadableResponseText(value) ? '' : value;
  if (Array.isArray(value)) return value.map(sanitizeResponseData);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeResponseData(item)]));
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(sanitizeResponseData(data)), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
}
function signupEnabled(env) {
  const approvedCopyEmbedded = !termsVersion.includes('draft') && !privacyNoticeVersion.includes('draft');
  const accountSecretReady = env && typeof env.ACCOUNT_HASH_SECRET === 'string' && env.ACCOUNT_HASH_SECRET.length >= 32;
  // 'published' records the operator's release decision, not a legal certification.
  return approvedCopyEmbedded && accountSecretReady && env.SIGNUP_ENABLED === 'true' && ['published', 'approved'].includes(env.LEGAL_DOCUMENT_STATUS);
}
function testAccountSwitchEnabled(env) {
  // [보안] 설정값이 없으면 꺼진 것으로 본다. 명시적으로 'true'일 때만 테스트 계정을 쓴다.
  return Boolean(env) && env.TEST_ACCOUNT_SWITCH_ENABLED === 'true';
}
const authCookieName = 'mh_session';
const authSessionSeconds = 60 * 60 * 24 * 7;
const passwordIterations = 100000;
const testAccountPassword = 'medihelpers1234';
const testAccountDefinitions = Object.freeze({
  doctor: { email:'doctor-test@medihelpers.co.kr', role:'doctor', displayName:'의료인 회원', phone:'010-0000-0000' },
  admin: { email:'admin@medihelpers.co.kr', role:'doctor', displayName:'관리자' },
  hospital: {
    email:'hospital-test@medihelpers.co.kr', role:'hospital', displayName:'병원 회원',
    organization:'메디헬퍼스 테스트병원', phone:'010-0000-0000', jobTitle:'채용 담당자'
  }
});
function bytesToHex(bytes) {
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
}
function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}
function cookieValue(request, name) {
  const cookies = String(request.headers.get('cookie') || '').split(';');
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() === name) return cookie.slice(separator + 1).trim();
  }
  return '';
}
function bearerToken(request) {
  const authorization = String(request.headers.get('authorization') || '');
  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/i);
  return match ? match[1] : '';
}
function requestAuthTokens(request) {
  // HttpOnly 쿠키가 정상 저장된 브라우저에서는 쿠키가 계정 상태의 기준이다.
  // 쿠키를 저장할 수 없는 브라우저만 탭 단위 bearer 토큰으로 보완한다.
  // 둘 중 하나가 오래되었더라도 다른 유효 세션으로 계속 인증할 수 있게 모두 검사한다.
  return [...new Set([cookieValue(request, authCookieName), bearerToken(request)].filter(Boolean))];
}
function authCookie(token, maxAge = authSessionSeconds) {
  return authCookieName + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + maxAge;
}
function normalizeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return email.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) ? email : '';
}
function validPassword(value) {
  const password = String(value || '');
  return password.length >= 8 && password.length <= 128 && /[a-zA-Z]/.test(password) && /[0-9]/.test(password);
}
async function authSha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return bytesToHex(new Uint8Array(digest));
}
async function passwordHash(password, saltHex, iterations = passwordIterations) {
  const salt = Uint8Array.from(saltHex.match(/.{2}/g) || [], value => Number.parseInt(value, 16));
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const digest = await crypto.subtle.deriveBits({ name:'PBKDF2', hash:'SHA-256', salt, iterations }, material, 256);
  return bytesToHex(new Uint8Array(digest));
}
function constantTimeEqual(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  return difference === 0;
}
async function authenticatedUser(request, env) {
  const tokens = requestAuthTokens(request);
  if (!tokens.length || !env || !env.DB) return null;
  try {
    await ensureAccountSchema(env);
    for (const token of tokens) {
      const tokenHash = await authSha256Hex(token);
      const row = await env.DB.prepare("SELECT COALESCE(ci.email,c.email_normalized) AS email, c.email_normalized AS principal, a.user_key AS userKey, COALESCE(al.login_id,nu.login_id) AS loginId, s.account_id AS accountId FROM auth_sessions s JOIN auth_credentials c ON c.account_id=s.account_id JOIN accounts a ON a.id=s.account_id LEFT JOIN auth_login_aliases al ON al.account_id=a.id LEFT JOIN auth_usernames nu ON nu.account_id=a.id LEFT JOIN account_contact_identities ci ON ci.account_id=c.account_id LEFT JOIN account_admin_profiles ap ON ap.account_id=a.id WHERE s.token_hash=? AND s.expires_at > CURRENT_TIMESTAMP AND COALESCE(ap.status,'active')='active' LIMIT 1").bind(tokenHash).first();
      if (row) return { email: row.email, principal:row.principal, userKey:row.userKey, displayName:'', loginId:row.loginId || '', accountId: row.accountId };
    }
    return null;
  } catch {
    return null;
  }
}
async function userKey(email, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(email));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}
// Contact emails are not ownership identifiers: migrated people may share one inbox.
function identityKey(identity) {
  if (!identity?.accountId || !identity.userKey) throw new Error('ACCOUNT_IDENTITY_REQUIRED');
  return identity.userKey;
}
function identityPrincipal(identity) { return String(identity?.principal || '').toLowerCase(); }
function publicIdentity(identity) { return identity ? {email:identity.email,loginId:identity.loginId || '',displayName:identity.displayName || '',accountId:identity.accountId} : {}; }
// 기존에는 API를 호출할 때마다 모든 CREATE TABLE/INDEX를 다시 D1에 전송했다.
// 이미 생성된 운영 DB는 대표 테이블 1개만 확인하고, Worker 인스턴스 안에서는 그 결과를 재사용한다.
// 새 환경/누락 스키마에서는 기존 ensure*Schema 동작대로 전체 스키마를 자동 생성한다.
const schemaReadyPromises = new Map();
async function ensureSchemaGroup(env, key, probeSql, statements, unavailableCode) {
  if (!env || !env.DB) throw new Error(unavailableCode);
  if (!schemaReadyPromises.has(key)) {
    const task = (async () => {
      try { await env.DB.prepare(probeSql).first(); return; } catch {}
      await env.DB.batch(statements.map(statement => env.DB.prepare(statement)));
    })();
    schemaReadyPromises.set(key, task);
  }
  try { await schemaReadyPromises.get(key); }
  catch (error) { schemaReadyPromises.delete(key); throw error; }
}
async function ensureAccountSchema(env) {
  // 새 계정 기능을 추가한 기존 D1에서도 전체 계정 스키마 문장을 한 번 실행하도록
  // 가장 최근 테이블을 probe한다. CREATE IF NOT EXISTS라 기존 회원 데이터는 유지된다.
  return ensureSchemaGroup(env, 'account', 'SELECT 1 FROM account_password_resets, processing_consent_events, auth_login_aliases, account_contact_identities, auth_usernames LIMIT 0', accountSchemaStatements, 'ACCOUNT_DB_UNAVAILABLE');
}
async function ensureConsultationSchema(env) {
  return ensureSchemaGroup(env, 'consultation', 'SELECT 1 FROM consultation_requests LIMIT 0', consultationSchemaStatements, 'CONSULTATION_DB_UNAVAILABLE');
}
const postPublicUntil = ${postPublicUntil.toString()}
${resumePublicationMissing.toString()};
async function expireJobPosts(env) {
  // Backfill legacy deadlines separately from schema migrations; month ends clamp.
  await env.DB.batch([
    env.DB.prepare("UPDATE job_seeker_posts SET public_until=datetime(min(date(updated_at,'+9 hours','+5 months'),date(updated_at,'+9 hours','start of month','+6 months','-1 day')) || ' ' || time(updated_at,'+9 hours'),'-9 hours') WHERE public_until='' AND status<>'deleted'"),
    env.DB.prepare("INSERT INTO member_activity (id,account_id,event_type,title,detail) SELECT 'auto-hide-' || id || '-' || public_until,account_id,'job_seeker_post_auto_hide','5개월 동안 관리하지 않은 구직글이 자동 비공개되었습니다.',title FROM job_seeker_posts WHERE status='active' AND public_until<=CURRENT_TIMESTAMP ON CONFLICT(id) DO NOTHING"),
    env.DB.prepare("UPDATE job_seeker_posts SET status='closed', hidden_reason='inactive' WHERE status='active' AND public_until<=CURRENT_TIMESTAMP")
  ]);
}
async function ensureMemberCenterSchema(env, { expirePosts = true } = {}) {
  // 기존 운영 DB에도 구직글 원장과 이력서 연결을 추가하도록 최신 테이블을 probe로 사용한다.
  await ensureSchemaGroup(env, 'member-center', 'SELECT 1 FROM job_seeker_posts, member_registration_profiles LIMIT 0', memberCenterSchemaStatements, 'MEMBER_CENTER_DB_UNAVAILABLE');
  if (!schemaReadyPromises.has('job-post-contacts-v1')) {
    schemaReadyPromises.set('job-post-contacts-v1', (async () => {
      const columns = await env.DB.prepare('PRAGMA table_info(job_seeker_posts)').all();
      const names = new Set((columns.results || []).map(column => column.name));
      for (const name of ['contact_phone', 'additional_contact_phone']) {
        if (names.has(name)) continue;
        try { await env.DB.prepare("ALTER TABLE job_seeker_posts ADD COLUMN " + name + " TEXT NOT NULL DEFAULT ''").run(); }
        catch { await env.DB.prepare('SELECT ' + name + ' FROM job_seeker_posts LIMIT 1').first(); }
      }
    })().catch(error => { schemaReadyPromises.delete('job-post-contacts-v1'); throw error; }));
  }
  await schemaReadyPromises.get('job-post-contacts-v1');
  // 0011 previously used created_at while the runtime reads unlocked_at.
  // Rename only that legacy column, preserving its values and default.
  if (!schemaReadyPromises.has('member-unlock-date-v1')) {
    schemaReadyPromises.set('member-unlock-date-v1', (async () => {
      const columns = await env.DB.prepare('PRAGMA table_info(talent_unlocks)').all();
      const names = new Set((columns.results || []).map(column => column.name));
      if (names.has('created_at') && !names.has('unlocked_at')) {
        try { await env.DB.prepare('ALTER TABLE talent_unlocks RENAME COLUMN created_at TO unlocked_at').run(); }
        catch (error) {
          // Another Worker may have completed the same rename concurrently.
          await env.DB.prepare('SELECT unlocked_at FROM talent_unlocks LIMIT 1').first();
        }
      }
    })());
  }
  if (!schemaReadyPromises.has('multiple-job-posts-v1')) schemaReadyPromises.set('multiple-job-posts-v1',env.DB.prepare('DROP INDEX IF EXISTS job_seeker_posts_active_resume_idx').run().catch(error=>{schemaReadyPromises.delete('multiple-job-posts-v1');throw error;}));
  await schemaReadyPromises.get('multiple-job-posts-v1');
  if (expirePosts) await expireJobPosts(env);
  try { await schemaReadyPromises.get('member-unlock-date-v1'); }
  catch (error) { schemaReadyPromises.delete('member-unlock-date-v1'); throw error; }
}
async function ensureCommerceSchema(env) {
  return ensureSchemaGroup(env, 'commerce', 'SELECT 1 FROM payment_webhook_events, ad_renewal_reservations, payment_pg_attempts, payment_pg_refunds LIMIT 0', commerceSchemaStatements, 'COMMERCE_DB_UNAVAILABLE');
}
// 열람권 '묶음(팩)' 크레딧 풀. 병원이 팩을 사면 크레딧 N개가 적립되고,
// 새 인재를 열 때마다 크레딧 1개를 소모해 그 인재 열람권(talent_unlocks)을 발급한다.
async function ensureTalentCreditSchema(env) {
  if (!env || !env.DB) throw new Error('TALENT_CREDIT_DB_UNAVAILABLE');
  if (!schemaReadyPromises.has('talent-credit-v2')) {
    schemaReadyPromises.set('talent-credit-v2', (async () => {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS talent_credit_pools (id TEXT PRIMARY KEY, hospital_account_id TEXT NOT NULL, order_id TEXT, total_credits INTEGER NOT NULL DEFAULT 0, used_credits INTEGER NOT NULL DEFAULT 0, expires_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP)').run();
      // order_id 유니크: 같은 결제 주문으로 크레딧 풀이 두 번 적립되는 것을 DB 차원에서 막는다
      // (check-then-insert만으로는 동시 승인 경합 시 이중 적립 가능 → 팩 크레딧 2배 지급 사고).
      try { await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_talent_credit_pools_order ON talent_credit_pools(order_id)').run(); } catch {}
      // 같은 병원이 같은 인재를 동시에 열어 팩 크레딧이 중복 차감되는 것을 DB에서도 차단한다.
      // 과거 중복 행이 있으면 가장 먼저 발급된 1건만 남긴 뒤 유니크 인덱스를 적용한다.
      try { await env.DB.prepare('DELETE FROM talent_unlocks WHERE rowid NOT IN (SELECT MIN(rowid) FROM talent_unlocks GROUP BY hospital_account_id, talent_id)').run(); } catch {}
      try { await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_talent_unlocks_owner_talent ON talent_unlocks(hospital_account_id, talent_id)').run(); } catch {}
    })());
  }
  try { await schemaReadyPromises.get('talent-credit-v2'); }
  catch (error) { schemaReadyPromises.delete('talent-credit-v2'); throw error; }
}
async function ensureRecruitmentCrmSchema(env) {
  if (!env || !env.DB) throw new Error('RECRUITMENT_CRM_DB_UNAVAILABLE');
  await env.DB.batch(recruitmentCrmSchemaStatements.map(statement => env.DB.prepare(statement)));
}
async function ensureAdminConsoleSchema(env) {
  if (!env || !env.DB) throw new Error('ADMIN_CONSOLE_DB_UNAVAILABLE');
  return initializeDbOnce(env.DB, 'admin-console-schema-v1', async () => {
  // 정상 운영 DB의 공개 조회에서는 매번 CREATE/ALTER/INDEX를 실행하지 않는다.
  try {
    await env.DB.prepare('SELECT sort_order FROM admin_content_records LIMIT 0').first();
    const ready = await env.DB.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('admin_categories','site_settings','feature_flags','admin_audit_logs','admin_content_records_public_order_idx')").first();
    if (Number(ready?.n) === 5) return;
  } catch {}
  await env.DB.batch(adminConsoleSchemaStatements.map(statement => env.DB.prepare(statement)));
  // 마이그레이션: 이미 생성된 admin_content_records 테이블에 sort_order가 없으면 추가(상단 고정용).
  // CREATE TABLE IF NOT EXISTS는 기존 테이블을 안 바꾸므로, 배포 이전 생성분에는 컬럼이 없어 SELECT가 실패한다.
  // '중복 컬럼' 에러는 이미 있다는 뜻이므로 무시한다.
  try { await env.DB.prepare('ALTER TABLE admin_content_records ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0').run(); } catch {}
  // Verify the required column before caching success; transient ALTER errors must retry.
  await env.DB.prepare('SELECT sort_order FROM admin_content_records LIMIT 0').first();
  await env.DB.prepare(${JSON.stringify(publicContentIndexStatement)}).run();
  });
}
async function ensureHospitalVerificationSchema(env) {
  await ensureSchemaGroup(env, 'hospital-verification', 'SELECT 1 FROM hospital_verification_requests LIMIT 0', hospitalVerificationSchemaStatements, 'HOSPITAL_VERIFICATION_DB_UNAVAILABLE');
  // 병원 가입은 사업자등록증 제출 이력만 남기고 즉시 완료한다. 이전 배포에서
  // pending/rejected 상태로 로그인까지 막힌 계정도 계정 정지(status)와는 별개로 정상화한다.
  // 같은 Worker 인스턴스에서는 한 번만 실행되며, 조건부 UPDATE라 반복 실행해도 안전하다.
  if (!schemaReadyPromises.has('hospital-immediate-signup-v1')) {
    schemaReadyPromises.set('hospital-immediate-signup-v1', env.DB.batch([
      env.DB.prepare("UPDATE account_admin_profiles SET verification_status='verified', updated_by='system-auto', updated_at=CURRENT_TIMESTAMP WHERE account_id IN (SELECT id FROM accounts WHERE role='hospital') AND verification_status<>'verified' AND NOT EXISTS (SELECT 1 FROM auth_login_aliases l WHERE l.account_id=account_admin_profiles.account_id AND l.source='rankup') AND instr(COALESCE(admin_note,''),'MIGRATION_HOLD')=0"),
      env.DB.prepare("UPDATE hospital_verification_requests SET status='approved', review_note='가입 즉시 완료 정책 적용', reviewed_by='system-auto', reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP) WHERE status<>'approved' AND NOT EXISTS (SELECT 1 FROM auth_login_aliases l WHERE l.account_id=hospital_verification_requests.account_id AND l.source='rankup') AND NOT EXISTS (SELECT 1 FROM account_admin_profiles p WHERE p.account_id=hospital_verification_requests.account_id AND instr(COALESCE(p.admin_note,''),'MIGRATION_HOLD')>0)")
    ]));
  }
  try { await schemaReadyPromises.get('hospital-immediate-signup-v1'); }
  catch (error) { schemaReadyPromises.delete('hospital-immediate-signup-v1'); throw error; }
  // 기본정보 자동입력은 서류 원본의 보관기간과 분리한다. 기존 입력값이 있으면 보존한다.
  if (!schemaReadyPromises.has('hospital-document-purpose-v2')) {
    schemaReadyPromises.set('hospital-document-purpose-v2', env.DB.batch([
      env.DB.prepare("INSERT INTO member_registration_profiles (account_id, profile_json) SELECT h.account_id, json_object('hospitalName',h.hospital_name,'representativeName',h.representative_name,'businessNumber',h.business_number,'address',h.address) FROM hospital_verification_requests h JOIN auth_credentials c ON c.account_id=h.account_id WHERE h.id=(SELECT id FROM hospital_verification_requests WHERE account_id=h.account_id ORDER BY submitted_at DESC, rowid DESC LIMIT 1) ON CONFLICT(account_id) DO UPDATE SET profile_json=json_patch(excluded.profile_json,member_registration_profiles.profile_json)"),
      env.DB.prepare("UPDATE hospital_verification_requests SET retention_until=datetime(submitted_at,'+30 days') WHERE julianday(retention_until)>julianday(submitted_at,'+30 days')")
    ]));
  }
  try { await schemaReadyPromises.get('hospital-document-purpose-v2'); }
  catch (error) { schemaReadyPromises.delete('hospital-document-purpose-v2'); throw error; }
}
const backupSchemaVersion = '0022';
const backupRetentionDays = 35;
const backupTables = [
  'accounts','auth_credentials','auth_login_aliases','auth_usernames','account_contact_identities','processing_consent_events','consent_records','withdrawn_members','account_recovery_requests','account_password_resets',
  'consultation_requests','member_profiles','member_registration_profiles','member_preferences','member_activity','member_notifications','inquiry_messages',
  'resumes','job_seeker_posts','saved_jobs','talent_unlocks','account_admin_profiles','payment_orders',
  'payment_transactions','payment_refunds','payment_receipts','payment_events','payment_pg_attempts','payment_pg_refunds',
  'payment_webhook_events','recruitment_cases','candidate_submissions','interview_events',
  'consent_grants','billing_records','access_audit_logs','admin_content_records',
  'admin_categories','site_settings','feature_flags','admin_audit_logs',
  'talent_credit_pools','data_protection_runs','hospital_verification_requests'
];
async function ensureAllSchemas(env) {
  await ensureAccountSchema(env);
  await ensureConsultationSchema(env);
  await ensureMemberCenterSchema(env);
  await ensureCommerceSchema(env);
  await ensureTalentCreditSchema(env);
  await ensureRecruitmentCrmSchema(env);
  await ensureAdminConsoleSchema(env);
  await ensureHospitalVerificationSchema(env);
}
function protectionRunId(prefix) {
  return prefix + '-' + Date.now() + '-' + randomHex(6);
}
function runChanges(result) {
  return Number(result && result.meta && result.meta.changes || 0);
}
async function writeProtectionFailure(env, id, detail) {
  try {
    await env.DB.prepare("UPDATE data_protection_runs SET status='failed', detail_json=?, completed_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(JSON.stringify({ error:String(detail || 'unknown').slice(0,240) }), id).run();
  } catch {}
}
async function pruneExpiredBackups(env) {
  if (!env || !env.BACKUPS) return 0;
  const cutoff = Date.now() - backupRetentionDays * 24 * 60 * 60 * 1000;
  let cursor;
  let deleted = 0;
  do {
    const page = await env.BACKUPS.list({ prefix:'backups/', limit:1000, cursor });
    const keys = (page.objects || []).filter(object => { const uploaded = backupUploadedAt(object); return uploaded && Date.parse(uploaded) < cutoff; }).map(object => object.key);
    if (keys.length) {
      await env.BACKUPS.delete(keys);
      deleted += keys.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}
async function runRetentionCleanup(env, triggerType = 'daily', actor = 'system') {
  await ensureAllSchemas(env);
  const runId = protectionRunId('retention');
  await env.DB.prepare("INSERT INTO data_protection_runs (id, run_type, trigger_type, status, actor) VALUES (?, 'retention', ?, 'running', ?)")
    .bind(runId, triggerType, actor).run();
  try {
    const results = await env.DB.batch([
      env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at <= CURRENT_TIMESTAMP'),
      env.DB.prepare("DELETE FROM withdrawn_members WHERE withdrawn_at < datetime('now','-30 days')"),
      env.DB.prepare("DELETE FROM consultation_requests WHERE status='closed' AND updated_at < datetime('now','-3 years')"),
      env.DB.prepare("DELETE FROM recruitment_cases WHERE stage IN ('hired','closed') AND updated_at < datetime('now','-3 years') AND NOT EXISTS (SELECT 1 FROM billing_records b WHERE b.case_id=recruitment_cases.id)"),
      env.DB.prepare("DELETE FROM recruitment_cases WHERE stage IN ('hired','closed') AND updated_at < datetime('now','-5 years')"),
      env.DB.prepare("DELETE FROM payment_orders WHERE status IN ('failed','cancelled','refunded') AND updated_at < datetime('now','-5 years')"),
      env.DB.prepare("DELETE FROM payment_orders WHERE status='paid' AND paid_at < datetime('now','-5 years')"),
      env.DB.prepare("DELETE FROM talent_unlocks WHERE order_id<>'' AND NOT EXISTS (SELECT 1 FROM payment_orders p WHERE p.id=talent_unlocks.order_id) AND NOT EXISTS (SELECT 1 FROM talent_credit_pools c JOIN payment_orders p ON p.id=c.order_id WHERE c.id=talent_unlocks.order_id AND c.hospital_account_id=talent_unlocks.hospital_account_id)"),
      env.DB.prepare("DELETE FROM talent_credit_pools WHERE order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment_orders p WHERE p.id=talent_credit_pools.order_id)"),
      env.DB.prepare("DELETE FROM access_audit_logs WHERE created_at < datetime('now','-3 years')"),
      env.DB.prepare("DELETE FROM admin_audit_logs WHERE created_at < datetime('now','-3 years')"),
      env.DB.prepare("DELETE FROM data_protection_runs WHERE started_at < datetime('now','-1 year')"),
      env.DB.prepare("DELETE FROM accounts WHERE NOT EXISTS (SELECT 1 FROM auth_credentials c WHERE c.account_id=accounts.id) AND NOT EXISTS (SELECT 1 FROM payment_orders p WHERE p.account_id=accounts.id)"),
      env.DB.prepare("DELETE FROM account_password_resets WHERE used_at IS NOT NULL OR expires_at < datetime('now','-7 days')"),
      env.DB.prepare("DELETE FROM processing_consent_events WHERE (scope IN ('consultation','application','direct') AND NOT EXISTS (SELECT 1 FROM consultation_requests c WHERE c.id=resource_id)) OR (scope='resume' AND NOT EXISTS (SELECT 1 FROM resumes r WHERE r.id=resource_id)) OR (scope IN ('posting','contact') AND NOT EXISTS (SELECT 1 FROM job_seeker_posts p WHERE p.id=resource_id AND p.status<>'deleted')) OR (scope='checkout' AND NOT EXISTS (SELECT 1 FROM payment_orders p WHERE p.id=resource_id)) OR (scope='marketing' AND accepted_at < datetime('now','-3 years'))")
    ]);
    const deleted = {
      expiredSessions:runChanges(results[0]),
      expiredWithdrawalBlocks:runChanges(results[1]),
      consultations:runChanges(results[2]),
      recruitmentWithoutBilling:runChanges(results[3]),
      recruitmentWithBilling:runChanges(results[4]),
      terminalOrders:runChanges(results[5]) + runChanges(results[6]),
      orphanedEntitlements:runChanges(results[7]) + runChanges(results[8]),
      accessAudit:runChanges(results[9]),
      adminAudit:runChanges(results[10]),
      oldRunLogs:runChanges(results[11]),
      withdrawnAccounts:runChanges(results[12]),
      passwordResetTokens:runChanges(results[13])
    };
    const privateUploads = await prunePrivateUploads(env);
    const expiredBackups = await pruneExpiredBackups(env);
    await env.DB.prepare("UPDATE data_protection_runs SET status='succeeded', detail_json=?, completed_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(JSON.stringify({ deleted, privateUploads, expiredBackups, backupRetentionDays }), runId).run();
    return { runId, deleted, privateUploads, expiredBackups };
  } catch (error) {
    await writeProtectionFailure(env, runId, error && error.message);
    throw error;
  }
}
async function prunePrivateUploads(env, onlyOwner = '') {
  const storage = getUploadStorage(env);
  if (!storage) return 0;
  await ensureConsultationSchema(env);
  let deleted = 0;
  // DB에서 먼저 대상을 찾으므로 R2 삭제 후 DB 저장이 실패한 경우도 다음 실행에서 복구된다.
  await ensureHospitalVerificationSchema(env);
  const documents = await env.DB.prepare("SELECT id FROM hospital_verification_requests WHERE (?='' AND julianday(retention_until)<=julianday('now')) OR (account_id=? AND NOT EXISTS (SELECT 1 FROM auth_credentials c WHERE c.account_id=hospital_verification_requests.account_id))").bind(onlyOwner, onlyOwner).all();
  for (const record of documents.results || []) { await purgeHospitalDocument(env, record.id); deleted++; }
  // Retain photos referenced by a current resume or an already submitted snapshot.
  // Seven days allow an uploaded draft to be saved before orphan cleanup.
  for (const prefix of [onlyOwner ? 'profiles/' + onlyOwner + '/' : 'profiles/', onlyOwner ? 'verifications/hospitals/' + onlyOwner + '/' : 'verifications/hospitals/']) {
    let cursor;
    do {
      const page = await storage.list({ prefix, limit:1000, ...(cursor ? {cursor} : {}) });
      for (const object of page.objects || []) {
        const photo = object.key.startsWith('profiles/');
        if (photo) {
          const url = '/api/uploads/' + object.key;
          const referenced = await env.DB.prepare("SELECT 1 AS found WHERE EXISTS (SELECT 1 FROM resumes WHERE json_extract(detail_json,'$.photoUrl')=?) OR EXISTS (SELECT 1 FROM consultation_requests WHERE json_extract(payload_json,'$.resumeSnapshot.detail.photoUrl')=?)").bind(url,url).first();
          if (referenced) continue;
          const owner = await env.DB.prepare('SELECT account_id FROM auth_credentials WHERE account_id=? LIMIT 1').bind(object.key.split('/')[1]).first();
          const uploaded = backupUploadedAt(object);
          if (owner && (!uploaded || Date.parse(uploaded) > Date.now()-7*86400000)) continue;
          await storage.delete(object.key); deleted++;
        } else {
          const record = await env.DB.prepare('SELECT id, retention_until AS until FROM hospital_verification_requests WHERE document_key=? LIMIT 1').bind(object.key).first();
          const uploaded = backupUploadedAt(object);
          const expiryText = String(record?.until || '').trim();
          const expiry = Date.parse(/[zZ]|[+-][0-9]{2}:[0-9]{2}$/.test(expiryText) ? expiryText : expiryText.replace(' ','T')+'Z');
          if (record && (!Number.isFinite(expiry) || expiry > Date.now())) continue;
          if (!record && !onlyOwner && (!uploaded || Date.parse(uploaded) > Date.now()-7*86400000)) continue;
          if (record) await purgeHospitalDocument(env, record.id);
          else await storage.delete(object.key);
          deleted++;
        }
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
  return deleted;
}
async function createDataBackup(env, triggerType = 'daily', actor = 'system') {
  if (!env || !env.BACKUPS) throw new Error('BACKUP_STORAGE_UNAVAILABLE');
  await ensureAllSchemas(env);
  const runId = protectionRunId('backup');
  await env.DB.prepare("INSERT INTO data_protection_runs (id, run_type, trigger_type, status, actor) VALUES (?, 'backup', ?, 'running', ?)")
    .bind(runId, triggerType, actor).run();
  try {
    const queryResults = await env.DB.batch(backupTables.map(table => env.DB.prepare('SELECT * FROM ' + table)));
    const tables = {};
    const rowCounts = {};
    backupTables.forEach((table, index) => {
      const rows = queryResults[index] && queryResults[index].results || [];
      tables[table] = rows;
      rowCounts[table] = rows.length;
    });
    const createdAt = new Date().toISOString();
    const payload = JSON.stringify({
      format:'medihelpers-d1-backup-v1',
      schemaVersion:backupSchemaVersion,
      createdAt,
      excludedTables:['auth_sessions'],
      rowCounts,
      tables
    });
    const checksum = await authSha256Hex(payload);
    const datePath = createdAt.slice(0,10).replace(/-/g,'/');
    const objectKey = 'backups/' + datePath + '/medihelpers-' + triggerType + '-' + createdAt.replace(/[:.]/g,'-') + '.json';
    await env.BACKUPS.put(objectKey, payload, {
      httpMetadata:{ contentType:'application/json; charset=utf-8' },
      customMetadata:{ checksum, createdAt, schemaVersion:backupSchemaVersion, triggerType }
    });
    const stored = await env.BACKUPS.get(objectKey);
    if (!stored) throw new Error('BACKUP_READBACK_FAILED');
    const storedChecksum = await authSha256Hex(await stored.text());
    if (!constantTimeEqual(storedChecksum, checksum)) {
      await env.BACKUPS.delete(objectKey);
      throw new Error('BACKUP_CHECKSUM_MISMATCH');
    }
    await env.DB.prepare("UPDATE data_protection_runs SET status='succeeded', object_key=?, checksum=?, row_counts_json=?, completed_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(objectKey, checksum, JSON.stringify(rowCounts), runId).run();
    return { runId, objectKey, checksum, createdAt, rowCounts, size:new TextEncoder().encode(payload).byteLength };
  } catch (error) {
    await writeProtectionFailure(env, runId, error && error.message);
    throw error;
  }
}
async function runDailyDataProtection(env) {
  if (!env || !env.DB || !env.BACKUPS) return;
  if (env.STAGING_READ_ONLY === 'true' || migrationControl(env).mode !== 'open') return;
  await ensureAllSchemas(env);
  const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0,10);
  const claim = await env.DB.prepare("INSERT INTO site_settings (setting_key, setting_value, updated_by) VALUES ('data_protection_daily_claim', ?, 'system') ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_by='system', updated_at=CURRENT_TIMESTAMP WHERE site_settings.setting_value<>excluded.setting_value")
    .bind(today).run();
  if (!runChanges(claim)) return;
  try {
    await runRetentionCleanup(env, 'daily', 'system');
    await createDataBackup(env, 'daily', 'system');
    await env.DB.prepare("INSERT INTO site_settings (setting_key, setting_value, updated_by) VALUES ('data_protection_last_daily', ?, 'system') ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_by='system', updated_at=CURRENT_TIMESTAMP")
      .bind(today).run();
  } catch (error) {
    await env.DB.prepare("UPDATE site_settings SET setting_value='', updated_at=CURRENT_TIMESTAMP WHERE setting_key='data_protection_daily_claim' AND setting_value=?").bind(today).run().catch(() => {});
    throw error;
  }
}
async function dataProtectionHealthApi(request, env) {
  if (request.method !== 'GET') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  try {
    await ensureAdminConsoleSchema(env);
    const rows = await env.DB.prepare("SELECT run_type AS runType, status, completed_at AS completedAt FROM data_protection_runs WHERE status='succeeded' ORDER BY completed_at DESC LIMIT 20").all();
    const results = rows.results || [];
    return json({
      configured:Boolean(env && env.DB && env.BACKUPS),
      lastBackupAt:results.find(row => row.runType === 'backup')?.completedAt || null,
      lastRetentionAt:results.find(row => row.runType === 'retention')?.completedAt || null,
      backupRetentionDays
    });
  } catch {
    return json({ configured:false, lastBackupAt:null, lastRetentionAt:null, backupRetentionDays }, 200);
  }
}
async function adminBackupsApi(request, env) {
  const admin = await adminIdentity(request, env);
  if (!admin) return json({ error:'관리자 권한이 필요합니다.' }, 403);
  if (request.method !== 'GET') return json({ error:'관리자 백업 화면은 기록 조회 전용입니다.' }, 405);
  if (!env || !env.DB || !env.BACKUPS) return json({ error:'백업 저장소가 준비되지 않았습니다.' }, 503);
  await ensureAdminConsoleSchema(env);
  const url = new URL(request.url);
  if (request.method === 'GET' && url.searchParams.has('key')) {
    const key = url.searchParams.get('key') || '';
    if (!key.startsWith('backups/') || key.includes('..')) return json({ error:'백업 파일 경로를 확인해주세요.' }, 400);
    const object = await env.BACKUPS.get(key);
    if (!object) return json({ error:'백업 파일을 찾을 수 없습니다.' }, 404);
    const filename = key.split('/').pop() || 'medihelpers-backup.json';
    return new Response(object.body, { status:200, headers:{
      'content-type':'application/json; charset=utf-8',
      'content-disposition':'attachment; filename="' + filename.replace(/[^a-zA-Z0-9._-]/g,'_') + '"',
      'cache-control':'no-store',
      'x-content-type-options':'nosniff',
      'x-backup-checksum':object.customMetadata && object.customMetadata.checksum || ''
    }});
  }
  if (request.method === 'GET') {
    const [listing, runs] = await Promise.all([
      env.BACKUPS.list({ prefix:'backups/', limit:100, include:['customMetadata'], ...(url.searchParams.get('cursor') ? { cursor:url.searchParams.get('cursor') } : {}) }),
      env.DB.prepare("SELECT id, run_type AS runType, trigger_type AS triggerType, status, actor, object_key AS objectKey, checksum, row_counts_json AS rowCountsJson, detail_json AS detailJson, started_at AS startedAt, completed_at AS completedAt FROM data_protection_runs ORDER BY started_at DESC LIMIT 30").all()
    ]);
    return json({
      configured:true,
      backupRetentionDays,
      nextCursor:listing.truncated ? listing.cursor || null : null,
      objects:(listing.objects || []).map(object => ({
        key:object.key,
        size:object.size,
        uploaded:backupUploadedAt(object),
        checksum:object.customMetadata && object.customMetadata.checksum || ''
      })),
      runs:(runs.results || []).map(row => ({
        ...row,
        rowCounts:parseJsonObject(row.rowCountsJson),
        detail:parseJsonObject(row.detailJson),
        rowCountsJson:undefined,
        detailJson:undefined
      }))
    });
  }
  if (request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    const result = await createDataBackup(env, 'manual', admin.email);
    await writeAdminAudit(env, admin, 'backup_create', result.objectKey, { checksum:result.checksum, size:result.size });
    return json({ created:true, ...result }, 201);
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
function isAdminEmail(email, env) {
  const allowed = String(env?.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(String(email || '').trim().toLowerCase());
}
async function adminIdentity(request, env) {
  const identity = await authenticatedUser(request, env);
  return identity && isAdminEmail(identityPrincipal(identity), env) ? identity : null;
}
// Explicit staging-only authentication exception. Never bypass a migration freeze
// or permit content/payment mutations, even for a signed-in administrator.
async function stagingAdminAuthentication(request, env) {
  if (env?.STAGING_READ_ONLY !== 'true' || env.STAGING_ADMIN_AUTH_ENABLED !== 'true'
      || migrationControl(env).mode !== 'open' || request.method !== 'POST' || !sameOrigin(request)) return false;
  const path = new URL(request.url).pathname;
  if (path === '/api/auth/logout') return Boolean(await adminIdentity(request, env));
  if (!['/api/auth/login','/api/account-recovery'].includes(path)) return false;
  let body; try { body = await readRequestObject(request.clone()); } catch { return false; }
  if (path === '/api/auth/login' || (body.requestType === 'password' && !body.action)) {
    const email = normalizeEmail(body.email);
    if (!email || !isAdminEmail(email, env)) return false;
    const row = await env.DB.prepare("SELECT c.email_normalized AS principal FROM auth_credentials c JOIN account_admin_profiles ap ON ap.account_id=c.account_id WHERE c.email_normalized=? AND ap.status='active' LIMIT 1").bind(email).first();
    return Boolean(row && isAdminEmail(row.principal, env));
  }
  if (body.action !== 'reset_password' || !/^[a-f0-9]{64}$/i.test(String(body.token || ''))) return false;
  const row = await env.DB.prepare("SELECT c.email_normalized AS principal FROM account_password_resets r JOIN auth_credentials c ON c.account_id=r.account_id JOIN account_admin_profiles ap ON ap.account_id=c.account_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>CURRENT_TIMESTAMP AND ap.status='active' LIMIT 1").bind(await authSha256Hex(body.token)).first();
  return Boolean(row && isAdminEmail(row.principal, env));
}
function cleanConsultationPayload(payload) {
  const allowed = ['name','phone','professionalType','specialty','gender','birthYear','email','region','workType','startTiming','hospital','manager','address','salary','preferredAge','preferredGender','fellowship','experienceRequired','schedule','scale','contactTime','attachmentName','message','subject','submissionChannel','jobId','headhuntPostId','headhuntPostTitle','headhuntPostHospital','resumeId','resumeTitle'];
  return Object.fromEntries(allowed.filter(key => typeof payload[key] === 'string').map(key => [key, payload[key].trim().slice(0, key === 'message' ? 3000 : 300)]));
}
function escapeHtml(value) {
  return String(value || '').replace(/[&<>\"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '\"':'&quot;', "'":'&#39;' })[character]);
}
async function readLimitedBody(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = []; let size = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new RangeError('BODY_TOO_LARGE'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
  return bytes;
}
async function readRequestObject(request) {
  const value = JSON.parse(new TextDecoder().decode(await readLimitedBody(request,131072)));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('JSON_OBJECT_REQUIRED');
  return value;
}
function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
async function sendConsultationEmail(env, record) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM || !env.ALERT_EMAIL_TO) return 'not_configured';
  const label = record.requestType === 'doctor' ? '의사 구직희망' : '병원 구인희망';
  const details = Object.entries(record.payload).filter(([, value]) => value).map(([key, value]) => '<tr><th style="padding:8px;text-align:left;background:#f3f7fb">'+escapeHtml(key)+'</th><td style="padding:8px">'+escapeHtml(value)+'</td></tr>').join('');
  const response = await fetch('https://api.resend.com/emails', { method:'POST', headers:{ authorization:'Bearer '+env.RESEND_API_KEY, 'content-type':'application/json' }, body:JSON.stringify({ from:env.RESEND_FROM, to:[env.ALERT_EMAIL_TO], subject:'[메디헬퍼스] 새 '+label+' 상담 '+record.id, html:'<h2>새 상담 신청이 접수되었습니다.</h2><p><b>접수번호:</b> '+escapeHtml(record.id)+'</p><table style="border-collapse:collapse;width:100%">'+details+'</table><p>관리자 상담함에서 처리 상태를 관리해 주세요.</p>' }) });
  if (!response.ok) throw new Error('EMAIL_'+response.status);
  return 'sent';
}
function recoveryEmailConfigured(env) {
  return Boolean(env && env.RESEND_API_KEY && env.RESEND_FROM);
}
async function sendRecoveryEmail(env, message) {
  if (!recoveryEmailConfigured(env)) return 'not_configured';
  const passwordReset = message.type === 'password';
  const subject = passwordReset ? '[메디헬퍼스] 비밀번호 재설정 안내' : '[메디헬퍼스] 로그인 아이디 안내';
  const title = passwordReset ? '비밀번호를 다시 설정해주세요' : '메디헬퍼스 로그인 정보를 확인했습니다';
  const action = passwordReset
    ? '<p style="margin:28px 0"><a href="'+escapeHtml(message.resetUrl)+'" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#1263e8;color:#fff;text-decoration:none;font-weight:700">새 비밀번호 설정</a></p><p style="color:#64748b;font-size:13px">이 링크는 30분 동안 한 번만 사용할 수 있습니다.</p>'
    : '<p style="padding:16px;border-radius:10px;background:#f3f7fb;color:#173455">로그인 아이디: <strong>'+escapeHtml(message.loginId || message.to)+'</strong></p>';
  const html = '<div style="max-width:560px;margin:0 auto;padding:32px;font-family:Arial,sans-serif;color:#142e50"><h1 style="font-size:24px">'+title+'</h1><p style="line-height:1.7;color:#52657e">요청하신 메디헬퍼스 계정 도움 안내입니다.</p>'+action+'<hr style="margin:30px 0;border:0;border-top:1px solid #e3eaf2"><p style="font-size:12px;line-height:1.6;color:#7b8ba0">본인이 요청하지 않았다면 이 메일을 무시해주세요. 메디헬퍼스는 이메일로 비밀번호를 묻지 않습니다.</p></div>';
  const response = await fetch('https://api.resend.com/emails', {
    method:'POST',
    headers:{ authorization:'Bearer '+env.RESEND_API_KEY, 'content-type':'application/json' },
    body:JSON.stringify({ from:env.RESEND_FROM, to:[message.to], subject, html })
  });
  if (!response.ok) throw new Error('RECOVERY_EMAIL_'+response.status);
  return 'sent';
}
function signupAdminRecipients(env) {
  return String(env?.ALERT_EMAIL_TO || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
}
async function sendSignupEmails(env, member) {
  if (!recoveryEmailConfigured(env)) return { member:'not_configured', admin:'not_configured' };
  const roleLabel = member.role === 'hospital' ? '병원 회원' : '의료인 회원';
  const name = member.displayName || (member.role === 'hospital' ? '병원 담당자' : '의료인 회원');
  const origin = String(member.origin || '').replace(/\\\/$/, '');
  const startPath = member.role === 'hospital' ? '/advertise' : '/resume?new=1';
  const welcomeTitle = name+'님, 회원가입을 축하드립니다!';
  const welcomeCopy = '메디헬퍼스 '+roleLabel+' 가입이 완료되었습니다. 필요한 채용 정보와 상담 기능을 지금부터 이용하실 수 있습니다.';
  const welcomeAction = '<p style="margin:28px 0"><a href="'+escapeHtml(origin + startPath)+'" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#1263e8;color:#fff;text-decoration:none;font-weight:700">메디헬퍼스 시작하기</a></p>';
  const welcomeHtml = '<div style="max-width:600px;margin:0 auto;padding:38px;font-family:Arial,sans-serif;color:#142e50"><p style="margin:0;color:#1263e8;font-size:12px;font-weight:700;letter-spacing:1.2px">WELCOME TO MEDIHELPERS</p><h1 style="margin:10px 0 16px;font-size:28px">'+escapeHtml(welcomeTitle)+'</h1><p style="line-height:1.8;color:#52657e">'+escapeHtml(welcomeCopy)+'</p><p style="margin:24px 0;padding:16px 18px;border-radius:12px;background:#f3f7fb;color:#173455"><b>로그인 이메일</b><br>'+escapeHtml(member.email)+'</p>'+welcomeAction+'<hr style="margin:30px 0;border:0;border-top:1px solid #e3eaf2"><p style="font-size:12px;line-height:1.7;color:#7b8ba0">본인이 신청하지 않았다면 hr@medihelpers.co.kr 또는 051-342-5463으로 알려주세요. 메디헬퍼스는 이메일로 비밀번호를 묻지 않습니다.</p></div>';
  const admins = signupAdminRecipients(env);
  const adminTitle = '신규 회원이 가입했습니다';
  const adminHtml = '<div style="max-width:600px;margin:0 auto;padding:34px;font-family:Arial,sans-serif;color:#142e50"><p style="margin:0;color:#1263e8;font-size:12px;font-weight:700;letter-spacing:1px">NEW MEMBER</p><h1 style="margin:10px 0 22px;font-size:25px">'+adminTitle+'</h1><table style="width:100%;border-collapse:collapse"><tr><th style="padding:11px;text-align:left;background:#f3f7fb">회원 유형</th><td style="padding:11px">'+roleLabel+'</td></tr><tr><th style="padding:11px;text-align:left;background:#f3f7fb">이름·담당자</th><td style="padding:11px">'+escapeHtml(name)+'</td></tr><tr><th style="padding:11px;text-align:left;background:#f3f7fb">가입 이메일</th><td style="padding:11px">'+escapeHtml(member.email)+'</td></tr><tr><th style="padding:11px;text-align:left;background:#f3f7fb">병원·전문 분야</th><td style="padding:11px">'+escapeHtml(member.organization || '-')+'</td></tr><tr><th style="padding:11px;text-align:left;background:#f3f7fb">가입 시각</th><td style="padding:11px">'+escapeHtml(member.createdAt || new Date().toISOString())+'</td></tr></table><p style="margin:18px 0 0;color:#52657e">'+(member.role === 'hospital' ? '사업자등록증은 기관 정보 확인 및 허위·도용 가입 방지에만 사용하며 확인 완료 시 또는 제출 후 30일에 삭제합니다.' : '')+'</p><p style="margin:26px 0 0"><a href="'+escapeHtml(origin + '/admin/console')+'" style="color:#1263e8;font-weight:700">관리자 DB 기록 확인</a></p><p style="margin-top:28px;font-size:12px;color:#7b8ba0">보안을 위해 비밀번호와 인증 정보는 이 메일에 포함하지 않습니다.</p></div>';
  const send = async (to, subject, html, errorPrefix) => {
    const response = await fetch('https://api.resend.com/emails', {
      method:'POST',
      headers:{ authorization:'Bearer '+env.RESEND_API_KEY, 'content-type':'application/json' },
      body:JSON.stringify({ from:env.RESEND_FROM, to, subject, html })
    });
    if (!response.ok) throw new Error(errorPrefix+'_'+response.status);
    return 'sent';
  };
  const [memberResult, adminResult] = await Promise.allSettled([
    send([member.email], '[메디헬퍼스] 회원가입을 축하드립니다', welcomeHtml, 'SIGNUP_MEMBER_EMAIL'),
    admins.length ? send(admins, '[메디헬퍼스] 신규 '+roleLabel+' 가입 안내', adminHtml, 'SIGNUP_ADMIN_EMAIL') : Promise.resolve('not_configured')
  ]);
  return {
    member:memberResult.status === 'fulfilled' ? memberResult.value : 'failed',
    admin:adminResult.status === 'fulfilled' ? adminResult.value : 'failed'
  };
}
async function hmacHex(secret, value) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2,'0')).join('');
}
async function sendConsultationSms(env, record) {
  if (!env.SOLAPI_API_KEY || !env.SOLAPI_API_SECRET || !env.SOLAPI_SENDER || !env.ALERT_SMS_TO) return 'not_configured';
  const date = new Date().toISOString();
  const salt = crypto.randomUUID();
  const signature = await hmacHex(env.SOLAPI_API_SECRET, date + salt);
  const label = record.requestType === 'doctor' ? '의사 구직' : '병원 구인';
  const text = '[메디헬퍼스] 새 '+label+' 상담 '+record.id+' / '+record.requesterName+' / '+record.phone;
  const response = await fetch('https://api.solapi.com/messages/v4/send-many/detail', { method:'POST', headers:{ authorization:'HMAC-SHA256 apiKey='+env.SOLAPI_API_KEY+', date='+date+', salt='+salt+', signature='+signature, 'content-type':'application/json' }, body:JSON.stringify({ messages:[{ to:String(env.ALERT_SMS_TO).replace(/\\D/g,''), from:String(env.SOLAPI_SENDER).replace(/\\D/g,''), text }] }) });
  if (!response.ok) throw new Error('SMS_'+response.status);
  return 'sent';
}
async function consultationApi(request, env, pathname) {
  try { await ensureConsultationSchema(env); } catch { return json({ error:'상담 데이터 저장소를 사용할 수 없습니다.' }, 503); }
  if (request.method === 'POST' && pathname === '/api/consultations') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    const identity = await authenticatedUser(request, env);
    if (!identity) return json({ error:'상담 신청은 로그인 후 이용할 수 있습니다.' }, 401);
    const length = Number(request.headers.get('content-length') || 0);
    if (length > 65536) return json({ error:'입력 내용이 너무 큽니다.' }, 413);
    let body;
    try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해 주세요.' }, 400); }
    const requestType = body.requestType;
    if (body.privacyConsent !== true || body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'개인정보 수집·이용 안내를 확인하고 동의해주세요.' }, 400);
    const payload = cleanConsultationPayload(body.payload || {});
    if (payload.jobId && payload.headhuntPostId) return json({ error:'지원 공고 유형을 하나만 선택해 주세요.' }, 400);
    if (requestType !== 'doctor' && (payload.jobId || payload.headhuntPostId)) return json({ error:'공고 지원·문의는 의료인 회원만 이용할 수 있습니다.' }, 403);
    // 병원 유료광고 지원·맞춤 공고 문의·마이페이지 1:1 문의의 저장 대상을 명확히 분리한다.
    const requestedChannel = payload.submissionChannel;
    payload.submissionChannel = payload.headhuntPostId ? 'headhunt_board' : payload.jobId ? 'paid_job_direct' : requestedChannel === 'mypage_headhunter' ? 'mypage_headhunter' : 'general_headhunting';
    let requesterName = requestType === 'doctor' ? payload.name : payload.hospital;
    if (!['doctor','hospital'].includes(requestType) || !requesterName || !payload.phone || !payload.specialty) return json({ error:'필수 정보를 모두 입력해 주세요.' }, 400);
    // [보안] 다른 민감 API와 동일하게 fail-closed. 예전에는 시크릿이 약하면 이 블록을 통째로
    // 건너뛰어 아무나 requestType:'hospital' 상담을 넣어 CRM 케이스를 생성할 수 있었다.
    if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) {
      return json({ error:'상담 접수 설정이 완료되지 않았습니다. 잠시 후 다시 시도해 주세요.' }, 503);
    }
    let account = null;
    try {
      await ensureAccountSchema(env);
      const key = identityKey(identity);
      account = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key = ?').bind(key).first();
      if (account && account.role !== requestType && !isAdminEmail(identityPrincipal(identity), env)) return json({ error:'회원 유형과 상담 신청 유형이 일치하지 않습니다.' }, 403);
      if (payload.submissionChannel === 'mypage_headhunter' && !account?.id) return json({ error:'마이페이지 회원정보를 확인할 수 없습니다.' }, 403);
      if (requestType === 'doctor' && account?.id) {
        await ensureMemberCenterSchema(env);
        const memberResults = await env.DB.batch([
          env.DB.prepare('SELECT display_name AS displayName FROM member_profiles WHERE account_id = ? LIMIT 1').bind(account.id),
          env.DB.prepare('SELECT profile_json AS profileJson FROM member_registration_profiles WHERE account_id = ? LIMIT 1').bind(account.id)
        ]);
        const memberProfile = memberResults[0]?.results?.[0] || null;
        const registrationProfile = parseJsonObject(memberResults[1]?.results?.[0]?.profileJson);
        const registeredName = String(memberProfile?.displayName || '').trim().slice(0, 80);
        if (registeredName) {
          requesterName = registeredName;
          payload.name = registeredName;
        }
        if (payload.submissionChannel === 'mypage_headhunter' && String(registrationProfile?.professionType || '').trim() !== '의사') {
          return json({ error:'헤드헌터 구직 상담은 회원 직군이 의사로 등록된 경우에만 이용할 수 있습니다.' }, 403);
        }
      }
    } catch {
      return json({ error:'회원 권한을 확인할 수 없습니다.' }, 503);
    }
    // 이력서는 클라이언트가 보낸 제목을 신뢰하지 않고 본인 소유 레코드를 서버에서 다시 조회한다.
    // 상담 접수 당시 내용을 함께 저장해, 사용자가 나중에 이력서를 수정해도 당시 제출본을 확인할 수 있다.
    if (requestType === 'doctor' && payload.submissionChannel === 'mypage_headhunter' && !payload.resumeId) {
      return json({ error:'헤드헌터에게 전달할 본인 이력서를 선택해 주세요.' }, 400);
    }
    if (requestType === 'doctor' && payload.resumeId) {
      if (!account?.id) return json({ error:'이력서를 제출할 회원정보를 확인할 수 없습니다.' }, 403);
      try {
        await ensureMemberCenterSchema(env);
        const resume = await env.DB.prepare('SELECT id, title, profession, specialty, name, phone, email, desired_regions AS desiredRegions, completion, visibility, status, detail_json AS detailJson, updated_at AS updatedAt FROM resumes WHERE id = ? AND account_id = ? LIMIT 1').bind(payload.resumeId, account.id).first();
        if (!resume) return json({ error:'선택한 이력서를 확인할 수 없습니다. 내 이력서에서 다시 선택해 주세요.' }, 400);
        payload.resumeTitle = resume.title || '내 이력서';
        payload.resumeSnapshot = {
          id:resume.id, title:resume.title, profession:resume.profession, specialty:resume.specialty,
          name:resume.name, phone:resume.phone, email:resume.email, desiredRegions:resume.desiredRegions,
          completion:Number(resume.completion) || 0, visibility:resume.visibility, status:resume.status,
          updatedAt:resume.updatedAt, detail:parseJsonObject(resume.detailJson)
        };
      } catch {
        return json({ error:'선택한 이력서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 503);
      }
    }
    if (requestType === 'doctor' && payload.submissionChannel === 'headhunt_board') {
      await ensureAdminConsoleSchema(env);
      const headhunt = await env.DB.prepare("SELECT id, title, subtitle, payload_json AS payloadJson FROM admin_content_records WHERE id=? AND content_type IN ('doctor_job','medical_job') AND status='published' AND visibility IN ('public','doctor') LIMIT 1").bind(payload.headhuntPostId).first();
      const headhuntPayload = parseJsonObject(headhunt?.payloadJson);
      if (!headhunt || headhuntPayload.publicationChannel !== 'headhunt_board' || isAdExposureExpired(headhuntPayload)) {
        return json({ error:'현재 문의할 수 없는 헤드헌팅 공고입니다. 목록에서 모집 중인 공고를 다시 선택해 주세요.' }, 409);
      }
      // URL/query text is presentation only. The saved request references the actual current post.
      payload.headhuntPostTitle = String(headhunt.title || '').slice(0,300);
      payload.headhuntPostHospital = String(headhunt.subtitle || '').slice(0,300);
    }
    let directJobRow = null;
    if (requestType === 'doctor' && payload.submissionChannel === 'paid_job_direct') {
      try {
        const realJobId = String(payload.jobId).replace(/^admin-/, '');
        directJobRow = await env.DB.prepare(
          "SELECT c.title, c.subtitle, c.status, c.payload_json AS payloadJson, c.created_by AS createdBy, a.id AS ownerAccountId, a.role AS ownerRole, COALESCE(ap.status,'active') AS ownerStatus " +
          "FROM admin_content_records c LEFT JOIN auth_credentials ac ON lower(ac.email_normalized)=lower(c.created_by) " +
          "LEFT JOIN accounts a ON a.id=ac.account_id LEFT JOIN account_admin_profiles ap ON ap.account_id=a.id WHERE c.id=? AND c.content_type IN ('doctor_job','medical_job') AND c.status='published' AND c.visibility IN ('public','doctor') LIMIT 1"
        ).bind(realJobId).first();
      } catch { directJobRow = null; }
      // 성공 문구만 표시되고 실제 수신 병원이 없는 유실 접수를 허용하지 않는다.
      if (!directJobRow || directJobRow.ownerRole !== 'hospital' || !directJobRow.ownerAccountId || directJobRow.ownerStatus !== 'active' || parseJsonObject(directJobRow.payloadJson).publicationChannel === 'headhunt_board') {
        return json({ error:'이 공고의 등록 병원 계정을 확인할 수 없어 지원서를 전달하지 못했습니다. 다른 공고를 선택하거나 병원에 직접 문의해 주세요.' }, 409);
      }
      if (isAdExposureExpired(parseJsonObject(directJobRow.payloadJson))) return json({ error:'노출 기간이 종료된 공고입니다. 현재 모집 중인 공고를 선택해주세요.' }, 409);
      payload.jobTitle = String(directJobRow.title || '').slice(0,300);
      payload.jobHospital = String(directJobRow.subtitle || '').slice(0,300);
      if (body.thirdPartyConsent !== true || body.recipient !== payload.jobHospital) return json({ error:'제공받는 병원 정보를 확인하고 개인정보 제공에 별도로 동의해주세요.' }, 400);
    }
    const id = (requestType === 'doctor' ? 'SEEK-' : 'HIRE-') + Date.now().toString(36).toUpperCase() + crypto.randomUUID().slice(0,4).toUpperCase();
    payload.ownerAccountId = identity.accountId;
    const consultationInsert = env.DB.prepare('INSERT INTO consultation_requests (id, request_type, requester_name, phone, email, specialty, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, requestType, requesterName, payload.phone, identity.email, payload.specialty, JSON.stringify(payload));
    if (!account?.id) return json({ error:'회원정보를 확인할 수 없습니다.' }, 403);
    const consentInserts = [consentEvent(env, account.id, directJobRow ? 'application' : 'consultation', id), ...(directJobRow ? [consentEvent(env, account.id, 'direct', id, payload.jobHospital)] : [])];
    // A hospital request and its CRM case form one operation. Never report success with a missing case.
    const relatedInserts = [];
    if (requestType === 'hospital') {
      try {
        await ensureRecruitmentCrmSchema(env);
        const caseId = 'CASE-' + Date.now().toString(36).toUpperCase() + crypto.randomUUID().slice(0,4).toUpperCase();
        relatedInserts.push(env.DB.prepare('INSERT INTO recruitment_cases (id, consultation_id, hospital_name, specialty, position_title, next_action) VALUES (?, ?, ?, ?, ?, ?)').bind(caseId, id, payload.hospital, payload.specialty, payload.specialty + ' 의사 초빙', '병원 채용조건 확인'));
      } catch { return json({ error:'채용 상담 저장소를 준비하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 503); }
    }
    if (payload.submissionChannel === 'paid_job_direct') {
      try {
        await ensureMemberCenterSchema(env);
        // 상담 원문·병원 활동·안읽은 알림을 한 배치로 저장해 일부만 성공하는 유실 상태를 막는다.
        await env.DB.batch([
          consultationInsert,
          ...consentInserts,
          env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'job_application', ?, ?)").bind(crypto.randomUUID(), directJobRow.ownerAccountId, ('새 지원자 · ' + (directJobRow.title || '공고')).slice(0,200), (requesterName + ' · ' + payload.specialty).slice(0,300)),
          env.DB.prepare("INSERT INTO member_notifications (id, account_id, kind, title, body, action_url) VALUES (?, ?, 'job_application', ?, ?, ?)").bind(crypto.randomUUID(), directJobRow.ownerAccountId, ('새 지원서 · ' + (directJobRow.title || '채용공고')).slice(0,200), (requesterName + '님이 ' + payload.specialty + ' 지원서를 제출했습니다.').slice(0,500), '/mypage?tab=inquiries&inquiry=' + encodeURIComponent(id))
        ]);
      } catch {
        return json({ error:'병원 알림함에 지원서를 전달하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 503);
      }
    } else if (payload.submissionChannel === 'mypage_headhunter' && account?.id) {
      try {
        await ensureMemberCenterSchema(env);
        const kind = requestType === 'doctor' ? 'headhunter_job_search' : 'headhunter_hiring';
        const title = requestType === 'doctor' ? '구직 문의가 접수되었습니다' : '채용 문의가 접수되었습니다';
        await env.DB.batch([
          consultationInsert,
          ...consentInserts,
          ...relatedInserts,
          env.DB.prepare('INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, kind, title, String(payload.subject || payload.specialty).slice(0,300)),
          env.DB.prepare("INSERT INTO member_notifications (id, account_id, kind, title, body, action_url) VALUES (?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), account.id, kind, title, '메디헬퍼스 헤드헌터가 내용을 확인한 뒤 연락드립니다.', '/mypage/inquiries/' + encodeURIComponent(id))
        ]);
      } catch {
        return json({ error:'헤드헌터 상담함에 문의를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 503);
      }
    } else {
      try { await env.DB.batch([consultationInsert, ...consentInserts, ...relatedInserts]); }
      catch { return json({ error:'상담 내용을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 503); }
    }
    const record = { id, requestType, requesterName, phone:payload.phone, payload };
    let emailStatus = payload.submissionChannel === 'paid_job_direct' ? 'not_applicable' : 'failed';
    let smsStatus = payload.submissionChannel === 'paid_job_direct' ? 'not_applicable' : 'failed';
    if (payload.submissionChannel !== 'paid_job_direct') {
      try { emailStatus = await sendConsultationEmail(env, record); } catch { emailStatus = 'failed'; }
      try { smsStatus = await sendConsultationSms(env, record); } catch { smsStatus = 'failed'; }
    }
    await env.DB.prepare('UPDATE consultation_requests SET email_notification_status = ?, sms_notification_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(emailStatus, smsStatus, id).run();
    return json({ id, saved:true, notifications:{ email:emailStatus, sms:smsStatus } }, 201);
  }
  const admin = await adminIdentity(request, env);
  if (!admin) return json({ error:'관리자 로그인이 필요합니다.' }, 401);
  if (request.method !== 'GET') return json({ error:'관리자 상담 기록은 조회 전용입니다.' }, 405);
  if (request.method === 'GET' && pathname === '/api/consultations') {
    const result = await env.DB.prepare("SELECT id, request_type AS requestType, requester_name AS requesterName, phone, email, specialty, payload_json AS payloadJson, status, admin_note AS adminNote, email_notification_status AS emailNotificationStatus, sms_notification_status AS smsNotificationStatus, created_at AS createdAt, updated_at AS updatedAt FROM consultation_requests WHERE json_extract(payload_json,'$.jobId') IS NULL AND COALESCE(json_extract(payload_json,'$.submissionChannel'),'') <> 'paid_job_direct' ORDER BY created_at DESC LIMIT 200").all();
    const requests = (result.results || []).map(row => { let payload = {}; try { payload = JSON.parse(row.payloadJson || '{}'); } catch {} const { payloadJson, ...rest } = row; return { ...rest, payload }; });
    return json({ admin, requests });
  }
  const match = pathname.match(/^\\/api\\/consultations\\/([^\\/]+)$/);
  if (request.method === 'PATCH' && match) {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해 주세요.' }, 400); }
    if (!['new','contacted','in_progress','closed'].includes(body.status)) return json({ error:'처리 상태를 확인해 주세요.' }, 400);
    const note = typeof body.adminNote === 'string' ? body.adminNote.trim().slice(0,2000) : '';
    const consultationId = decodeURIComponent(match[1]);
    const target = await env.DB.prepare("SELECT email, json_extract(payload_json,'$.ownerAccountId') AS ownerAccountId, requester_name AS requesterName, status, admin_note AS adminNote FROM consultation_requests WHERE id=? LIMIT 1").bind(consultationId).first();
    if (!target) return json({ error:'상담 내역을 찾을 수 없습니다.' }, 404);
    const changed = target.status !== body.status || String(target.adminNote || '') !== note;
    await env.DB.prepare('UPDATE consultation_requests SET status = ?, admin_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(body.status, note, consultationId).run();
    if (changed && target.email) {
      try {
        await ensureAccountSchema(env); await ensureMemberCenterSchema(env);
        const recipient = target.ownerAccountId
          ? await env.DB.prepare('SELECT id FROM accounts WHERE id=?').bind(target.ownerAccountId).first()
          : await env.DB.prepare('SELECT account_id AS id FROM auth_credentials WHERE email_normalized=?').bind(String(target.email).toLowerCase()).first();
        if (recipient?.id) {
          const statusLabel = ({ new:'신규 접수', contacted:'첫 연락 완료', in_progress:'상담 진행 중', closed:'상담 종료' })[body.status] || body.status;
          await env.DB.prepare("INSERT INTO member_notifications (id, account_id, kind, title, body, action_url) VALUES (?, ?, 'headhunter_update', ?, ?, ?)").bind(crypto.randomUUID(), recipient.id, ('헤드헌터 상담 업데이트 · ' + statusLabel).slice(0,200), (note || '상담 진행 상태가 변경되었습니다.').slice(0,500), '/mypage?tab=inquiries&inquiry=' + encodeURIComponent(consultationId)).run();
        }
      } catch {}
    }
    return json({ updated:true });
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}
function sqliteTimestamp(date) {
  return date.toISOString().replace('T', ' ').replace(/\\.\\d{3}Z$/, '');
}
// [보안] 관리자 세션은 일반 회원(7일)보다 짧게 유지한다.
// 관리자 계정이 탈취되면 전 회원 개인정보·결제 상태에 접근할 수 있어 노출 시간을 줄인다.
const adminSessionSeconds = 12 * 60 * 60;
async function createAuthSession(env, accountId, options = {}) {
  const token = randomHex(32);
  const tokenHash = await authSha256Hex(token);
  const lifetimeSeconds = options.isAdmin ? adminSessionSeconds : authSessionSeconds;
  const expiresAt = sqliteTimestamp(new Date(Date.now() + lifetimeSeconds * 1000));
  await env.DB.prepare('DELETE FROM auth_sessions WHERE expires_at <= CURRENT_TIMESTAMP').run();
  await env.DB.prepare('INSERT INTO auth_sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)').bind(tokenHash, accountId, expiresAt).run();
  return token;
}
async function createTestAccountSession(env, accountKey) {
  const definition = testAccountDefinitions[String(accountKey || '')];
  if (!definition) throw new Error('UNKNOWN_TEST_ACCOUNT');
  const key = await userKey(definition.email, env.ACCOUNT_HASH_SECRET);
  let account = await env.DB.prepare('SELECT id, role, created_at AS createdAt FROM accounts WHERE user_key=? LIMIT 1').bind(key).first();
  if (!account) {
    const accountId = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO accounts (id, user_key, role) VALUES (?, ?, ?)').bind(accountId, key, definition.role).run();
    account = await env.DB.prepare('SELECT id, role, created_at AS createdAt FROM accounts WHERE id=?').bind(accountId).first();
  } else if (account.role !== definition.role) {
    await env.DB.batch([
      env.DB.prepare('UPDATE accounts SET role=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(definition.role, account.id),
      env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=?').bind(account.id)
    ]);
    account.role = definition.role;
  }
  const credential = await env.DB.prepare('SELECT account_id AS accountId FROM auth_credentials WHERE email_normalized=? LIMIT 1').bind(definition.email).first();
  if (credential) {
    if (credential.accountId !== account.id) throw new Error('TEST_ACCOUNT_CONFLICT');
    // 테스트 전환은 비밀번호 로그인이 아니다. 기존 계정마다 PBKDF2 10만 회를 다시
    // 계산하면 전환이 수십 초 멈출 수 있으므로 잠금 상태만 복구한다.
    await env.DB.prepare('UPDATE auth_credentials SET failed_attempts=0, locked_until=NULL, updated_at=CURRENT_TIMESTAMP WHERE account_id=?').bind(account.id).run();
  } else {
    const salt = randomHex(16);
    const hash = await passwordHash(testAccountPassword, salt);
    await env.DB.prepare('INSERT INTO auth_credentials (account_id, email_normalized, password_hash, password_salt, password_iterations) VALUES (?, ?, ?, ?, ?)').bind(account.id, definition.email, hash, salt, passwordIterations).run();
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM withdrawn_members WHERE user_key=?').bind(key),
    env.DB.prepare("INSERT INTO account_admin_profiles (account_id, email, full_name, status, verification_status, last_login_at) VALUES (?, ?, ?, 'active', ?, CURRENT_TIMESTAMP) ON CONFLICT(account_id) DO UPDATE SET email=excluded.email, full_name=excluded.full_name, status='active', verification_status=excluded.verification_status, last_login_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP").bind(account.id, definition.email, definition.displayName, definition.role === 'hospital' ? 'verified' : 'unverified'),
    env.DB.prepare("INSERT INTO member_profiles (account_id, display_name, phone, organization, job_title) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET display_name=excluded.display_name, phone=CASE WHEN excluded.phone<>'' THEN excluded.phone ELSE member_profiles.phone END, organization=CASE WHEN excluded.organization<>'' THEN excluded.organization ELSE member_profiles.organization END, job_title=CASE WHEN excluded.job_title<>'' THEN excluded.job_title ELSE member_profiles.job_title END, updated_at=CURRENT_TIMESTAMP").bind(account.id, definition.displayName, definition.phone || '', definition.organization || '', definition.jobTitle || ''),
    env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'terms', termsVersion),
    env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'age_confirmation', termsVersion),
    env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'privacy_notice_ack', privacyNoticeVersion)
  ]);
  const adminEmails = String(env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const isAdmin = adminEmails.includes(definition.email);
  if (accountKey === 'admin' && !isAdmin) throw new Error('ADMIN_TEST_ACCOUNT_NOT_CONFIGURED');
  const token = await createAuthSession(env, account.id, { isAdmin });
  return { token, definition, account, isAdmin };
}
async function authApi(request, env, pathname, ctx) {
  if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  if (!env || !env.DB) return json({ error:'회원 데이터 저장소를 사용할 수 없습니다.' }, 503);
  try {
    await ensureAccountSchema(env);
    await ensureMemberCenterSchema(env);
    await ensureCommerceSchema(env);
    await ensureHospitalVerificationSchema(env);
  } catch {
    return json({ error:'회원 데이터 저장소를 사용할 수 없습니다.' }, 503);
  }
  if (request.method === 'POST' && pathname === '/api/auth/logout') {
    const tokens = requestAuthTokens(request);
    if (tokens.length) {
      const tokenHashes = await Promise.all(tokens.map(token => authSha256Hex(token)));
      await env.DB.batch(tokenHashes.map(tokenHash => env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(tokenHash)));
    }
    return json({ signedOut:true }, 200, { 'set-cookie':authCookie('', 0) });
  }
  if (request.method !== 'POST') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const contentType = String(request.headers.get('content-type') || '').toLowerCase();
  const multipartRegistration = pathname === '/api/auth/register' && contentType.includes('multipart/form-data');
  const length = Number(request.headers.get('content-length') || 0);
  if (length > (multipartRegistration ? 12 * 1024 * 1024 : 32768)) return json({ error:'요청 크기가 너무 큽니다.' }, 413);
  let body;
  let businessDocument = null;
  try {
    if (multipartRegistration) {
      const bytes = await readLimitedBody(request,12 * 1024 * 1024);
      const formData = await new Request(request.url,{method:'POST',headers:{'content-type':request.headers.get('content-type')},body:bytes}).formData();
      if (formData.getAll('payload').length !== 1 || formData.getAll('businessDocument').length > 1) throw Error('DUPLICATE_FIELDS');
      body = JSON.parse(String(formData.get('payload') || '{}'));
      const candidate = formData.get('businessDocument');
      businessDocument = candidate && typeof candidate.arrayBuffer === 'function' ? candidate : null;
    } else {
      body = await readRequestObject(request);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('INVALID_INPUT');
  } catch (error) { return json({ error:error instanceof RangeError ? '첨부 파일을 포함한 요청은 12MB 이하로 보내주세요.' : '입력 내용을 확인해주세요.' }, error instanceof RangeError ? 413 : 400); }
  if (pathname === '/api/auth/change-password') {
    const identity = await authenticatedUser(request, env);
    if (!identity?.accountId) return json({error:'로그인 후 비밀번호를 변경해주세요.'},401);
    if (!validPassword(body.password)) return json({error:'새 비밀번호는 영문과 숫자를 포함한 8~128자로 입력해주세요.'},400);
    const credential = await env.DB.prepare('SELECT password_hash AS hash,password_salt AS salt,password_iterations AS iterations,failed_attempts AS failures,locked_until AS lockedUntil FROM auth_credentials WHERE account_id=?').bind(identity.accountId).first();
    if (!credential || credential.lockedUntil && new Date(credential.lockedUntil + 'Z').getTime() > Date.now()) return json({error:'잠시 후 다시 시도해주세요.'},429);
    const currentHash = await passwordHash(String(body.currentPassword || ''),credential.salt,credential.iterations);
    if (!constantTimeEqual(currentHash,credential.hash)) {
      await env.DB.prepare("UPDATE auth_credentials SET failed_attempts=failed_attempts+1,locked_until=CASE WHEN failed_attempts>=4 THEN datetime('now','+15 minutes') ELSE locked_until END WHERE account_id=?").bind(identity.accountId).run();
      return json({error:'현재 비밀번호가 일치하지 않습니다.'},400);
    }
    if (body.password === body.currentPassword) return json({error:'현재 비밀번호와 다른 새 비밀번호를 입력해주세요.'},400);
    const salt = randomHex(16);
    const hash = await passwordHash(body.password,salt);
    const results = await env.DB.batch([
      env.DB.prepare('UPDATE auth_credentials SET password_hash=?,password_salt=?,password_iterations=?,failed_attempts=0,locked_until=NULL,updated_at=CURRENT_TIMESTAMP WHERE account_id=? AND password_hash=?').bind(hash,salt,passwordIterations,identity.accountId,credential.hash),
      env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=? AND changes()=1').bind(identity.accountId),
      env.DB.prepare('UPDATE account_password_resets SET used_at=CURRENT_TIMESTAMP WHERE account_id=? AND used_at IS NULL').bind(identity.accountId)
    ]);
    if (!runChanges(results[0])) return json({error:'계정 상태가 변경되었습니다. 다시 로그인해주세요.'},409);
    return json({changed:true},200,{'set-cookie':authCookie('',0)});
  }
  if (pathname === '/api/auth/test-switch') {
    if (!testAccountSwitchEnabled(env)) return json({ error:'테스트 계정 전환이 비활성화되어 있습니다.' }, 404);
    let session;
    try {
      session = await createTestAccountSession(env, body.key);
    } catch (error) {
      const knownInputError = error instanceof Error && error.message === 'UNKNOWN_TEST_ACCOUNT';
      return json({ error:knownInputError ? '테스트 계정 유형을 확인해주세요.' : '테스트 계정 전환을 준비하지 못했습니다.' }, knownInputError ? 400 : 503);
    }
    const cookieMaxAge = session.isAdmin ? adminSessionSeconds : authSessionSeconds;
    const sessionFallback = request.headers.get('x-mh-session-fallback') === 'session-storage' ? { sessionToken:session.token } : {};
    return json({ signedIn:true, isAdmin:session.isAdmin, account:{ role:session.account.role }, identity:{ email:session.definition.email, displayName:session.definition.displayName }, ...sessionFallback }, 200, { 'set-cookie':authCookie(session.token, cookieMaxAge) });
  }
  let email = normalizeEmail(body.email);
  const password = String(body.password || '');
  const loginId = String(body.email || '').trim();
  const loginInputValid = loginId.length > 0 && loginId.length <= 254 && password.length > 0 && password.length <= 128;
  if (pathname === '/api/auth/login' ? !loginInputValid : (!email || !validPassword(password))) return json({ error:'로그인 정보를 확인해주세요. 새 비밀번호는 영문·숫자를 포함한 8자 이상이어야 합니다.' }, 400);

  if (pathname === '/api/auth/login') {
    // [보안] 테스트 전환이 꺼진 환경에서는 DB에 남은 테스트 계정의 고정 비밀번호 로그인을 거부한다.
    if (!testAccountSwitchEnabled(env) && password === testAccountPassword && Object.values(testAccountDefinitions).some(definition => definition.email === email)) return json({ error:'이메일·아이디 또는 비밀번호가 올바르지 않습니다.' }, 401);
    // Email-shaped input is never resolved as a legacy alias, so aliases cannot shadow an email login.
    // Legacy aliases remain import-only; native IDs have a separate collision-protected table.
    const credential = await env.DB.prepare("SELECT c.account_id AS accountId, COALESCE(ci.email,c.email_normalized) AS email, c.email_normalized AS principal, c.password_hash AS passwordHash, c.password_salt AS passwordSalt, c.password_iterations AS passwordIterations, c.failed_attempts AS failedAttempts, c.locked_until AS lockedUntil, a.role, COALESCE(ap.status,'active') AS status, COALESCE(ap.verification_status,'unverified') AS verificationStatus FROM auth_credentials c JOIN accounts a ON a.id=c.account_id LEFT JOIN account_contact_identities ci ON ci.account_id=c.account_id LEFT JOIN account_admin_profiles ap ON ap.account_id=a.id WHERE " + (email ? "c.email_normalized=?" : "c.account_id=(SELECT account_id FROM auth_login_aliases WHERE login_id=? AND source='rankup' UNION ALL SELECT account_id FROM auth_usernames WHERE login_id=?)") + " LIMIT 1").bind(...(email ? [email] : [loginId, loginId])).first();
    // [보안] 잠금 상태여도 즉시 응답하지 않는다.
    // 예전에는 잠긴 계정에만 429를 돌려줘서, 공격자가 아무 비밀번호나 5번 넣어보고
    // 상태 코드만으로 "이 이메일이 가입돼 있는지" 확인할 수 있었다(계정 열거).
    // 이제 잠금 여부와 무관하게 비밀번호 해시까지 계산한 뒤 동일한 401을 돌려준다.
    let locked = false;
    if (credential?.lockedUntil) {
      const lockedUntil = Date.parse(String(credential.lockedUntil).replace(' ', 'T') + 'Z');
      locked = Number.isFinite(lockedUntil) && lockedUntil > Date.now();
    }
    const salt = credential?.passwordSalt || '9d0b570d7f104f429a9c3e57f813b9da';
    const iterations = Number(credential?.passwordIterations || passwordIterations);
    let candidateHash;
    try { candidateHash = await passwordHash(password, salt, iterations); } catch { return json({ error:'로그인 보안 처리를 완료하지 못했습니다. 잠시 후 다시 시도해주세요.' }, 503); }
    const valid = !locked && Boolean(credential) && constantTimeEqual(candidateHash, credential.passwordHash);
    if (!valid) {
      // 이미 잠긴 계정은 실패 횟수를 더 올리지 않는다(무한 잠금 연장 방지).
      if (credential && !locked) {
        const failures = Number(credential.failedAttempts || 0) + 1;
        if (failures >= 5) {
          await env.DB.prepare("UPDATE auth_credentials SET failed_attempts=0, locked_until=datetime('now','+15 minutes'), updated_at=CURRENT_TIMESTAMP WHERE account_id=?").bind(credential.accountId).run();
        } else {
          await env.DB.prepare('UPDATE auth_credentials SET failed_attempts=?, updated_at=CURRENT_TIMESTAMP WHERE account_id=?').bind(failures, credential.accountId).run();
        }
      }
      return json({ error:'이메일·아이디 또는 비밀번호가 올바르지 않습니다.' }, 401);
    }
    if (credential.status !== 'active') {
      // Only explain migration holds after the password has been verified. Do not expose
      // account existence or staff notes to unauthenticated credential guesses.
      if (credential.status === 'suspended') {
        const migrationHold = await env.DB.prepare("SELECT 1 AS held FROM account_admin_profiles p WHERE p.account_id=? AND instr(COALESCE(p.admin_note,''),'MIGRATION_HOLD')>0 AND EXISTS (SELECT 1 FROM auth_login_aliases l WHERE l.account_id=p.account_id AND l.source='rankup')").bind(credential.accountId).first();
        if (migrationHold) return json({ error:'기존 회원정보의 이전 확인이 진행 중입니다. 확인이 완료되면 이용할 수 있습니다. 도움이 필요하면 메디헬퍼스에 문의해주세요.', code:'ACCOUNT_MIGRATION_PENDING' },403);
      }
      return json({ error:credential.status === 'suspended' ? '이용이 정지된 계정입니다. 관리자에게 문의해주세요.' : '탈퇴 처리된 계정입니다.' }, 403);
    }
    email = credential.email;
    await env.DB.prepare('UPDATE auth_credentials SET failed_attempts=0, locked_until=NULL, updated_at=CURRENT_TIMESTAMP WHERE account_id=?').bind(credential.accountId).run();
    await env.DB.prepare('UPDATE account_admin_profiles SET last_login_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE account_id=?').bind(credential.accountId).run();
    // [보안] 관리자 계정은 세션·쿠키 수명을 12시간으로 단축(탈취 시 노출 시간 축소).
    const isAdminAccount = isAdminEmail(credential.principal, env);
    const token = await createAuthSession(env, credential.accountId, { isAdmin: isAdminAccount });
    const cookieMaxAge = isAdminAccount ? adminSessionSeconds : authSessionSeconds;
    const sessionFallback = request.headers.get('x-mh-session-fallback') === 'session-storage' ? { sessionToken:token } : {};
    return json({ signedIn:true, isAdmin:isAdminAccount, account:{ role:credential.role }, identity:{ email:credential.email }, ...sessionFallback }, 200, { 'set-cookie':authCookie(token, cookieMaxAge) });
  }

  if (pathname === '/api/auth/register') {
    if (!signupEnabled(env)) return json({ error:'회원가입 운영 설정이 아직 완료되지 않았습니다.' }, 503);
    // [보안] 이메일 소유 확인이 없으므로 관리자 이메일은 공개 가입으로 만들 수 없다.
    // 운영자가 ADMIN_SIGNUP_ENABLED='true'를 잠시 켠 동안에만 관리자 계정을 만든다.
    if (isAdminEmail(email, env) && env.ADMIN_SIGNUP_ENABLED !== 'true') return json({ error:'이 이메일로는 가입할 수 없습니다. 다른 이메일을 입력해주세요.' }, 403);
    if (body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'최신 개인정보 처리 안내를 확인한 뒤 다시 가입해주세요.' }, 400);
    const optionalProfileFields = ['specialty','birthYear','gender','institutionType','hospitalRole','department','addressDetail','website','fax'];
    if (body.optionalPrivacyConsent !== true) {
      for (const key of optionalProfileFields) body[key] = '';
      body.organization = body.role === 'hospital' ? body.hospitalName : '';
      body.jobTitle = body.professionType || '';
    }
    const hasOptionalProfile = body.optionalPrivacyConsent === true && optionalProfileFields.some(key => String(body[key] || '').trim());
    if (!['doctor','hospital'].includes(body.role) || body.termsAccepted !== true || body.ageConfirmed !== true || body.privacyAcknowledged !== true) {
      return json({ error:'회원 유형과 필수 약관·안내를 확인해주세요.' }, 400);
    }
    // 새 아이디 가입은 직군을 필수로 검증한다. 이전 이메일 폼의 누락 필드는 호환한다.
    if (body.role === 'doctor' && (body.loginId !== undefined || body.professionType !== undefined) && !${JSON.stringify(SIGNUP_PROFESSIONS)}.includes(String(body.professionType || '').trim())) {
      return json({error:'의료 직군을 목록에서 선택해주세요.'},400);
    }
    const phoneDigits = String(body.phone || '').replace(/[^0-9]/g, '');
    if (!/^01[016789][0-9]{7,8}$/.test(phoneDigits)) return json({ error:'필수 연락처를 정확히 입력해주세요. 예: 010-1234-5678' }, 400);
    if (body.role === 'hospital') {
      if (body.hospitalDocumentConsent !== true) return json({ error:'병원 확인용 서류 수집·이용에 동의해주세요.' }, 400);
      const hospitalName = String(body.hospitalName || '').trim();
      const representativeName = String(body.representativeName || '').trim();
      const address = String(body.address || '').trim();
      const businessNumberError = validateBusinessNumber(body.businessNumber);
      if (businessNumberError) return json({ error:businessNumberError },400);
      if (!hospitalName || !representativeName || !address) return json({ error:'병원명·대표자명·주소를 확인해주세요.' }, 400);
      if (!businessDocument) return json({ error:'사업자등록증 PDF 또는 이미지 파일을 첨부해주세요.' }, 400);
      if (!['application/pdf','image/jpeg','image/png','image/webp'].includes(String(businessDocument.type || '').toLowerCase())) return json({ error:'사업자등록증은 PDF, JPG, PNG, WEBP 파일만 등록할 수 있습니다.' }, 400);
      if (!businessDocument.size || businessDocument.size > 10 * 1024 * 1024) return json({ error:'사업자등록증 파일은 10MB 이하로 등록해주세요.' }, 413);
    }
    // Older deployed forms can still register by email. New forms always supply loginId.
    const newLoginId = String(body.loginId || '').trim();
    if (body.loginId !== undefined && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{3,29}$/.test(newLoginId)) return json({error:'아이디는 영문·숫자로 시작하는 4~30자 영문·숫자·밑줄·하이픈으로 입력해주세요.'},400);
    if (newLoginId) {
      const existingId = await env.DB.prepare('SELECT account_id FROM auth_login_aliases WHERE login_id=? UNION ALL SELECT account_id FROM auth_usernames WHERE login_id=? LIMIT 1').bind(newLoginId,newLoginId).first();
      if (existingId) return json({error:'이미 사용 중인 아이디입니다. 다른 아이디를 입력해주세요.'},409);
    }
    const duplicate = await env.DB.prepare('SELECT account_id FROM auth_credentials WHERE email_normalized=? UNION ALL SELECT account_id FROM account_contact_identities WHERE email=? LIMIT 1').bind(email,email).first();
    if (duplicate) return json({ error:'이미 가입된 이메일입니다. 로그인해주세요.' }, 409);
    const key = await userKey(email, env.ACCOUNT_HASH_SECRET);
    let account = await env.DB.prepare('SELECT id, role, created_at AS createdAt FROM accounts WHERE user_key=?').bind(key).first();
    let createdAccount = false;
    // [보안] 결제 기록 보관을 위해 남겨 둔 탈퇴 계정은 같은 이메일로 다시 가입해 이어받을 수 없다.
    if (account) {
      const retained = await env.DB.prepare("SELECT status FROM account_admin_profiles WHERE account_id=?").bind(account.id).first();
      if (retained?.status === 'withdrawn') return json({ error:'탈퇴 처리된 계정입니다. 재가입은 고객센터로 문의해주세요.', code:'REJOIN_BLOCKED' }, 403);
    }
    if (!account) {
      const withdrawn = await env.DB.prepare("SELECT (julianday('now') - julianday(withdrawn_at)) AS days FROM withdrawn_members WHERE user_key=?").bind(key).first();
      if (withdrawn && Number(withdrawn.days) < 30) {
        const remaining = Math.max(1, Math.ceil(30 - Number(withdrawn.days)));
        return json({ error:'회원 탈퇴 후 30일이 지나야 재가입할 수 있습니다. 약 ' + remaining + '일 후 다시 시도해주세요.', code:'REJOIN_BLOCKED', remainingDays:remaining }, 403);
      }
      const accountId = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO accounts (id, user_key, role) VALUES (?, ?, ?)').bind(accountId, key, body.role).run();
      account = await env.DB.prepare('SELECT id, role, created_at AS createdAt FROM accounts WHERE id=?').bind(accountId).first();
      createdAccount = true;
    } else if (account.role !== body.role) {
      await env.DB.prepare('UPDATE accounts SET role=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(body.role, account.id).run();
      account.role = body.role;
      // [보안] 역할이 바뀌면 기존 세션을 모두 무효화한다.
      // (의사 계정이 병원으로 전환될 때 예전 세션이 그대로 남아 새 권한을 얻는 것을 막는다)
      try { await env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=?').bind(account.id).run(); } catch {}
    }
    const salt = randomHex(16);
    let hash;
    try { hash = await passwordHash(password, salt); } catch {
      if (createdAccount) try { await env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(account.id).run(); } catch {}
      return json({ error:'가입 보안 처리를 완료하지 못했습니다. 잠시 후 다시 시도해주세요.' }, 503);
    }
    const displayName = String(body.displayName || body.name || '').trim().slice(0, 80);
    const phone = phoneDigits.length === 11
      ? phoneDigits.slice(0, 3) + '-' + phoneDigits.slice(3, 7) + '-' + phoneDigits.slice(7)
      : phoneDigits.slice(0, 3) + '-' + phoneDigits.slice(3, 6) + '-' + phoneDigits.slice(6);
    const organization = String(body.organization || body.hospitalName || body.specialty || '').trim().slice(0, 160);
    const jobTitle = String(body.jobTitle || body.hospitalRole || body.professionType || '').trim().slice(0, 160);
    let verificationRecord = null;
    let storedDocumentKey = '';
    if (body.role === 'hospital') {
      const uploadStorage = getUploadStorage(env);
      if (!uploadStorage) {
        if (createdAccount) try { await env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(account.id).run(); } catch {}
        return json({ error:'사업자등록증 보관 저장소가 설정되지 않았습니다.' }, 503);
      }
      const bytes = await businessDocument.arrayBuffer();
      const view = new Uint8Array(bytes);
      const type = String(businessDocument.type || '').toLowerCase();
      // PDF는 머리말뿐 아니라 파일 끝의 종료 표식까지 확인한다(앞 5바이트만 붙인 가짜 파일 차단).
      const pdfTrailerOk = () => String.fromCharCode(...view.slice(Math.max(0, view.length - 2048))).includes('%%EOF');
      const signatureOk = type === 'application/pdf' ? String.fromCharCode(...view.slice(0,5)) === '%PDF-' && pdfTrailerOk() : type === 'image/jpeg' ? view[0] === 0xff && view[1] === 0xd8 : type === 'image/png' ? view[0] === 0x89 && view[1] === 0x50 && view[2] === 0x4e && view[3] === 0x47 : type === 'image/webp' ? String.fromCharCode(...view.slice(0,4)) === 'RIFF' && String.fromCharCode(...view.slice(8,12)) === 'WEBP' : false;
      if (!signatureOk) {
        if (createdAccount) try { await env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(account.id).run(); } catch {}
        return json({ error:'파일 내용과 확장자가 일치하지 않습니다. 원본 사업자등록증 파일을 다시 선택해주세요.' }, 400);
      }
      const ext = { 'application/pdf':'pdf', 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' }[type];
      storedDocumentKey = 'verifications/hospitals/' + account.id + '/business-registration/' + crypto.randomUUID() + '.' + ext;
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      verificationRecord = { id:crypto.randomUUID(), hospitalName:organization, representativeName:String(body.representativeName || '').trim().slice(0,80), businessNumber:String(body.businessNumber || '').replace(/[^0-9]/g, '').slice(0,10), address:[body.address, body.addressDetail].filter(Boolean).join(' ').trim().slice(0,300), documentKey:storedDocumentKey, originalFilename:String(businessDocument.name || 'business-registration.' + ext).replace(/[^a-zA-Z0-9가-힣._ -]/g,'_').slice(0,180), contentType:type, fileSize:Number(businessDocument.size || bytes.byteLength), fileSha256:bytesToHex(new Uint8Array(digest)) };
      try { await uploadStorage.put(storedDocumentKey, bytes, { httpMetadata:{ contentType:type, contentDisposition:'inline' }, customMetadata:{ accountId:account.id, purpose:'hospital-verification', sha256:verificationRecord.fileSha256 } }); }
      catch {
        if (createdAccount) try { await env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(account.id).run(); } catch {}
        return json({ error:'사업자등록증을 안전하게 보관하지 못했습니다. 잠시 후 다시 시도해주세요.' }, 503);
      }
    }
    const registrationProfile = body.role === 'hospital'
      ? { hospitalName:verificationRecord.hospitalName, representativeName:verificationRecord.representativeName, businessNumber:verificationRecord.businessNumber, address:verificationRecord.address, hospitalDocument:{ status:'submitted', submittedAt:new Date().toISOString() }, hospitalRole:String(body.hospitalRole || '').trim().slice(0,160), department:String(body.department || '').trim().slice(0,160), institutionType:String(body.institutionType || '').trim().slice(0,80), website:(normalizeWebsiteUrl(body.website) || String(body.website || '').trim()).slice(0,500), fax:String(body.fax || '').trim().slice(0,40) }
      : { professionType:String(body.professionType || '').trim().slice(0,160), specialty:String(body.specialty || '').trim().slice(0,200), region:String(body.region || '').trim().slice(0,120), birthYear:String(body.birthYear || '').trim().slice(0,4), gender:String(body.gender || '').trim().slice(0,30) };
    const records = [
      ...(hasOptionalProfile ? [consentEvent(env, account.id, 'signupOptional', account.id)] : []),
      ...(verificationRecord ? [consentEvent(env, account.id, 'hospitalDocument', verificationRecord.id)] : []),
      env.DB.prepare('DELETE FROM withdrawn_members WHERE user_key=?').bind(key),
      env.DB.prepare('INSERT INTO auth_credentials (account_id, email_normalized, password_hash, password_salt, password_iterations) VALUES (?, ?, ?, ?, ?)').bind(account.id, email, hash, salt, passwordIterations),
      ...(newLoginId ? [env.DB.prepare('INSERT INTO auth_usernames (login_id,account_id) VALUES (?,?)').bind(newLoginId,account.id)] : []),
      env.DB.prepare("INSERT INTO account_admin_profiles (account_id, email, full_name, status, verification_status, last_login_at) VALUES (?, ?, ?, 'active', ?, ?) ON CONFLICT(account_id) DO UPDATE SET email=excluded.email, full_name=excluded.full_name, status='active', verification_status=excluded.verification_status, last_login_at=excluded.last_login_at, updated_at=CURRENT_TIMESTAMP").bind(account.id, email, displayName, body.role === 'hospital' ? 'verified' : 'unverified', new Date().toISOString()),
      env.DB.prepare("INSERT INTO member_profiles (account_id, display_name, phone, organization, job_title) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET display_name=excluded.display_name, phone=excluded.phone, organization=excluded.organization, job_title=excluded.job_title, updated_at=CURRENT_TIMESTAMP").bind(account.id, displayName, phone, organization, jobTitle),
      env.DB.prepare("INSERT INTO member_registration_profiles (account_id, profile_json) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET profile_json=excluded.profile_json, updated_at=CURRENT_TIMESTAMP").bind(account.id, JSON.stringify(registrationProfile)),
      env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'terms', termsVersion),
      env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'age_confirmation', termsVersion),
      env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'privacy_notice_ack', privacyNoticeVersion)
    ];
    if (verificationRecord) records.push(env.DB.prepare("INSERT INTO hospital_verification_requests (id, account_id, hospital_name, representative_name, business_number, address, document_key, original_filename, content_type, file_size, file_sha256, status, review_note, reviewed_by, reviewed_at, retention_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', '가입 즉시 완료', 'system-auto', NULL, datetime('now','+30 days'))").bind(verificationRecord.id, account.id, verificationRecord.hospitalName, verificationRecord.representativeName, verificationRecord.businessNumber, verificationRecord.address, verificationRecord.documentKey, verificationRecord.originalFilename, verificationRecord.contentType, verificationRecord.fileSize, verificationRecord.fileSha256));
    if (body.role === 'hospital') {
      const adminEmails = String(env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
      if (adminEmails.length) {
        const placeholders = adminEmails.map(() => '?').join(',');
        const admins = await env.DB.prepare('SELECT account_id AS accountId FROM auth_credentials WHERE email_normalized IN ('+placeholders+')').bind(...adminEmails).all();
        for (const adminAccount of admins.results || []) records.push(env.DB.prepare("INSERT INTO member_notifications (id, account_id, kind, title, body, action_url) VALUES (?, ?, 'service', ?, ?, '/admin/console')").bind(crypto.randomUUID(), adminAccount.accountId, '신규 병원 회원 가입', organization + '에서 가입을 완료하고 사업자등록증을 제출했습니다.'));
      }
    }
    try { await env.DB.batch(records); }
    catch {
      if (storedDocumentKey) try { await getUploadStorage(env).delete(storedDocumentKey); } catch {}
      if (createdAccount) try { await env.DB.prepare('DELETE FROM accounts WHERE id=?').bind(account.id).run(); } catch {}
      return json({ error:'이미 가입된 아이디·이메일이거나 가입 정보를 저장하지 못했습니다.' }, 409);
    }
    // [보안] 가입 직후 세션도 로그인과 동일하게 관리자면 12시간으로 단축한다.
    const isAdminAccount = String(env.ADMIN_EMAILS || '').split(',').map(v => v.trim().toLowerCase()).filter(Boolean).includes(email);
    const signupEmailTask = sendSignupEmails(env, { email, displayName, role:account.role, organization, createdAt:account.createdAt, origin:new URL(request.url).origin }).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(signupEmailTask); else await signupEmailTask;
    const token = await createAuthSession(env, account.id, { isAdmin: isAdminAccount });
    const cookieMaxAge = isAdminAccount ? adminSessionSeconds : authSessionSeconds;
    const sessionFallback = request.headers.get('x-mh-session-fallback') === 'session-storage' ? { sessionToken:token } : {};
    return json({ signedIn:true, account:{ role:account.role, createdAt:account.createdAt }, identity:{ email, loginId:newLoginId, displayName }, welcomeEmailAvailable:recoveryEmailConfigured(env), adminSignupEmailAvailable:signupAdminRecipients(env).length > 0 && recoveryEmailConfigured(env), ...sessionFallback }, 201, { 'set-cookie':authCookie(token, cookieMaxAge) });
  }
  return json({ error:'지원하지 않는 인증 요청입니다.' }, 404);
}
async function accountRecoveryApi(request, env, ctx) {
  if (request.method !== 'POST') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 16384) return json({ error:'요청 크기가 너무 큽니다.' }, 413);
  try { await ensureAccountSchema(env); } catch { return json({ error:'계정 도움 요청 저장소를 사용할 수 없습니다.' }, 503); }
  let body;
  try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
  if (body.action === 'reset_password') {
    const token = String(body.token || '').trim();
    const password = String(body.password || '');
    if (!/^[a-f0-9]{64}$/i.test(token) || !validPassword(password)) {
      return json({ error:'재설정 링크와 영문·숫자를 포함한 8자 이상의 새 비밀번호를 확인해주세요.' }, 400);
    }
    const tokenHash = await authSha256Hex(token);
    const reset = await env.DB.prepare(
      "SELECT r.id, r.recovery_request_id AS recoveryRequestId, r.account_id AS accountId FROM account_password_resets r JOIN auth_credentials c ON c.account_id=r.account_id WHERE r.token_hash=? AND r.used_at IS NULL AND r.expires_at>CURRENT_TIMESTAMP LIMIT 1"
    ).bind(tokenHash).first();
    if (!reset) return json({ error:'재설정 링크가 만료되었거나 이미 사용되었습니다. 새 링크를 요청해주세요.' }, 400);
    const salt = randomHex(16);
    const hash = await passwordHash(password, salt);
    // Runtime-created and migration-created legacy DBs differ in this optional column.
    // The reset record's used_at remains the canonical evidence on both schemas.
    const credentialColumns = await env.DB.prepare('PRAGMA table_info(auth_credentials)').all();
    const changeTimestamp = (credentialColumns.results || []).some(column => column.name === 'password_changed_at') ? 'password_changed_at=CURRENT_TIMESTAMP, ' : '';
    const resetResults = await env.DB.batch([
      env.DB.prepare("UPDATE auth_credentials SET password_hash=?, password_salt=?, password_iterations=?, failed_attempts=0, locked_until=NULL, " + changeTimestamp + "updated_at=CURRENT_TIMESTAMP WHERE account_id=? AND EXISTS (SELECT 1 FROM account_password_resets WHERE id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP)").bind(hash, salt, passwordIterations, reset.accountId, reset.id),
      env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=? AND changes()=1').bind(reset.accountId),
      env.DB.prepare("UPDATE account_password_resets SET used_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE account_id=? AND used_at IS NULL AND EXISTS (SELECT 1 FROM account_password_resets WHERE id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP)").bind(reset.accountId, reset.id),
      env.DB.prepare("UPDATE account_recovery_requests SET status='resolved', updated_at=CURRENT_TIMESTAMP WHERE id=? AND changes()>0").bind(reset.recoveryRequestId)
    ]);
    if (!runChanges(resetResults[0])) return json({ error:'재설정 링크가 만료되었거나 이미 사용되었습니다. 새 링크를 요청해주세요.' }, 400);
    return json({ reset:true }, 200);
  }
  const requestType = body.requestType === 'password' ? 'password' : body.requestType === 'id' ? 'id' : '';
  const loginId = String(body.email || '').trim().slice(0,254);
  const requesterName = String(body.name || (requestType === 'password' ? loginId : '')).trim().slice(0, 80);
  const phone = String(body.phone || '').replace(/[^0-9]/g, '').slice(0, 20);
  const email = normalizeEmail(body.email);
  if (!requestType || (requestType === 'id' && (!requesterName || phone.length < 9)) || (requestType === 'password' && !loginId)) {
    return json({ error:'계정 확인에 필요한 정보를 입력해주세요.' }, 400);
  }
  const recent = await env.DB.prepare("SELECT id FROM account_recovery_requests WHERE request_type=? AND requester_name=? AND phone=? AND email_normalized=? AND created_at >= datetime('now','-5 minutes') ORDER BY created_at DESC LIMIT 1")
    .bind(requestType, requesterName, phone, email).first();
  const id = recent?.id || ('AR-' + Date.now().toString(36).toUpperCase() + '-' + randomHex(3).toUpperCase());
  if (!recent) {
    await env.DB.prepare('INSERT INTO account_recovery_requests (id, request_type, requester_name, phone, email_normalized) VALUES (?, ?, ?, ?, ?)')
      .bind(id, requestType, requesterName, phone, email).run();
  }
  const emailDeliveryAvailable = recoveryEmailConfigured(env);
  // 동일 정보의 5분 내 재요청은 새 토큰이나 메일을 만들지 않는다. 응답은 계정 존재 여부와 무관하게 같다.
  if (recent) return json({ accepted:true, emailDeliveryAvailable }, 202);

  let target = null;
  if (requestType === 'password') {
    const candidates = email && env.STAGING_ADMIN_AUTH_ENABLED === 'true' && isAdminEmail(email, env)
      ? await env.DB.prepare('SELECT account_id AS accountId, email_normalized AS email FROM auth_credentials WHERE email_normalized=? LIMIT 1').bind(email).all()
      : email
      ? await env.DB.prepare('SELECT c.account_id AS accountId, COALESCE(ci.email,c.email_normalized) AS email FROM auth_credentials c LEFT JOIN account_contact_identities ci ON ci.account_id=c.account_id WHERE COALESCE(ci.email,c.email_normalized)=? LIMIT 2').bind(email).all()
      : await env.DB.prepare("SELECT c.account_id AS accountId, COALESCE(ci.email,c.email_normalized) AS email FROM (SELECT login_id,account_id FROM auth_login_aliases UNION ALL SELECT login_id,account_id FROM auth_usernames) al JOIN auth_credentials c ON c.account_id=al.account_id LEFT JOIN account_contact_identities ci ON ci.account_id=c.account_id WHERE al.login_id=? LIMIT 2").bind(loginId).all();
    // A shared mailbox never chooses an arbitrary account. Its owner uses the exact legacy ID.
    target = candidates.results?.length === 1 ? candidates.results[0] : null;
  } else {
    const candidates = await env.DB.prepare(
      "SELECT c.account_id AS accountId, COALESCE(ci.email,c.email_normalized) AS email FROM member_profiles p JOIN auth_credentials c ON c.account_id=p.account_id LEFT JOIN account_contact_identities ci ON ci.account_id=c.account_id WHERE trim(p.display_name)=? AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(p.phone,'-',''),' ',''),'(',''),')',''),'+','')=? LIMIT 2"
    ).bind(requesterName, phone).all();
    // Names and shared contact numbers are not unique account identifiers.
    target = candidates.results?.length === 1 ? candidates.results[0] : null;
  }

  let deliveryTask = null;
  if (target && normalizeEmail(target.email) && requestType === 'password') {
    const rawToken = randomHex(32);
    const tokenHash = await authSha256Hex(rawToken);
    const resetId = 'PR-' + Date.now().toString(36).toUpperCase() + '-' + randomHex(5).toUpperCase();
    const expiresAt = sqliteTimestamp(new Date(Date.now() + 30 * 60 * 1000));
    const resetUrl = new URL('/account/recovery', request.url);
    resetUrl.searchParams.set('mode', 'password');
    resetUrl.searchParams.set('token', rawToken);
    await env.DB.batch([
      env.DB.prepare("UPDATE account_password_resets SET used_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE account_id=? AND used_at IS NULL").bind(target.accountId),
      env.DB.prepare("INSERT INTO account_password_resets (id, recovery_request_id, account_id, email_normalized, token_hash, expires_at, delivery_status) VALUES (?, ?, ?, ?, ?, ?, 'pending')").bind(resetId, id, target.accountId, target.email, tokenHash, expiresAt)
    ]);
    deliveryTask = sendRecoveryEmail(env, { type:'password', to:target.email, resetUrl:resetUrl.toString() })
      .then(status => env.DB.prepare('UPDATE account_password_resets SET delivery_status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(status, resetId).run())
      .catch(() => env.DB.prepare("UPDATE account_password_resets SET delivery_status='failed', updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(resetId).run());
  } else if (target && normalizeEmail(target.email) && requestType === 'id') {
    const alias = await env.DB.prepare('SELECT login_id AS loginId FROM auth_login_aliases WHERE account_id=? UNION ALL SELECT login_id AS loginId FROM auth_usernames WHERE account_id=?').bind(target.accountId,target.accountId).first();
    deliveryTask = sendRecoveryEmail(env, { type:'id', to:target.email, loginId:alias?.loginId }).catch(() => {});
  }
  if (deliveryTask) {
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(deliveryTask);
    else await deliveryTask;
  }
  // 계정 존재 여부, 실제 발송 여부와 대상 이메일은 공개 응답으로 노출하지 않는다.
  return json({ accepted:true, emailDeliveryAvailable }, 202);
}
async function accountApi(request, env, ctx) {
  const enabled = signupEnabled(env);
  const identity = await authenticatedUser(request, env);
  const isAdmin = Boolean(identity && isAdminEmail(identityPrincipal(identity), env));
  const welcomeEmailAvailable = recoveryEmailConfigured(env);
  const adminSignupEmailAvailable = welcomeEmailAvailable && signupAdminRecipients(env).length > 0;
  if (request.method === 'GET') {
    // Stopping new registration must not hide an existing member's account/profile.
    if (!identity) return json({ signupEnabled: enabled, testAccountsEnabled:testAccountSwitchEnabled(env), signedIn: false, account: null, identity: {}, isAdmin: false, welcomeEmailAvailable, adminSignupEmailAvailable });
    try { await Promise.all([ensureAccountSchema(env), ensureMemberCenterSchema(env, { expirePosts:false })]); } catch { return json({ error: '회원 데이터 저장소를 사용할 수 없습니다.' }, 503); }
    const key = identityKey(identity);
    const row = await env.DB.prepare('SELECT id, role, created_at AS createdAt FROM accounts WHERE user_key = ?').bind(key).first();
    // 증빙 원본/저장 키는 제외하고 로그인한 본인에게만 가입 시 작성한 기본값을 반환한다.
    let profile = null;
    let registrationProfile = null;
    let hospitalProfile = null;
    if (row) {
      try {
        const results = await env.DB.batch([
          env.DB.prepare('SELECT display_name AS name, phone, organization, job_title AS jobTitle FROM member_profiles WHERE account_id = ?').bind(row.id),
          env.DB.prepare('SELECT profile_json AS profileJson FROM member_registration_profiles WHERE account_id = ?').bind(row.id),
          env.DB.prepare("INSERT INTO account_admin_profiles (account_id, email, full_name, last_login_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(account_id) DO UPDATE SET email=excluded.email, full_name=excluded.full_name, last_login_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP").bind(row.id, identity.email, identity.displayName || ''),
        ]);
        profile = results[0]?.results?.[0] || null;
        registrationProfile = parseJsonObject(results[1]?.results?.[0]?.profileJson) || null;
      } catch { profile = null; registrationProfile = null; hospitalProfile = null; }
      // 병원 증빙 테이블에 일시 문제가 생겨도 회원 기본정보까지 함께 비워 결제를 막지 않는다.
      if (row.role === 'hospital') try {
        await ensureHospitalVerificationSchema(env);
        hospitalProfile = await env.DB.prepare('SELECT hospital_name AS hospitalName, representative_name AS representativeName, business_number AS businessNumber, address, status AS verificationStatus FROM hospital_verification_requests WHERE account_id = ? ORDER BY submitted_at DESC LIMIT 1').bind(row.id).first();
        if (!hospitalProfile && registrationProfile?.hospitalName) hospitalProfile = { hospitalName:registrationProfile.hospitalName, representativeName:registrationProfile.representativeName, businessNumber:registrationProfile.businessNumber, address:registrationProfile.address };
        if (hospitalProfile) hospitalProfile.verificationStatus = registrationProfile?.hospitalDocument?.status || 'submitted';
      } catch { hospitalProfile = null; }
    }
    return json({ signupEnabled: enabled, testAccountsEnabled:testAccountSwitchEnabled(env), signedIn: true, account: row || null, identity:publicIdentity(identity), isAdmin, profile:profile || null, registrationProfile:registrationProfile || null, hospitalProfile:hospitalProfile || null, email: identity.email, welcomeEmailAvailable, adminSignupEmailAvailable });
  }
  if (!sameOrigin(request)) return json({ error: '허용되지 않은 요청입니다.' }, 403);
  // 가입을 닫아 둔 상태에서도 기존 회원의 탈퇴(DELETE)는 막지 않는다.
  if (!enabled && request.method !== 'DELETE') return json({ error: '회원가입은 법무 검토 완료 후 열립니다.' }, 503);
  if (!identity) return json({ error: '계정 인증이 필요합니다.' }, 401);
  try { await ensureAccountSchema(env); await ensureMemberCenterSchema(env); await ensureCommerceSchema(env); } catch { return json({ error: '회원 데이터 저장소를 사용할 수 없습니다.' }, 503); }
  const key = identityKey(identity);
  if (request.method === 'POST') {
    const length = Number(request.headers.get('content-length') || 0);
    if (length > 4096) return json({ error: '요청 크기가 너무 큽니다.' }, 413);
    let body;
    try { body = await readRequestObject(request); } catch { return json({ error: '올바른 가입 정보를 보내주세요.' }, 400); }
    if (body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'최신 개인정보 처리 안내를 확인해주세요.' }, 400);
    if (!['doctor', 'hospital'].includes(body.role) || body.termsAccepted !== true || body.ageConfirmed !== true || body.privacyAcknowledged !== true) {
      return json({ error: '회원 유형과 필수 약관·안내를 확인해주세요.' }, 400);
    }
    // 재가입 제한(회원 탈퇴 약관 제4조): 탈퇴일로부터 30일 이내에는 재가입 불가.
    const existingAccount = await env.DB.prepare('SELECT id FROM accounts WHERE user_key = ?').bind(key).first();
    if (!existingAccount && body.role === 'hospital') return json({ error:'병원 회원가입 화면에서 사업자등록증과 서류 이용 동의를 함께 제출해주세요.' }, 400);
    if (!existingAccount) {
      const withdrawn = await env.DB.prepare("SELECT withdrawn_at AS at, (julianday('now') - julianday(withdrawn_at)) AS days FROM withdrawn_members WHERE user_key = ?").bind(key).first();
      if (withdrawn && Number(withdrawn.days) < 30) {
        const remaining = Math.max(1, Math.ceil(30 - Number(withdrawn.days)));
        return json({ error: '회원 탈퇴 후 30일이 지난 뒤 재가입할 수 있습니다. 약 ' + remaining + '일 후 다시 시도해 주세요.', code: 'REJOIN_BLOCKED', remainingDays: remaining }, 403);
      }
    }
    const newId = crypto.randomUUID();
    // [보안] 역할이 실제로 바뀌는지 미리 확인해 둔다(아래 세션 회전 판단용).
    const priorRole = existingAccount ? (await env.DB.prepare('SELECT role FROM accounts WHERE user_key = ?').bind(key).first())?.role : null;
    // [보안] 이미 있는 계정의 역할을 이 API로 바꾸지 못하게 막는다.
    // 예전에는 의사 계정이 role:'hospital'을 그대로 보내면 병원으로 전환됐고,
    // 병원 권한으로 인재 열람권을 구매해 다른 의사들의 실명·연락처를 볼 수 있었다.
    // 회원유형 변경은 검증이 필요한 절차라 관리자 확인을 거쳐야 한다.
    if (priorRole && priorRole !== body.role) {
      return json({ error:'회원 유형 변경은 고객센터를 통해 신청해 주세요.', code:'ROLE_CHANGE_NOT_ALLOWED' }, 403);
    }
    await env.DB.prepare("INSERT INTO accounts (id, user_key, role) VALUES (?, ?, ?) ON CONFLICT(user_key) DO UPDATE SET role = excluded.role, updated_at = CURRENT_TIMESTAMP").bind(newId, key, body.role).run();
    const account = await env.DB.prepare('SELECT id, role, created_at AS createdAt FROM accounts WHERE user_key = ?').bind(key).first();
    // [보안] 역할이 바뀌면 기존 세션을 모두 무효화한다(/api/auth/register와 동일 정책).
    // 이 경로가 실제 UI(마이페이지 회원유형 변경)가 호출하는 곳이라 여기서도 반드시 회전시켜야 한다.
    if (priorRole && priorRole !== account.role) {
      try { await env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=?').bind(account.id).run(); } catch {}
    }
    // 재가입이 허용되어 새로 가입했으므로 탈퇴 이력 정리.
    await env.DB.prepare('DELETE FROM withdrawn_members WHERE user_key = ?').bind(key).run();
    await env.DB.prepare("INSERT INTO account_admin_profiles (account_id, email, full_name, status, last_login_at) VALUES (?, ?, ?, 'active', CURRENT_TIMESTAMP) ON CONFLICT(account_id) DO UPDATE SET email=excluded.email, full_name=excluded.full_name, status='active', last_login_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP").bind(account.id, identity.email, identity.displayName || '').run();
    const records = [
      ['terms', termsVersion],
      ['age_confirmation', termsVersion],
      ['privacy_notice_ack', privacyNoticeVersion]
    ].map(([type, version]) => env.DB.prepare('INSERT OR IGNORE INTO consent_records (id, account_id, consent_type, document_version) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, type, version));
    await env.DB.batch(records);
    if (!existingAccount) {
      const signupEmailTask = sendSignupEmails(env, { email:identity.email, displayName:identity.displayName || '', role:account.role, organization:'', createdAt:account.createdAt, origin:new URL(request.url).origin }).catch(() => {});
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(signupEmailTask); else await signupEmailTask;
    }
    return json({ account: { role: account.role, createdAt: account.createdAt } }, 201);
  }
  if (request.method === 'DELETE') {
    const account = await env.DB.prepare('SELECT id FROM accounts WHERE user_key = ?').bind(key).first();
    if (!account) return json({ deleted:true });
    const billing = await env.DB.prepare('SELECT COUNT(*) total FROM payment_orders WHERE account_id=?').bind(account.id).first();
    // 재가입 30일 제한을 위해 탈퇴 시각 기록(개인정보 아닌 user_key 해시만).
    const markWithdrawn = env.DB.prepare("INSERT INTO withdrawn_members (user_key, withdrawn_at) VALUES (?, CURRENT_TIMESTAMP) ON CONFLICT(user_key) DO UPDATE SET withdrawn_at=CURRENT_TIMESTAMP").bind(key);
    const withdrawalCleanup = [
      env.DB.prepare('DELETE FROM auth_usernames WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM auth_login_aliases WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM account_contact_identities WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM member_registration_profiles WHERE account_id=?').bind(account.id),
      ...(Number(billing?.total || 0) > 0 ? [env.DB.prepare("UPDATE admin_content_records SET status='closed', updated_at=CURRENT_TIMESTAMP WHERE id IN (SELECT COALESCE(NULLIF(json_extract(metadata_json,'$.contentRecordId'),''), 'ad-order-' || id) FROM payment_orders WHERE account_id=? AND product_type='doctor_ad')").bind(account.id)] : [])
    ];
    if (Number(billing?.total || 0) > 0) {
      await env.DB.batch([
        markWithdrawn,
        ...withdrawalCleanup,
        env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM auth_credentials WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM job_seeker_posts WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM resumes WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM saved_jobs WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM member_activity WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM member_notifications WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM inquiry_messages WHERE sender_account_id=? OR recipient_account_id=?').bind(account.id, account.id),
        env.DB.prepare('DELETE FROM member_preferences WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM consent_records WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM processing_consent_events WHERE account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM talent_unlocks WHERE hospital_account_id=?').bind(account.id),
        env.DB.prepare('DELETE FROM talent_credit_pools WHERE hospital_account_id=?').bind(account.id),
        env.DB.prepare("UPDATE account_admin_profiles SET status='withdrawn', email='', full_name='', updated_at=CURRENT_TIMESTAMP WHERE account_id=?").bind(account.id),
        env.DB.prepare("UPDATE member_profiles SET display_name='', phone='', organization='', job_title='', updated_at=CURRENT_TIMESTAMP WHERE account_id=?").bind(account.id)
      ]);
      try { await prunePrivateUploads(env, account.id); } catch (error) { console.error('WITHDRAWAL_UPLOAD_CLEANUP_RETRY', error?.message); }
      return json({ deleted:true, retainedForBilling:true }, 200, { 'set-cookie':authCookie('', 0) });
    }
    await env.DB.batch([
      markWithdrawn,
      ...withdrawalCleanup,
      env.DB.prepare('DELETE FROM auth_sessions WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM auth_credentials WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM job_seeker_posts WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM resumes WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM saved_jobs WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM member_activity WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM member_notifications WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM inquiry_messages WHERE sender_account_id=? OR recipient_account_id=?').bind(account.id, account.id),
      env.DB.prepare('DELETE FROM member_preferences WHERE account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM talent_unlocks WHERE hospital_account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM talent_credit_pools WHERE hospital_account_id=?').bind(account.id),
      env.DB.prepare('DELETE FROM consent_records WHERE account_id = ?').bind(account.id),
      env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(account.id)
    ]);
    try { await prunePrivateUploads(env, account.id); } catch (error) { console.error('WITHDRAWAL_UPLOAD_CLEANUP_RETRY', error?.message); }
    return json({ deleted:true, retainedForBilling:false }, 200, { 'set-cookie':authCookie('', 0) });
  }
  return json({ error: '지원하지 않는 요청입니다.' }, 405);
}
function cleanMemberProfile(profile) {
  const source = profile && typeof profile === 'object' ? profile : {};
  const clean = key => typeof source[key] === 'string' ? source[key].trim().slice(0, 160) : '';
  return { displayName: clean('displayName'), phone: clean('phone'), organization: clean('organization'), jobTitle: clean('jobTitle') };
}
// 병원 배너·로고·시설 사진과 의료인 이력서 프로필 사진 업로드 API.
// - POST /api/uploads         : 이미지 원본(바이너리)을 body로 받아 저장하고 공개 URL을 돌려준다.
// - GET  /api/uploads/<key>   : 저장된 이미지를 서빙(공개 읽기 — 배너·로고는 공개 자산).
// 이 파일은 템플릿 리터럴로 서버 코드를 생성하므로 백틱과 치환표현을 쓰지 않고 문자열 연결로만 작성한다.
const UPLOAD_MAX_BYTES = 5 * 1024 * 1024; // 5MB
const UPLOAD_EXT = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp', 'image/gif':'gif' };
async function uploadApi(request, env, pathname) {
  const uploadStorage = getUploadStorage(env);
  if (!uploadStorage) return json({ error:'이미지 업로드 저장소가 설정되지 않았습니다. 관리자에게 문의해주세요.' }, 503);
  if (request.method === 'GET') {
    const key = decodeURIComponent(pathname.slice('/api/uploads/'.length));
    // [보안] 경로 이탈 방지. 우리가 발급한 병원·프로필 키만 서빙한다.
    if (!key || key.indexOf('..') !== -1 || (key.indexOf('hospitals/') !== 0 && key.indexOf('profiles/') !== 0)) return json({ error:'잘못된 요청입니다.' }, 400);
    // 증명사진은 배너처럼 공개 자산이 아니다. 본인·관리자 또는 해당 후보 열람권을 가진 병원만 본다.
    if (key.indexOf('profiles/') === 0) {
      const identity = await authenticatedUser(request, env);
      if (!identity || !env.ACCOUNT_HASH_SECRET) return json({ error:'프로필 사진을 볼 권한이 없습니다.' }, 401);
      try {
        await ensureAccountSchema(env); await ensureMemberCenterSchema(env);
        const accountKey = identityKey(identity);
        const viewer = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key = ?').bind(accountKey).first();
        const ownerId = key.split('/')[1] || '';
        let allowed = Boolean(viewer && viewer.id === ownerId) || Boolean(await adminIdentity(request, env));
        if (!allowed && viewer?.role === 'hospital') {
          const photoUrl = '/api/uploads/' + key;
          const grant = await env.DB.prepare("SELECT tu.id FROM talent_unlocks tu JOIN resumes r ON " + talentKeyExpression('tu.talent_id') + "='resume-' || r.id WHERE ((r.visibility IN ('public','proposal') AND NOT EXISTS (SELECT 1 FROM job_seeker_posts hidden WHERE hidden.resume_id=r.id AND hidden.status<>'active')) OR EXISTS (SELECT 1 FROM job_seeker_posts p WHERE p.resume_id=r.id AND p.account_id=r.account_id AND p.status='active' AND (p.public_until IS NULL OR p.public_until>CURRENT_TIMESTAMP))) AND tu.hospital_account_id = ? AND r.account_id = ? AND json_extract(r.detail_json,'$.photoUrl')=? LIMIT 1").bind(viewer.id, ownerId, photoUrl).first();
          // A submitted snapshot is independently shared with its receiving hospital.
          const application = grant ? null : await env.DB.prepare("SELECT cr.id FROM consultation_requests cr JOIN admin_content_records c ON c.id=replace(json_extract(cr.payload_json,'$.jobId'),'admin-','') WHERE lower(c.created_by)=? AND json_extract(cr.payload_json,'$.submissionChannel')='paid_job_direct' AND json_extract(cr.payload_json,'$.resumeSnapshot.detail.photoUrl')=? LIMIT 1").bind(identityPrincipal(identity), photoUrl).first();
          allowed = Boolean(grant || application);
        }
        if (!allowed) return json({ error:'프로필 사진을 볼 권한이 없습니다.' }, 403);
      } catch { return json({ error:'프로필 사진 권한을 확인할 수 없습니다.' }, 503); }
    }
    const object = await uploadStorage.get(key);
    if (!object) return new Response('Not Found', { status: 404 });
    const headers = new Headers();
    headers.set('content-type', (object.httpMetadata && object.httpMetadata.contentType) || 'application/octet-stream');
    headers.set('cache-control', key.indexOf('profiles/') === 0 ? 'private, no-store' : 'public, max-age=31536000, immutable');
    headers.set('x-content-type-options', 'nosniff');
    // [보안] 업로드 이미지가 스크립트로 해석되지 않도록.
    headers.set('content-security-policy', "default-src 'none'; sandbox");
    return new Response(object.body, { status: 200, headers });
  }
  if (request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    const identity = await authenticatedUser(request, env);
    if (!identity) return json({ error:'로그인 후 이미지를 업로드할 수 있습니다.' }, 401);
    if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) return json({ error:'회원 보안 설정을 확인해주세요.' }, 503);
    try { await ensureAccountSchema(env); } catch { return json({ error:'저장소를 사용할 수 없습니다.' }, 503); }
    const accountKey = identityKey(identity);
    const account = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key = ?').bind(accountKey).first();
    const purposeRaw = String(request.headers.get('x-upload-purpose') || 'photo').toLowerCase();
    const purpose = (purposeRaw === 'banner' || purposeRaw === 'logo' || purposeRaw === 'facility' || purposeRaw === 'poster' || purposeRaw === 'resume-profile') ? purposeRaw : 'photo';
    const isResumeProfile = purpose === 'resume-profile';
    // 병원 광고 이미지는 병원·관리자, 이력서 증명사진은 의료인 본인만 업로드한다.
    const isAdmin = Boolean(await adminIdentity(request, env));
    if (isResumeProfile) {
      if (!account || (account.role !== 'doctor' && !isAdmin)) return json({ error:'이력서 사진은 의료인 회원 본인만 업로드할 수 있습니다.' }, 403);
    } else if (!isAdmin && (!account || account.role !== 'hospital')) return json({ error:'병원 회원 또는 관리자만 이미지를 업로드할 수 있습니다.' }, 403);
    const ownerId = account ? account.id : 'admin';
    const contentType = String(request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = UPLOAD_EXT[contentType];
    if (!ext) return json({ error:'JPG·PNG·WEBP·GIF 이미지 파일만 업로드할 수 있습니다.' }, 415);
    let buffer;
    try { buffer = (await readLimitedBody(request,UPLOAD_MAX_BYTES)).buffer; } catch { return json({error:'이미지는 5MB 이하만 업로드할 수 있습니다.'},413); }
    if (!buffer || buffer.byteLength === 0) return json({ error:'빈 파일입니다. 이미지를 다시 선택해주세요.' }, 400);
    if (buffer.byteLength > UPLOAD_MAX_BYTES) return json({ error:'이미지는 5MB 이하만 업로드할 수 있습니다.' }, 413);
    const bytes = new Uint8Array(buffer);
    const imageSize = inspectUploadImage(bytes, contentType);
    if (!imageSize) return json({ error:'이미지가 손상되었거나 지원 범위를 벗어났습니다. JPG·PNG·정지 WEBP 원본으로 다시 저장해주세요. 최대 3,200만 화소입니다.' }, 400);
    const objectKey = (isResumeProfile ? 'profiles/' : 'hospitals/') + ownerId + '/' + purpose + '/' + crypto.randomUUID() + '.' + ext;
    try { await uploadStorage.put(objectKey, buffer, { httpMetadata: { contentType: contentType }, customMetadata: { uploadedBy: ownerId, purpose: purpose } }); }
    catch { return json({error:'파일을 저장하지 못했습니다. 저장 공간 또는 연결 상태를 확인한 뒤 다시 시도해주세요.'},503); }
    // 병원 회원이면 활동 기록에 남겨 마이페이지에서 업로드 이력을 확인할 수 있게 한다(실패해도 업로드는 성공 처리).
    if (account) { try { await ensureMemberCenterSchema(env); await env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'asset_upload', ?, ?)").bind(crypto.randomUUID(), account.id, ('이미지 업로드 · ' + purpose).slice(0,200), objectKey.slice(0,300)).run(); } catch {} }
    return json({ uploaded:true, url:'/api/uploads/' + objectKey, key:objectKey, purpose:purpose, width:imageSize.width, height:imageSize.height }, 201);
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
async function memberCenterApi(request, env) {
  const identity = await authenticatedUser(request, env);
  if (!identity) return json({ signedIn:false, account:null, identity:{} }, 401);
  if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) return json({ error:'회원 보안 설정을 확인해주세요.' }, 503);
  const notificationsOnly = request.method === 'GET' && new URL(request.url).searchParams.get('notificationsOnly') === '1';
  try {
    await Promise.all([
      ensureAccountSchema(env), ensureMemberCenterSchema(env, { expirePosts:!notificationsOnly }),
      ...(notificationsOnly ? [] : [ensureConsultationSchema(env), ensureCommerceSchema(env), ensureTalentCreditSchema(env)])
    ]);
  } catch { return json({ error:'회원 데이터 저장소를 사용할 수 없습니다.' }, 503); }
  const key = identityKey(identity);
  const account = await env.DB.prepare("SELECT a.id, a.role, a.created_at AS createdAt, COALESCE(ap.status,'active') status FROM accounts a LEFT JOIN account_admin_profiles ap ON ap.account_id=a.id WHERE a.user_key = ?").bind(key).first();
  // 관리자 여부를 함께 내려준다(마이페이지가 관리자를 운영 콘솔로 안내하도록).
  const isAdmin = isAdminEmail(identityPrincipal(identity), env);
  if (!account) return json({ signedIn:true, account:null, identity:publicIdentity(identity), isAdmin });
  if (account.status !== 'active') return json({ error:account.status === 'suspended' ? '이용이 정지된 계정입니다. 관리자에게 문의해주세요.' : '탈퇴 처리된 계정입니다.' }, 403);
  if (request.method === 'GET') {
    const alertStatement = env.DB.prepare("SELECT id, kind, title, body, action_url AS actionUrl, read_at AS readAt, created_at AS createdAt FROM member_notifications WHERE account_id=? AND kind<>'inquiry_reply' ORDER BY created_at DESC LIMIT 100").bind(account.id);
    if (notificationsOnly) {
      const alertRows = await alertStatement.all();
      const alerts = alertRows.results || [];
      return json({ signedIn:true, alerts, unreadCount:alerts.reduce((count, item) => count + (item.readAt ? 0 : 1), 0) });
    }
    if ((account.role === 'hospital' || isAdmin)) {
      await ensureSchemaGroup(env, 'hospital-member-dependencies', 'SELECT 1 FROM admin_content_records, candidate_submissions LIMIT 0', [...adminConsoleSchemaStatements, ...recruitmentCrmSchemaStatements], 'MEMBER_CENTER_DB_UNAVAILABLE');
      await publishLegacyPaidAdContentRecords(env);
    }
    // 전체 마이페이지는 모든 SELECT를 D1 batch 한 번으로 전송한다. 개별 Promise를 여러 개
    // 보내는 것보다 왕복 횟수와 네트워크 편차가 줄고, 결과 순서는 이름 맵으로 안전하게 복원한다.
    const queryNames = [];
    const queryStatements = [];
    const addQuery = (name, statement) => { queryNames.push(name); queryStatements.push(statement); };
    addQuery('alerts', alertStatement);
    addQuery('profile', env.DB.prepare('SELECT display_name AS displayName, phone, organization, job_title AS jobTitle, updated_at AS updatedAt FROM member_profiles WHERE account_id = ?').bind(account.id));
    addQuery('preferences', env.DB.prepare('SELECT email_notifications AS email, sms_notifications AS sms, service_notifications AS service, marketing_notifications AS marketing FROM member_preferences WHERE account_id = ?').bind(account.id));
    addQuery('activity', env.DB.prepare("SELECT id, event_type AS eventType, title, detail, occurred_at AS occurredAt FROM member_activity WHERE account_id = ? AND event_type NOT IN ('inquiry_reply','inquiry_reply_sent') ORDER BY occurred_at DESC LIMIT 100").bind(account.id));
    addQuery('consultations', env.DB.prepare("SELECT id, request_type AS requestType, requester_name AS requesterName, specialty, payload_json AS payloadJson, status, admin_note AS adminNote, created_at AS createdAt, updated_at AS updatedAt FROM consultation_requests WHERE json_extract(payload_json,'$.ownerAccountId')=? OR (json_extract(payload_json,'$.ownerAccountId') IS NULL AND lower(email)=?) ORDER BY created_at DESC LIMIT 100").bind(account.id,identityPrincipal(identity)));
    addQuery('orders', env.DB.prepare("SELECT o.order_number AS orderNumber, o.product_id AS productId, CASE WHEN o.product_id LIKE 'talent-unlock-%' THEN 'talent_search' ELSE o.product_type END AS productType, o.product_name AS productName, o.supply_amount AS supplyAmount, o.tax_amount AS taxAmount, o.total_amount AS totalAmount, o.status, o.payment_method AS paymentMethod, o.customer_name AS customerName, o.metadata_json AS metadataJson, o.paid_at AS paidAt, o.created_at AS createdAt, (SELECT COALESCE(SUM(amount),0) FROM payment_refunds WHERE order_id=o.id AND status='succeeded') AS refundedAmount, (SELECT COUNT(*) FROM payment_refunds pr WHERE pr.order_id = o.id AND pr.status IN ('requested','processing')) AS refundPending FROM payment_orders o WHERE o.account_id = ? ORDER BY o.created_at DESC, o.rowid DESC LIMIT 100").bind(account.id));
    addQuery('refunds', env.DB.prepare("SELECT r.id,o.order_number AS orderNumber,r.amount,r.reason,CASE WHEN r.status='cancelled' AND EXISTS(SELECT 1 FROM payment_events WHERE id='refund-rejected-'||r.id) THEN 'rejected' ELSE r.status END AS status,r.created_at AS createdAt,r.processed_at AS processedAt, (SELECT json_extract(e.detail_json,'$.customerMessage') FROM payment_events e WHERE e.order_id=r.order_id AND json_extract(e.detail_json,'$.refundId')=r.id AND e.event_type IN ('refund_rejected','inicis_manual_refund_recorded','virtual_refund_completed','inicis_refund_completed') ORDER BY e.created_at DESC,e.rowid DESC LIMIT 1) AS customerMessage FROM payment_refunds r JOIN payment_orders o ON o.id=r.order_id WHERE o.account_id=? ORDER BY r.created_at DESC,r.rowid DESC LIMIT 500").bind(account.id));
    if ((account.role === 'doctor' || isAdmin)) {
      addQuery('resume', env.DB.prepare('SELECT id, title, completion, visibility, updated_at AS updatedAt FROM resumes WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1').bind(account.id));
      addQuery('jobSeekerPosts', env.DB.prepare(
        "SELECT p.id, p.resume_id AS resumeId, p.title, p.summary, p.specialty, p.desired_region AS desiredRegion, p.available_from AS availableFrom, p.employment_type AS employmentType, p.contact_visibility AS contactVisibility, p.contact_phone AS contactPhone, p.additional_contact_phone AS additionalContactPhone, p.public_until AS publicUntil, p.hidden_reason AS hiddenReason, p.status, p.created_at AS createdAt, p.updated_at AS updatedAt, r.title AS resumeTitle " +
        "FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.account_id=? AND p.status<>'deleted' ORDER BY p.created_at DESC, p.id DESC LIMIT 50"
      ).bind(account.id));
    }
    if ((account.role === 'hospital' || isAdmin)) {
      addQuery('talentUsage', env.DB.prepare("SELECT o.order_number AS orderNumber,c.total_credits AS total,c.used_credits AS used,(SELECT COUNT(*) FROM talent_unlocks tu WHERE tu.hospital_account_id=o.account_id AND (tu.order_id=o.id OR tu.order_id=c.id)) AS grants FROM payment_orders o LEFT JOIN talent_credit_pools c ON c.order_id=o.id AND c.hospital_account_id=o.account_id WHERE o.account_id=? AND o.product_id LIKE 'talent-unlock-%' ORDER BY o.created_at DESC,o.rowid DESC LIMIT 100").bind(account.id));
      addQuery('talentCredits', env.DB.prepare("SELECT COALESCE(SUM(total_credits),0) AS total, COALESCE(SUM(used_credits),0) AS used, COALESCE(SUM(total_credits-used_credits),0) AS remaining FROM talent_credit_pools WHERE hospital_account_id=? AND NOT EXISTS(SELECT 1 FROM payment_orders WHERE id=talent_credit_pools.order_id AND json_extract(metadata_json,'$.refundServiceEnded')=1) AND NOT EXISTS(SELECT 1 FROM payment_refunds WHERE order_id=talent_credit_pools.order_id AND status IN ('requested','processing'))").bind(account.id));
      addQuery('unlockedTalents', env.DB.prepare(
        "SELECT tu.talent_id AS talentId, tu.unlocked_at AS unlockedAt, " +
        "COALESCE((SELECT p.title FROM job_seeker_posts p WHERE 'seeker-' || p.id=tu.talent_id LIMIT 1), (SELECT r.title FROM resumes r WHERE 'resume-' || r.id=tu.talent_id LIMIT 1), '열람한 인재') AS title, " +
        "COALESCE((SELECT p.specialty FROM job_seeker_posts p WHERE 'seeker-' || p.id=tu.talent_id LIMIT 1), (SELECT COALESCE(NULLIF(r.specialty,''),r.profession) FROM resumes r WHERE 'resume-' || r.id=tu.talent_id LIMIT 1), '') AS specialty " +
        "FROM talent_unlocks tu WHERE tu.hospital_account_id=? ORDER BY tu.unlocked_at DESC LIMIT 200"
      ).bind(account.id));
      addQuery('received', env.DB.prepare(
        "SELECT cr.id, cr.request_type AS requestType, COALESCE(NULLIF(TRIM(applicant_member.display_name),''), NULLIF(TRIM(applicant_account.full_name),''), NULLIF(TRIM(json_extract(cr.payload_json,'$.resumeSnapshot.name')),''), cr.requester_name) AS requesterName, cr.specialty, cr.payload_json AS payloadJson, cr.status, cr.admin_note AS adminNote, cr.created_at AS createdAt, cr.updated_at AS updatedAt " +
        "FROM consultation_requests cr JOIN admin_content_records c ON c.id = replace(json_extract(cr.payload_json,'$.jobId'),'admin-','') " +
        "LEFT JOIN account_admin_profiles applicant_account ON applicant_account.account_id=json_extract(cr.payload_json,'$.ownerAccountId') OR (json_extract(cr.payload_json,'$.ownerAccountId') IS NULL AND lower(applicant_account.email)=lower(cr.email) AND NOT EXISTS (SELECT 1 FROM account_contact_identities ci WHERE ci.account_id=applicant_account.account_id)) " +
        "LEFT JOIN member_profiles applicant_member ON applicant_member.account_id=applicant_account.account_id " +
        "WHERE lower(c.created_by)=? AND COALESCE(json_extract(cr.payload_json,'$.submissionChannel'),'paid_job_direct')='paid_job_direct' ORDER BY cr.created_at DESC LIMIT 100"
      ).bind(identityPrincipal(identity)));
      addQuery('recommended', env.DB.prepare(
        "SELECT s.candidate_public_id AS code, s.consent_status AS consentStatus, s.submission_status AS submissionStatus, c.specialty, c.position_title AS positionTitle, c.stage, s.updated_at AS updatedAt " +
        "FROM candidate_submissions s JOIN recruitment_cases c ON c.id = s.case_id JOIN consultation_requests cr ON cr.id = c.consultation_id " +
        "WHERE (json_extract(cr.payload_json,'$.ownerAccountId')=? OR (json_extract(cr.payload_json,'$.ownerAccountId') IS NULL AND lower(cr.email)=?)) AND s.consent_status = 'granted' ORDER BY s.updated_at DESC LIMIT 50"
      ).bind(account.id,identityPrincipal(identity)));
      addQuery('ownedAds', env.DB.prepare("SELECT DISTINCT c.id, c.content_type AS contentType, c.title, c.subtitle, c.status, c.payload_json AS payloadJson, c.updated_at AS updatedAt FROM admin_content_records c JOIN payment_orders o ON COALESCE(NULLIF(json_extract(o.metadata_json,'$.contentRecordId'),''), 'ad-order-' || o.id)=c.id WHERE o.account_id=? AND o.product_type='doctor_ad' AND o.status IN ('paid','pending_review','awaiting_payment') AND c.content_type IN ('doctor_job','medical_job') ORDER BY c.updated_at DESC LIMIT 200").bind(account.id));
    }
    // Legacy ownership is independent of a newly fabricated payment order.
    // Both immutable account ID and credential principal must match server-imported metadata.
    if ((account.role === 'hospital' || isAdmin)) addQuery('migratedAds', env.DB.prepare("SELECT c.id,c.title,c.subtitle,c.status,c.payload_json AS payloadJson FROM admin_content_records c WHERE c.content_type IN ('doctor_job','medical_job') AND lower(c.created_by)=? AND json_extract(c.payload_json,'$.migration.ownerMapping.accountId')=? AND json_extract(c.payload_json,'$.migration.ownerMapping.bindingStatus')='protected-account-linked' AND NOT EXISTS (SELECT 1 FROM payment_orders o WHERE o.account_id=? AND COALESCE(NULLIF(json_extract(o.metadata_json,'$.contentRecordId'),''),'ad-order-' || o.id)=c.id AND o.status IN ('paid','pending_review','awaiting_payment')) ORDER BY c.created_at DESC LIMIT 200").bind(identityPrincipal(identity),account.id,account.id));
    const queryResults = await env.DB.batch(queryStatements);
    const resultsByName = new Map(queryNames.map((name, index) => [name, queryResults[index] || { results:[] }]));
    const rows = name => resultsByName.get(name)?.results || [];
    const alerts = rows('alerts');
    const unreadCount = alerts.reduce((count, item) => count + (item.readAt ? 0 : 1), 0);
    const profile = rows('profile')[0] || null;
    const preferences = rows('preferences')[0] || null;
    const activity = resultsByName.get('activity') || { results:[] };
    const consultations = resultsByName.get('consultations') || { results:[] };
    const orders = resultsByName.get('orders') || { results:[] };
    const resumeResult = rows('resume')[0] || null;
    const jobSeekerPostsResult = resultsByName.get('jobSeekerPosts') || { results:[] };
    const receivedResult = resultsByName.get('received') || { results:[] };
    const recommendedResult = resultsByName.get('recommended') || { results:[] };
    const ownedAdsResult = resultsByName.get('ownedAds') || { results:[] };
    const talentCreditSummary = rows('talentCredits')[0] || { total:0, used:0, remaining:0 };
    const unlockedTalents = rows('unlockedTalents');
    let consultationRows = consultations.results || [];
    // 병원 마이페이지에는 해당 병원이 결제·등록한 공고로 들어온 직접 지원만 추가한다.
    // 이 지원서는 헤드헌터 상담함과 분리되지만 병원은 문의·후보 화면에서 확인할 수 있다.
    if ((account.role === 'hospital' || isAdmin)) {
      try {
        consultationRows = [...(receivedResult.results || []), ...consultationRows];
      } catch {}
    }
    // refundPending: 이 주문에 처리 대기(requested/processing) 환불 요청이 있으면 1 → 마이페이지에 '환불 요청 중' 표시.
    // 의사 회원의 이력서 요약(완성도·공개범위)을 함께 내려 마이페이지 지표에 사용.
    const resume = resumeResult || null;
    // 병원 회원의 추천 후보: 내 이메일의 상담 → CRM 케이스 → 후보. 실명·연락처는 제외(익명 표시).
    let recommendedCandidates = [];
    if ((account.role === 'hospital' || isAdmin)) {
      try {
        // [보안] 후보 동의(consent_status='granted')가 확인된 건만 병원에 노출한다.
        recommendedCandidates = recommendedResult.results || [];
      } catch { recommendedCandidates = []; }
    }
    // 병원 마이페이지는 결제 상태와 실제 공고 공개 상태를 함께 내려준다.
    // 광고 결제 성공 시 공고는 서버에서 즉시 published로 전환된다.
    let ownedAdContents = [];
    if ((account.role === 'hospital' || isAdmin)) {
      try {
        ownedAdContents = (ownedAdsResult.results || []).map(row => {
          const { payloadJson, ...record } = row;
          return { ...record, payload:normalizeAdPayloadExposure(parseJsonObject(payloadJson) || {}) };
        });
      } catch { ownedAdContents = []; }
    }
    const migratedAds = rows('migratedAds').map(row => {
      const migration = parseJsonObject(row.payloadJson)?.migration || {};
      return { id:row.id,title:row.title,subtitle:row.subtitle,status:row.status,originalCreated:String(migration.originalDates?.created || ''),services:Array.isArray(migration.services)?migration.services.filter(s=>typeof s==='string'):[],editable:false,exposureVerified:false };
    });
    const ownedAdContentById = new Map(ownedAdContents.map(record => [record.id, record]));
    const usageByOrder = new Map(rows('talentUsage').map(row => [row.orderNumber,row]));
    const orderList = (orders.results || []).map(row => {
      const { metadataJson, ...rest } = row;
      const meta = parseJsonObject(metadataJson) || {};
      const content = ownedAdContentById.get(String(meta.contentRecordId || '')) || null;
      return {
        ...rest,
        creditUsage:talentCreditUsage({...rest,serviceEnded:meta.refundServiceEnded === true},usageByOrder.get(rest.orderNumber),paymentProductCatalog[rest.productId]?.unlockCount),
        exposure:normalizeExposureWindow(meta.exposure),
        contentRecordId:content?.id || '',
        isRenewal:Boolean(meta.renewalContentId),
        adTitle:content?.title || cleanOrderValue(meta.title || meta.hospital, 180),
        adSubtitle:content?.subtitle || cleanOrderValue(meta.hospital, 180),
        adStatus:content?.status || '',
        adContentType:content?.contentType || '',
        adPayload:content?.payload || null,
        adUpdatedAt:content?.updatedAt || ''
      };
    });
    return json({ signedIn:true, isAdmin, account:{ role:account.role, createdAt:account.createdAt }, identity:publicIdentity(identity), profile:profile || null, notifications:preferences ? { email:Boolean(preferences.email), sms:Boolean(preferences.sms), service:Boolean(preferences.service), marketing:Boolean(preferences.marketing) } : null, alerts, unreadCount, activity:activity.results || [], consultations:consultationRows.map(row => { const { payloadJson, ...record } = row; return { ...record, payload:parseJsonObject(payloadJson) }; }), orders:orderList, refunds:rows('refunds'), migratedAds, resume:resume || null, jobSeekerPosts:jobSeekerPostsResult.results || [], recommendedCandidates, unlockedTalents, talentCredits:{ total:Number(talentCreditSummary.total)||0, used:Number(talentCreditSummary.used)||0, remaining:Number(talentCreditSummary.remaining)||0 } });
  }
  if (request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
    if (body.action === 'notification_read' || body.action === 'notifications_read_all') {
      if (body.action === 'notification_read') {
        const notificationId = String(body.notificationId || '').trim().slice(0,120);
        if (!notificationId) return json({ error:'확인할 알림을 선택해 주세요.' }, 400);
        await env.DB.prepare('UPDATE member_notifications SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE id=? AND account_id=?').bind(notificationId, account.id).run();
      } else {
        await env.DB.prepare('UPDATE member_notifications SET read_at=COALESCE(read_at,CURRENT_TIMESTAMP) WHERE account_id=? AND read_at IS NULL').bind(account.id).run();
      }
      return json({ updated:true });
    }
    if (body.action === 'inquiry_reply') {
      return json({ error:'병원과 의료인 간 직접 메시지 기능은 종료되었습니다. 필요한 연락은 담당 헤드헌터 상담을 이용해 주세요.' }, 410);
    }
    if (body.action === 'owned_ad_delete') {
      return json({ error:'결제·노출 이력 보호를 위해 병원 채용공고는 직접 삭제할 수 없습니다. 내용 수정 또는 담당자 문의를 이용해주세요.', code:'PAID_AD_DELETE_FORBIDDEN' }, 403);
    }
    if (body.action === 'owned_ad_update') {
      if (account.role !== 'hospital' && !isAdmin) return json({ error:'병원 회원만 본인이 등록한 채용공고를 수정할 수 있습니다.' }, 403);
      const contentRecordId = String(body.contentRecordId || '').trim().slice(0,180);
      if (!contentRecordId) return json({ error:'수정할 공고를 확인해주세요.' }, 400);
      // 작성자 이메일만 비교하지 않고 결제 주문의 account_id까지 함께 확인한다. 같은 이메일 표기나
      // 임의 API 호출로 다른 병원의 공고를 수정할 수 없도록 결제 원장 소유권을 기준으로 잠근다.
      const owned = await env.DB.prepare(
        "SELECT c.id, c.content_type AS contentType, c.status, c.payload_json AS payloadJson " +
        "FROM admin_content_records c JOIN payment_orders o ON COALESCE(NULLIF(json_extract(o.metadata_json,'$.contentRecordId'),''), 'ad-order-' || o.id)=c.id " +
        "WHERE c.id=? AND o.account_id=? AND o.product_type='doctor_ad' AND o.status IN ('paid','pending_review','awaiting_payment') AND c.content_type IN ('doctor_job','medical_job') LIMIT 1"
      ).bind(contentRecordId, account.id).first();
      if (!owned) return json({ error:'본인 결제 공고에서 수정할 항목을 찾을 수 없습니다.' }, 404);
      const source = body.content && typeof body.content === 'object' ? body.content : {};
      const s = (value, max = 200) => String(value == null ? '' : value).trim().slice(0,max);
      const title = s(source.title, 180);
      const registered = await env.DB.prepare('SELECT organization FROM member_profiles WHERE account_id=?').bind(account.id).first();
      const hospital = s(isAdmin ? source.hospital || registered?.organization : registered?.organization || source.hospital, 180);
      if (!title || !hospital) return json({ error:'공고 제목과 병원명은 필수입니다.' }, 400);
      const current = parseJsonObject(owned.payloadJson) || {};
      const address = s(source.address, 300);
      const department = s(source.department, 180);
      const salaryBasis = s(source.salaryBasis, 300);
      const exactHours = s(source.exactHours, 500);
      const introduction = s(source.introduction, 4000);
      // 광고 상품명·등급·결제 노출기간은 current에서 보존하고, 병원이 작성한 채용 내용만 갱신한다.
      const nextPayload = {
        ...current,
        hospital,
        primary:address,
        address,
        region:address,
        website:s(source.website, 500),
        facilityType:s(source.facilityType, 100),
        specialties:department,
        department,
        role:department,
        secondary:salaryBasis || department,
        pay:salaryBasis,
        salaryBasis,
        incentive:s(source.incentive, 500),
        schedule:exactHours,
        exactHours,
        onCall:s(source.onCall, 500),
        patientLoad:s(source.patientLoad, 500),
        procedureScope:s(source.procedureScope, 500),
        supportTeam:s(source.supportTeam, 500),
        leavePolicy:s(source.leavePolicy, 500),
        startTiming:s(source.startTiming, 300),
        interviewProcess:s(source.interviewProcess, 500),
        introduction,
        description:introduction,
        logo:s(source.logo, 800),
        banner:s(source.banner, 800),
        brandImageLayout:['full-banner','template-overlay',''].includes(source.brandImageLayout) ? source.brandImageLayout : (current.brandImageLayout || '')
      };
      if (JSON.stringify(nextPayload).length > 12000) return json({ error:'공고 내용이 너무 깁니다. 내용을 줄여주세요.' },413);
      await env.DB.batch([
        env.DB.prepare("UPDATE admin_content_records SET title=?, subtitle=?, payload_json=?, updated_by=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(title, hospital, JSON.stringify(nextPayload), identity.email, contentRecordId),
        env.DB.prepare("UPDATE payment_orders SET metadata_json=json_set(CASE WHEN json_valid(metadata_json) THEN metadata_json ELSE '{}' END, '$.banner', ?, '$.brandImageLayout', ?, '$.brandImageUrl', ?, '$.premiumBrandMode', ?) WHERE account_id=? AND product_type='doctor_ad' AND COALESCE(NULLIF(json_extract(metadata_json,'$.contentRecordId'),''), 'ad-order-' || id)=?")
          .bind(nextPayload.banner, nextPayload.brandImageLayout, nextPayload.brandImageLayout === 'full-banner' ? nextPayload.banner : '', nextPayload.banner ? (nextPayload.brandImageLayout === 'full-banner' ? 'single-brand-image' : 'sample-banner') : 'auto-wordmark', account.id, contentRecordId),
        env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'job_update', '채용공고를 수정했습니다.', ?)").bind(crypto.randomUUID(), account.id, title.slice(0,300))
      ]);
      return json({ updated:true, content:{ id:contentRecordId, title, subtitle:hospital, status:owned.status, contentType:owned.contentType, payload:nextPayload } });
    }
    // 소비자 환불(청약철회) 요청: 회원(병원·의사 공용)이 본인 결제 건에 환불을 신청. 실제 승인·환불은 관리자.
    if (body.action === 'refund_request') {
      const orderNumber = String(body.orderNumber || '').trim().slice(0, 60);
      const reason = String(body.reason == null ? '' : body.reason).trim().slice(0, 500);
      if (!orderNumber) return json({ error:'환불할 결제 건을 확인해주세요.' }, 400);
      if (!reason) return json({ error:'환불 사유를 입력해주세요.' }, 400);
      // 반드시 본인 소유 주문만. account_id로 소유권 확인.
      const order = await env.DB.prepare("SELECT id, order_number AS orderNumber, total_amount AS totalAmount, status FROM payment_orders WHERE order_number=? AND account_id=?").bind(orderNumber, account.id).first();
      if (!order) return json({ error:'본인 결제 내역에서 환불할 건을 찾을 수 없습니다.' }, 404);
      if (!['paid','partially_refunded'].includes(order.status)) return json({ error:'이미 환불되었거나 환불할 수 없는 상태의 결제입니다.' }, 400);
      // 중복 요청 방지: 처리 대기 중인 환불 요청이 있으면 거절.
      const pending = await env.DB.prepare("SELECT COUNT(*) c FROM payment_refunds WHERE order_id=? AND status IN ('requested','processing')").bind(order.id).first();
      if (Number(pending?.c || 0) > 0) return json({ error:'이미 접수된 환불 요청이 처리 중입니다. 처리 결과를 기다려 주세요.' }, 409);
      const refundId = crypto.randomUUID();
      try { await env.DB.batch([
        // 소비자 요청은 금액 미확정(0) 상태로 접수, 관리자가 확정·처리. requested_by=회원 이메일.
        env.DB.prepare("INSERT INTO payment_refunds (id, order_id, amount, reason, status, requested_by) VALUES (?, ?, 0, ?, CASE WHEN EXISTS(SELECT 1 FROM payment_orders WHERE id=? AND account_id=? AND status IN ('paid','partially_refunded')) AND NOT EXISTS(SELECT 1 FROM payment_refunds WHERE order_id=? AND status IN ('requested','processing')) THEN 'requested' ELSE NULL END, ?)").bind(refundId,order.id,reason,order.id,account.id,order.id,identityPrincipal(identity)),
        env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, detail_json) VALUES (?, ?, ?, 'refund_requested_by_member', ?)").bind(crypto.randomUUID(), order.id, identityPrincipal(identity), JSON.stringify({ refundId, reason }).slice(0,4000)),
        env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'refund_request', '환불(청약철회)을 요청했습니다.', ?)").bind(crypto.randomUUID(), account.id, ('주문 ' + order.orderNumber).slice(0,200))
      ]); } catch { return json({error:'접수 상태가 변경되었거나 저장에 실패했습니다. 결제 내역을 새로고침해 확인해 주세요.'},409); }
      return json({ requested:true, refundId, orderNumber:order.orderNumber });
    }
    // [정책] 병원의 무료 공고 직접 등록은 폐지되었다(2026-07-20). 병원 채용공고는 광고 상품 결제로만 게시한다.
    // 클라이언트 경로(/advertise/post)를 막는 것만으로는 API 직접 호출을 못 막으므로 서버에서도 차단한다.
    if (body.action === 'job_create') {
      return json({ error:'채용공고는 광고 상품 결제로만 게시할 수 있습니다. 광고센터에서 상품을 선택해 주세요.', code:'FREE_POSTING_DISABLED' }, 403);
    }
    return json({ error:'지원하지 않는 요청입니다.' }, 400);
  }
  if (request.method === 'PATCH') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
    const preferenceInput = body.notifications && typeof body.notifications === 'object' ? body.notifications : {};
    if (['email','sms','service','marketing'].some(key => Object.hasOwn(preferenceInput,key) && typeof preferenceInput[key] !== 'boolean')) return json({ error:'알림 설정 값을 확인해주세요.' }, 400);
    const previousProfile = await env.DB.prepare('SELECT display_name AS displayName, phone, organization, job_title AS jobTitle FROM member_profiles WHERE account_id=?').bind(account.id).first();
    const previousPreferences = await env.DB.prepare('SELECT email_notifications AS email, sms_notifications AS sms, service_notifications AS service, marketing_notifications AS marketing FROM member_preferences WHERE account_id=?').bind(account.id).first();
    const proposed = body.profile && typeof body.profile === 'object' ? body.profile : {};
    if (!isAdmin && Object.keys(proposed).some(key => ['displayName','phone','organization','jobTitle'].includes(key) && String(proposed[key] || '') !== String(previousProfile?.[key] || ''))) return json({ error:'가입한 회원정보는 직접 변경할 수 없습니다. 정보 정정은 고객센터에 문의해주세요.' },403);
    // 본인 프로필의 허용 필드만 정정한다. 이메일·회원 유형·관리자 지정은 바꾸지 않는다.
    const profile = cleanMemberProfile(isAdmin ? { ...previousProfile, ...proposed } : previousProfile || {});
    if (isAdmin && profile.phone && normalizeContactPhone(profile.phone) === null) return json({ error:'연락처 형식을 확인해주세요. 숫자와 하이픈으로 올바른 전화번호를 입력해주세요.' },400);
    const preferences = Object.fromEntries(['email','sms','service','marketing'].map(key => [key, Object.hasOwn(preferenceInput,key) ? preferenceInput[key] : previousPreferences ? Boolean(previousPreferences[key]) : key !== 'marketing']));
    if (preferences.marketing === true && body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'선택 이메일 수신 안내를 확인해주세요.' }, 400);
    const marketingEvents = Boolean(previousPreferences?.marketing) !== (preferences.marketing === true) ? [consentEvent(env, account.id, 'marketing', account.id, '', preferences.marketing === true)] : [];
    await env.DB.batch([
      ...marketingEvents,
      env.DB.prepare('INSERT INTO member_profiles (account_id, display_name, phone, organization, job_title) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET display_name=excluded.display_name, phone=excluded.phone, organization=excluded.organization, job_title=excluded.job_title, updated_at=CURRENT_TIMESTAMP').bind(account.id, profile.displayName, profile.phone, profile.organization, profile.jobTitle),
      env.DB.prepare('INSERT INTO member_preferences (account_id, email_notifications, sms_notifications, service_notifications, marketing_notifications) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET email_notifications=excluded.email_notifications, sms_notifications=excluded.sms_notifications, service_notifications=excluded.service_notifications, marketing_notifications=excluded.marketing_notifications, updated_at=CURRENT_TIMESTAMP').bind(account.id, preferences.email ? 1 : 0, preferences.sms ? 1 : 0, preferences.service ? 1 : 0, preferences.marketing ? 1 : 0),
      env.DB.prepare('INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'profile_update', '회원정보를 수정했습니다.', '기본정보 또는 알림 설정 변경')
    ]);
    return json({ saved:true, profile, notifications:{ email:Boolean(preferences.email), sms:Boolean(preferences.sms), service:Boolean(preferences.service), marketing:Boolean(preferences.marketing) } });
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
// 이력서 저장/조회 API. 로그인한 일반(의사·의료인) 회원 본인 이력서만 다룬다.
async function resumeApi(request, env) {
  const identity = await authenticatedUser(request, env);
  if (!identity) return json({ error:'이력서는 로그인 후 등록할 수 있습니다.' }, 401);
  if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) return json({ error:'회원 보안 설정을 확인해주세요.' }, 503);
  try { await ensureAccountSchema(env); await ensureMemberCenterSchema(env); } catch { return json({ error:'이력서 저장소를 사용할 수 없습니다.' }, 503); }
  const key = identityKey(identity);
  const account = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key = ?').bind(key).first();
  if (!account) return json({ signedIn:true, resumes:[], resume:null });
  if (account.role !== 'doctor' && !isAdminEmail(identityPrincipal(identity), env)) return json({ error:'이력서는 일반(의사·의료인) 회원만 등록할 수 있습니다.' }, 403);
  if (request.method === 'GET') {
    const requestedId = new URL(request.url).searchParams.get('id') || '';
    if (requestedId) {
      const row = await env.DB.prepare('SELECT id, title, profession, specialty, name, phone, email, desired_regions AS desiredRegions, completion, visibility, status, detail_json AS detailJson, created_at AS createdAt, updated_at AS updatedAt FROM resumes WHERE id = ? AND account_id = ? LIMIT 1').bind(requestedId, account.id).first();
      if (!row) return json({error:'선택한 이력서를 찾을 수 없습니다. 내 이력서 목록을 확인해주세요.'},404);
      const {detailJson, ...rest} = row;
      const resume = {...rest,detail:parseJsonObject(detailJson)};
      return json({signedIn:true,resumes:[resume],resume});
    }
    const result = await env.DB.prepare('SELECT id, title, profession, specialty, name, phone, email, desired_regions AS desiredRegions, completion, visibility, status, detail_json AS detailJson, created_at AS createdAt, updated_at AS updatedAt FROM resumes WHERE account_id = ? ORDER BY updated_at DESC LIMIT 20').bind(account.id).all();
    const resumes = (result.results || []).map(row => { const { detailJson, ...rest } = row; return { ...rest, detail:parseJsonObject(detailJson) }; });
    return json({ signedIn:true, resumes, resume:resumes[0] || null });
  }
  if (request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    const length = Number(request.headers.get('content-length') || 0);
    if (length > 131072) return json({ error:'이력서 내용이 너무 큽니다.' }, 413);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
    if (body.privacyConsent !== true || body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'이력서 개인정보 수집·이용에 동의해주세요.' }, 400);
    const s = (value, max = 200) => String(value == null ? '' : value).trim().slice(0, max);
    let memberProfile = null;
    let registrationProfile = null;
    try {
      const results = await env.DB.batch([
        env.DB.prepare('SELECT display_name AS name, phone, organization, job_title AS jobTitle FROM member_profiles WHERE account_id=? LIMIT 1').bind(account.id),
        env.DB.prepare('SELECT profile_json AS profileJson FROM member_registration_profiles WHERE account_id=? LIMIT 1').bind(account.id),
      ]);
      memberProfile = results[0]?.results?.[0] || null;
      registrationProfile = parseJsonObject(results[1]?.results?.[0]?.profileJson) || null;
    } catch {}
    const name = s(memberProfile?.name || body.name);
    const phone = s(memberProfile?.phone || body.phone, 40);
    const email = s(identity.email);
    const profession = s(registrationProfile?.professionType || body.profession || memberProfile?.jobTitle);
    const specialty = s(body.specialty || registrationProfile?.specialty || memberProfile?.organization);
    const desiredRegions = s(body.desiredRegions || registrationProfile?.region);
    const title = s(body.title || (name ? name + ' 이력서' : ''));
    if (!title || !name || !phone) return json({ error:'이력서 제목·성함·연락처는 필수입니다.' }, 400);
    // 이력서는 개인 문서로만 저장한다. 게시 공개와 연락처 공개 여부는
    // 별도 구직글(job_seeker_posts)을 작성할 때만 선택한다.
    const visibility = 'private';
    const contactVisibility = 'private';
    const completion = Math.max(0, Math.min(100, Number(body.completion) || 0));
    // 구조화 핵심 필드 외 나머지(경력·학력·소개 등)는 detail JSON으로 저장.
    const detail = body.detail && typeof body.detail === 'object' ? { ...body.detail } : {};
    // 연락처는 구조화 컬럼에만 저장한다. detail_json에 중복 저장하면 공개 응답에서
    // 이름·전화·이메일을 하나씩 가려도 JSON 내부에서 다시 노출될 수 있다.
    delete detail.name; delete detail.phone; delete detail.email; delete detail.consent;
    detail.contactVisibility = contactVisibility;
    const requestedId = s(body.resumeId, 100);
    let existing = null;
    if (requestedId) {
      existing = await env.DB.prepare('SELECT id FROM resumes WHERE id = ? AND account_id = ? LIMIT 1').bind(requestedId, account.id).first();
      if (!existing) return json({ error:'수정할 이력서를 찾을 수 없습니다.' }, 404);
    } else if (body.createNew !== true) {
      // 기존 화면과의 호환: 별도 지시가 없으면 가장 최근 이력서를 수정한다.
      existing = await env.DB.prepare('SELECT id FROM resumes WHERE account_id = ? ORDER BY updated_at DESC LIMIT 1').bind(account.id).first();
    }
    if (existing) {
      const published = await env.DB.prepare("SELECT id FROM job_seeker_posts WHERE resume_id=? AND account_id=? AND status='active' AND (public_until IS NULL OR public_until>datetime('now')) LIMIT 1").bind(existing.id,account.id).first();
      const missing = resumePublicationMissing({profession,specialty,desiredRegions,detail});
      if (published && missing.length) return json({error:'공개 중인 구직글에 연결된 이력서입니다. 다음 내용을 유지하거나 구직글을 먼저 비공개로 변경해주세요: '+missing.join(', '),missingFields:missing},400);
    }
    const id = existing?.id || ('RES-' + Date.now().toString(36).toUpperCase() + crypto.randomUUID().slice(0,4).toUpperCase());
    const detailJson = JSON.stringify(detail);
    if (detailJson.length > 120000) return json({ error:'이력서 내용이 너무 큽니다. 내용을 줄여주세요.' }, 413);
    const fields = [id, account.id, title, profession, specialty, name, phone, email, desiredRegions, completion, visibility, 'draft-review', detailJson];
    if (existing) {
      await env.DB.batch([env.DB.prepare('UPDATE resumes SET title=?, profession=?, specialty=?, name=?, phone=?, email=?, desired_regions=?, completion=?, visibility=?, detail_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?')
        .bind(title, profession, specialty, name, phone, email, desiredRegions, completion, visibility, detailJson, id), consentEvent(env, account.id, 'resume', id)]);
    } else {
      await env.DB.batch([env.DB.prepare('INSERT INTO resumes (id, account_id, title, profession, specialty, name, phone, email, desired_regions, completion, visibility, status, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(...fields), consentEvent(env, account.id, 'resume', id)]);
    }
    try { await env.DB.prepare('INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), account.id, 'resume_update', existing ? '이력서를 수정했습니다.' : '이력서를 등록했습니다.', title).run(); } catch {}
    return json({ saved:true, id, completion, visibility, contactVisibility }, existing ? 200 : 201);
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
// 구직글은 이력서와 별도 원장으로 관리한다. 공개용 게시 내용·연락처 공개 선택은
// 글에 저장하고, 경력 상세는 작성자가 선택한 본인 이력서를 참조한다.
async function jobSeekerPostApi(request, env, pathname) {
  const identity = await authenticatedUser(request, env);
  if (!identity) return json({ error:'구직글은 의료인 회원 로그인 후 관리할 수 있습니다.' }, 401);
  if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) return json({ error:'회원 보안 설정을 확인해주세요.' }, 503);
  try { await ensureAccountSchema(env); await ensureMemberCenterSchema(env); } catch { return json({ error:'구직글 저장소를 사용할 수 없습니다.' }, 503); }
  const key = identityKey(identity);
  const account = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key=? LIMIT 1').bind(key).first();
  if (!account) return json({ error:'회원 계정을 확인할 수 없습니다.' }, 401);
  if (account.role !== 'doctor' && !isAdminEmail(identityPrincipal(identity), env)) return json({ error:'구직글은 의사·의료인 회원만 등록할 수 있습니다.' }, 403);
  const suffix = pathname === '/api/job-seeker-posts' ? '' : decodeURIComponent(pathname.slice('/api/job-seeker-posts/'.length));
  if (request.method === 'GET') {
    if (suffix) {
      const post = await env.DB.prepare("SELECT id, resume_id AS resumeId, title, summary, specialty, desired_region AS desiredRegion, available_from AS availableFrom, employment_type AS employmentType, contact_visibility AS contactVisibility, contact_phone AS contactPhone, additional_contact_phone AS additionalContactPhone, public_until AS publicUntil, hidden_reason AS hiddenReason, status, created_at AS createdAt, updated_at AS updatedAt FROM job_seeker_posts WHERE id=? AND account_id=? AND status<>'deleted' LIMIT 1").bind(suffix, account.id).first();
      return post ? json({ signedIn:true, post }) : json({ error:'본인 구직글을 찾을 수 없습니다.' }, 404);
    }
    const result = await env.DB.prepare("SELECT p.id, p.resume_id AS resumeId, p.title, p.summary, p.specialty, p.desired_region AS desiredRegion, p.available_from AS availableFrom, p.employment_type AS employmentType, p.contact_visibility AS contactVisibility, p.contact_phone AS contactPhone, p.additional_contact_phone AS additionalContactPhone, p.public_until AS publicUntil, p.hidden_reason AS hiddenReason, p.status, p.created_at AS createdAt, p.updated_at AS updatedAt, r.title AS resumeTitle FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.account_id=? AND p.status<>'deleted' ORDER BY p.created_at DESC, p.id DESC LIMIT 50").bind(account.id).all();
    return json({ signedIn:true, posts:result.results || [] });
  }
  if (!['POST','PATCH','DELETE'].includes(request.method)) return json({ error:'지원하지 않는 요청입니다.' }, 405);
  if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  if (request.method === 'DELETE') {
    if (!suffix) return json({ error:'삭제할 구직글을 확인해주세요.' }, 400);
    const owned = await env.DB.prepare("SELECT id, title FROM job_seeker_posts WHERE id=? AND account_id=? AND status<>'deleted' LIMIT 1").bind(suffix, account.id).first();
    if (!owned) return json({ error:'본인 구직글을 찾을 수 없습니다.' }, 404);
    await env.DB.batch([
      env.DB.prepare("UPDATE job_seeker_posts SET status='deleted', updated_at=CURRENT_TIMESTAMP WHERE id=? AND account_id=?").bind(suffix, account.id),
      env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'job_seeker_post_delete', '구직글을 삭제했습니다.', ?)").bind(crypto.randomUUID(), account.id, String(owned.title || '').slice(0,300))
    ]);
    return json({ deleted:true, id:suffix });
  }
  let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
  const s = (value, max = 200) => String(value == null ? '' : value).trim().slice(0,max);
  let current = null;
  if (request.method === 'PATCH') {
    if (!suffix) return json({ error:'수정할 구직글을 확인해주세요.' }, 400);
    current = await env.DB.prepare("SELECT id, title, status, resume_id AS resumeId, contact_visibility AS contactVisibility, contact_phone AS contactPhone, additional_contact_phone AS additionalContactPhone FROM job_seeker_posts WHERE id=? AND account_id=? AND status<>'deleted' LIMIT 1").bind(suffix, account.id).first();
    if (!current) return json({ error:'본인 구직글을 찾을 수 없습니다.' }, 404);
  }
  if (current && body.action === 'set_visibility') {
    if (!['active','closed'].includes(body.status)) return json({error:'공개 상태를 확인해주세요.'},400);
    if (body.status === 'active' && (body.publicationAcknowledged !== true || body.privacyVersion !== PRIVACY_FORM_VERSION)) return json({error:'구직글 공개 범위를 확인해주세요.'},400);
    if (body.status === 'active') {
      const linked = await env.DB.prepare('SELECT profession,specialty,desired_regions AS desiredRegions,detail_json AS detailJson FROM resumes WHERE id=? AND account_id=?').bind(current.resumeId,account.id).first();
      const missing = resumePublicationMissing({...linked,detail:parseJsonObject(linked?.detailJson) || {}});
      if (missing.length) return json({error:'공개할 이력서를 보완해주세요: '+missing.join(', '),missingFields:missing},400);
    }
    const publicUntil = postPublicUntil();
    await env.DB.batch([
      ...(body.status === 'active' ? [consentEvent(env,account.id,'posting',current.id)] : []),
      env.DB.prepare("UPDATE job_seeker_posts SET status=?,hidden_reason=?,public_until=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND account_id=? AND status<>'deleted'").bind(body.status,body.status === 'closed' ? 'manual' : '',publicUntil,current.id,account.id),
      env.DB.prepare("INSERT INTO member_activity(id,account_id,event_type,title,detail) VALUES (?,?, 'job_seeker_post_visibility',?,?)").bind(crypto.randomUUID(),account.id,body.status === 'active' ? '구직글을 다시 공개했습니다.' : '구직글을 비공개로 변경했습니다.',current.title)
    ]);
    return json({saved:true,post:{id:current.id,status:body.status,hiddenReason:body.status === 'closed' ? 'manual' : '',publicUntil}});
  }
  const resumeId = s(body.resumeId || current?.resumeId, 100);
  if (body.publicationAcknowledged !== true || body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'구직글 공개 범위 안내를 확인해주세요.' }, 400);
  if (!resumeId) return json({ error:'연동할 이력서를 선택해주세요.' }, 400);
  const resume = await env.DB.prepare('SELECT id, title, phone, profession, specialty, desired_regions AS desiredRegions, detail_json AS detailJson FROM resumes WHERE id=? AND account_id=? LIMIT 1').bind(resumeId, account.id).first();
  if (!resume) return json({ error:'본인 이력서에서 연동할 항목을 찾을 수 없습니다.' }, 404);
  const detail = parseJsonObject(resume.detailJson) || {};
  const missing = resumePublicationMissing({...resume, detail});
  if (missing.length) return json({error:'공개할 이력서를 보완해주세요: ' + missing.join(', '),missingFields:missing},400);
  const workTypes = Array.isArray(detail.workTypes) ? detail.workTypes.join(' · ') : s(detail.workTypes, 300);
  const specialty = s(body.specialty || resume.specialty || resume.profession, 180);
  const title = s(body.title || (specialty ? specialty + ' · 구직 중' : resume.title || '구직 중인 의료인'), 180);
  const summary = s(body.summary || detail.introduction, 2000);
  const desiredRegion = s(body.desiredRegion || resume.desiredRegions, 300);
  const availableFrom = s(body.availableFrom || detail.available || '협의', 180);
  const employmentType = s(body.employmentType || workTypes, 300);
  const contactVisibility = body.contactVisibility === 'ticket' ? 'ticket' : 'private';
  const contactPhone = normalizeContactPhone(body.contactPhone === undefined ? (current?.contactPhone || resume.phone) : body.contactPhone);
  const additionalContactPhone = normalizeContactPhone(body.additionalContactPhone === undefined ? current?.additionalContactPhone : body.additionalContactPhone);
  if (contactPhone === null || additionalContactPhone === null || (contactVisibility === 'ticket' && !contactPhone)) return json({error:'연락받을 기본 번호와 추가 연락처를 정확히 입력해주세요.'},400);
  if (contactVisibility === 'ticket' && body.contactConsent !== true) return json({ error:'연락처 공개는 별도 선택 동의가 필요합니다. 원하지 않으면 비공개를 선택해주세요.' }, 400);
  const publicUntil = postPublicUntil();
  const postStatus = current?.status || 'active';
  const id = current?.id || ('JSP-' + Date.now().toString(36).toUpperCase() + crypto.randomUUID().slice(0,5).toUpperCase());
  if (current) {
    await env.DB.batch([
      consentEvent(env, account.id, 'posting', id),
      ...(contactVisibility === 'ticket' ? [consentEvent(env, account.id, 'contact', id)] : []),
      ...(contactVisibility === 'private' && current.contactVisibility === 'ticket' ? [consentEvent(env, account.id, 'contact', id, '', false)] : []),
      env.DB.prepare("UPDATE job_seeker_posts SET resume_id=?, title=?, summary=?, specialty=?, desired_region=?, available_from=?, employment_type=?, contact_visibility=?, contact_phone=?, additional_contact_phone=?, public_until=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND account_id=?").bind(resumeId, title, summary, specialty, desiredRegion, availableFrom, employmentType, contactVisibility, contactPhone, additionalContactPhone, publicUntil, id, account.id),
      env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'job_seeker_post_update', '구직글을 수정했습니다.', ?)").bind(crypto.randomUUID(), account.id, title.slice(0,300))
    ]);
  } else {
    await env.DB.batch([
      consentEvent(env, account.id, 'posting', id),
      ...(contactVisibility === 'ticket' ? [consentEvent(env, account.id, 'contact', id)] : []),
      env.DB.prepare("INSERT INTO job_seeker_posts (id, account_id, resume_id, title, summary, specialty, desired_region, available_from, employment_type, contact_visibility, contact_phone, additional_contact_phone, public_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, account.id, resumeId, title, summary, specialty, desiredRegion, availableFrom, employmentType, contactVisibility, contactPhone, additionalContactPhone, publicUntil),
      env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'job_seeker_post_create', '구직글을 등록했습니다.', ?)").bind(crypto.randomUUID(), account.id, title.slice(0,300))
    ]);
  }
  return json({ saved:true, created:!current, post:{ id, resumeId, title, summary, specialty, desiredRegion, availableFrom, employmentType, contactVisibility, contactPhone, additionalContactPhone, status:postStatus, publicUntil } }, current ? 200 : 201);
}
// 관심공고(찜) 저장/조회. 로그인 회원의 서버 저장. 비로그인은 클라이언트 localStorage 사용.
async function savedJobsApi(request, env) {
  const identity = await authenticatedUser(request, env);
  if (!identity) return json({ signedIn:false, saved:[] }, 200);
  if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) return json({ signedIn:false, saved:[] });
  try { await ensureAccountSchema(env); await ensureMemberCenterSchema(env); } catch { return json({ error:'관심 목록 저장소를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' },503); }
  const key = identityKey(identity);
  const account = await env.DB.prepare('SELECT id FROM accounts WHERE user_key = ?').bind(key).first();
  if (!account) return json({ signedIn:true, saved:[] });
  const kind = new URL(request.url).searchParams.get('kind') === 'talent' ? 'talent' : 'job';
  if (request.method === 'GET') {
    const rows = await env.DB.prepare('SELECT job_id AS jobId FROM saved_jobs WHERE account_id = ? AND kind = ? ORDER BY created_at DESC').bind(account.id, kind).all();
    const savedIds = (rows.results || []).map(r => r.jobId);
    // 병원이 결제해 올린 공고는 화면의 기본 목록에 없으므로 제목을 함께 내려준다.
    let items = [];
    const lookupIds = kind === 'job' ? savedIds.slice(0,90) : [];
    // 화면의 공고 ID는 'admin-' 접두어가 붙어 저장된다.
    const recordIdOf = id => String(id).startsWith('admin-') ? String(id).slice(6) : String(id);
    if (lookupIds.length) {
      try {
        const found = await env.DB.prepare("SELECT id, title, subtitle FROM admin_content_records WHERE status='published' AND content_type IN ('doctor_job','medical_job') AND id IN (" + lookupIds.map(() => '?').join(',') + ')').bind(...lookupIds.map(recordIdOf)).all();
        const byId = new Map((found.results || []).map(r => [r.id, r]));
        items = lookupIds.filter(id => byId.has(recordIdOf(id))).map(id => ({ jobId:id, title:byId.get(recordIdOf(id)).title || '', subtitle:byId.get(recordIdOf(id)).subtitle || '' }));
      } catch {}
    }
    return json({ signedIn:true, saved:savedIds, items });
  }
  if (request.method === 'POST') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
    const jobId = String(body.jobId || '').slice(0, 120);
    const k = body.kind === 'talent' ? 'talent' : 'job';
    if (!jobId) return json({ error:'대상이 없습니다.' }, 400);
    if ('saved' in body && typeof body.saved !== 'boolean') return json({ error:'저장 상태는 참 또는 거짓이어야 합니다.' },400);
    // An explicit desired state makes retries idempotent and concurrent inserts safe.
    if (typeof body.saved === 'boolean') {
      if (body.saved) await env.DB.prepare('INSERT INTO saved_jobs (account_id, job_id, kind) VALUES (?, ?, ?) ON CONFLICT(account_id, job_id, kind) DO NOTHING').bind(account.id, jobId, k).run();
      else await env.DB.prepare('DELETE FROM saved_jobs WHERE account_id = ? AND job_id = ? AND kind = ?').bind(account.id, jobId, k).run();
      return json({ saved:body.saved, jobId });
    }
    const existing = await env.DB.prepare('SELECT job_id FROM saved_jobs WHERE account_id = ? AND job_id = ? AND kind = ?').bind(account.id, jobId, k).first();
    if (existing) { await env.DB.prepare('DELETE FROM saved_jobs WHERE account_id = ? AND job_id = ? AND kind = ?').bind(account.id, jobId, k).run(); return json({ saved:false, jobId }); }
    await env.DB.prepare('INSERT INTO saved_jobs (account_id, job_id, kind) VALUES (?, ?, ?)').bind(account.id, jobId, k).run();
    return json({ saved:true, jobId });
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
// 병원 목록·마이페이지에서 이미 열람한 인재를 즉시 표시하기 위한 최소 권한 목록.
// 개인정보는 포함하지 않고 인재 식별자와 최초 열람 시각만 반환한다.
async function talentUnlockHistoryApi(request, env) {
  if (request.method !== 'GET') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const identity = await authenticatedUser(request, env);
  if (!identity || !env.ACCOUNT_HASH_SECRET) return json({ unlocks:[] });
  try { await ensureAccountSchema(env); await ensureMemberCenterSchema(env); await ensureTalentCreditSchema(env); } catch { return json({ error:'회원 데이터 저장소를 사용할 수 없습니다.' }, 503); }
  const key = identityKey(identity);
  const account = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key=? LIMIT 1').bind(key).first();
  if (!account || (account.role !== 'hospital' && !isAdminEmail(identityPrincipal(identity), env))) return json({ unlocks:[] });
  const result = await env.DB.prepare("SELECT talent_id AS talentId, " + talentKeyExpression('talent_id') + " AS canonicalId, unlocked_at AS unlockedAt FROM talent_unlocks WHERE hospital_account_id=? ORDER BY unlocked_at DESC LIMIT 200").bind(account.id).all();
  return json({ unlocks:result.results || [] });
}
// 인재 상세 열람: 병원이 열람권을 보유한 인재에게만 연락처·이력서 상세를 서버가 제공한다.
// (열람권 없으면 익명·기본정보만 → 결제 유도) 실명·연락처는 클라 마스킹이 아니라 서버가 조건부로만 내려준다.
const testTalentDetails = ${JSON.stringify(Object.fromEntries(talent.map(p => [p.code, demoTalentDetail({...p,isDemo:true})])))};
function testTalentDetail(env, id) {
  // Samples can only consume virtual tickets, never live-payment credits.
  return env.PAYMENT_LIVE !== 'true' && !env.INICIS_MID && !env.INICIS_SIGN_KEY
    && Object.hasOwn(testTalentDetails, id) ? testTalentDetails[id] : null;
}
async function talentDetailApi(request, env, pathname) {
  if (request.method !== 'GET') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const talentId = decodeURIComponent(pathname.slice('/api/talent-detail/'.length));
  if (!talentId) return json({ error:'대상이 없습니다.' }, 400);
  const identity = await authenticatedUser(request, env);
  if (!identity || !env.ACCOUNT_HASH_SECRET) return json({ unlocked:false, detail:null });
  try { await ensureAccountSchema(env); await ensureMemberCenterSchema(env); } catch { return json({ unlocked:false, detail:null }); }
  const key = identityKey(identity);
  const account = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key = ?').bind(key).first();
  const isAdmin = await adminIdentity(request, env);
  const demo = testTalentDetail(env, talentId);
  const seekerPostId = talentId.startsWith('seeker-') ? talentId.slice('seeker-'.length) : '';
  const seekerPost = seekerPostId
    ? await env.DB.prepare("SELECT id, account_id AS accountId, resume_id AS resumeId, contact_visibility AS contactVisibility, contact_phone AS contactPhone, additional_contact_phone AS additionalContactPhone FROM job_seeker_posts WHERE id=? AND status<>'deleted' AND (status='active' OR account_id=?) LIMIT 1").bind(seekerPostId,account?.id || '').first()
    : null;
  const resumeId = seekerPost?.resumeId || (talentId.startsWith('resume-') ? talentId.slice('resume-'.length) : '');
  const auditTalentId = resumeId ? 'resume-' + resumeId : talentId;
  const resumeMeta = seekerPost || (resumeId
    ? await env.DB.prepare('SELECT account_id AS accountId, visibility FROM resumes WHERE id = ? LIMIT 1').bind(resumeId).first()
    : null);
  const isOwner = Boolean(account?.id && resumeMeta?.accountId === account.id);
  if (!seekerPostId && resumeId && !isOwner && !isAdmin && await env.DB.prepare("SELECT id FROM job_seeker_posts WHERE resume_id=? AND status<>'active' LIMIT 1").bind(resumeId).first()) return json({unlocked:false,detail:null,error:'비공개 구직 정보입니다.'},404);
  // 작성자 본인은 자신의 구직글을 무료 열람한다. 그 외에는 관리자 또는 병원 열람권이 필요하다.
  if (!account && !isAdmin) return json({ unlocked:false, detail:null });
  // 실제 상세를 제공할 수 있는 대상만 열람권을 소비한다.
  const availableResume = resumeId ? await env.DB.prepare("SELECT id FROM resumes WHERE id=? AND account_id=? LIMIT 1").bind(resumeId, resumeMeta?.accountId || '').first() : null;
  if (!demo && (!availableResume || (!seekerPost && !isOwner && !isAdmin && !['public','proposal'].includes(resumeMeta?.visibility)))) return json({ unlocked:false, detail:null, error:'현재 열람할 수 없는 구직 정보입니다.' }, 404);
  if (new URL(request.url).searchParams.get('preview') === '1') return json({available:true,contactVisibility:demo ? demo.contactVisibility : (seekerPost ? seekerPost.contactVisibility : 'private'),isDemo:Boolean(demo)});
  // === 정보 유출 방어: 병원 계정의 열람 빈도를 검사한다(관리자는 예외). ===
  // 하루 상한(기본 30명)과 10분 폭주 임계(기본 15건)를 넘으면 차단하거나 경고를 남긴다.
  const DAILY_LIMIT = Number(env.TALENT_VIEW_DAILY_LIMIT || 30);
  const BURST_WINDOW_MIN = 10;
  const BURST_LIMIT = Number(env.TALENT_VIEW_BURST_LIMIT || 15);
  let dailyCount = 0;
  if (!isAdmin && !isOwner && account) {
    try {
      const dayAgo = new Date(Date.now() - 86400000).toISOString();
      const burstAgo = new Date(Date.now() - BURST_WINDOW_MIN * 60000).toISOString();
      // 오늘 이 병원이 조회한 서로 다른 후보 수(같은 후보 반복은 1로 계산).
      const dailyRow = await env.DB.prepare("SELECT COUNT(DISTINCT " + talentKeyExpression('subject_ref') + ") AS n FROM access_audit_logs WHERE actor_key = ? AND action = 'talent_unlock_view' AND datetime(created_at) >= datetime(?)").bind(identityPrincipal(identity), dayAgo).first();
      dailyCount = Number(dailyRow?.n || 0);
      const burstRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM access_audit_logs WHERE actor_key = ? AND action = 'talent_unlock_view' AND datetime(created_at) >= datetime(?)").bind(identityPrincipal(identity), burstAgo).first();
      const burstCount = Number(burstRow?.n || 0);
      // 하루 상한 초과: 차단하고 경고 로그.
      const alreadySeen = await env.DB.prepare("SELECT 1 FROM access_audit_logs WHERE actor_key = ? AND action = 'talent_unlock_view' AND " + talentKeyExpression('subject_ref') + " = ? LIMIT 1").bind(identityPrincipal(identity), auditTalentId).first();
      if (!alreadySeen && dailyCount >= DAILY_LIMIT) {
        try { await env.DB.prepare("INSERT INTO access_audit_logs (id, actor_key, action, subject_ref, metadata_json) VALUES (?, ?, 'talent_unlock_blocked', ?, ?)").bind(crypto.randomUUID(), identityPrincipal(identity), auditTalentId, JSON.stringify({ reason:'daily_limit', dailyCount, limit:DAILY_LIMIT })).run(); } catch {}
        return json({ unlocked:false, detail:null, limited:true, message:'금일 열람 한도를 초과했습니다. 대량 정보 수집 방지를 위해 잠시 후 다시 이용해 주세요.' }, 429);
      }
      // 단시간 폭주: 차단하진 않되 경고 로그를 남겨 관리자가 탐지.
      if (burstCount + 1 >= BURST_LIMIT) {
        try { await env.DB.prepare("INSERT INTO access_audit_logs (id, actor_key, action, subject_ref, metadata_json) VALUES (?, ?, 'talent_unlock_burst', ?, ?)").bind(crypto.randomUUID(), identityPrincipal(identity), auditTalentId, JSON.stringify({ burstCount:burstCount + 1, windowMin:BURST_WINDOW_MIN })).run(); } catch {}
      }
    } catch {}
  }
  let viewLogged = false;
  let hasUnlock = Boolean(isAdmin || isOwner);
  if (!hasUnlock && account?.role === 'hospital') {
    const row = await findTalentUnlock(env, account.id, talentId);
    hasUnlock = Boolean(row);
    // 이 인재에 직접 열람권이 없으면, 남은 '팩 크레딧'으로 새로 연다(크레딧 1개 소모).
    // [보안] 단, 비공개(private) 이력서에는 크레딧을 쓰지 않는다. 어차피 상세는 안 나가므로
    // 크레딧만 낭비되고, 공개 안 한 의사를 열람 시도하는 것 자체를 막는다.
    if (!hasUnlock) {
      try {
        await ensureTalentCreditSchema(env);
        // Grant, debit and view reservation succeed or roll back together in one D1 batch.
        const grantResult = await env.DB.batch([
          env.DB.prepare("INSERT OR IGNORE INTO talent_unlocks (id, hospital_account_id, talent_id, order_id, expires_at) SELECT ?, ?, ?, c.order_id, NULL FROM talent_credit_pools c WHERE c.hospital_account_id=? AND c.used_credits<c.total_credits AND NOT EXISTS(SELECT 1 FROM payment_orders WHERE id=c.order_id AND json_extract(metadata_json,'$.refundServiceEnded')=1) AND NOT EXISTS(SELECT 1 FROM payment_refunds WHERE order_id=c.order_id AND status IN ('requested','processing')) AND (?=1 OR EXISTS (SELECT 1 FROM resumes r WHERE r.id=? AND r.account_id=? AND ((?='' AND r.visibility IN ('public','proposal')) OR EXISTS (SELECT 1 FROM job_seeker_posts p WHERE p.id=? AND p.resume_id=r.id AND p.account_id=r.account_id AND p.status='active')))) AND (SELECT COUNT(DISTINCT " + talentKeyExpression('subject_ref') + ") FROM access_audit_logs WHERE actor_key=? AND action='talent_unlock_view' AND datetime(created_at)>=datetime('now','-1 day')) < ? AND NOT EXISTS (SELECT 1 FROM talent_unlocks existing WHERE existing.hospital_account_id=c.hospital_account_id AND " + talentKeyExpression('existing.talent_id') + "=?) ORDER BY c.created_at ASC, c.id ASC LIMIT 1").bind(crypto.randomUUID(), account.id, talentId, account.id, demo ? 1 : 0, resumeId, resumeMeta?.accountId || '', seekerPostId, seekerPostId, identityPrincipal(identity), DAILY_LIMIT, resumeId ? 'resume-' + resumeId : talentId),
          env.DB.prepare("UPDATE talent_credit_pools SET used_credits=used_credits+1 WHERE hospital_account_id=? AND order_id=(SELECT order_id FROM talent_unlocks WHERE hospital_account_id=? AND talent_id=?) AND used_credits<total_credits AND changes()=1").bind(account.id, account.id, talentId),
          env.DB.prepare("INSERT INTO access_audit_logs (id, actor_key, subject_ref, action) SELECT ?, ?, ?, 'talent_unlock_view' WHERE changes()=1").bind(crypto.randomUUID(), identityPrincipal(identity), auditTalentId)
        ]);
        viewLogged = runChanges(grantResult[2]) === 1;
        hasUnlock = Boolean(await findTalentUnlock(env, account.id, talentId));
        if (!hasUnlock) {
          const current = await env.DB.prepare("SELECT COUNT(DISTINCT " + talentKeyExpression('subject_ref') + ") AS n FROM access_audit_logs WHERE actor_key=? AND action='talent_unlock_view' AND datetime(created_at)>=datetime('now','-1 day')").bind(identityPrincipal(identity)).first();
          if (Number(current?.n || 0) >= DAILY_LIMIT) return json({unlocked:false,detail:null,limited:true,message:'금일 열람 한도를 초과했습니다.'},429);
        }
      } catch { return json({ unlocked:false, detail:null, error:'열람 처리에 실패했습니다. 같은 인재를 다시 확인해주세요.' },503); }
    }
  }
  if (!hasUnlock) return json({ unlocked:false, detail:null });
  // 열람권 보유 → 구직글에 연결된 이력서 상세 제공. 삭제·비활성 구직글은 위에서 해석되지 않는다.
  // [보안] visibility가 공개(public)·헤드헌터 제안(proposal)인 이력서만 실명·연락처를 내려준다.
  // 기본값이 private이라, 이 필터가 없으면 '구직 공개'를 선택하지 않은 의사의 연락처까지
  // 열람권만 있으면 resume-<id>로 긁어갈 수 있다(본인이 공개하지 않은 정보 유출).
  if (resumeId || demo) {
    const r = demo ? { ...demo, detailJson:JSON.stringify(demo.detail) } : seekerPost
      ? await env.DB.prepare("SELECT r.id, r.name, r.phone, r.email, r.profession, r.specialty, r.desired_regions AS desiredRegions, r.detail_json AS detailJson FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.id=? AND p.status<>'deleted' AND (p.status='active' OR p.account_id=?) AND r.id=? LIMIT 1").bind(seekerPostId,account?.id || '',resumeId).first()
      : await env.DB.prepare("SELECT id, name, phone, email, profession, specialty, desired_regions AS desiredRegions, detail_json AS detailJson FROM resumes WHERE id = ? AND (account_id = ? OR ? = 1 OR visibility IN ('public','proposal'))").bind(resumeId, account?.id || '', isAdmin ? 1 : 0).first();
    if (r) {
      if (!isOwner && !viewLogged) {
        try {
          const logged = await env.DB.prepare("INSERT INTO access_audit_logs (id, actor_key, subject_ref, action) SELECT ?, ?, ?, 'talent_unlock_view' WHERE ?=1 OR EXISTS (SELECT 1 FROM access_audit_logs WHERE actor_key=? AND action='talent_unlock_view' AND " + talentKeyExpression('subject_ref') + "=?) OR (SELECT COUNT(DISTINCT " + talentKeyExpression('subject_ref') + ") FROM access_audit_logs WHERE actor_key=? AND action='talent_unlock_view' AND datetime(created_at)>=datetime('now','-1 day')) < ?").bind(crypto.randomUUID(), identityPrincipal(identity), auditTalentId, isAdmin ? 1 : 0, identityPrincipal(identity), auditTalentId, identityPrincipal(identity), DAILY_LIMIT).run();
          if (!runChanges(logged)) return json({ unlocked:false, detail:null, limited:true, message:'금일 열람 한도를 초과했습니다.' },429);
        } catch { return json({ unlocked:false,detail:null,error:'열람 상태를 기록하지 못했습니다. 다시 시도해주세요.' },503); }
      }
      const { detailJson, ...rest } = r;
      const storedDetail = parseJsonObject(detailJson) || {};
      const safeDetail = { ...storedDetail };
      delete safeDetail.name; delete safeDetail.phone; delete safeDetail.email; delete safeDetail.contactPhone; delete safeDetail.additionalContactPhone;
      const accessReason = isOwner ? 'owner' : (isAdmin ? 'admin' : 'ticket');
      // 작성자·관리자는 운영 목적상 연락처를 확인할 수 있지만, 병원 열람권은 작성자가
      // 명시적으로 '열람권 구매 병원에 공개'를 고른 경우에만 연락처를 받는다.
      const revealContact = isOwner || isAdmin || (seekerPost ? seekerPost.contactVisibility === 'ticket' : storedDetail.contactVisibility === 'ticket');
      const protectedContact = accessReason === 'ticket' && !revealContact;
      return json({ unlocked:true, accessReason, contactProtected:protectedContact, detail:{ ...rest, name:revealContact ? rest.name : '', phone:revealContact ? (seekerPost?.contactPhone || rest.phone) : '', additionalContactPhone:revealContact ? (seekerPost?.additionalContactPhone || '') : '', email:revealContact ? rest.email : '', detail:safeDetail } });
    }
  }
  // 실제 이력서가 없더라도(정적 샘플 등) 열람 사실은 기록해 빈도 집계에 반영.
  try { await env.DB.prepare("INSERT INTO access_audit_logs (id, actor_key, subject_ref, action) VALUES (?, ?, ?, 'talent_unlock_view')").bind(crypto.randomUUID(), identityPrincipal(identity), auditTalentId).run(); } catch {}
  return json({ unlocked:true, detail:null });
}
const paymentProductCatalog = {
  basic:{ type:'doctor_ad', name:'베이직 광고', amount:59000, exposureDays:30 },
  featured:{ type:'doctor_ad', name:'메인 광고', amount:149000, exposureDays:30 },
  // 기존 결제·환불·공고 복구 호환용. 신규 신청은 paymentOrderApi에서 차단한다.
  intensive:{ type:'doctor_ad', name:'집중 채용', amount:299000, exposureDays:45, legacy:true },
  // 의사 대상 유료 멤버십(커리어 체크·컨시어지)은 폐지됐다.
  // 유료 상품은 (1) 병원 채용광고, (2) 병원이 의사 이력서를 볼 때 구매하는 열람권 두 가지뿐이다.
  // 병원용 인재 이력서 열람권. 결제 시 talent_unlocks에 권한 기록 → 연락처·상세 공개.
  // 작은 회사라 진입장벽을 낮게: 단건 소액 + 묶음일수록 건당 단가↓(메디게이트·사람인 대비 저렴).
  'talent-unlock-single':{ type:'talent_search', name:'인재 열람권 (1명)', amount:3900, unlockCount:1 },
  'talent-unlock-pack':{ type:'talent_search', name:'인재 열람권 (10명 팩)', amount:29000, unlockCount:10 },
  'talent-unlock-pack30':{ type:'talent_search', name:'인재 열람권 (30명 팩)', amount:69000, unlockCount:30 }
};
// payment_orders가 열람권 도입 전에 만들어진 Sites D1이면 기존 CHECK 제약에
// talent_search가 없다. CREATE TABLE IF NOT EXISTS만으로는 기존 제약이 갱신되지
// 않으므로, 그 DB에서만 폐지된 membership 값을 저장 호환 키로 사용한다.
// 외부 응답은 product_id를 기준으로 항상 talent_search로 정규화한다.
async function paymentStorageType(env, product) {
  if (product?.type !== 'talent_search') return product?.type || '';
  try {
    const row = await env.DB.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='payment_orders' LIMIT 1").first();
    if (/\\btalent_search\\b/.test(String(row?.sql || ''))) return 'talent_search';
  } catch {}
  return 'membership';
}
function cleanOrderValue(value, max = 180) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
function normalizeAdPayloadExposure(payload) {
  const exposure = normalizeExposureWindow(payload?.exposure);
  if (!exposure) return payload;
  return { ...payload, exposure, exposureEnd:exposure.end };
}
function isAdExposureExpired(payload = {}) {
  const end = normalizeExposureWindow(payload?.exposure)?.end || payload?.exposureEnd;
  const todayKorea = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0,10);
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(end || '')) && String(end) < todayKorea;
}
function adTierForProduct(productId, productName) {
  const id = String(productId || '');
  const name = String(productName || '');
  if (id === 'intensive' || name === '집중 채용') return 'featured';
  if (id === 'featured' || name === '추천 공고' || name === '메인 추천 공고' || name === '메인 광고') return 'featured';
  return '';
}
function adOrderContentRecord({ id, productId, productName, metadata, ownerEmail, createdAt }) {
  const meta = metadata && typeof metadata === 'object' ? metadata : {};
  const hospital = cleanOrderValue(meta.hospital || '병원명 확인 필요', 180);
  const department = cleanOrderValue(meta.department || meta.specialties || '진료과 확인 필요', 180);
  const address = cleanOrderValue(meta.address, 300);
  const salaryBasis = cleanOrderValue(meta.salaryBasis, 300);
  const description = cleanOrderValue(meta.introduction || meta.verifiedNote, 4000);
  const singleBrandImage = cleanOrderValue(meta.brandImageUrl, 800);
  const usesSingleBrandBanner = meta.premiumBrandMode === 'single-brand-image' && Boolean(singleBrandImage);
  const logo = usesSingleBrandBanner ? '' : cleanOrderValue(meta.logo, 800);
  const banner = usesSingleBrandBanner ? singleBrandImage : cleanOrderValue(meta.banner, 800);
  const brandImageLayout = usesSingleBrandBanner
    ? 'full-banner'
    : cleanOrderValue(meta.brandImageLayout, 40) || (banner ? 'template-overlay' : '');
  const facilityPhotos = Array.isArray(meta.hospitalPhotoUrls)
    ? meta.hospitalPhotoUrls.map(value => cleanOrderValue(value, 800)).filter(Boolean).slice(0, 6)
    : [];
  const posterImages = Array.isArray(meta.posterImageUrls)
    ? meta.posterImageUrls.map(value => cleanOrderValue(value, 800)).filter(Boolean).slice(0, 3)
    : [];
  const facility = cleanOrderValue(meta.facility || facilityPhotos[0], 800);
  return {
    id:'ad-order-' + id,
    contentType:'doctor_job',
    title:cleanOrderValue(meta.title || hospital + ' ' + department + ' 초빙', 180),
    subtitle:hospital,
    createdBy:cleanOrderValue(ownerEmail, 254),
    createdAt:createdAt || new Date().toISOString(),
    payload:{
      fromHospital:true,
      adProductName:cleanOrderValue(productName, 180),
      adTier:adTierForProduct(productId, productName) || undefined,
      primary:address,
      secondary:salaryBasis || department,
      description,
      logo,
      banner,
      brandImageLayout,
      facility,
      facilityPhotos,
      posterImages,
      hospital,
      facilityType:cleanOrderValue(meta.facilityType, 100),
      address,
      region:address,
      website:cleanOrderValue(meta.website, 500),
      specialties:cleanOrderValue(meta.specialties, 300),
      established:cleanOrderValue(meta.established, 100),
      doctorCount:cleanOrderValue(meta.doctorCount, 180),
      staffCount:cleanOrderValue(meta.staffCount, 180),
      dailyVolume:cleanOrderValue(meta.dailyVolume, 300),
      beds:cleanOrderValue(meta.beds, 300),
      equipment:cleanOrderValue(meta.equipment, 500),
      department,
      role:department,
      pay:salaryBasis,
      salaryBasis,
      incentive:cleanOrderValue(meta.incentive, 500),
      schedule:cleanOrderValue(meta.exactHours, 500),
      exactHours:cleanOrderValue(meta.exactHours, 500),
      onCall:cleanOrderValue(meta.onCall, 500),
      patientLoad:cleanOrderValue(meta.patientLoad, 500),
      procedureScope:cleanOrderValue(meta.procedureScope, 500),
      supportTeam:cleanOrderValue(meta.supportTeam, 500),
      leavePolicy:cleanOrderValue(meta.leavePolicy, 500),
      startTiming:cleanOrderValue(meta.startTiming, 300),
      interviewProcess:cleanOrderValue(meta.interviewProcess, 500),
      verifiedNote:cleanOrderValue(meta.verifiedNote, 2000),
      introduction:cleanOrderValue(meta.introduction, 4000)
    }
  };
}
function insertAdOrderContentStatement(env, record) {
  return env.DB.prepare("INSERT OR IGNORE INTO admin_content_records (id, content_type, title, subtitle, status, visibility, payload_json, sort_order, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', 'public', ?, 0, ?, ?, ?, ?)")
    .bind(record.id, record.contentType, record.title, record.subtitle, JSON.stringify(record.payload), record.createdBy, record.createdBy, record.createdAt, record.createdAt);
}
async function publishAdOrderContent(env, order, metadataJson = order?.metadataJson) {
  const product = paymentProductCatalog[String(order?.productId || '')];
  if (product?.type !== 'doctor_ad') return;
  const meta = parseJsonObject(metadataJson) || {};
  const contentRecordId = cleanOrderValue(meta.contentRecordId || ('ad-order-' + String(order?.id || '')), 180);
  if (!contentRecordId) return;
  const exposure = normalizeExposureWindow(meta.exposure);
  const exposureEnd = cleanOrderValue(exposure?.end, 10);
  await env.DB.prepare("UPDATE admin_content_records SET status='published', published_at=COALESCE(published_at,CURRENT_TIMESTAMP), payload_json=json_set(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END, '$.adProductName', ?, '$.adTier', ?, '$.exposureEnd', ?, '$.exposure', json(?)), updated_at=CURRENT_TIMESTAMP WHERE id=? AND EXISTS (SELECT 1 FROM payment_orders WHERE id=? AND status='paid') AND NOT EXISTS (SELECT 1 FROM payment_refunds WHERE order_id=? AND status='processing')")
    .bind(cleanOrderValue(product.name, 180), adTierForProduct(order.productId, product.name) || null, exposureEnd || null, JSON.stringify(exposure), contentRecordId, order.id, order.id).run();
}
// 이전 광고 신청은 결제 원장에만 저장됐다. 관리자 콘솔 조회 시 한 번만 복구하고
// contentRecordId를 주문 metadata에 기록해 관리자가 삭제한 공고가 되살아나지 않게 한다.
async function syncAdOrderContentRecords(env) {
  const rows = await env.DB.prepare("SELECT po.id, po.order_number AS orderNumber, po.product_id AS productId, po.product_name AS productName, po.status, po.metadata_json AS metadataJson, po.created_at AS createdAt, COALESCE(ac.email_normalized, po.customer_email, '') AS ownerEmail FROM payment_orders po LEFT JOIN auth_credentials ac ON ac.account_id=po.account_id WHERE po.product_type='doctor_ad' ORDER BY po.created_at DESC LIMIT 500").all();
  const pending = [];
  for (const row of rows.results || []) {
    const meta = parseJsonObject(row.metadataJson) || {};
    const record = adOrderContentRecord({ ...row, metadata:meta });
    const contentRecordId = cleanOrderValue(meta.contentRecordId || record.id, 180);
    const exposure = row.status === 'paid' ? normalizeExposureWindow(meta.exposure) : null;
    const exposureEnd = cleanOrderValue(exposure?.end, 10);
    if (!meta.contentRecordId) {
      meta.contentRecordId = contentRecordId;
      pending.push(
        insertAdOrderContentStatement(env, record),
        env.DB.prepare("UPDATE payment_orders SET metadata_json=?, updated_at=updated_at WHERE id=?").bind(JSON.stringify(meta), row.id)
      );
    }
    // 결제 상품 등급과 노출기간은 공고 레코드에도 동기화해야 공개 목록이
    // 집중/추천 광고를 프리미엄 영역에 배치하고 기간 만료를 적용할 수 있다.
    pending.push(env.DB.prepare("UPDATE admin_content_records SET payload_json=json_set(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END, '$.adProductName', ?, '$.adTier', ?, '$.exposureEnd', ?, '$.exposure', json(?)), updated_at=updated_at WHERE id=?")
      .bind(cleanOrderValue(row.productName, 180), adTierForProduct(row.productId, row.productName) || null, exposureEnd || null, JSON.stringify(exposure), contentRecordId));
    if (row.status === 'paid') {
      pending.push(env.DB.prepare("UPDATE admin_content_records SET status='published', published_at=COALESCE(published_at,CURRENT_TIMESTAMP), updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='draft'").bind(contentRecordId));
    }
  }
  for (let index = 0; index < pending.length; index += 50) await env.DB.batch(pending.slice(index, index + 50));
}
async function publishLegacyPaidAdContentRecords(env) {
  try {
    await env.DB.prepare("UPDATE admin_content_records SET status='published', published_at=COALESCE(published_at,CURRENT_TIMESTAMP), updated_at=CURRENT_TIMESTAMP WHERE status='draft' AND id IN (SELECT COALESCE(NULLIF(json_extract(metadata_json,'$.contentRecordId'),''), 'ad-order-' || id) FROM payment_orders WHERE product_type='doctor_ad' AND status='paid')").run();
  } catch {}
}
// 과거 등록 화면은 한 장짜리 병원 브랜드 이미지를 logo 필드에 저장해
// 메인 카드에서 작게 축소했다. 해당 주문만 한 번 찾아 3:1 전체 배너로 정규화한다.
async function migrateSingleBrandImageBanners(env) {
  try {
    const marker = await env.DB.prepare("SELECT setting_value AS value FROM site_settings WHERE setting_key='migration_single_brand_banner_v1' LIMIT 1").first();
    if (marker?.value === 'completed') return;
    const rows = await env.DB.prepare("SELECT id, metadata_json AS metadataJson FROM payment_orders WHERE product_type='doctor_ad' ORDER BY created_at DESC LIMIT 500").all();
    const statements = [];
    for (const row of rows.results || []) {
      const meta = parseJsonObject(row.metadataJson);
      const image = cleanOrderValue(meta.brandImageUrl, 800);
      if (meta.premiumBrandMode !== 'single-brand-image' || !image) continue;
      const contentRecordId = cleanOrderValue(meta.contentRecordId || ('ad-order-' + String(row.id || '')), 180);
      if (!contentRecordId) continue;
      statements.push(env.DB.prepare("UPDATE admin_content_records SET payload_json=json_set(json_remove(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END, '$.logo'), '$.banner', ?, '$.brandImageLayout', 'full-banner'), updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(image, contentRecordId));
    }
    statements.push(env.DB.prepare("INSERT INTO site_settings (setting_key, setting_value, updated_by) VALUES ('migration_single_brand_banner_v1','completed','system') ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_by='system', updated_at=CURRENT_TIMESTAMP"));
    for (let index = 0; index < statements.length; index += 50) await env.DB.batch(statements.slice(index, index + 50));
  } catch {}
}
function createOrderNumber() {
  const date = new Date().toISOString().slice(0,10).replaceAll('-','');
  return 'MH-' + date + '-' + crypto.randomUUID().replaceAll('-','').slice(0,8).toUpperCase();
}
async function paymentOrderApi(request, env) {
  const identity = await authenticatedUser(request, env);
  if (!identity) return json({ error:'로그인한 회원만 결제를 신청할 수 있습니다.' }, 401);
  if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) return json({ error:'회원 보안 설정을 확인해주세요.' }, 503);
  try { await ensureAccountSchema(env); await ensureCommerceSchema(env); await ensureMemberCenterSchema(env); await ensureHospitalVerificationSchema(env); } catch { return json({ error:'결제 데이터 저장소를 사용할 수 없습니다.' }, 503); }
  const isAdmin = isAdminEmail(identityPrincipal(identity), env);
  const key = identityKey(identity);
  const account = await env.DB.prepare("SELECT a.id, a.role, COALESCE(ap.status,'active') status, COALESCE(ap.verification_status,'unverified') verificationStatus FROM accounts a LEFT JOIN account_admin_profiles ap ON ap.account_id=a.id WHERE a.user_key = ?").bind(key).first();
  if (!account) return json({ error:'회원가입을 완료한 뒤 이용해주세요.' }, 403);
  if (account.status !== 'active') return json({ error:'이용할 수 없는 회원 계정입니다.' }, 403);
  if (request.method === 'GET') {
    const result = await env.DB.prepare("SELECT order_number AS orderNumber, CASE WHEN product_id LIKE 'talent-unlock-%' THEN 'talent_search' ELSE product_type END AS productType, product_name AS productName, total_amount AS totalAmount, status, payment_method AS paymentMethod, paid_at AS paidAt, created_at AS createdAt FROM payment_orders WHERE account_id = ? ORDER BY created_at DESC LIMIT 100").bind(account.id).all();
    return json({ orders:result.results || [] });
  }
  if (request.method !== 'POST') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  let body; try { body = await readRequestObject(request); } catch { return json({ error:'주문 내용을 확인해주세요.' }, 400); }
  if (body.checkoutAcknowledged !== true || body.privacyVersion !== PRIVACY_FORM_VERSION) return json({ error:'상품·환불 조건과 개인정보 처리 안내를 확인해주세요.' }, 400);
  // Reopen an unpaid order without creating another draft, charge or consent record.
  // Once any approval attempt exists, only reconciliation may resolve it.
  if (body.resumeOrderNumber) {
    const saved = await env.DB.prepare('SELECT id, order_number AS orderNumber, product_id AS productId, product_name AS productName, total_amount AS totalAmount, status, metadata_json AS metadataJson, customer_name AS buyerName, customer_email AS buyerEmail, customer_phone AS buyerTel FROM payment_orders WHERE order_number=? AND account_id=?').bind(String(body.resumeOrderNumber).slice(0,80),account.id).first();
    if (!saved) return json({error:'본인의 주문을 찾을 수 없습니다.'},404);
    if (saved.status === 'paid') return json({order:{orderNumber:saved.orderNumber,status:'paid'},alreadyPaid:true});
    if ((account.role !== 'hospital' && !isAdmin) || !['pending_review','awaiting_payment'].includes(saved.status)) return json({error:'다시 결제할 수 없는 주문입니다. 결제 내역을 확인해주세요.'},409);
    const attempt = await env.DB.prepare('SELECT status FROM payment_pg_attempts WHERE order_id=?').bind(saved.id).first();
    if (attempt) return json({error:'승인 요청 이력이 있어 결제창을 다시 열지 않습니다. 중복 결제하지 말고 관리자에게 주문번호를 알려주세요.',code:'PAYMENT_RECONCILIATION_REQUIRED'},409);
    const meta = parseJsonObject(saved.metadataJson) || {};
    const product = Object.hasOwn(paymentProductCatalog,saved.productId) ? paymentProductCatalog[saved.productId] : null;
    if (!product || product.legacy || product.amount !== saved.totalAmount) return json({error:'상품 조건이 변경되었습니다. 관리자에게 기존 주문을 확인해주세요.'},409);
    if (product.type === 'doctor_ad') {
      const content = await env.DB.prepare('SELECT status,payload_json AS payloadJson FROM admin_content_records WHERE id=?').bind(meta.contentRecordId || '').first();
      if (!content || (meta.renewalContentId ? !isAdExposureExpired(parseJsonObject(content.payloadJson)) : content.status !== 'draft')) return json({error:'공고 상태가 변경되었습니다. 마이페이지에서 확인해주세요.'},409);
    }
    // A candidate may withdraw or change disclosure after the first payment window closed.
    if (product.type === 'talent_search' && meta.talentId) {
      const targetId = String(meta.talentId);
      const demo = testTalentDetail(env,targetId);
      const target = demo || (targetId.startsWith('seeker-')
        ? await env.DB.prepare("SELECT r.id FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.id=? AND p.status='active' LIMIT 1").bind(targetId.slice(7)).first()
        : targetId.startsWith('resume-') ? await env.DB.prepare("SELECT id FROM resumes WHERE id=? AND visibility IN ('public','proposal') LIMIT 1").bind(targetId.slice(7)).first() : null);
      const hidden = targetId.startsWith('resume-') && await env.DB.prepare("SELECT id FROM job_seeker_posts WHERE resume_id=? AND status<>'active' LIMIT 1").bind(targetId.slice(7)).first();
      const contact = targetId.startsWith('seeker-') ? await env.DB.prepare('SELECT contact_visibility AS visibility FROM job_seeker_posts WHERE id=?').bind(targetId.slice(7)).first() : null;
      const visibility = (contact?.visibility || demo?.contactVisibility) === 'ticket' ? 'ticket' : 'private';
      if (!target || hidden || (meta.contactVisibilityAtPurchase === 'ticket' && visibility !== 'ticket')) return json({error:'작성자가 공개 범위를 변경했습니다. 인재 목록에서 최신 안내를 확인해주세요.',code:'CONTACT_VISIBILITY_CHANGED'},409);
      if (product.unlockCount === 1 && await findTalentUnlock(env, account.id,targetId)) return json({error:'이미 열람 가능한 인재입니다. 추가 구매 없이 상세를 확인해주세요.'},409);
    }
    try {
      if (!env.INICIS_MID || !env.INICIS_SIGN_KEY) return json({error:'결제 설정을 확인 중입니다.'},503);
      const tax = paymentTax(env,saved.productId,saved.totalAmount);
      if (JSON.stringify(tax) !== JSON.stringify(meta.taxSnapshot)) return json({error:'결제 조건이 변경되었습니다. 관리자에게 기존 주문을 확인해주세요.'},409);
      const inicis = await buildInicisPaymentParams(env,{...saved,amount:saved.totalAmount,channel:meta.paymentChannel || 'pc'});
      return json({order:{id:saved.id,orderNumber:saved.orderNumber,productName:saved.productName,totalAmount:saved.totalAmount,status:saved.status},inicis});
    } catch { return json({error:'결제창을 준비하지 못했습니다. 같은 주문으로 다시 시도해주세요.'},503); }
  }
  // [보안] Object.hasOwn으로 조회해야 한다. 대괄호 조회만 쓰면 'constructor'·'toString' 같은
  // 프로토타입 키가 truthy로 잡혀 !product 가드를 통과하고, product.amount가 undefined가 되어
  // 금액이 NaN→NULL로 저장된다. 그러면 승인 시 0 !== 0 비교가 통과해 '무료 결제'가 성립한다.
  const productId = String(body.productId || '');
  const product = Object.hasOwn(paymentProductCatalog, productId) ? paymentProductCatalog[productId] : null;
  if (!product || typeof product.amount !== 'number') return json({ error:'신청 상품을 확인해주세요.' }, 400);
  if (product.legacy) return json({ error:'현재 판매하지 않는 상품입니다. 메인 광고를 선택해주세요.' }, 400);
  if (product.type === 'doctor_ad' && account.role !== 'hospital' && !isAdmin) return json({ error:'병원 회원만 공고 상품을 신청할 수 있습니다.' }, 403);
  // 관리자는 본인 명의로 구매할 수 있다. 일반 의료인의 구매와 고객 주문 소유권 우회는 허용하지 않는다.
  if (product.type === 'talent_search' && account.role !== 'hospital' && !isAdmin) return json({ error:'인재 열람권은 병원 회원만 구매할 수 있습니다.' }, 403);
  const totalAmount = product.amount;
  let taxSnapshot;
  try { taxSnapshot = paymentTax(env, productId, totalAmount); }
  catch { return json({error:'상품의 결제·세금 설정을 확인 중입니다. 잠시 후 다시 이용해주세요.',code:'PG_TAX_NOT_CONFIGURED'},503); }
  const {supplyAmount, taxAmount} = taxSnapshot;
  const id = crypto.randomUUID();
  const orderNumber = createOrderNumber();
  let customerName = cleanOrderValue(body.customerName);
  let customerEmail = cleanOrderValue(body.customerEmail || identity.email);
  let customerPhone = cleanOrderValue(body.customerPhone);
  const paymentMethod = ['card','transfer'].includes(body.paymentMethod) ? body.paymentMethod : 'card';
  if ((env.PAYMENT_LIVE === 'true' || env.INICIS_MID || env.INICIS_SIGN_KEY) && paymentMethod !== 'card') return json({error:'현재 이니시스 연동은 카드 결제만 지원합니다. 카드 결제를 선택해주세요.',code:'PG_METHOD_UNSUPPORTED'},400);
  const metadata = body.metadata && typeof body.metadata === 'object' ? { ...body.metadata } : {};
  // [보안] 주문과 콘텐츠의 연결 값은 서버만 정한다. 화면에서 보낸 값은 버린다.
  delete metadata.contentRecordId; delete metadata.renewalContentId; delete metadata.exposure;
  let renewalContent = null;
  if (body.renewContentId) {
    if (product.type !== 'doctor_ad') return json({error:'공고 상품을 확인해주세요.'},400);
    renewalContent = await env.DB.prepare("SELECT c.id,c.title,c.payload_json AS payloadJson,o.metadata_json AS metadataJson FROM admin_content_records c JOIN payment_orders o ON json_extract(o.metadata_json,'$.contentRecordId')=c.id WHERE c.id=? AND o.account_id=? AND o.product_id=? AND o.status='paid' ORDER BY o.paid_at DESC LIMIT 1").bind(String(body.renewContentId),account.id,productId).first();
    if (!renewalContent) return json({error:'재노출할 본인 공고를 찾을 수 없습니다.'},404);
    const old = parseJsonObject(renewalContent.payloadJson) || {};
    if (!isAdExposureExpired(old)) return json({error:'노출 기간이 끝난 공고만 재구매할 수 있습니다.'},409);
    const pending = await env.DB.prepare("SELECT id,order_number AS orderNumber FROM payment_orders WHERE account_id=? AND status IN ('pending_review','awaiting_payment') AND json_extract(metadata_json,'$.renewalContentId')=? AND created_at>datetime('now','-30 minutes') LIMIT 1").bind(account.id,renewalContent.id).first();
    if (pending) return json({error:'진행 중인 재구매가 있습니다. 같은 주문의 결과를 확인해주세요.',recoveryOrder:{orderNumber:pending.orderNumber}},409);
    Object.assign(metadata,parseJsonObject(renewalContent.metadataJson) || {},old,{title:renewalContent.title,renewalContentId:renewalContent.id});
    delete metadata.exposure; delete metadata.exposureEnd;
  }

  let adContentRecord = null;
  if (product.type === 'talent_search') {
    const targetId = String(metadata.talentId || '');
    if (targetId) {
      const target = testTalentDetail(env, targetId) || (targetId.startsWith('seeker-')
        ? await env.DB.prepare("SELECT r.id FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.id=? AND p.status='active' LIMIT 1").bind(targetId.slice(7)).first()
        : targetId.startsWith('resume-') ? await env.DB.prepare("SELECT id FROM resumes WHERE id=? AND visibility IN ('public','proposal') LIMIT 1").bind(targetId.slice(7)).first() : null);
      const hiddenLegacyPost = targetId.startsWith('resume-') && await env.DB.prepare("SELECT id FROM job_seeker_posts WHERE resume_id=? AND status<>'active' LIMIT 1").bind(targetId.slice(7)).first();
      if (!target || hiddenLegacyPost) return json({ error:'현재 열람할 수 없는 구직 정보입니다. 인재 목록에서 다시 선택해주세요.' }, 400);
      const contactPost = targetId.startsWith('seeker-') ? await env.DB.prepare('SELECT contact_visibility AS visibility FROM job_seeker_posts WHERE id=?').bind(targetId.slice(7)).first() : null;
      metadata.contactVisibilityAtPurchase = (contactPost?.visibility || testTalentDetail(env,targetId)?.contactVisibility) === 'ticket' ? 'ticket' : 'private';
      if (body.contactVisibilityAtCheckout === 'ticket' && metadata.contactVisibilityAtPurchase === 'private') return json({error:'작성자가 연락처를 비공개로 변경했습니다. 결제 안내를 다시 확인해주세요.',code:'CONTACT_VISIBILITY_CHANGED'},409);
      if (product.unlockCount === 1 && await findTalentUnlock(env, account.id,targetId)) return json({ error:'이미 열람 가능한 인재입니다. 추가 구매 없이 상세를 확인해주세요.' },409);
    }
    // 열람권 결제자 정보는 요청 본문을 신뢰하지 않고 회원가입 때 저장한 병원 원본으로 고정한다.
    // 개발자도구로 readonly를 해제하거나 API를 직접 호출해도 다른 병원명·연락처를 저장할 수 없다.
    try {
      const linked = await env.DB.batch([
        env.DB.prepare('SELECT display_name AS managerName, phone, organization FROM member_profiles WHERE account_id=? LIMIT 1').bind(account.id),
        env.DB.prepare('SELECT hospital_name AS hospitalName FROM hospital_verification_requests WHERE account_id=? ORDER BY submitted_at DESC LIMIT 1').bind(account.id),
      ]);
      const member = linked[0]?.results?.[0] || {};
      const hospital = linked[1]?.results?.[0] || {};
      customerName = cleanOrderValue(isAdmin ? member.managerName : hospital.hospitalName || member.organization);
      customerEmail = cleanOrderValue(identity.email);
      customerPhone = cleanOrderValue(member.phone);
      metadata.accountProfileLinked = true;
      metadata.hospital = isAdmin ? '' : customerName;
      metadata.adminPurchase = isAdmin;
      metadata.manager = cleanOrderValue(member.managerName);
      if (!customerName || !customerEmail || !customerPhone) return json({ error:'결제자 이름·연락처를 확인할 수 없습니다. 마이페이지 회원정보를 저장해주세요.' }, 400);
    } catch {
      return json({ error:'병원 회원가입 정보를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.' }, 503);
    }
  }
  if (product.type === 'doctor_ad') {
    // 공고 폼 자동입력에만 의존하지 않고, 로그인한 병원의 승인 정보를 서버에서도
    // 빈 필드에 보완한다. 오래 열린 화면이나 직접 API 요청에서도 가입정보 연결이 유지된다.
    try {
      const linked = await env.DB.batch([
        env.DB.prepare('SELECT display_name AS name, phone, organization FROM member_profiles WHERE account_id=? LIMIT 1').bind(account.id),
        env.DB.prepare('SELECT hospital_name AS hospitalName, representative_name AS representativeName, business_number AS businessNumber, address FROM hospital_verification_requests WHERE account_id=? ORDER BY submitted_at DESC LIMIT 1').bind(account.id),
      ]);
      const member = linked[0]?.results?.[0] || {};
      const hospital = linked[1]?.results?.[0] || {};
      metadata.hospital = isAdmin ? cleanOrderValue(metadata.hospital || member.organization) : hospital.hospitalName || member.organization || '';
      metadata.manager = member.name || '';
      metadata.phone = member.phone || '';
      metadata.email = identity.email || '';
      metadata.address ||= hospital.address || '';
      metadata.representative = hospital.representativeName || '';
      metadata.businessNumber = hospital.businessNumber || '';
      metadata.accountProfileLinked = true;
      customerName = metadata.manager;
      customerEmail = metadata.email;
      customerPhone = metadata.phone;
    } catch {}
    if (isAdmin && !metadata.hospital) return json({ error:'공고에 표시할 병원·기관명을 입력해주세요.' },400);
    try { await ensureAdminConsoleSchema(env); } catch { return json({ error:'공고 데이터 저장소를 사용할 수 없습니다.' }, 503); }
    adContentRecord = adOrderContentRecord({ id, orderNumber, productId, productName:product.name, metadata, ownerEmail:identityPrincipal(identity) });
    if (renewalContent) adContentRecord.id = renewalContent.id;
    metadata.contentRecordId = adContentRecord.id;
  }
  // Reserved server snapshot: ignore any client-supplied tax policy or amounts.
  metadata.taxSnapshot = taxSnapshot;
  const paymentChannel = body.paymentChannel === 'mobile' || /Android|iPhone|iPad|iPod|Mobile/i.test(request.headers.get('user-agent') || '') ? 'mobile' : 'pc';
  metadata.paymentChannel = paymentChannel;
  let inicis;
  try {
    if ((env.PAYMENT_LIVE === 'true' || env.INICIS_MID || env.INICIS_SIGN_KEY) && !(env.INICIS_MID && env.INICIS_SIGN_KEY)) throw new Error('PG_NOT_CONFIGURED');
    inicis = await buildInicisPaymentParams(env, {channel:paymentChannel, productId, orderNumber, amount:totalAmount, productName:product.name, buyerName:customerName || identity.email, buyerEmail:customerEmail, buyerTel:customerPhone});
  } catch { return json({error:'결제 설정을 확인 중입니다. 잠시 후 다시 이용해주세요.',code:'PG_NOT_CONFIGURED'},503); }
  const metadataJson = JSON.stringify(metadata);
  if (metadataJson.length > 11000) return json({ error:'공고 내용이 너무 깁니다. 내용을 줄여주세요.' }, 413);
  const storedProductType = await paymentStorageType(env, product);
  const orderStatements = [
    consentEvent(env, account.id, 'checkout', id),
    env.DB.prepare("INSERT INTO payment_orders (id, order_number, account_id, product_type, product_id, product_name, supply_amount, tax_amount, total_amount, payment_method, customer_name, customer_email, customer_phone, metadata_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, orderNumber, account.id, storedProductType, String(body.productId), product.name, supplyAmount, taxAmount, totalAmount, paymentMethod, customerName, customerEmail, customerPhone, metadataJson),
    env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, to_status, detail_json) VALUES (?, ?, ?, 'order_created', 'awaiting_payment', ?)").bind(crypto.randomUUID(), id, identityPrincipal(identity), JSON.stringify({ productId:body.productId, paymentMethod }))
  ];
  if (adContentRecord) {
    orderStatements.push(
      insertAdOrderContentStatement(env, adContentRecord),
      env.DB.prepare("INSERT INTO member_activity (id, account_id, event_type, title, detail) VALUES (?, ?, 'job_submission', '채용공고 결제를 시작했습니다.', ?)").bind(crypto.randomUUID(), account.id, (adContentRecord.title + ' · ' + orderNumber).slice(0,300))
    );
  }
  if (renewalContent) orderStatements.unshift(
    env.DB.prepare("DELETE FROM ad_renewal_reservations WHERE content_id=? AND (expires_at<=datetime('now') OR EXISTS (SELECT 1 FROM payment_orders o WHERE o.id=ad_renewal_reservations.order_id AND o.status NOT IN ('pending_review','awaiting_payment')))").bind(renewalContent.id),
    env.DB.prepare("INSERT INTO ad_renewal_reservations(content_id,order_id,expires_at) VALUES (?,?,datetime('now','+30 minutes'))").bind(renewalContent.id,id)
  );
  try { await env.DB.batch(orderStatements); }
  catch(error) {
    if (renewalContent) {
      const pending = await env.DB.prepare("SELECT o.order_number AS orderNumber FROM ad_renewal_reservations r JOIN payment_orders o ON o.id=r.order_id WHERE r.content_id=? AND o.account_id=? AND o.status IN ('pending_review','awaiting_payment') LIMIT 1").bind(renewalContent.id,account.id).first();
      if(pending) return json({error:'진행 중인 재구매의 결과를 확인해주세요.',recoveryOrder:pending},409);
    }
    return json({error:'주문을 저장하지 못했습니다. 잠시 후 다시 시도해주세요.'},503);
  }
  // 이니시스 웹표준결제 파라미터(키 설정 시). 결제창은 이 값으로 호출한다.
  return json({ order:{ id, orderNumber, productName:product.name, totalAmount, status:'awaiting_payment', contentRecordId:adContentRecord?.id || '' }, inicis }, 201);
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,'0')).join('');
}
// 이니시스 웹표준결제 요청 파라미터·서명 생성. MID/signKey 미설정 시 configured:false.
async function buildInicisPaymentParams(env, order) {
  return inicisRequestParams(env, order);
}
// 이니시스 결제창 리턴 → 서버가 최종 승인요청·금액검증 후 주문을 paid 처리한다.
// INICIS 키 미설정 시: 결제 흐름을 시뮬레이션하는 테스트(가상) 모드로 동작한다.
// (DB 저장·paid 처리·거래기록은 실제로 작동. 실제 카드 청구만 없음.)
async function paymentApproveApi(request, env) {
  if (request.method !== 'POST') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const inicisReady = Boolean(env.INICIS_MID && env.INICIS_SIGN_KEY);
  // 안전장치: 실결제 의도(PAYMENT_LIVE=true)인데 키가 불완전하면 '무료 승인'을 막고 명시적으로 실패시킨다.
  // (프로덕션에서 키 누락/오타로 전 주문이 무료 통과되는 사고 방지)
  if ((env.PAYMENT_LIVE === 'true' || env.INICIS_MID || env.INICIS_SIGN_KEY) && !inicisReady) {
    return json({ error:'결제 설정이 완료되지 않았습니다. 잠시 후 다시 시도해 주세요.', code:'PG_NOT_CONFIGURED' }, 503);
  }
  const testMode = !inicisReady;
  const fromPgForm = (request.headers.get('content-type') || '').includes('application/x-www-form-urlencoded');
  if ((!fromPgForm || testMode) && !sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  if (!testMode && !['test','live'].includes(env.INICIS_ENV)) return json({error:'결제 환경 설정을 확인해주세요.'},503);
  try { await ensureCommerceSchema(env); } catch { return json({ error:'결제 저장소를 사용할 수 없습니다.' }, 503); }
  let body;
  try {
    if (fromPgForm) {
      const pairs = new URLSearchParams(new TextDecoder().decode(await readLimitedBody(request,65536)));
      body = Object.create(null);
      for (const [name,value] of pairs) {
        if (Object.hasOwn(body,name)) throw new Error('DUPLICATE_PAYMENT_FIELD');
        body[name] = value;
      }
    } else body = await readRequestObject(request);
  } catch (error) { return json({ error:'결제 결과를 확인할 수 없습니다.' }, error instanceof RangeError ? 413 : 400); }
  // 브라우저가 직접 이동해 온 경우(PG 리턴)에는 JSON이 아니라 결과 페이지로 보내야 한다.
  // (그렇지 않으면 사용자 화면에 JSON 원문이 그대로 노출된다)
  const siteOrigin = env.SITE_ORIGIN || new URL(request.url).origin;
  const pgRedirect = (status, orderNumber, message) => Response.redirect(
    siteOrigin + '/mypage?payment=' + encodeURIComponent(status)
    + (orderNumber ? '&order=' + encodeURIComponent(orderNumber) : '')
    + (message ? '&message=' + encodeURIComponent(message) : ''),
    303
  );
  const resultCode = String(body.resultCode || body.P_STATUS || '');
  const authToken = String(body.authToken || '');
  const authUrl = String(body.authUrl || '');
  const mobileReturn = Object.hasOwn(body,'P_STATUS');
  let mobileState = null;
  if (mobileReturn && !testMode) {
    try { mobileState = inicisMobileReturn(body); } catch { return json({error:'유효한 모바일 결제 요청이 필요합니다.'},403); }
  }
  const oid = mobileState?.oid || String(body.orderNumber || body.oid || body.P_OID || '');
  if (!oid) return json({ error:'주문번호가 없습니다.' }, 400);
  const order = await env.DB.prepare('SELECT id, account_id AS accountId, total_amount AS totalAmount, status, product_id AS productId, product_type AS productType, metadata_json AS metadataJson FROM payment_orders WHERE order_number = ?').bind(oid).first();
  if (!order) return json({ error:'주문을 찾을 수 없습니다.' }, 404);
  // Cross-site PG returns cannot rely on SameSite login cookies. Bind them to the original server-signed order.
  const returnState = mobileState?.state || String(body.merchantData || '');
  const orderChannel = parseJsonObject(order.metadataJson)?.paymentChannel || 'pc';
  if (!testMode && !(body.checkOnly === true && !fromPgForm) && (mobileReturn ? orderChannel !== 'mobile' : orderChannel !== 'pc')) return json({error:'결제 요청 방식이 일치하지 않습니다.'},403);
  if (!testMode && fromPgForm && !await verifyInicisState(env, {orderNumber:oid, amount:order.totalAmount}, returnState)) return json({error:'결제 요청의 유효기간 또는 인증 정보를 확인해주세요.'},403);
  if (Object.hasOwn(testTalentDetails, String(parseJsonObject(order.metadataJson)?.talentId || '')) && !testTalentDetail(env, String(parseJsonObject(order.metadataJson)?.talentId || ''))) return json({ error:'예시 이력서는 가상 결제 테스트에서만 열람할 수 있습니다.' },400);
  // [보안] 주문 소유자 본인만 승인할 수 있다. 예전에는 주문번호만 알면
  // 누구나(비로그인 포함) 승인을 호출할 수 있었다.
  //
  // 검증을 건너뛰는 경우는 '실제 이니시스 서명 검증이 뒤따르는 PG 폼 리턴'뿐이다.
  // testMode(키 미설정)에서는 뒤에 검증할 서명이 없어 그대로 paid 처리되므로,
  // 폼 형식으로 보내 fromPgForm=true를 만들면 인증을 우회할 수 있다.
  // → 그래서 testMode에서는 폼 리턴이라도 반드시 소유자 확인을 요구한다.
  const skipOwnerCheck = fromPgForm && !testMode;
  if (!skipOwnerCheck) {
    // 폼 리턴(브라우저 이동)이면 JSON 대신 결과 페이지로 보내야 화면이 깨지지 않는다.
    const denyOwner = (message, status) => fromPgForm ? pgRedirect('failed', oid, message) : json({ error:message }, status);
    const approver = await authenticatedUser(request, env);
    if (!approver) return denyOwner('로그인이 필요합니다.', 401);
    if (!env.ACCOUNT_HASH_SECRET || String(env.ACCOUNT_HASH_SECRET).length < 32) {
      return denyOwner('결제 처리를 완료할 수 없습니다.', 503);
    }
    const approverKey = identityKey(approver);
    const approverAccount = await env.DB.prepare('SELECT id FROM accounts WHERE user_key = ?').bind(approverKey).first();
    if (!approverAccount || approverAccount.id !== order.accountId) {
      return denyOwner('해당 주문을 승인할 권한이 없습니다.', 403);
    }
  }
  if (['cancelled','refunded','partially_refunded'].includes(order.status)) return json({ approved:false, error:'취소 또는 환불된 주문은 다시 승인할 수 없습니다.' }, 409);
  // 결제 완료 시 광고 상품이면 노출기간(시작~종료)을 metadata에 기록해 마이페이지·관리자에서 표시.
  const buildExposureMeta = (base) => {
    const product = paymentProductCatalog[String(order.productId || '')];
    const meta = { ...(parseJsonObject(base) || {}) };
    if (product?.exposureDays) {
      meta.exposure = buildExposureWindow(product.exposureDays);
    }
    return JSON.stringify(meta);
  };
  // 인재 열람권 상품이면 결제 병원에 열람 권한을 기록한다(주문 metadata의 talentId 대상).
  const recordTalentUnlock = async () => {
    const product = paymentProductCatalog[String(order.productId || '')];
    if (product?.type !== 'talent_search') return;
    const meta = parseJsonObject(order.metadataJson) || {};
    const talentId = String(meta.talentId || '');
    const unlockCount = Math.max(1, Number(product.unlockCount) || 1);
    try {
      await ensureMemberCenterSchema(env); await ensureTalentCreditSchema(env);
      const existingPool = await env.DB.prepare('SELECT id FROM talent_credit_pools WHERE order_id=? LIMIT 1').bind(order.id).first();
      if (existingPool) return;
      const creditOrder = () => env.DB.prepare("INSERT INTO talent_credit_pools (id, hospital_account_id, order_id, total_credits, used_credits, expires_at) SELECT ?, ?, ?, ?, 0, ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id=? AND status='paid') AND NOT EXISTS (SELECT 1 FROM payment_refunds WHERE order_id=? AND status='processing') ON CONFLICT(order_id) DO NOTHING").bind(crypto.randomUUID(), order.accountId, order.id, unlockCount, null, order.id, order.id).run();
      if (unlockCount > 1 || !talentId) { await creditOrder(); return; }
      const existing = await findTalentUnlock(env, order.accountId,talentId);
      if (existing?.orderId === order.id) return;
      const demo = testTalentDetail(env, talentId);
      const target = demo || (talentId.startsWith('seeker-')
        ? await env.DB.prepare("SELECT r.id FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.id=? AND p.status='active' LIMIT 1").bind(talentId.slice(7)).first()
        : talentId.startsWith('resume-') ? await env.DB.prepare("SELECT id FROM resumes WHERE id=? AND visibility IN ('public','proposal') LIMIT 1").bind(talentId.slice(7)).first() : null);
      // If the candidate disappeared or another purchase already opened it, preserve one usable credit.
      const hiddenLegacyPost = talentId.startsWith('resume-') && await env.DB.prepare("SELECT id FROM job_seeker_posts WHERE resume_id=? AND status<>'active' LIMIT 1").bind(talentId.slice(7)).first();
      if (existing || !target || hiddenLegacyPost) { await creditOrder(); return; }
      const grant = await env.DB.prepare("INSERT OR IGNORE INTO talent_unlocks (id, hospital_account_id, talent_id, order_id, expires_at) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM payment_orders WHERE id=? AND status='paid') AND NOT EXISTS (SELECT 1 FROM payment_refunds WHERE order_id=? AND status='processing') AND (?=1 OR EXISTS (SELECT 1 FROM resumes r WHERE r.id=? AND ((?=1 AND r.visibility IN ('public','proposal') AND NOT EXISTS (SELECT 1 FROM job_seeker_posts hidden WHERE hidden.resume_id=r.id AND hidden.status<>'active')) OR EXISTS (SELECT 1 FROM job_seeker_posts p WHERE p.id=? AND p.resume_id=r.id AND p.account_id=r.account_id AND p.status='active')))) AND NOT EXISTS (SELECT 1 FROM talent_unlocks existing WHERE existing.hospital_account_id=? AND " + talentKeyExpression('existing.talent_id') + "=?)").bind(crypto.randomUUID(),order.accountId,talentId,order.id,null,order.id,order.id,demo?1:0,target.id || '',talentId.startsWith('resume-')?1:0,talentId.startsWith('seeker-')?talentId.slice(7):'',order.accountId,target.id ? 'resume-' + target.id : talentId).run();
      if (!runChanges(grant)) {
        const winner = await findTalentUnlock(env, order.accountId,talentId);
        if (winner?.orderId !== order.id) await creditOrder();
      }
    } catch (error) {
      try { await env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, to_status, detail_json) VALUES (?, ?, 'system', 'talent_unlock_failed', 'paid', ?)").bind(crypto.randomUUID(),order.id,JSON.stringify({talentId,unlockCount,message:String(error?.message || error).slice(0,300)})).run(); } catch {}
      throw error;
    }
  };
  const fulfillOrder = async metadataJson => {
    const current = await env.DB.prepare('SELECT status FROM payment_orders WHERE id=?').bind(order.id).first();
    if (current?.status !== 'paid') return json({approved:false,status:current?.status || 'unknown',error:'주문 상태가 변경됐습니다. 결제 내역을 새로 확인해주세요.'},409);
    try { await publishAdOrderContent(env, order, metadataJson); await recordTalentUnlock(); return null; }
    catch { return json({ approved:false, status:'paid', orderNumber:oid, fulfillmentPending:true, error:'결제는 처리됐지만 서비스 반영이 지연되고 있습니다. 추가 결제 없이 같은 주문으로 다시 확인해주세요.' }, 503); }
  };
  if (order.status === 'paid') {
    const pending = await fulfillOrder(order.metadataJson);
    if (pending) return fromPgForm ? pgRedirect('pending',oid,'주문 상태와 서비스 반영을 확인 중입니다. 다시 결제하지 마세요.') : pending;
    if (fromPgForm) return pgRedirect('paid', oid, '');
    return json({ approved:true, status:'paid', orderNumber:oid, duplicated:true, testMode });
  }
  // 본인 주문의 상태 조회는 PG 인증/승인 요청과 분리한다. 테스트 모드에서도
  // 조회 버튼으로 가상 승인이 실행되지 않으며, 승인 시도 이력은 그대로 보존한다.
  if (!fromPgForm && body.checkOnly === true) {
    const attempted = await env.DB.prepare('SELECT status FROM payment_pg_attempts WHERE order_id=?').bind(order.id).first();
    const canResume = !attempted && ['pending_review','awaiting_payment'].includes(order.status);
    return json({approved:false,status:order.status,orderNumber:oid,canResume,
      message:canResume ? '아직 결제가 완료되지 않았습니다. 같은 주문의 결제창을 다시 열어 진행해주세요.'
        : '결제 결과를 확인 중이거나 재개할 수 없는 주문입니다. 추가 결제 없이 결제 내역을 확인해주세요.'});
  }
  // 재구매 주문은 승인 직전에 다시 확인한다. 같은 공고의 다른 재구매가 먼저 결제돼
  // 이미 다시 노출 중이면 PG 승인을 요청하지 않는다(중복 결제 방지).
  const renewalTargetId = String(parseJsonObject(order.metadataJson)?.renewalContentId || '');
  if (renewalTargetId) {
    const renewalTarget = await env.DB.prepare('SELECT payload_json AS payloadJson FROM admin_content_records WHERE id=?').bind(renewalTargetId).first();
    const otherPaid = await env.DB.prepare("SELECT 1 AS found FROM payment_orders p WHERE p.id<>? AND p.account_id=? AND p.status IN ('paid','partially_refunded') AND json_extract(p.metadata_json,'$.renewalContentId')=? AND p.paid_at>=(SELECT created_at FROM payment_orders WHERE id=?) LIMIT 1").bind(order.id,order.accountId,renewalTargetId,order.id).first();
    if (otherPaid || (renewalTarget && !isAdExposureExpired(parseJsonObject(renewalTarget.payloadJson) || {}))) {
      const duplicateMessage = '이 공고는 이미 다른 주문으로 재구매가 완료됐습니다. 추가 결제 없이 결제 내역을 확인해주세요.';
      return fromPgForm ? pgRedirect('failed', oid, duplicateMessage) : json({ approved:false, status:order.status, orderNumber:oid, error:duplicateMessage }, 409);
    }
  }
  // Batch is atomic: changes() gates capture/event inserts on the single winning status update.
  const captureOrder = async (provider, tid, metadataJson) => {
    await env.DB.batch([
      env.DB.prepare("UPDATE payment_orders SET status='paid', payment_method='card', paid_at=CURRENT_TIMESTAMP, metadata_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('pending_review','awaiting_payment','failed')").bind(metadataJson, order.id),
      env.DB.prepare("INSERT INTO payment_transactions (id, order_id, transaction_type, provider, provider_transaction_id, amount, status, processed_at) SELECT ?, ?, 'capture', ?, ?, ?, 'succeeded', CURRENT_TIMESTAMP WHERE changes()=1").bind(crypto.randomUUID(), order.id, provider, tid, Number(order.totalAmount)),
      env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, to_status, detail_json) SELECT ?, ?, ?, 'payment_approved', 'paid', ? WHERE changes()=1").bind(crypto.randomUUID(), order.id, provider, JSON.stringify({tid,oid,testMode:provider==='test'})),
      env.DB.prepare("UPDATE payment_pg_attempts SET status='captured', updated_at=CURRENT_TIMESTAMP WHERE order_id=? AND EXISTS (SELECT 1 FROM payment_transactions WHERE order_id=? AND provider='inicis' AND provider_transaction_id=? AND transaction_type='capture' AND status='succeeded')").bind(order.id,order.id,tid)
    ]);
    return env.DB.prepare('SELECT status, metadata_json AS metadataJson FROM payment_orders WHERE id=?').bind(order.id).first();
  };
  // === 테스트(가상) 결제 모드: 실제 이니시스 없이 승인 성공 처리 ===
  if (testMode) {
    const tid = 'TEST-' + Date.now().toString(36).toUpperCase();
    const approvedMetadataJson = buildExposureMeta(order.metadataJson);
    const committed = await captureOrder('test', tid, approvedMetadataJson);
    if (committed?.status !== 'paid') return json({ approved:false, error:'주문 상태가 변경되어 승인할 수 없습니다.' }, 409);
    const pending = await fulfillOrder(committed.metadataJson);
    if (pending) return pending;
    if (fromPgForm) return pgRedirect('paid', oid, '');
    return json({ approved:true, status:'paid', orderNumber:oid, tid, testMode:true, message:'테스트 결제가 완료되었습니다(실제 청구 없음).' });
  }
  if (resultCode && resultCode !== (mobileReturn ? '00' : '0000')) {
    if (fromPgForm) return pgRedirect('failed', oid, '결제 인증이 취소되었거나 실패했습니다.');
    return json({approved:false, status:'failed'},400);
  }
  if (!await verifyInicisState(env, {orderNumber:oid, amount:order.totalAmount}, returnState)) return json({error:'유효한 결제 요청이 필요합니다.'},403);
  let outcome;
  try {
    const approvedMetadataJson = buildExposureMeta(order.metadataJson);
    outcome = await (mobileReturn ? processInicisMobileApproval : processInicisApproval)(env, {id:order.id, orderNumber:oid, amount:order.totalAmount}, body, async tid => {
      const committed = await captureOrder('inicis', tid, approvedMetadataJson);
      if (committed?.status !== 'paid') throw new Error('CAPTURE_NOT_COMMITTED');
    });
  } catch {
    return fromPgForm ? pgRedirect('failed', oid, '결제 인증 정보를 확인할 수 없습니다.') : json({approved:false,error:'결제 인증 정보를 확인할 수 없습니다.'},400);
  }
  if (outcome.status !== 'paid') {
    const uncertain = ['review','pending'].includes(outcome.status);
    const message = uncertain ? '결제 결과를 확인 중입니다. 다시 결제하지 말고 주문 내역을 확인해주세요.' : outcome.status === 'net_cancelled' ? '결제가 취소되었습니다. 주문 내역을 확인해주세요.' : '결제가 승인되지 않았습니다.';
    if (fromPgForm) return pgRedirect(uncertain ? 'pending' : 'failed', oid, message);
    return json({approved:false, status:outcome.status, message, reconciliationRequired:uncertain},uncertain ? 409 : 400);
  }
  const committed = await env.DB.prepare('SELECT metadata_json AS metadataJson FROM payment_orders WHERE id=?').bind(order.id).first();
  const pending = await fulfillOrder(committed.metadataJson);
  if (pending) return fromPgForm ? pgRedirect('pending',oid,'결제는 완료됐으며 서비스 반영을 확인 중입니다. 다시 결제하지 마세요.') : pending;
  if (fromPgForm) return pgRedirect('paid', oid, '');
  return json({approved:true,status:'paid',orderNumber:oid,tid:outcome.tid});
}
async function recruitmentCrmApi(request, env, pathname) {
  const admin = await adminIdentity(request, env);
  if (!admin) return json({ error:'관리자 권한이 필요합니다.' }, 401);
  if (request.method !== 'GET') return json({ error:'채용 CRM 기록은 조회 전용입니다.' }, 405);
  try { await ensureRecruitmentCrmSchema(env); } catch { return json({ error:'채용 CRM 저장소를 사용할 수 없습니다.' }, 503); }
  if (request.method === 'GET' && pathname === '/api/recruitment-crm') {
    const result = await env.DB.prepare("SELECT c.id, c.consultation_id AS consultationId, c.hospital_name AS hospitalName, c.specialty, c.position_title AS positionTitle, c.stage, c.assigned_recruiter AS assignedRecruiter, c.success_fee_terms AS successFeeTerms, c.estimated_fee AS estimatedFee, c.next_action AS nextAction, c.billing_status AS billingStatus, c.hired_at AS hiredAt, c.created_at AS createdAt, c.updated_at AS updatedAt, COUNT(s.id) AS candidateCount FROM recruitment_cases c LEFT JOIN candidate_submissions s ON s.case_id = c.id GROUP BY c.id ORDER BY c.updated_at DESC LIMIT 300").all();
    await env.DB.prepare('INSERT INTO access_audit_logs (id, actor_key, action, metadata_json) VALUES (?, ?, ?, ?)').bind(crypto.randomUUID(), admin.email, 'crm_list_view', JSON.stringify({ count:(result.results || []).length })).run();
    return json({ admin, cases:result.results || [] });
  }
  if (request.method === 'POST' && pathname === '/api/recruitment-crm') {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해 주세요.' }, 400); }
    const hospitalName = typeof body.hospitalName === 'string' ? body.hospitalName.trim().slice(0,160) : '';
    if (!hospitalName) return json({ error:'병원명을 입력해 주세요.' }, 400);
    const id = 'CASE-' + Date.now().toString(36).toUpperCase() + crypto.randomUUID().slice(0,4).toUpperCase();
    await env.DB.prepare('INSERT INTO recruitment_cases (id, hospital_name, specialty, position_title, assigned_recruiter, success_fee_terms, estimated_fee, next_action) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, hospitalName, String(body.specialty || '').slice(0,120), String(body.positionTitle || '').slice(0,180), String(body.assignedRecruiter || '').slice(0,120), String(body.successFeeTerms || '').slice(0,500), Math.max(0, Number(body.estimatedFee) || 0), String(body.nextAction || '병원 채용조건 확인').slice(0,300)).run();
    await env.DB.prepare('INSERT INTO access_audit_logs (id, actor_key, action, subject_ref, case_id) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), admin.email, 'crm_case_create', hospitalName, id).run();
    return json({ id, created:true }, 201);
  }
  const match = pathname.match(/^\\/api\\/recruitment-crm\\/([^\\/]+)$/);
  if (request.method === 'PATCH' && match) {
    if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
    let body; try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해 주세요.' }, 400); }
    const allowedStages = ['new_request','condition_review','candidate_search','candidate_consent','hospital_submitted','interview','negotiation','hired','closed'];
    if (!allowedStages.includes(body.stage)) return json({ error:'채용 단계를 확인해 주세요.' }, 400);
    const id = decodeURIComponent(match[1]);
    const hiredAt = body.stage === 'hired' ? new Date().toISOString() : null;
    await env.DB.prepare('UPDATE recruitment_cases SET stage = ?, assigned_recruiter = ?, hired_at = COALESCE(?, hired_at), updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(body.stage, String(body.assignedRecruiter || '').slice(0,120), hiredAt, id).run();
    await env.DB.prepare('INSERT INTO access_audit_logs (id, actor_key, action, subject_ref, case_id, metadata_json) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), admin.email, 'crm_stage_update', body.stage, id, JSON.stringify({ stage:body.stage })).run();
    return json({ updated:true });
  }
  return json({ error:'지원하지 않는 요청입니다.' }, 405);
}
// 관리자용: 인재 이력서 열람 감사. 병원별 열람량과 차단·폭주 경고를 확인해 정보 빼가기를 탐지.
async function talentAccessAuditApi(request, env) {
  if (request.method !== 'GET') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const admin = await adminIdentity(request, env);
  if (!admin) return json({ error:'관리자 권한이 필요합니다.' }, 401);
  try { await ensureRecruitmentCrmSchema(env); } catch { return json({ admin, viewers:[], alerts:[], recent:[] }); }
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  // 병원(actor)별 최근 24시간 열람 통계.
  const viewers = await env.DB.prepare("SELECT actor_key AS viewer, COUNT(DISTINCT subject_ref) AS candidates, COUNT(*) AS views, MAX(created_at) AS lastAt FROM access_audit_logs WHERE action = 'talent_unlock_view' AND created_at >= ? GROUP BY actor_key ORDER BY candidates DESC LIMIT 100").bind(dayAgo).all();
  // 차단·폭주 경고(최근 7일).
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
  const alerts = await env.DB.prepare("SELECT actor_key AS viewer, action, subject_ref AS subject, metadata_json AS metaJson, created_at AS at FROM access_audit_logs WHERE action IN ('talent_unlock_blocked','talent_unlock_burst') AND created_at >= ? ORDER BY created_at DESC LIMIT 100").bind(weekAgo).all();
  const recent = await env.DB.prepare("SELECT actor_key AS viewer, subject_ref AS subject, created_at AS at FROM access_audit_logs WHERE action = 'talent_unlock_view' ORDER BY created_at DESC LIMIT 50").all();
  return json({
    admin,
    viewers: viewers.results || [],
    alerts: (alerts.results || []).map(a => { const { metaJson, ...rest } = a; return { ...rest, meta: parseJsonObject(metaJson) }; }),
    recent: recent.results || []
  });
}
const adminSettingKeys = ['siteName','supportPhone','supportEmail','announcement','maintenanceMode'];
const adminFeatureKeys = ['doctorRecruitment','talentSearch','resumeRegistration','medicalStaffHub','paidCareerService','adRegistration'];
const adminCategoryGroups = ['doctor_specialty','region','medical_role'];
async function writeAdminAudit(env, admin, action, subject, payload) {
  await env.DB.prepare('INSERT INTO admin_audit_logs (id, actor_email, action, subject, payload_json) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), admin.email, action, subject || '', JSON.stringify(payload || {})).run();
}
// 환불(전액) 시 해당 주문으로 부여된 열람 권한을 전부 회수하는 SQL 문 목록을 만든다.
// 단건 열람권은 order_id=결제주문id 로 저장되지만, 팩 열람권은 크레딧 풀에서 소모되며
// order_id=풀id 로 저장되므로 결제주문id만 지우면 팩 환불 시 권한이 남는다(무료 영구 열람).
// → 풀을 먼저 찾아 그 풀에서 발급된 열람권까지 함께 지우고, 풀도 소진 처리한다.
function talentRevokeStatementsForOrder(env, orderId) {
  return [
    // 1) 단건: 결제주문에 직접 묶인 열람권 삭제.
    env.DB.prepare("DELETE FROM talent_unlocks WHERE order_id=?").bind(orderId),
    // 2) 팩: 이 결제주문의 크레딧 풀에서 발급된 열람권 삭제(풀 id로 저장돼 있음).
    env.DB.prepare("DELETE FROM talent_unlocks WHERE order_id IN (SELECT id FROM talent_credit_pools WHERE order_id=?)").bind(orderId),
    // 3) 팩: 남은 크레딧을 소진 처리해 더 못 쓰게 한다(기록은 남김).
    env.DB.prepare("UPDATE talent_credit_pools SET used_credits=total_credits WHERE order_id=?").bind(orderId)
  ];
}
async function seedAdminConsole(env) {
  return initializeDbOnce(env.DB, 'admin-console-defaults-v1', () => seedAdminConsoleDefaults(env));
}
async function seedAdminConsoleDefaults(env) {
  const initialized = await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key='migration_medical_staff_hub_v1'").first();
  if (initialized?.setting_value === 'completed') return;
  const categories = [
    ['doctor_specialty','한의사','korean-medicine',5], ['doctor_specialty','내과','internal-medicine',10], ['doctor_specialty','외과','general-surgery',20],
    ['doctor_specialty','정형외과','orthopedics',30], ['doctor_specialty','신경외과','neurosurgery',40],
    ['doctor_specialty','소아청소년과','pediatrics',50], ['doctor_specialty','산부인과','obstetrics-gynecology',60],
    ['doctor_specialty','가정의학과','family-medicine',70], ['doctor_specialty','영상의학과','radiology',80],
    ['doctor_specialty','마취통증의학과','anesthesiology',90], ['doctor_specialty','정신건강의학과','psychiatry',100],
    ['doctor_specialty','피부과','dermatology',110], ['doctor_specialty','성형외과','plastic-surgery',120],
    ['doctor_specialty','안과','ophthalmology',130], ['doctor_specialty','이비인후과','otolaryngology',140],
    ['doctor_specialty','비뇨의학과','urology',150], ['doctor_specialty','재활의학과','rehabilitation-medicine',160],
    ['doctor_specialty','응급의학과','emergency-medicine',170], ['doctor_specialty','신경과','neurology',180],
    ['doctor_specialty','진단검사의학과','laboratory-medicine',190], ['doctor_specialty','병리과','pathology',200],
    ['doctor_specialty','심장혈관흉부외과','cardiothoracic-surgery',210], ['doctor_specialty','직업환경의학과','occupational-medicine',220],
    ['doctor_specialty','핵의학과','nuclear-medicine',230], ['doctor_specialty','예방의학과','preventive-medicine',240],
    ['region','서울','seoul',10], ['region','경기','gyeonggi',20], ['region','인천','incheon',30],
    ['region','부산','busan',40], ['region','대구','daegu',50], ['region','대전','daejeon',60],
    ['region','광주','gwangju',70], ['region','울산','ulsan',80], ['region','세종','sejong',90],
    ['region','강원','gangwon',100], ['region','충북','chungbuk',110], ['region','충남','chungnam',120],
    ['region','전북','jeonbuk',130], ['region','전남','jeonnam',140], ['region','경북','gyeongbuk',150],
    ['region','경남','gyeongnam',160], ['region','제주','jeju',170],
    ['medical_role','간호사','nurse',10], ['medical_role','간호조무사','nursing-assistant',20],
    ['medical_role','방사선사','radiologic-technologist',30], ['medical_role','임상병리사','clinical-laboratory-technologist',40],
    ['medical_role','물리치료사','physical-therapist',50], ['medical_role','작업치료사','occupational-therapist',60],
    ['medical_role','치과위생사','dental-hygienist',70], ['medical_role','약사','pharmacist',80],
    ['medical_role','응급구조사','emergency-medical-technician',90], ['medical_role','보건의료정보관리사','health-information-manager',100],
    ['medical_role','안경사','optician',110], ['medical_role','병원행정','hospital-administration',120]
  ];
  const settings = {
    siteName:'메디헬퍼스', supportPhone:'051-342-5463', supportEmail:'hr@medihelpers.co.kr',
    announcement:'의사 채용·이직 전문 헤드헌팅', maintenanceMode:'false'
  };
  const features = {
    doctorRecruitment:[1,'의사 채용공고 목록과 상세 페이지'], talentSearch:[1,'병원 회원의 익명 인재 검색'],
    resumeRegistration:[1,'의사 회원 이력서 작성 및 관리'], medicalStaffHub:[1,'간호·보건 직군 채용정보'],
    paidCareerService:[0,'유료 조건 비교·계약 분석'], adRegistration:[1,'결제 완료 즉시 게시']
  };
  const medicalStaffRestored = await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key='migration_medical_staff_hub_v1'").first();
  const statements = categories.map(([group,name,slug,sort]) => env.DB.prepare('INSERT OR IGNORE INTO admin_categories (id, group_key, name, slug, sort_order) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), group, name, slug, sort));
  Object.entries(settings).forEach(([key,value]) => statements.push(env.DB.prepare('INSERT OR IGNORE INTO site_settings (setting_key, setting_value) VALUES (?, ?)').bind(key, value)));
  Object.entries(features).forEach(([key,[enabled,description]]) => statements.push(env.DB.prepare('INSERT OR IGNORE INTO feature_flags (flag_key, enabled, description) VALUES (?, ?, ?)').bind(key, enabled, description)));
  if (!medicalStaffRestored) {
    statements.push(env.DB.prepare("UPDATE feature_flags SET enabled=1, description='간호·보건 직군 채용정보' WHERE flag_key='medicalStaffHub'"));
    statements.push(env.DB.prepare("INSERT INTO site_settings (setting_key, setting_value) VALUES ('migration_medical_staff_hub_v1','completed')"));
  }
  await env.DB.batch(statements);
}
async function publicCategoriesApi(request, env) {
  if (request.method !== 'GET') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  await ensureAdminConsoleSchema(env);
  await seedAdminConsole(env);
  const result = await env.DB.prepare('SELECT group_key AS groupKey, name, slug, sort_order AS sortOrder FROM admin_categories WHERE enabled = 1 ORDER BY group_key, sort_order, name').all();
  const groups = { doctor_specialty:[], region:[], medical_role:[] };
  for (const row of result.results || []) if (groups[row.groupKey]) groups[row.groupKey].push({ name:row.name, slug:row.slug, sortOrder:row.sortOrder });
  return json({ categories:groups }, 200, { 'cache-control':'public, max-age=60' });
}
async function publicSiteOperationsApi(request, env) {
  if (request.method !== 'GET') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const started = Date.now();
  await Promise.all([ensureAdminConsoleSchema(env), ensureMemberCenterSchema(env, { expirePosts:false })]);
  await initializeDbOnce(env.DB, 'public-content-compatibility-v2', async () => {
    await seedAdminConsole(env);
    // 이전 버전에서 결제 완료 후 공개 전 상태로 남은 공고도 첫 공개 조회 때 자동 게시한다.
    await publishLegacyPaidAdContentRecords(env);
    await migrateSingleBrandImageBanners(env);
  });
  const setupFinished = Date.now();
  const allowedVisibility = new Set(['public']);
  const identity = await authenticatedUser(request, env);
  let viewerAccount = null;
  if (identity && isAdminEmail(identityPrincipal(identity), env)) ['doctor','hospital','admin'].forEach(value => allowedVisibility.add(value));
  else if (identity && env.ACCOUNT_HASH_SECRET) {
    try {
      await ensureAccountSchema(env);
      const key = identityKey(identity);
      viewerAccount = await env.DB.prepare('SELECT id, role FROM accounts WHERE user_key=?').bind(key).first();
      if (viewerAccount?.role) allowedVisibility.add(viewerAccount.role);
    } catch {}
  }
  const authFinished = Date.now();
  const [settingsResult, featuresResult, contentResult] = await env.DB.batch([
    env.DB.prepare('SELECT setting_key AS settingKey, setting_value AS settingValue FROM site_settings'),
    env.DB.prepare('SELECT flag_key AS flagKey, enabled FROM feature_flags'),
    env.DB.prepare("SELECT id, content_type AS contentType, title, subtitle, visibility, payload_json AS payloadJson, sort_order AS sortOrder, published_at AS publishedAt, updated_at AS updatedAt FROM admin_content_records WHERE status='published' ORDER BY sort_order DESC, published_at DESC, updated_at DESC LIMIT 500")
  ]);
  const settings = Object.fromEntries((settingsResult.results || []).map(row => [row.settingKey, row.settingValue]));
  const features = Object.fromEntries((featuresResult.results || []).map(row => [row.flagKey, Boolean(row.enabled)]));
  // 급여·상세 열람 권한: 의사 회원(role=doctor)·병원·관리자는 열람. 비로그인은 제한.
  const canViewSensitive = allowedVisibility.has('doctor') || allowedVisibility.has('hospital') || allowedVisibility.has('admin');
  // 유출방어: 비인증자에게는 공고 payload의 급여·상세근무·병원 식별정보를 서버에서 제거한다.
  // 단 병원이 비용을 낸 광고 공고(adTier)는 널리 알리는 것이 목적이므로 급여를 공개한다.
  const sensitiveFields = ['pay','workHours','daysOff','fullAddress','businessNumber','representative','doctorCount','dailyVolume','staffCount','equipment','beds','website'];
  const stripSensitive = (contentType, payload) => {
    // Migration provenance contains archived source fields and owner mappings.
    // Keep it in the admin record, never in this public/member-facing response,
    // including when an administrator opens the public site or the ad is paid.
    const { migration, ...displayPayload } = payload;
    payload = displayPayload;
    if (canViewSensitive) return payload;
    if (contentType !== 'doctor_job' && contentType !== 'medical_job') return payload;
    const isAd = Boolean(payload.adTier);
    const isPrivate = payload.badge === '비공개';
    if (isAd && !isPrivate) return payload; // 유료 광고 공고는 공개
    const filtered = { ...payload, locked: true };
    for (const field of sensitiveFields) if (field in filtered) delete filtered[field];
    // Legacy scraped descriptions/posters can repeat salary and contact fields.
    // Until classified as a public ad, do not return that raw copy to anonymous readers.
    if (migration) { delete filtered.description; delete filtered.posterImages; }
    return filtered;
  };
  // 기간제 유료 공고: payload.exposureEnd(YYYY-MM-DD)가 지난 공고는 서버에서 제외해 노출을 중단한다.
  // 종료일이 없으면 계속 노출. 종료일 '그날 자정까지' 노출하고 다음 날부터 만료.
  const contents = (contentResult.results || []).filter(row => allowedVisibility.has(row.visibility)).map(row => { let payload = {}; try { payload = JSON.parse(row.payloadJson || '{}'); } catch {} payload = normalizeAdPayloadExposure(payload); const { payloadJson, ...record } = row; return { ...record, payload:stripSensitive(row.contentType, payload), rawPayload:payload }; }).filter(record => !isAdExposureExpired(record.rawPayload)).map(({ rawPayload, ...record }) => record);
  // 구직글은 이력서와 분리해 게시 원장으로 노출한다. 선택한 이력서의 경력만 참조하며
  // 실명·전화·이메일은 이 공개 응답에 절대 포함하지 않는다.
  try {
    const postRows = await env.DB.prepare("SELECT p.id AS postId, p.account_id AS accountId, p.title AS postTitle, p.summary, p.specialty AS postSpecialty, p.desired_region AS postRegion, p.available_from AS postAvailable, p.employment_type AS postEmployment, p.contact_visibility AS contactVisibility, p.updated_at AS updatedAt, r.id, r.profession, r.specialty, r.desired_regions AS desiredRegions, r.detail_json AS detailJson FROM job_seeker_posts p JOIN resumes r ON r.id=p.resume_id AND r.account_id=p.account_id WHERE p.status='active' AND COALESCE(NULLIF(p.public_until,''),datetime(min(date(p.updated_at,'+9 hours','+5 months'),date(p.updated_at,'+9 hours','start of month','+6 months','-1 day')) || ' ' || time(p.updated_at,'+9 hours'),'-9 hours'))>CURRENT_TIMESTAMP ORDER BY p.created_at DESC, p.id DESC LIMIT 200").all();
    for (const r of (postRows.results || [])) {
      const detail = parseJsonObject(r.detailJson) || {};
      const career = detail.experienceYears ? String(detail.experienceYears) : (detail.career || '');
      // 직군으로 의사/의료인 구분: 의사는 인재정보(/talent), 의료인은 의료인 채용 페이지에 노출.
      // '의사 / 간호·의료인' 탭 분류. 직군은 이력서에서 목록으로 고르므로 정확히 매칭한다.
      // (간호조무사·치과위생사처럼 '사'로 끝나지만 의사가 아닌 직군을 의사로 넣지 않도록 주의)
      const professionText = String(r.profession || '').trim();
      const isDoctor = ['의사', '치과의사', '한의사'].includes(professionText)
        || /(?:^|[^가-힣])(전문의|봉직의|원장)/.test(professionText);
      contents.push({
        id: 'seeker-' + r.postId, contentType: 'talent_profile', title: r.postTitle || '', subtitle: r.summary || '', visibility: 'public', updatedAt: r.updatedAt,
        payload: {
          code: 'MH-' + String(r.postId).slice(-6).toUpperCase(), name: '',
          profession: r.profession || '', staffType: isDoctor ? 'doctor' : 'medical',
          dept: r.postSpecialty || r.specialty || r.profession || '',
          career: career ? (career.includes('년') ? career : career + '년') : '경력 확인 필요',
          region: r.postRegion || r.desiredRegions || '',
          preference: r.postEmployment || (detail.workTypes ? (Array.isArray(detail.workTypes) ? detail.workTypes.join('·') : String(detail.workTypes)) : ''),
          available: r.postAvailable || detail.available || '협의', identityConsent: false, fromResume: true,
          summary: r.summary || '', jobSeekerPostId: r.postId,
          linkedResumeId: r.id,
          contactVisibility: r.contactVisibility === 'ticket' ? 'ticket' : 'private',
          ownerView: Boolean(viewerAccount?.id && viewerAccount.id === r.accountId),
        },
      });
    }
  } catch {}
  return json({ settings, features, contents }, 200, { 'server-timing':'setup;dur=' + (setupFinished-started) + ', auth;dur=' + (authFinished-setupFinished) + ', query;dur=' + (Date.now()-authFinished) });
}
async function hospitalVerificationDocumentApi(request, env, pathname) {
  const completing = pathname.endsWith('/complete');
  if (request.method !== (completing ? 'POST' : 'GET')) return json({ error:'지원하지 않는 요청입니다.' }, 405);
  const admin = await adminIdentity(request, env);
  if (!admin) return json({ error:'관리자 권한이 필요합니다.' }, 403);
  if (completing && !sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  try { await ensureHospitalVerificationSchema(env); } catch { return json({ error:'병원 인증 저장소를 사용할 수 없습니다.' }, 503); }
  const relativePath = pathname.slice('/api/admin-hospital-verifications/'.length);
  let requestId;
  try { requestId = decodeURIComponent(relativePath.slice(0, completing ? -'/complete'.length : -'/document'.length)); }
  catch { return json({ error:'서류 주소를 확인해주세요.' }, 400); }
  if (completing) {
    let body;
    try { body = await readRequestObject(request); } catch { return json({ error:'확인 요청을 확인해주세요.' }, 400); }
    if (body.confirmed !== true) return json({ error:'기관 정보 확인 완료 후 처리해주세요.' }, 400);
  }
  const record = await env.DB.prepare("SELECT document_key AS documentKey, content_type AS contentType, review_note AS reviewNote, julianday(retention_until) IS NULL AS invalidExpiry, julianday(retention_until)<=julianday('now') AS expired FROM hospital_verification_requests WHERE id=? LIMIT 1").bind(requestId).first();
  if (!record) return completing ? json({ deleted:true, alreadyDeleted:true }) : json({ error:'보관 중인 서류가 없습니다.' }, 404);
  if (record.invalidExpiry) return json({ error:'서류 보관기간을 확인할 수 없습니다. 관리자에게 문의해주세요.' }, 503);
  if (record.expired) {
    try { await purgeHospitalDocument(env, requestId); }
    catch { return json({ error:'서류 삭제를 마치지 못했습니다. 다시 시도해주세요. 원본 열람은 중단되었습니다.' }, 503); }
    if (completing && record.reviewNote === '기관 확인 완료 · 서류 파기') return json({ deleted:true });
    return json({ error:'보관기간이 종료된 서류입니다.' }, 410);
  }
  if (completing) {
    try {
      await ensureAdminConsoleSchema(env);
      // 삭제 실패 시에도 더 이상 열람할 수 없게 하고 다음 보존 실행에서 재시도한다.
      await env.DB.prepare("UPDATE hospital_verification_requests SET retention_until=CURRENT_TIMESTAMP, review_note='기관 확인 완료 · 서류 파기', reviewed_by=?, reviewed_at=CURRENT_TIMESTAMP WHERE id=?").bind(admin.email, requestId).run();
      await purgeHospitalDocument(env, requestId);
      return json({ deleted:true });
    } catch { return json({ error:'서류 삭제를 마치지 못했습니다. 다시 시도해주세요. 원본 열람은 중단되었습니다.' }, 503); }
  }
  const storage = getUploadStorage(env);
  if (!storage) return json({ error:'제출 서류 저장소를 사용할 수 없습니다.' }, 503);
  const object = await storage.get(record.documentKey);
  if (!object) return json({ error:'제출 서류 파일을 찾을 수 없습니다.' }, 404);
  return new Response(object.body, { status:200, headers:{ 'content-type':record.contentType || 'application/octet-stream', 'content-disposition':'inline; filename="business-registration"', 'cache-control':'private, no-store', 'x-content-type-options':'nosniff' } });
}
async function purgeHospitalDocument(env, requestId) {
  const record = await env.DB.prepare('SELECT * FROM hospital_verification_requests WHERE id=? LIMIT 1').bind(requestId).first();
  if (!record) return;
  const storage = getUploadStorage(env);
  if (!storage) throw new Error('HOSPITAL_DOCUMENT_STORAGE_UNAVAILABLE');
  const checked = record.review_note === '기관 확인 완료 · 서류 파기' && record.reviewed_by !== 'system-auto';
  const proof = JSON.stringify({ status:checked ? 'checked' : 'expired', ...(checked ? { checkedAt:record.reviewed_at } : {}), deletedAt:new Date().toISOString() });
  await storage.delete(record.document_key);
  await env.DB.batch([
    env.DB.prepare("UPDATE member_registration_profiles SET profile_json=json_set(profile_json,'$.hospitalDocument',json(?)), updated_at=CURRENT_TIMESTAMP WHERE account_id=? AND EXISTS (SELECT 1 FROM auth_credentials WHERE account_id=?) AND NOT EXISTS (SELECT 1 FROM hospital_verification_requests WHERE account_id=? AND submitted_at>?)").bind(proof, record.account_id, record.account_id, record.account_id, record.submitted_at),
    ...(checked ? [env.DB.prepare('INSERT INTO admin_audit_logs (id, actor_email, action, subject, payload_json) SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM hospital_verification_requests WHERE id=?)').bind(crypto.randomUUID(), record.reviewed_by, 'hospital_document_deleted', requestId, JSON.stringify({ checked:true }), requestId)] : []),
    env.DB.prepare('DELETE FROM hospital_verification_requests WHERE id=?').bind(requestId)
  ]);
}
async function adminConsoleApi(request, env, ctx) {
  const admin = await adminIdentity(request, env);
  if (!admin) return json({ error:'관리자 권한이 필요합니다.' }, 403);
  if (request.method !== 'GET') return json({ error:'관리자 콘솔은 DB 기록 조회 전용입니다.' }, 405);
  try {
    await ensureAccountSchema(env);
    await ensureConsultationSchema(env);
    await ensureRecruitmentCrmSchema(env);
    await ensureAdminConsoleSchema(env);
    await ensureMemberCenterSchema(env);
    await ensureCommerceSchema(env);
    await ensureHospitalVerificationSchema(env);
    await ensureTalentCreditSchema(env);
  } catch {
    return json({ error:'관리자 데이터 저장소를 사용할 수 없습니다.' }, 503);
  }
  if (request.method === 'GET') {
    const [accounts, consultations, cases, categories, contentCount, auditCount, paymentMetrics, settingsResult, featuresResult, categoryResult, contentResult, memberResult, paymentResult, transactionResult, refundResult, auditResult, consultationResult, caseResult, resumeResult, recoveryResult] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) total, SUM(CASE WHEN role='doctor' THEN 1 ELSE 0 END) doctors, SUM(CASE WHEN role='hospital' THEN 1 ELSE 0 END) hospitals FROM accounts").first(),
      env.DB.prepare("SELECT COUNT(*) total FROM consultation_requests WHERE json_extract(payload_json,'$.jobId') IS NULL AND COALESCE(json_extract(payload_json,'$.submissionChannel'),'') <> 'paid_job_direct'").first(),
      env.DB.prepare("SELECT SUM(CASE WHEN stage NOT IN ('hired','closed') THEN 1 ELSE 0 END) active, SUM(CASE WHEN stage='hired' THEN 1 ELSE 0 END) hired FROM recruitment_cases").first(),
      env.DB.prepare('SELECT COUNT(*) total FROM admin_categories').first(),
      env.DB.prepare('SELECT COUNT(*) total FROM admin_content_records').first(),
      env.DB.prepare('SELECT COUNT(*) total FROM admin_audit_logs').first(),
      env.DB.prepare("SELECT COUNT(*) total, SUM(CASE WHEN status IN ('pending_review','awaiting_payment') THEN 1 ELSE 0 END) pending, SUM(CASE WHEN status IN ('paid','partially_refunded') THEN MAX(0,total_amount-(SELECT COALESCE(SUM(amount),0) FROM payment_refunds WHERE order_id=payment_orders.id AND status='succeeded')) ELSE 0 END) paid_revenue, SUM(CASE WHEN status IN ('partially_refunded','refunded') THEN 1 ELSE 0 END) refunded FROM payment_orders").first(),
      env.DB.prepare('SELECT setting_key AS settingKey, setting_value AS settingValue FROM site_settings').all(),
      env.DB.prepare('SELECT flag_key AS flagKey, enabled FROM feature_flags').all(),
      env.DB.prepare('SELECT id, group_key AS groupKey, name, slug, sort_order AS sortOrder, enabled FROM admin_categories ORDER BY group_key, sort_order, name').all(),
      env.DB.prepare('SELECT id, content_type AS contentType, title, subtitle, status, visibility, payload_json AS payloadJson, sort_order AS sortOrder, created_by AS createdBy, updated_by AS updatedBy, published_at AS publishedAt, created_at AS createdAt, updated_at AS updatedAt FROM admin_content_records ORDER BY sort_order DESC, updated_at DESC LIMIT 500').all(),
      env.DB.prepare("SELECT a.id, a.role, a.created_at AS createdAt, a.updated_at AS updatedAt, COALESCE(ap.email,'') email, COALESCE(ap.full_name,'') fullName, COALESCE(ap.status,'active') status, COALESCE(ap.verification_status,'unverified') verificationStatus, ap.last_login_at AS lastLoginAt, COALESCE(mp.phone,'') phone, COALESCE(mp.organization,'') organization, COALESCE(mp.job_title,'') jobTitle, (SELECT json_extract(rp.profile_json,'$.hospitalDocument.status') FROM member_registration_profiles rp WHERE rp.account_id=a.id) hospitalDocumentStatus, (SELECT COUNT(*) FROM consent_records cr WHERE cr.account_id=a.id) consentCount, (SELECT COUNT(*) FROM payment_orders po WHERE po.account_id=a.id) orderCount, COALESCE((SELECT SUM(po.total_amount) FROM payment_orders po WHERE po.account_id=a.id AND po.status='paid'),0) lifetimeValue FROM accounts a LEFT JOIN account_admin_profiles ap ON ap.account_id=a.id LEFT JOIN member_profiles mp ON mp.account_id=a.id ORDER BY a.created_at DESC LIMIT 500").all(),
      env.DB.prepare("SELECT po.id, po.order_number AS orderNumber, po.account_id AS accountId, CASE WHEN po.product_id LIKE 'talent-unlock-%' THEN 'talent_search' ELSE po.product_type END AS productType, po.product_id AS productId, po.product_name AS productName, po.supply_amount AS supplyAmount, po.tax_amount AS taxAmount, po.total_amount AS totalAmount, po.status, po.payment_method AS paymentMethod, po.customer_name AS customerName, po.customer_email AS customerEmail, po.customer_phone AS customerPhone, po.metadata_json AS metadataJson, po.admin_note AS adminNote, po.paid_at AS paidAt, po.cancelled_at AS cancelledAt, po.created_at AS createdAt, po.updated_at AS updatedAt, (SELECT COALESCE(SUM(amount),0) FROM payment_refunds WHERE order_id=po.id AND status='succeeded') AS refundedAmount, (SELECT COALESCE(SUM(total_credits),0) FROM talent_credit_pools WHERE order_id=po.id) AS totalCredits, (SELECT COALESCE(SUM(used_credits),0) FROM talent_credit_pools WHERE order_id=po.id) AS usedCredits, a.role accountRole FROM payment_orders po JOIN accounts a ON a.id=po.account_id ORDER BY po.created_at DESC LIMIT 500").all(),
      env.DB.prepare("SELECT id, order_id AS orderId, transaction_type AS transactionType, provider, provider_transaction_id AS providerTransactionId, amount, status, failure_code AS failureCode, failure_message AS failureMessage, processed_at AS processedAt FROM payment_transactions ORDER BY created_at DESC LIMIT 1000").all(),
      env.DB.prepare("SELECT id, order_id AS orderId, transaction_id AS transactionId, amount, reason, CASE WHEN status='cancelled' AND EXISTS(SELECT 1 FROM payment_events WHERE id='refund-rejected-'||payment_refunds.id) THEN 'rejected' ELSE status END AS status, requested_by AS requestedBy, provider_refund_id AS providerRefundId, processed_at AS processedAt, created_at AS createdAt, (SELECT json_set(e.detail_json,'$.recordedBy',e.actor_key,'$.recordedAt',e.created_at) FROM payment_events e WHERE (e.id='inicis-manual-refund-event-'||payment_refunds.id OR (e.id='inicis-manual-refund-event-'||payment_refunds.order_id AND json_extract(e.detail_json,'$.refundId')=payment_refunds.id))) AS manualConfirmationJson, (SELECT json_extract(e.detail_json,'$.customerMessage') FROM payment_events e WHERE e.order_id=payment_refunds.order_id AND json_extract(e.detail_json,'$.refundId')=payment_refunds.id AND e.event_type='refund_rejected' LIMIT 1) AS rejectionReason FROM payment_refunds ORDER BY created_at DESC LIMIT 500").all(),
      env.DB.prepare('SELECT id, actor_email AS actor, action, subject, created_at AS createdAt FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100').all(),
      env.DB.prepare("SELECT id, request_type AS requestType, requester_name AS requesterName, phone, email, specialty, payload_json AS payloadJson, status, admin_note AS adminNote, email_notification_status AS emailNotificationStatus, sms_notification_status AS smsNotificationStatus, created_at AS createdAt, updated_at AS updatedAt FROM consultation_requests WHERE json_extract(payload_json,'$.jobId') IS NULL AND COALESCE(json_extract(payload_json,'$.submissionChannel'),'') <> 'paid_job_direct' ORDER BY created_at DESC LIMIT 300").all(),
      env.DB.prepare("SELECT c.id, c.consultation_id AS consultationId, c.hospital_name AS hospitalName, c.specialty, c.position_title AS positionTitle, c.stage, c.assigned_recruiter AS assignedRecruiter, c.success_fee_terms AS successFeeTerms, c.estimated_fee AS estimatedFee, c.next_action AS nextAction, c.billing_status AS billingStatus, c.hired_at AS hiredAt, c.created_at AS createdAt, c.updated_at AS updatedAt, COUNT(s.id) AS candidateCount FROM recruitment_cases c LEFT JOIN candidate_submissions s ON s.case_id = c.id GROUP BY c.id ORDER BY c.updated_at DESC LIMIT 300").all(),
      env.DB.prepare("SELECT r.id, r.title, r.profession, r.specialty, r.name, r.phone, r.email, r.desired_regions AS desiredRegions, r.completion, r.visibility, r.status, r.detail_json AS detailJson, r.created_at AS createdAt, r.updated_at AS updatedAt, a.role accountRole FROM resumes r JOIN accounts a ON a.id=r.account_id ORDER BY r.updated_at DESC LIMIT 300").all().catch(() => ({ results: [] })),
      env.DB.prepare("SELECT id, request_type AS requestType, requester_name AS requesterName, phone, email_normalized AS email, status, created_at AS createdAt, updated_at AS updatedAt FROM account_recovery_requests ORDER BY created_at DESC LIMIT 300").all().catch(() => ({ results: [] }))
    ]);
    const [verificationResult, verificationMetric] = await Promise.all([
      env.DB.prepare("SELECT h.id, h.account_id AS accountId, h.hospital_name AS hospitalName, h.representative_name AS representativeName, h.business_number AS businessNumber, h.address, h.original_filename AS originalFilename, h.content_type AS contentType, h.file_size AS fileSize, h.file_sha256 AS fileSha256, h.status, h.review_note AS reviewNote, h.reviewed_by AS reviewedBy, h.submitted_at AS submittedAt, h.retention_until AS retentionUntil, h.reviewed_at AS reviewedAt, c.email_normalized AS email, COALESCE(mp.phone,'') AS phone FROM hospital_verification_requests h JOIN auth_credentials c ON c.account_id=h.account_id LEFT JOIN member_profiles mp ON mp.account_id=h.account_id ORDER BY CASE h.status WHEN 'pending' THEN 0 ELSE 1 END, h.submitted_at DESC LIMIT 300").all(),
      env.DB.prepare("SELECT SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending FROM hospital_verification_requests").first()
    ]);
    const settings = Object.fromEntries((settingsResult.results || []).map(row => [row.settingKey, row.settingKey === 'maintenanceMode' ? row.settingValue === 'true' : row.settingValue]));
    const features = Object.fromEntries((featuresResult.results || []).map(row => [row.flagKey, Boolean(row.enabled)]));
    const databaseTables = ['accounts','account_admin_profiles','payment_orders','payment_transactions','payment_refunds','consultation_requests','recruitment_cases','admin_content_records','admin_categories','admin_audit_logs','consent_records','processing_consent_events'];
    const databaseCounts = await env.DB.batch(databaseTables.map(table => env.DB.prepare('SELECT COUNT(*) AS total FROM ' + table)));
    const consentEvents = await env.DB.prepare('SELECT id, account_id AS accountId, scope, resource_id AS resourceId, document_version AS version, notice_json AS noticeJson, accepted_at AS acceptedAt FROM processing_consent_events ORDER BY accepted_at DESC, rowid DESC LIMIT 100').all();
    return json({
      admin,
      consentEvents:(consentEvents.results || []).map(row => ({ ...row, notice:parseJsonObject(row.noticeJson), noticeJson:undefined })),
      databaseCounts:Object.fromEntries(databaseTables.map((table,index) => [table, Number(databaseCounts[index]?.results?.[0]?.total || 0)])),
      metrics: {
        accounts:Number(accounts?.total || 0), doctors:Number(accounts?.doctors || 0), hospitals:Number(accounts?.hospitals || 0),
        consultations:Number(consultations?.total || 0), activeCases:Number(cases?.active || 0), hiredCases:Number(cases?.hired || 0),
        categories:Number(categories?.total || 0), contents:Number(contentCount?.total || 0), auditLogs:Number(auditCount?.total || 0),
        payments:Number(paymentMetrics?.total || 0), pendingPayments:Number(paymentMetrics?.pending || 0), paidRevenue:Number(paymentMetrics?.paid_revenue || 0), refundedPayments:Number(paymentMetrics?.refunded || 0), pendingHospitalVerifications:Number(verificationMetric?.pending || 0)
      },
      settings, features,
      categories:(categoryResult.results || []).map(row => ({ ...row, enabled:Boolean(row.enabled) })),
      contents:(contentResult.results || []).map(row => ({ ...row, payload:normalizeAdPayloadExposure(parseJsonObject(row.payloadJson) || {}) })),
      members:memberResult.results || [],
      payments:(paymentResult.results || []).map(row => { const { metadataJson, ...rest } = row; const meta = parseJsonObject(metadataJson) || {}; return { ...rest, exposure:normalizeExposureWindow(meta.exposure) }; }),
      transactions:transactionResult.results || [],
      refunds:(refundResult.results || []).map(({manualConfirmationJson,...row})=>({...row,manualConfirmation:manualConfirmationJson ? parseJsonObject(manualConfirmationJson) : null})),
      paymentExceptions:await readPaymentExceptions(env.DB),
      inicisRefundMode:env.INICIS_REFUND_MODE === 'manual' ? 'manual' : 'automatic',
      audit:auditResult.results || [],
      consultations:(consultationResult.results || []).map(row => {
        let payload = {};
        try { payload = JSON.parse(row.payloadJson || '{}'); } catch {}
        const { payloadJson, ...record } = row;
        return { ...record, payload };
      }),
      cases:caseResult.results || [],
      resumes:(resumeResult.results || []).map(row => { const { detailJson, ...record } = row; return { ...record, detail:parseJsonObject(detailJson) }; }),
      recoveryRequests:recoveryResult.results || [],
      hospitalVerifications:(verificationResult.results || []).map(row => ({ ...row, documentUrl:'/api/admin-hospital-verifications/' + encodeURIComponent(row.id) + '/document' }))
    });
  }
  if (request.method !== 'PATCH') return json({ error:'지원하지 않는 요청입니다.' }, 405);
  if (!sameOrigin(request)) return json({ error:'허용되지 않은 요청입니다.' }, 403);
  let body;
  try { body = await readRequestObject(request); } catch { return json({ error:'입력 내용을 확인해주세요.' }, 400); }
  const action = body.action;
  const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};
  if (action === 'settings_update') {
    const statements = adminSettingKeys.filter(key => Object.hasOwn(payload, key)).map(key => env.DB.prepare("INSERT INTO site_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP").bind(key, String(payload[key]).slice(0,500), admin.email));
    if (!statements.length) return json({ error:'저장할 설정이 없습니다.' }, 400);
    await env.DB.batch(statements);
    await writeAdminAudit(env, admin, 'settings_update', '사이트 기본정보', payload);
  } else if (action === 'feature_update') {
    if (!adminFeatureKeys.includes(payload.key) || typeof payload.enabled !== 'boolean') return json({ error:'기능 설정값을 확인해주세요.' }, 400);
    await env.DB.prepare('UPDATE feature_flags SET enabled = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE flag_key = ?').bind(payload.enabled ? 1 : 0, admin.email, payload.key).run();
    await writeAdminAudit(env, admin, 'feature_update', payload.key, { enabled:payload.enabled });
  } else if (action === 'category_create') {
    const groupKey = String(payload.groupKey || '');
    const name = String(payload.name || '').trim().slice(0,80);
    const slug = String(payload.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,80);
    if (!adminCategoryGroups.includes(groupKey) || !name || !slug) return json({ error:'카테고리 정보를 확인해주세요.' }, 400);
    await env.DB.prepare('INSERT INTO admin_categories (id, group_key, name, slug, sort_order) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), groupKey, name, slug, Math.max(0, Number(payload.sortOrder) || 0)).run();
    await writeAdminAudit(env, admin, 'category_create', name, { groupKey, slug });
  } else if (action === 'category_update') {
    const id = String(payload.id || '');
    if (!id || typeof payload.enabled !== 'boolean') return json({ error:'카테고리 상태를 확인해주세요.' }, 400);
    await env.DB.prepare('UPDATE admin_categories SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').bind(payload.enabled ? 1 : 0, id).run();
    await writeAdminAudit(env, admin, 'category_update', id, { enabled:payload.enabled });
  } else if (action === 'category_delete') {
    const id = String(payload.id || '');
    if (!id) return json({ error:'삭제할 카테고리를 확인해주세요.' }, 400);
    await env.DB.prepare('DELETE FROM admin_categories WHERE id = ?').bind(id).run();
    await writeAdminAudit(env, admin, 'category_delete', id, {});
  } else if (action === 'content_create' || action === 'content_update') {
    const allowedTypes = ['doctor_job','medical_job','talent_profile','notice'];
    const allowedStatuses = ['draft','published','hidden','closed'];
    const allowedVisibility = ['public','doctor','hospital','admin'];
    const contentType = String(payload.contentType || '');
    const title = String(payload.title || '').trim().slice(0,180);
    const subtitle = String(payload.subtitle || '').trim().slice(0,300);
    const status = String(payload.status || 'draft');
    const visibility = String(payload.visibility || 'public');
    const details = payload.payload && typeof payload.payload === 'object' ? payload.payload : {};
    // 저장 크기 상한(결제 metadata와 동일 정책). 관리자 전용이지만 비정상적으로 큰 payload를 막는다.
    const detailsJson = JSON.stringify(details).slice(0, 16000);
    if (!allowedTypes.includes(contentType) || !title || !allowedStatuses.includes(status) || !allowedVisibility.includes(visibility)) return json({ error:'콘텐츠 입력값을 확인해주세요.' }, 400);
    // 상단 고정(pin): 최대 5개까지. sort_order를 고정 순서로 사용(고정=100 이상, 일반=0).
    const PIN_LIMIT = 5;
    const wantPinned = Boolean(payload.pinned);
    const editingId = action === 'content_update' ? String(payload.id || '') : '';
    if (wantPinned) {
      const pinnedRow = await env.DB.prepare("SELECT COUNT(*) c FROM admin_content_records WHERE sort_order >= 100 AND id != ?").bind(editingId).first();
      if (Number(pinnedRow?.c || 0) >= PIN_LIMIT) return json({ error:'상단 고정은 최대 ' + PIN_LIMIT + '개까지 가능합니다. 다른 고정을 해제한 뒤 다시 시도해 주세요.', code:'PIN_LIMIT' }, 400);
    }
    const sortOrder = wantPinned ? 100 : 0;
    if (action === 'content_create') {
      const id = crypto.randomUUID();
      await env.DB.prepare('INSERT INTO admin_content_records (id, content_type, title, subtitle, status, visibility, payload_json, sort_order, created_by, updated_by, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, contentType, title, subtitle, status, visibility, detailsJson, sortOrder, admin.email, admin.email, status === 'published' ? new Date().toISOString() : null).run();
      await writeAdminAudit(env, admin, 'content_create', title, { id, contentType, status, pinned: wantPinned });
    } else {
      const id = editingId;
      if (!id) return json({ error:'수정할 콘텐츠를 확인해주세요.' }, 400);
      await env.DB.prepare("UPDATE admin_content_records SET content_type=?, title=?, subtitle=?, status=?, visibility=?, payload_json=?, sort_order=?, updated_by=?, published_at=CASE WHEN ?='published' THEN COALESCE(published_at, CURRENT_TIMESTAMP) ELSE published_at END, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(contentType, title, subtitle, status, visibility, detailsJson, sortOrder, admin.email, status, id).run();
      await writeAdminAudit(env, admin, 'content_update', title, { id, contentType, status, pinned: wantPinned });
    }
  } else if (action === 'content_delete') {
    const id = String(payload.id || '');
    if (!id) return json({ error:'삭제할 콘텐츠를 확인해주세요.' }, 400);
    const record = await env.DB.prepare('SELECT title, content_type AS contentType FROM admin_content_records WHERE id = ?').bind(id).first();
    await env.DB.prepare('DELETE FROM admin_content_records WHERE id = ?').bind(id).run();
    await writeAdminAudit(env, admin, 'content_delete', record?.title || id, { id, contentType:record?.contentType || '' });
  } else if (action === 'member_update') {
    const id = String(payload.id || '');
    const status = String(payload.status || '');
    const verificationStatus = String(payload.verificationStatus || '');
    const note = String(payload.adminNote || '').trim().slice(0,2000);
    if (!id || !['active','suspended','withdrawn'].includes(status) || !['unverified','pending','verified','rejected'].includes(verificationStatus)) return json({ error:'회원 상태를 확인해주세요.' }, 400);
    // [보안] 실제 존재하는 계정만 수정한다. D1은 외래키를 강제하지 않아, id 검증 없이 upsert하면
    // 존재하지 않는 계정 id로 고아 프로필 행이 생긴다(가짜 id로 정지 상태를 심으면 미래 가입자 잠금 등).
    const target = await env.DB.prepare('SELECT id FROM accounts WHERE id = ? LIMIT 1').bind(id).first();
    if (!target) return json({ error:'해당 회원을 찾을 수 없습니다.' }, 404);
    await env.DB.prepare("INSERT INTO account_admin_profiles (account_id, status, verification_status, admin_note, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET status=excluded.status, verification_status=excluded.verification_status, admin_note=excluded.admin_note, updated_by=excluded.updated_by, updated_at=CURRENT_TIMESTAMP").bind(id, status, verificationStatus, note, admin.email).run();
    await writeAdminAudit(env, admin, 'member_update', id, { status, verificationStatus });
  } else if (action === 'payment_update') {
    if (env.PAYMENT_LIVE === 'true' || env.INICIS_MID || env.INICIS_SIGN_KEY) return json({error:'실결제 상태는 PG 검증으로만 변경할 수 있습니다.'},409);
    const id = String(payload.id || '');
    const status = String(payload.status || '');
    const allowedStatuses = ['pending_review','awaiting_payment','paid','failed','cancelled'];
    if (!id || !allowedStatuses.includes(status)) return json({ error:'결제 상태를 확인해주세요.' }, 400);
    const order = await env.DB.prepare('SELECT order_number AS orderNumber, status, total_amount AS totalAmount, supply_amount AS supplyAmount, tax_amount AS taxAmount, product_id AS productId, metadata_json AS metadataJson FROM payment_orders WHERE id=?').bind(id).first();
    if (!order) return json({ error:'주문을 찾을 수 없습니다.' }, 404);
    // 결제 완료 시 노출기간 부여, 취소/실패 시 노출 회수(metadata exposure 제거).
    const exposureMeta = (() => {
      const meta = { ...(parseJsonObject(order.metadataJson) || {}) };
      if (status === 'paid') {
        const product = paymentProductCatalog[String(order.productId || '')];
        if (product?.exposureDays) meta.exposure = buildExposureWindow(product.exposureDays);
      } else if (status === 'cancelled' || status === 'failed') {
        delete meta.exposure;
      }
      return JSON.stringify(meta);
    })();
    const method = ['card','transfer'].includes(payload.paymentMethod) ? payload.paymentMethod : '';
    const provider = cleanOrderValue(payload.provider || 'manual', 60);
    const providerTransactionId = cleanOrderValue(payload.providerTransactionId, 180);
    const adminNote = cleanOrderValue(payload.adminNote, 2000);
    const transactionType = status === 'paid' ? 'capture' : status === 'failed' ? 'failure' : status === 'cancelled' ? 'cancellation' : '';
    const statements = [
      env.DB.prepare("UPDATE payment_orders SET status=?, payment_method=CASE WHEN ?='' THEN payment_method ELSE ? END, admin_note=?, metadata_json=?, paid_at=CASE WHEN ?='paid' THEN COALESCE(paid_at,CURRENT_TIMESTAMP) ELSE paid_at END, cancelled_at=CASE WHEN ?='cancelled' THEN CURRENT_TIMESTAMP ELSE cancelled_at END, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status, method, method, adminNote, exposureMeta, status, status, id),
      env.DB.prepare('INSERT INTO payment_events (id, order_id, actor_key, event_type, from_status, to_status, detail_json) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), id, admin.email, 'admin_status_update', order.status, status, JSON.stringify({ provider, providerTransactionId, adminNote }))
    ];
    if (transactionType && order.status !== status) statements.push(env.DB.prepare('INSERT INTO payment_transactions (id, order_id, transaction_type, provider, provider_transaction_id, amount, status) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), id, transactionType, provider, providerTransactionId, Number(order.totalAmount), status === 'failed' ? 'failed' : status === 'cancelled' ? 'cancelled' : 'succeeded'));
    if (status === 'paid') statements.push(env.DB.prepare("INSERT OR IGNORE INTO payment_receipts (id, order_id, receipt_number, supply_amount, tax_amount, total_amount) VALUES (?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), id, 'R-' + order.orderNumber, Number(order.supplyAmount), Number(order.taxAmount), Number(order.totalAmount)));
    await env.DB.batch(statements);
    await writeAdminAudit(env, admin, 'payment_update', order.orderNumber, { from:order.status, to:status, amount:order.totalAmount });
  } else if (action === 'refund_create') {
    if (String(env.PAYMENT_LIVE) === 'true' || env.INICIS_MID || env.INICIS_SIGN_KEY) return json({error:'실결제 환불은 PG 취소 결과 검증 연동이 필요합니다. 환불 완료로 기록할 수 없습니다.'},503);
    const orderId = String(payload.orderId || '');
    const amount = Math.max(0, Math.floor(Number(payload.amount) || 0));
    const reason = cleanOrderValue(payload.reason, 500);
    const order = await env.DB.prepare("SELECT order_number AS orderNumber, total_amount AS totalAmount, status, metadata_json AS metadataJson FROM payment_orders WHERE id=?").bind(orderId).first();
    if (!order || !['paid','partially_refunded'].includes(order.status)) return json({ error:'환불 가능한 결제 주문을 확인해주세요.' }, 400);
    // 이미 확정(succeeded)된 환불 합계만 집계해 초과환불 방지(집계 기준을 refund_resolve와 통일).
    const previous = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) total FROM payment_refunds WHERE order_id=? AND status='succeeded'").bind(orderId).first();
    if (!amount || amount > Number(order.totalAmount) - Number(previous?.total || 0)) return json({ error:'환불 가능 금액을 확인해주세요.' }, 400);
    const id = crypto.randomUUID();
    const totalRefunded = Number(previous?.total || 0) + amount;
    const fullyRefunded = totalRefunded >= Number(order.totalAmount);
    const statements = [
      // 관리자 직접환불은 즉시 확정(succeeded)으로 기록(회원 요청은 별도로 requested).
      env.DB.prepare("INSERT INTO payment_refunds (id, order_id, amount, reason, status, requested_by, processed_at) VALUES (?, ?, ?, ?, 'succeeded', ?, CURRENT_TIMESTAMP)").bind(id, orderId, amount, reason, admin.email),
      // 환불 거래기록(대사·정산용).
      env.DB.prepare("INSERT INTO payment_transactions (id, order_id, transaction_type, provider, provider_transaction_id, amount, status, processed_at) VALUES (?, ?, 'refund', 'manual', ?, ?, 'succeeded', CURRENT_TIMESTAMP)").bind(crypto.randomUUID(), orderId, id, amount),
      env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, detail_json) VALUES (?, ?, ?, 'refund_processed', ?)").bind(crypto.randomUUID(), orderId, admin.email, JSON.stringify({ refundId:id, amount, reason }))
    ];
    // 전액 환불이면 주문을 환불 상태로 전이하고 광고 노출기간과 인재 열람권을 회수한다.
    if (fullyRefunded) {
      const meta = { ...(parseJsonObject(order.metadataJson) || {}) };
      delete meta.exposure;
      statements.push(env.DB.prepare("UPDATE payment_orders SET status='refunded', metadata_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(JSON.stringify(meta), orderId));
      // 단건·팩 열람권 모두 회수(팩 크레딧 풀 포함).
      for (const stmt of talentRevokeStatementsForOrder(env, orderId)) statements.push(stmt);
      if (meta.contentRecordId) statements.push(env.DB.prepare("UPDATE admin_content_records SET status='hidden',updated_at=CURRENT_TIMESTAMP WHERE id=? AND NOT EXISTS (SELECT 1 FROM payment_orders WHERE id<>? AND status='paid' AND json_extract(metadata_json,'$.contentRecordId')=? AND json_extract(metadata_json,'$.exposure.end')>=date('now'))").bind(meta.contentRecordId,orderId,meta.contentRecordId));
    } else {
      statements.push(env.DB.prepare("UPDATE payment_orders SET status='partially_refunded', updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(orderId));
    }
    try { await ensureTalentCreditSchema(env); } catch {}
    await env.DB.batch(statements);
    await writeAdminAudit(env, admin, 'refund_create', order.orderNumber, { refundId:id, amount, reason, fullyRefunded });
  } else if (action === 'refund_resolve') {
    // 회원이 요청한 환불(status='requested')을 관리자가 승인(금액 확정) 또는 거부한다.
    const refundId = String(payload.refundId || '');
    const decision = payload.decision === 'approve' ? 'approve' : payload.decision === 'reject' ? 'reject' : '';
    if (!refundId || !decision) return json({ error:'환불 요청과 처리 방식을 확인해주세요.' }, 400);
    const refund = await env.DB.prepare("SELECT r.id, r.order_id AS orderId, r.status, o.order_number AS orderNumber, o.total_amount AS totalAmount, o.status AS orderStatus, o.metadata_json AS metadataJson FROM payment_refunds r JOIN payment_orders o ON o.id=r.order_id WHERE r.id=?").bind(refundId).first();
    if (!refund || refund.status !== 'requested') return json({ error:'처리 대기 중인 환불 요청을 확인해주세요.' }, 400);
    if (decision === 'reject') {
      const note = cleanOrderValue(payload.reason, 500);
      await env.DB.batch([
        env.DB.prepare("UPDATE payment_refunds SET status='rejected', reason=CASE WHEN ?='' THEN reason ELSE reason || ' / 거부: ' || ? END, processed_at=CURRENT_TIMESTAMP WHERE id=?").bind(note, note, refundId),
        env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, detail_json) VALUES (?, ?, ?, 'refund_rejected', ?)").bind(crypto.randomUUID(), refund.orderId, admin.email, JSON.stringify({ refundId, note }).slice(0,4000))
      ]);
      await writeAdminAudit(env, admin, 'refund_resolve', refund.orderNumber, { refundId, decision:'reject' });
      return json({ saved:true });
    }
    if (String(env.PAYMENT_LIVE) === 'true' || env.INICIS_MID || env.INICIS_SIGN_KEY) return json({error:'실결제 환불은 PG 취소 결과 검증 연동이 필요합니다.'},503);
    // approve: 환불 금액 확정(미지정 시 전액), 초과 방지.
    const already = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) total FROM payment_refunds WHERE order_id=? AND status='succeeded'").bind(refund.orderId).first();
    const remaining = Number(refund.totalAmount) - Number(already?.total || 0);
    const amount = payload.amount ? Math.max(0, Math.floor(Number(payload.amount))) : remaining;
    if (!amount || amount > remaining) return json({ error:'환불 가능 금액을 확인해주세요.' }, 400);
    const fullyRefunded = Number(already?.total || 0) + amount >= Number(refund.totalAmount);
    const statements = [
      env.DB.prepare("UPDATE payment_refunds SET amount=?, status='succeeded', processed_at=CURRENT_TIMESTAMP WHERE id=?").bind(amount, refundId),
      // 환불 거래기록(대사·정산용).
      env.DB.prepare("INSERT INTO payment_transactions (id, order_id, transaction_type, provider, provider_transaction_id, amount, status, processed_at) VALUES (?, ?, 'refund', 'manual', ?, ?, 'succeeded', CURRENT_TIMESTAMP)").bind(crypto.randomUUID(), refund.orderId, refundId, amount),
      env.DB.prepare("INSERT INTO payment_events (id, order_id, actor_key, event_type, detail_json) VALUES (?, ?, ?, 'refund_approved', ?)").bind(crypto.randomUUID(), refund.orderId, admin.email, JSON.stringify({ refundId, amount, fullyRefunded }).slice(0,4000))
    ];
    if (fullyRefunded) {
      const meta = { ...(parseJsonObject(refund.metadataJson) || {}) };
      delete meta.exposure;
      statements.push(env.DB.prepare("UPDATE payment_orders SET status='refunded', metadata_json=?, updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(JSON.stringify(meta), refund.orderId));
      // 인재 열람권 회수: 환불 후 연락처 계속 열람 방지(단건·팩 크레딧 풀 모두).
      for (const stmt of talentRevokeStatementsForOrder(env, refund.orderId)) statements.push(stmt);
      if (meta.contentRecordId) statements.push(env.DB.prepare("UPDATE admin_content_records SET status='hidden',updated_at=CURRENT_TIMESTAMP WHERE id=? AND NOT EXISTS (SELECT 1 FROM payment_orders WHERE id<>? AND status='paid' AND json_extract(metadata_json,'$.contentRecordId')=? AND json_extract(metadata_json,'$.exposure.end')>=date('now'))").bind(meta.contentRecordId,refund.orderId,meta.contentRecordId));
    } else {
      statements.push(env.DB.prepare("UPDATE payment_orders SET status='partially_refunded', updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(refund.orderId));
    }
    try { await ensureTalentCreditSchema(env); } catch {}
    await env.DB.batch(statements);
    await writeAdminAudit(env, admin, 'refund_resolve', refund.orderNumber, { refundId, decision:'approve', amount, fullyRefunded });
  } else {
    return json({ error:'지원하지 않는 관리 작업입니다.' }, 400);
  }
  return json({ saved:true });
}
async function paymentInquiryApi(request,env) {
  if (!await adminIdentity(request,env)) return json({error:'관리자 권한이 필요합니다.'},403);
  if (request.method !== 'POST') return json({error:'지원하지 않는 요청입니다.'},405);
  if (!sameOrigin(request)) return json({error:'허용되지 않은 요청입니다.'},403);
  let body;try{body=await readRequestObject(request);}catch{return json({error:'요청 내용을 확인해주세요.'},400);}
  await ensureCommerceSchema(env);
  const order=await env.DB.prepare('SELECT id,order_number AS orderNumber,total_amount AS totalAmount,status FROM payment_orders WHERE id=?').bind(String(body.orderId || '')).first();
  if (!order) return json({error:'주문을 찾을 수 없습니다.'},404);
  const rows=await env.DB.prepare("SELECT provider_transaction_id AS tid,amount FROM payment_transactions WHERE order_id=? AND provider='inicis' AND transaction_type='capture' AND status='succeeded'").bind(order.id).all();
  if (rows.results.length !== 1 || Number(rows.results[0].amount) !== Number(order.totalAmount)) return json({error:'확정된 이니시스 원거래가 한 건이어야 조회할 수 있습니다. 가맹점 관리자에서 원거래를 먼저 확인해주세요.'},409);
  try {
    const inquiry=await inquireInicisCard(env,{...order,totalAmount:Number(order.totalAmount)},rows.results[0].tid);
    return json({inquiry,readOnly:true});
  } catch(error) {
    const config=['PG_INQUIRY_NOT_CONFIGURED','PG_CLIENT_IP_REQUIRED'].includes(error.message);
    return json({error:config?'이니시스 거래 조회 설정 확인이 필요합니다.':'이니시스 거래 결과를 확인하지 못했습니다. 반복 결제·취소하지 말고 가맹점 관리자에서 확인해주세요.',reconciliationRequired:true},config?503:409);
  }
}
async function paymentLedgerApi(request,env) {
  if (!await adminIdentity(request,env)) return json({error:'관리자 권한이 필요합니다.'},403);
  if (request.method !== 'GET') return json({error:'지원하지 않는 요청입니다.'},405);
  const params=new URL(request.url).searchParams,start=params.get('start'),end=params.get('end');
  try {
    const csv=await readPaymentLedger(env.DB,start,end);
    return new Response(csv,{headers:{'content-type':'text/csv; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','content-disposition':'attachment; filename="medihelpers-ledger-'+start+'-'+end+'.csv"'}});
  } catch(error) {
    if(error.message==='INVALID_DATE_RANGE')return json({error:'조회 기간을 31일 이내의 올바른 날짜로 입력해주세요.'},400);
    if(error.message==='LEDGER_RANGE_TOO_LARGE')return json({error:'거래가 10,000건을 초과했습니다. 누락 방지를 위해 기간을 줄여 다시 내려받아 주세요.'},400);
    return json({error:'결제 원장을 내려받지 못했습니다. 잠시 후 다시 시도해주세요.'},503);
  }
}
async function refundReviewApi(request,env) {
  if (!await adminIdentity(request,env)) return json({error:'관리자 권한이 필요합니다.'},403);
  if (request.method !== 'POST') return json({error:'지원하지 않는 요청입니다.'},405);
  if (!sameOrigin(request)) return json({error:'허용되지 않은 요청입니다.'},403);
  let body;try{body=await readRequestObject(request);}catch{return json({error:'요청 내용을 확인해주세요.'},400);}
  if (!['approve','reject','record_external'].includes(body.decision)) return json({error:'처리 방식을 확인해주세요.'},400);
  await ensureCommerceSchema(env);await ensureTalentCreditSchema(env);await ensureMemberCenterSchema(env);
  const refund=await env.DB.prepare("SELECT r.id,r.order_id AS orderId,r.status,r.reason,o.status AS orderStatus,o.account_id AS accountId,o.order_number AS orderNumber,o.total_amount AS totalAmount,o.metadata_json AS metadataJson,(SELECT COALESCE(SUM(amount),0) FROM payment_refunds WHERE order_id=o.id AND status='succeeded') AS refundedAmount FROM payment_refunds r JOIN payment_orders o ON o.id=r.order_id WHERE r.id=?").bind(String(body.refundId || '')).first();
  if (!refund || !['requested','processing'].includes(refund.status)) return json({error:'처리 대기 중인 환불 요청이 아닙니다.'},409);
  if (body.decision === 'reject') {
    const reason=typeof body.reason==='string'?body.reason.trim():'';
    if(reason.length<5 || reason.length>1000) return json({error:'회원에게 안내할 반려 사유를 5~1,000자로 입력해주세요.'},400);
    if(refund.status!=='requested')return json({error:'처리 중인 취소는 반려할 수 없습니다. 이니시스 내역부터 확인해주세요.'},409);
    try { await rejectRefundRequest(env,refund,reason,(await authenticatedUser(request,env)).email); }
    catch { return json({error:'이미 처리됐거나 저장에 실패했습니다. 목록을 새로고침해 확인해주세요.'},409); }
    return json({saved:true,notified:true});
  }
  const transactions=await env.DB.prepare("SELECT provider,provider_transaction_id AS tid,amount FROM payment_transactions WHERE order_id=? AND transaction_type='capture' AND status='succeeded'").bind(refund.orderId).all();
  const captures=transactions.results||[];
  if (body.decision === 'record_external') {
    if (env.INICIS_REFUND_MODE !== 'manual' || env.INICIS_REFUNDS_ENABLED === 'true') return json({error:'관리자 확인 방식의 환불 기록이 활성화되지 않았습니다.'},503);
    if (refund.status !== 'requested' || !['paid','partially_refunded'].includes(refund.orderStatus) || captures.length !== 1 || captures[0].provider !== 'inicis' || Number(captures[0].amount)!==Number(refund.totalAmount)) return json({error:'취소 기록을 반영할 수 없는 주문입니다. 승인 원장과 처리 중 거래를 대조해주세요.'},409);
    let evidence;
    try { evidence=manualRefundEvidence(body,refund,captures[0]); } catch { return json({error:'원 거래번호·취소 거래번호·금액·취소 후 잔액·취소 시각·회원 안내를 확인해주세요.'},400); }
    try { await recordManualInicisRefund(env,refund,captures[0],evidence,(await authenticatedUser(request,env)).email,talentRevokeStatementsForOrder(env,refund.orderId)); }
    catch { return json({error:'환불 기록을 반영하지 못했습니다. 이미 처리됐거나 저장에 실패했습니다. 목록을 새로고침해 확인해주세요.'},409); }
    return json({saved:true,refunded:true,partial:evidence.remainingAmount>0,amount:evidence.amount,remainingAmount:evidence.remainingAmount,manual:true,verification:'operator_attestation'});
  }
  if (captures.some(row=>row.provider==='inicis')) {
    if (env.INICIS_REFUND_MODE === 'manual') return json({error:'이니시스 관리자에서 전액 취소한 뒤 취소 완료 기록을 반영해주세요.'},409);
    if (env.INICIS_REFUNDS_ENABLED !== 'true') return json({error:'이니시스 취소 연동은 아직 활성화되지 않았습니다. PG 설정과 검증을 먼저 완료해주세요.'},503);
    const prior=await env.DB.prepare("SELECT COUNT(*) AS count FROM payment_transactions WHERE order_id=? AND transaction_type='refund' AND status='succeeded'").bind(refund.orderId).first();
    if (refund.orderStatus !== 'paid' || captures.length !== 1 || Number(captures[0].amount)!==Number(refund.totalAmount) || prior.count) return json({error:'전액 카드 취소 가능한 결제 상태가 아닙니다.'},409);
    try { await inicisRefundFields(env,captures[0].tid,refund.reason); } catch { return json({error:'이니시스 취소 키·서버 IP 설정을 확인해주세요.'},503); }
    if (refund.status==='requested') {
      const claimed=await env.DB.prepare("UPDATE payment_refunds SET status='processing' WHERE id=? AND status='requested'").bind(refund.id).run();
      if (!runChanges(claimed)) return json({error:'이미 처리 중인 환불입니다.'},409);
    }
    const meta=parseJsonObject(refund.metadataJson)||{};delete meta.exposure;
    const finalize=async()=>env.DB.batch([
      env.DB.prepare("UPDATE payment_orders SET status='refunded',metadata_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(JSON.stringify(meta),refund.orderId),
      env.DB.prepare("UPDATE payment_refunds SET status='succeeded',amount=?,processed_at=CURRENT_TIMESTAMP WHERE id=?").bind(refund.totalAmount,refund.id),
      env.DB.prepare("INSERT OR IGNORE INTO payment_transactions (id,order_id,transaction_type,provider,provider_transaction_id,amount,status,processed_at) VALUES (?,?,'refund','inicis',?,?,'succeeded',CURRENT_TIMESTAMP)").bind('inicis-refund-'+refund.id,refund.orderId,captures[0].tid,refund.totalAmount),
      ...talentRevokeStatementsForOrder(env,refund.orderId),
      ...refundResultStatements(env,refund,'주문 '+refund.orderNumber+' · 전액 환불이 완료되었습니다.','full'),
      ...(meta.contentRecordId ? [env.DB.prepare("UPDATE admin_content_records SET status='hidden',updated_at=CURRENT_TIMESTAMP WHERE id=? AND NOT EXISTS (SELECT 1 FROM payment_orders WHERE id<>? AND status='paid' AND json_extract(metadata_json,'$.contentRecordId')=? AND json_extract(metadata_json,'$.exposure.end')>=date('now'))").bind(meta.contentRecordId,refund.orderId,meta.contentRecordId)] : []),
      env.DB.prepare("INSERT OR IGNORE INTO payment_events (id,order_id,actor_key,event_type,detail_json) VALUES (?,?,?,'inicis_refund_completed',?)").bind('inicis-refund-event-'+refund.id,refund.orderId,(await authenticatedUser(request,env)).email,JSON.stringify({refundId:refund.id,amount:refund.totalAmount})),
      env.DB.prepare("UPDATE payment_pg_refunds SET status='completed',updated_at=CURRENT_TIMESTAMP WHERE order_id=?").bind(refund.orderId)
    ]);
    const outcome=await processInicisRefund(env,refund,captures[0].tid,finalize);
    if (outcome.status==='refunded') return json({saved:true,refunded:true,virtual:false});
    return json({error:outcome.status==='pending_local'?'PG 취소는 확인됐지만 권한 회수 저장을 완료하지 못했습니다. 처리 결과 확인을 다시 눌러주세요.':'취소 결과를 확인 중입니다. PG 거래 내역과 대사하기 전 중복 취소하지 마세요.',reconciliationRequired:true},409);
  }
  if (String(env.PAYMENT_LIVE)==='true' || env.INICIS_MID || env.INICIS_SIGN_KEY || !(transactions.results||[]).length || (transactions.results||[]).some(row=>!['virtual','test','mock'].includes(row.provider))) return json({error:'실결제 환불은 PG 취소 결과 검증 연동이 필요합니다. 현재 화면은 가상 결제 환불 테스트 전용입니다.'},503);
  if (refund.orderStatus !== 'paid') return json({error:'전액 취소 가능한 결제 상태가 아닙니다.'},409);
  const claimed=await env.DB.prepare("UPDATE payment_refunds SET status='processing' WHERE id=? AND status='requested'").bind(refund.id).run();
  if (!runChanges(claimed)) return json({error:'이미 처리 중인 환불입니다.'},409);
  const meta=parseJsonObject(refund.metadataJson)||{};delete meta.exposure;
  try {
    await env.DB.batch([
      env.DB.prepare("UPDATE payment_orders SET status='refunded',metadata_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(JSON.stringify(meta),refund.orderId),
      env.DB.prepare("UPDATE payment_refunds SET status='succeeded',amount=?,processed_at=CURRENT_TIMESTAMP WHERE id=?").bind(refund.totalAmount,refund.id),
      env.DB.prepare("INSERT INTO payment_transactions (id,order_id,transaction_type,provider,provider_transaction_id,amount,status,processed_at) VALUES (?,?,'refund','virtual',?,?,'succeeded',CURRENT_TIMESTAMP)").bind(crypto.randomUUID(),refund.orderId,refund.id,refund.totalAmount),
      ...talentRevokeStatementsForOrder(env,refund.orderId),
      ...refundResultStatements(env,refund,'주문 '+refund.orderNumber+' · 전액 환불이 완료되었습니다.','full'),
      ...(meta.contentRecordId ? [env.DB.prepare("UPDATE admin_content_records SET status='hidden',updated_at=CURRENT_TIMESTAMP WHERE id=? AND NOT EXISTS (SELECT 1 FROM payment_orders WHERE id<>? AND status='paid' AND json_extract(metadata_json,'$.contentRecordId')=? AND json_extract(metadata_json,'$.exposure.end')>=date('now'))").bind(meta.contentRecordId,refund.orderId,meta.contentRecordId)] : []),
      env.DB.prepare("INSERT INTO payment_events (id,order_id,actor_key,event_type,detail_json) VALUES (?,?,?,'virtual_refund_completed',?)").bind(crypto.randomUUID(),refund.orderId,(await authenticatedUser(request,env)).email,JSON.stringify({refundId:refund.id,amount:refund.totalAmount}))
    ]);
  }catch(error){await env.DB.prepare("UPDATE payment_refunds SET status='requested' WHERE id=? AND status='processing'").bind(refund.id).run();return json({error:'환불을 완료하지 못했습니다. 결제 내역은 유지되며 다시 시도할 수 있습니다.'},503);}
  return json({saved:true,refunded:true,virtual:true});
}
async function legacyRecruitmentLink(request, env) {
  const headers = { 'cache-control':'no-store', 'x-content-type-options':'nosniff' };
  if (!['GET','HEAD'].includes(request.method)) return new Response('Method Not Allowed', {status:405,headers:{...headers,allow:'GET, HEAD'}});
  const params = new URL(request.url).searchParams;
  const values = params.getAll('no');
  if (values.length !== 1 || !/^[1-9][0-9]{0,14}$/.test(values[0])) return new Response('Not Found',{status:404,headers});
  if (!env.DB) return new Response('Service Unavailable',{status:503,headers});
  const feature = await env.DB.prepare("SELECT enabled FROM feature_flags WHERE flag_key='doctorRecruitment'").first();
  if (feature && !feature.enabled) return new Response('Not Found',{status:404,headers});
  // Exact legacy source mapping only. Never infer ownership or publish a migration draft.
  const sourceUrl = 'https://www.medihelpers.co.kr/work/employ_detail.html?no=' + values[0];
  const found = await env.DB.prepare("SELECT id,payload_json AS payloadJson FROM admin_content_records WHERE content_type='doctor_job' AND status='published' AND visibility='public' AND json_valid(payload_json) AND json_extract(payload_json,'$.migration.sourceUrl')=? LIMIT 2").bind(sourceUrl).all();
  const rows = found.results || [];
  if (rows.length !== 1) return new Response('Not Found',{status:404,headers});
  const payload = normalizeAdPayloadExposure(JSON.parse(rows[0].payloadJson));
  if (isAdExposureExpired(payload)) return new Response('Not Found',{status:404,headers});
  // Relative destination prevents external redirects; discard old query parameters.
  return new Response(null,{status:301,headers:{...headers,location:'/jobs/admin-' + encodeURIComponent(rows[0].id)}});
}
async function responseFor(request, env, ctx) {
  const canonical = paymentCanonicalRedirect(request, env);
  if (canonical) return canonical;
  const pathname = new URL(request.url).pathname;
  try { decodeURIComponent(pathname); } catch {
    return new Response(request.method === 'HEAD' ? null : '주소 형식이 올바르지 않습니다. 메디헬퍼스 홈에서 다시 찾아주세요.', { status:400, headers:{ 'content-type':'text/plain; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff' } });
  }
  if (pathname === '/api/payment-close') return inicisCloseResponse(request, env);
  if (pathname === '/work/employ_detail.html' || pathname === '/m/content/work_employ_detail.html') return legacyRecruitmentLink(request,env);
  if (pathname === '/api/admin-payment-inquiry') return paymentInquiryApi(request,env);
  if (pathname === '/api/admin-payment-ledger') return paymentLedgerApi(request,env);
  if (pathname === '/api/admin-refund-review') return refundReviewApi(request,env);
  if (pathname === '/api/categories') return publicCategoriesApi(request, env);
  if (pathname === '/api/site-operations') return publicSiteOperationsApi(request, env);
  if (pathname === '/api/auth/change-password' || pathname === '/api/auth/register' || pathname === '/api/auth/login' || pathname === '/api/auth/logout' || pathname === '/api/auth/test-switch') return authApi(request, env, pathname, ctx);
  if (pathname === '/api/account-recovery') return accountRecoveryApi(request, env, ctx);
  if (pathname === '/api/account') return accountApi(request, env, ctx);
  if (pathname === '/api/member-center') return memberCenterApi(request, env);
  if (pathname === '/api/resumes') return resumeApi(request, env);
  if (pathname === '/api/job-seeker-posts' || pathname.startsWith('/api/job-seeker-posts/')) return jobSeekerPostApi(request, env, pathname);
  if (pathname === '/api/saved-jobs') return savedJobsApi(request, env);
  if (pathname === '/api/talent-unlocks') return talentUnlockHistoryApi(request, env);
  if (pathname.startsWith('/api/talent-detail/')) return talentDetailApi(request, env, pathname);
  if (pathname === '/api/payment-orders') return paymentOrderApi(request, env);
  if (pathname === '/api/payment-approve') return paymentApproveApi(request, env);
  if (pathname === '/api/consultations' || pathname.startsWith('/api/consultations/')) return consultationApi(request, env, pathname);
  if (pathname === '/api/recruitment-crm' || pathname.startsWith('/api/recruitment-crm/')) return recruitmentCrmApi(request, env, pathname);
  if (pathname === '/api/talent-access-audit') return talentAccessAuditApi(request, env);
  if (pathname === '/api/admin-console') return adminConsoleApi(request, env, ctx);
  if (pathname.startsWith('/api/admin-hospital-verifications/') && (pathname.endsWith('/document') || pathname.endsWith('/complete'))) return hospitalVerificationDocumentApi(request, env, pathname);
  if (pathname === '/api/uploads' || pathname.startsWith('/api/uploads/')) return uploadApi(request, env, pathname);
  if (pathname === '/api/admin-backups') return adminBackupsApi(request, env);
  if (pathname === '/api/data-protection-health') return dataProtectionHealthApi(request, env);
  // 알려지지 않은 API 경로를 SPA로 넘기면 HTML 200이 반환되어 연동 실패를
  // 성공 응답으로 오인할 수 있다. API 네임스페이스는 항상 JSON 404로 끝낸다.
  if (pathname.startsWith('/api/')) return json({ error:'API 경로를 찾을 수 없습니다.' }, 404);
  // Never acknowledge an unregistered callback/write URL with the SPA's HTML 200.
  // All supported mutation APIs have already been dispatched above.
  if (!['GET','HEAD'].includes(request.method)) return new Response('Method Not Allowed', {status:405,headers:{allow:'GET, HEAD','cache-control':'no-store','x-content-type-options':'nosniff'}});
  // Retired server scripts must not fall through to the SPA with a misleading 200.
  const retiredPath = decodeURIComponent(pathname).toLowerCase();
  if (retiredPath.startsWith('/rankup_module/') || retiredPath.startsWith('/rad/') || retiredPath.split('/').some(segment => ['.php','.asp','.aspx','.jsp'].some(extension => segment.endsWith(extension)))) {
    return new Response(request.method === 'HEAD' ? null : '이전 사이트의 처리 주소입니다. 이 화면은 결제 성공 또는 실패를 의미하지 않습니다. 결제하셨다면 재결제하지 말고 메디헬퍼스 고객센터(051-342-5463)에 확인해 주세요.', {status:410,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
  }
  if (pathname === '/robots.txt') return new Response(env.STAGING_NOINDEX==='true' ? 'User-agent: *\\nDisallow: /\\n' : robotsText(request), { status:200, headers:{ 'content-type':'text/plain; charset=utf-8', 'cache-control':'public, max-age=3600', 'x-content-type-options':'nosniff' } });
  if (pathname === '/sitemap.xml') return new Response(sitemapXml(request), { status:200, headers:{ 'content-type':'application/xml; charset=utf-8', 'cache-control':'public, max-age=3600', 'x-content-type-options':'nosniff' } });
  if (pathname === '/manifest.webmanifest') return new Response(webManifest, { status:200, headers:{ 'content-type':'application/manifest+json; charset=utf-8', 'cache-control':'public, max-age=86400', 'x-content-type-options':'nosniff' } });
  if (Object.hasOwn(builtAssets, pathname)) {
    const asset = builtAssets[pathname];
    return new Response(asset.body, { status:200, headers:{ 'content-type':asset.type, 'cache-control':'public, max-age=31536000, immutable', 'x-content-type-options':'nosniff' } });
  }
  if (pathname === '/medihelpers-logo.svg') return new Response(logoSvg, { status: 200, headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' } });
${inlineAssets ? `  if (pathname === '/og-medihelpers.jpg') return new Response(binary(ogBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400' } });
  if (pathname === '/og-medihelpers-v2.jpg') return new Response(binary(ogBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/favicon.png') return new Response(binary(faviconBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/apple-touch-icon.png') return new Response(binary(appleIconBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/samcheonpo-jeil-brand-mark.png') return new Response(binary(samcheonpoBrandBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/samcheonpo-jeil-horizontal-logo-v2.png') return new Response(binary(samcheonpoHorizontalLogoBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/isarang-children-brand-mark.png') return new Response(binary(isarangBrandBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/isarang-children-recruitment-banner-v2.png') return new Response(binary(isarangBannerBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-general-v1.jpg') return new Response(binary(recruitGeneralBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-spine-v1.jpg') return new Response(binary(recruitSpineBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-checkup-v1.jpg') return new Response(binary(recruitCheckupBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-women-v1.jpg') return new Response(binary(recruitWomenBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-diagnostics-v1.jpg') return new Response(binary(recruitDiagnosticsBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-pediatric-v1.jpg') return new Response(binary(recruitPediatricBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/recruit-wellness-v1.jpg') return new Response(binary(recruitWellnessBannerBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/templates/medical-blue-v1.jpg') return new Response(binary(medicalBlueTemplateBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/templates/wellness-mint-v1.jpg') return new Response(binary(wellnessMintTemplateBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/templates/diagnostic-navy-v1.jpg') return new Response(binary(diagnosticNavyTemplateBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/templates/care-lavender-v1.jpg') return new Response(binary(careLavenderTemplateBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/templates/rehab-coral-v1.jpg') return new Response(binary(rehabCoralTemplateBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/banners/templates/surgical-teal-v1.jpg') return new Response(binary(surgicalTealTemplateBase64), { status: 200, headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/assets/medi-angel-assistant-v2.png') return new Response(binary(mediAngelBase64), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } });
  if (pathname === '/hero-medihelpers-poster.jpg') return binaryAsset(request, heroPosterBase64, 'image/jpeg');
  if (pathname === '/hero-medihelpers.mp4') return binaryAsset(request, heroVideoBase64, 'video/mp4');` : `  // [Cloudflare] 정적 파일은 Static Assets 바인딩이 서빙한다(Worker 번들에 인라인하지 않음).
  if (pathname.includes('.') && env.ASSETS) {
    const assetResponse = await env.ASSETS.fetch(request);
    if (assetResponse && assetResponse.status !== 404) return assetResponse;
  }`}
  if (pathname.startsWith('/assets/')) return new Response('Not Found', { status:404, headers:{ 'cache-control':'no-store', 'x-content-type-options':'nosniff' } });
  if (!pathname.includes('.')) return new Response(htmlDocument(request), { status: 200, headers: {
    'content-type': 'text/html; charset=utf-8',
    // 로그인·권한 로직이 바뀐 뒤 다른 PC가 이전 HTML을 재사용하지 않도록 SPA 문서는
    // 캐시하지 않는다. 해시가 붙은 CSS/JS 자산은 아래의 immutable 정책을 그대로 쓴다.
    'cache-control': 'no-store, max-age=0, must-revalidate',
    // [보안] 기본 보안 헤더. 이니시스 결제창(stdpay/stgstdpay)은 반드시 허용해야 결제가 동작한다.
    'content-security-policy': [
      "default-src 'self'",
      // 이니시스 결제창 + 다음(카카오) 우편번호 검색 스크립트를 허용한다.
      "script-src 'self' 'unsafe-inline' https://stdpay.inicis.com https://stgstdpay.inicis.com https://stdux.inicis.com https://t1.daumcdn.net https://ssl.daumcdn.net https://dapi.kakao.com",
      // 구글 폰트(Manrope·Noto Sans KR)를 허용해야 한다. 빼면 CSP가 스타일시트를 막아
      // 사이트 전체가 대체 글꼴로 렌더된다(배포본에서 실제로 발생했던 회귀).
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://stdpay.inicis.com https://stgstdpay.inicis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob:",
      "connect-src 'self' https://stdpay.inicis.com https://stgstdpay.inicis.com https://dapi.kakao.com https://*.daumcdn.net https://*.kakao.com",
      // 카카오 우편번호 스크립트의 현재 운영 iframe은 postcode.map.kakao.com을 사용한다.
      // 이전 daum.net 주소도 호환성을 위해 유지한다.
      "frame-src 'self' https://stdpay.inicis.com https://stgstdpay.inicis.com https://postcode.map.kakao.com https://postcode.map.daum.net https://www.google.com",
      "form-action 'self' https://stdpay.inicis.com https://stgstdpay.inicis.com https://mobile.inicis.com",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'"
    ].join('; '),
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=()'
  } });
  return new Response('Not Found', { status: 404 });
}
export default {
  async scheduled(event, env, ctx) {
    const task = (async () => {
      if (env?.DB && env.STAGING_READ_ONLY !== 'true' && (env.MIGRATION_MODE || 'open') === 'open') {
        await ensureMemberCenterSchema(env, { expirePosts:false });
        await expireJobPosts(env);
      }
      return runBoundedD1Retention(env);
    })();
    if (ctx?.waitUntil) ctx.waitUntil(task);
    return await task;
  },
  async fetch(request, env, ctx) {
    try {
      ${target === 'cloudflare' ? `// Explicit transition flag only; keep old replies ahead of new-site maintenance.
      const legacyResponse = await legacyPaymentBridge(request, env);
      if (legacyResponse) return legacyResponse;` : ''}
      const adminAuthentication = await stagingAdminAuthentication(request, env);
      const maintenanceResponse = migrationGate(request, adminAuthentication ? {...env,STAGING_READ_ONLY:'false'} : env);
      if (maintenanceResponse) return maintenanceResponse;
      const today = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0,10);
      if (migrationControl(env).mode === 'open' && ctx && ctx.waitUntil && env && env.DB && env.BACKUPS && globalThis.__mhProtectionDate !== today) {
        globalThis.__mhProtectionDate = today;
        ctx.waitUntil(runDailyDataProtection(env).catch(() => { globalThis.__mhProtectionDate = ''; }));
      }
      const response = await responseFor(request, env, ctx);
      if (env.STAGING_NOINDEX==='true') {
        const headers = new Headers(response.headers);
        headers.set('x-robots-tag','noindex, nofollow');
        return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
      }
      return response;
    } catch (error) {
      // [보안] 최상위 안전망. 핸들러 안에서 잡지 못한 DB 예외 등이 밖으로 나가면
      // 런타임이 D1 오류 문구가 담긴 HTML 500을 그대로 노출한다(내부정보 유출 + JSON 계약 깨짐).
      // API 경로는 JSON {error}, 그 외(HTML 페이지)는 일반 텍스트로 통일한다.
      let isApi = false;
      try { isApi = new URL(request.url).pathname.startsWith('/api/'); } catch {}
      if (isApi && error instanceof URIError) return json({ error:'주소 형식이 올바르지 않습니다.' }, 400);
      const unavailable = serviceFailure(error);
      if (unavailable) return new Response(isApi ? JSON.stringify(unavailable.body) : unavailable.body.error, { status:unavailable.status, headers:{ ...unavailable.headers, 'content-type':isApi ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8' } });
      if (isApi) {
        return new Response(JSON.stringify({ error: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
      }
      return new Response('일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  }
};
${sitesOnlyExports}
${inlineAssets ? '' : `
// [Cloudflare Workers] 진입점은 위의 \`export default { fetch }\`를 그대로 사용한다.
// env로 D1(DB)·시크릿·ASSETS 바인딩이 주입된다.`}
`;
await writeFile(`${outRoot}/server/index.js`, server, 'utf8');

if (!inlineAssets) {
  // Cloudflare 배포 설정. 시크릿(INICIS_* 등)은 파일에 넣지 않고 `wrangler secret put`으로 주입한다.
  const wrangler = [
    'name = "medihelpers-career"',
    'main = "server/index.js"',
    'compatibility_date = "2026-07-01"',
    'compatibility_flags = ["nodejs_compat"]',
    '',
    '# 정적 파일(HTML 제외한 이미지·영상·JS·CSS)은 Worker 번들이 아니라 Static Assets로 서빙한다.',
    '[assets]',
    'directory = "./public"',
    'binding = "ASSETS"',
    '# HTML의 canonical·no-store와 API 권한 검사는 반드시 Worker를 통과한다.',
    'run_worker_first = true',
    '',
    '# D1: 실제 database_id는 `wrangler d1 create medihelpers` 후 채워 넣는다.',
    '[[d1_databases]]',
    'binding = "DB"',
    'database_name = "medihelpers"',
    'database_id = "REPLACE_WITH_D1_DATABASE_ID"',
    'migrations_dir = "drizzle"',
    '',
    '# 무료 운영 기본 구성: R2 바인딩 없음. 업로드는 D1 저장소를 사용한다.',
    '# DB 백업은 scripts/backup-d1.ps1로 별도 보관한다. 자동 외부 백업은 아님.',
    '',
    '[vars]',
    '# 공개 가능한 값만 여기에. 비밀값은 wrangler secret put 사용.',
    '# SITE_ORIGIN = "https://medihelpers.co.kr"',
    '# 운영 준비 기본값: 테스트 로그인 차단, 키 누락 시 가상 승인 금지.',
    'TEST_ACCOUNT_SWITCH_ENABLED = "false"',
    'D1_UPLOADS_ENABLED = "true"',
    'D1_RETENTION_ENABLED = "false"',
    'PAYMENT_LIVE = "true"',
    'SIGNUP_ENABLED = "false"',
    '# 이전 준비 중 신규 환경은 점검 상태. 대사/승인 후에만 open으로 전환.',
    'MIGRATION_MODE = "drain"',
    'CHECKOUT_ENABLED = "false"',
    'INICIS_REFUND_MODE = "manual"',
    'INICIS_REFUNDS_ENABLED = "false"',
    'LEGAL_DOCUMENT_STATUS = "draft"',
    '# ADMIN_EMAILS는 검증된 실제 운영자만 secret으로 설정한다.',
    ''
  ].join('\n');
  await writeFile(`${outRoot}/wrangler.toml`, wrangler, 'utf8');
}
