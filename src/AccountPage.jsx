import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_MODE } from './demoMode.js';
import { normalizeWebsiteUrl } from './websiteUrl.js';
import { notifyAction } from './confirmAction.js';
import PrivacyNotice from './PrivacyNotice.jsx';
import { PRIVACY_FORM_VERSION } from './privacyConsent.js';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Building2, Check, CircleCheck, LoaderCircle,
  FileCheck2, LockKeyhole, Mail, ShieldAlert, ShieldCheck, Sparkles, Stethoscope, Upload, UserRound, X
} from 'lucide-react';
import { accountRoleLabel, validateSignup, DOCTOR_PROFESSIONS, OTHER_MEDICAL_PROFESSIONS } from './signupModel.js';
import {
  allConsentsAccepted,
  clearDraftFields,
  createEmptyDraft,
  fieldsForRole,
  formatKoreanPhone,
  hospitalAccountFields,
  hospitalInfoFields,
  individualAccountFields,
  individualProfileFields,
  setAllConsents,
  validateApplicationDraft,
  validateField
} from './signupFields.js';
import { withBase } from './basePath.js';
import { authRequest, publishAuthChange, TEST_ACCOUNTS } from './accountApi.js';
export { authRequest, TEST_ACCOUNTS } from './accountApi.js';
import { resolveLoginDestination } from './loginRedirect.js';
import { revealAndFocusField } from './formFocus.js';

const initialForm = (role = '') => ({
  role,
  termsAccepted: false,
  ageConfirmed: false,
  privacyAcknowledged: false
});

const roleContent = {
  doctor: {
    label: '의료인 회원',
    eyebrow: 'INDIVIDUAL MEMBER',
    title: '의료인 회원가입',
    description: '의사·의료인 채용정보 탐색과 비공개 이직 상담을 위한 개인 계정입니다.',
    afterTitle: '직군을 선택해 간편하게 가입',
    afterCopy: '의사와 다른 의료직군은 선택한 직군으로 구분합니다. 면허번호나 자격 서류 제출 없이 가입할 수 있습니다.',
    benefits: [
      '채용공고 탐색과 관심공고 저장',
      '비공개 이직 상담 우선 연결',
      '지원·제안 진행 상황 관리'
    ],
    icon: Stethoscope
  },
  hospital: {
    label: '병원 회원',
    eyebrow: 'MEDICAL INSTITUTION',
    title: '병원 회원가입',
    description: '채용 의뢰와 메디헬퍼스 헤드헌터 상담을 위한 기관 담당자 계정입니다.',
    afterTitle: '가입 즉시 병원 기능 이용',
    afterCopy: '사업자등록증은 기관 정보 확인과 허위·도용 가입 방지에만 사용합니다. 가입과 로그인은 바로 완료됩니다.',
    benefits: [
      '채용공고 등록과 노출 관리',
      '전담 헤드헌터 후보 상담',
      '채용 진행 상황과 상담 관리'
    ],
    icon: Building2
  }
};

// 프론트엔드 전용 신청 폼의 입력 필드 메타데이터입니다.
// autocomplete / inputMode / label 은 접근성과 입력 편의를 위해 필드별로 지정합니다.
const FIELD_META = {
  name: { label: '담당자 성명', type: 'text', autoComplete: 'name', placeholder: '예: 홍길동' },
  phone: { label: '휴대폰 번호', type: 'tel', autoComplete: 'tel', inputMode: 'numeric', placeholder: '010-1234-5678', phone: true, maxLength: 13, hint: '숫자만 입력해도 하이픈이 자동으로 표시됩니다. 상담·채용 연락에만 사용합니다.' },
  loginId: { label: '아이디', type: 'text', autoComplete: 'username', placeholder: '영문·숫자 4~30자', maxLength: 30, hint: '영문·숫자·밑줄·하이픈을 사용할 수 있습니다. 대소문자를 구분합니다.', wide: true, compact: true },
  email: { label: '연락 이메일', type: 'email', autoComplete: 'email', inputMode: 'email', placeholder: 'hr@hospital.co.kr', hint: '계정 복구와 서비스 안내에 사용합니다. 로그인은 아이디로 할 수 있습니다.', wide: true, compact: true },
  password: { label: '비밀번호', type: 'password', autoComplete: 'new-password', placeholder: '영문·숫자 포함 8~128자', hint: '영문과 숫자를 모두 포함해 8~128자로 만들어주세요.' },
  passwordConfirm: { label: '비밀번호 확인', type: 'password', autoComplete: 'new-password', placeholder: '비밀번호를 한 번 더 입력' },
  professionType: {
    label: '의료 직군',
    type: 'select',
    placeholder: '직군을 선택해주세요',
    optionGroups: [{ label:'의사 직군', options:DOCTOR_PROFESSIONS }, { label:'그 외 의료직군', options:OTHER_MEDICAL_PROFESSIONS }]
  },
  specialty: { label: '전문 분야·주요 업무', optional: true, type: 'text', placeholder: '예: 정형외과 전문의, MRI 방사선사, 외래 간호', hint: '가입 후 이력서나 구직글을 작성할 때 입력해도 됩니다.' },
  region: {
    label: '현재 활동 지역',
    type: 'select',
    placeholder: '지역을 선택해주세요',
    options: ['서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주', '전국·해외']
  },
  birthYear: { label: '출생연도', optional: true, type: 'number', inputMode: 'numeric', placeholder: '예: 1985', hint: '기본 가입에는 필수가 아니며 이력서에서 나중에 입력할 수 있습니다.' },
  gender: { label: '성별', optional: true, type: 'select', placeholder: '선택하지 않음', options: ['남성', '여성', '직접 밝히지 않음'] },
  hospitalRole: { label: '담당자 직책', optional: true, type: 'text', autoComplete: 'organization-title', placeholder: '예: 행정팀장, 원장' },
  department: { label: '부서명', optional: true, type: 'text', placeholder: '예: 인사팀, 원무과' },
  hospitalName: { label: '병원·기관명', type: 'text', autoComplete: 'organization', placeholder: '예: 서울메디컬센터' },
  institutionType: { label: '기관 유형', optional: true, type: 'select', placeholder: '기관 유형 선택', options: ['종합병원', '병원', '요양병원', '한방병원', '의원', '검진·전문센터', '기타 의료기관'] },
  representativeName: { label: '대표자명', type: 'text', placeholder: '예: 김메디' },
  businessNumber: { label: '사업자등록번호', type: 'text', inputMode: 'numeric', placeholder: '000-00-00000', hint: '10자리 숫자. 기관 정보와 광고 결제 내역 연결에 사용합니다.' },
  address: { label: '병원 주소', type: 'text', autoComplete: 'street-address', placeholder: '주소를 검색하거나 직접 입력해주세요', hint: '검색이 열리지 않으면 도로명 또는 지번 주소를 직접 입력할 수 있습니다.', wide: true, addressSearch: true },
  addressDetail: { label: '상세 주소', optional: true, type: 'text', placeholder: '예: 5층 인사팀', wide: true },
  website: { label: '홈페이지', optional: true, type: 'text', autoComplete: 'url', placeholder: 'www.hospital.co.kr' },
  fax: { label: '팩스번호', optional: true, type: 'tel', inputMode: 'numeric', placeholder: '02-0000-0000', phone: true }
};

async function accountRequest(method = 'GET', body, { signal } = {}) {
  const response = await fetch('/api/account', {
    method,
    credentials: 'same-origin',
    signal,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const staticError = new Error('회원 시스템을 사용할 수 없는 배포 환경입니다.');
    staticError.code = 'STATIC_HOSTING';
    throw staticError;
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청을 처리하지 못했습니다.');
  return data;
}


function MemberTypeChooser() {
  return <section className="signup-card member-type-card">
    <span className="signup-card-icon"><UserRound /></span>
    <small>CHOOSE YOUR ACCOUNT</small>
    <h2>회원 유형을 선택해주세요</h2>
    <p>개인 구직자와 병원 채용 담당자는 이용 목적과 확인 절차가 달라 계정을 구분해 운영합니다.</p>
    <div className="member-type-grid">
      <a className="doctor-choice" href={withBase('/signup/doctor')}><span><Stethoscope /></span><div><small>INDIVIDUAL · 의료인 회원</small><strong>채용정보를 찾고 있어요</strong><p>의사·의료인 채용정보 · 비공개 상담 · 이력서 관리</p><b>의료인 회원으로 시작하기 <ArrowRight /></b></div></a>
      <a className="hospital-choice" href={withBase('/signup/hospital')}><span><Building2 /></span><div><small>HOSPITAL · 병원 회원</small><strong>의사를 채용하고 싶어요</strong><p>초빙공고 등록 · 후보 추천 · 채용 진행 관리</p><b>병원 회원으로 시작하기 <ArrowRight /></b></div></a>
    </div>
    <div className="signup-existing-account">이미 메디헬퍼스 계정이 있으신가요? <a href={withBase('/login')}>아이디로 로그인</a></div>
  </section>;
}

// 다음(카카오) 우편번호 서비스로 실제 주소를 검색해 입력한다.
// 스크립트는 한 번만 로드하고, 검색 완료 시 도로명 주소를 콜백으로 전달한다.
let daumPostcodeLoading = null;
function loadDaumPostcode() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'));
  if (window.daum && window.daum.Postcode) return Promise.resolve();
  if (daumPostcodeLoading) return daumPostcodeLoading;
  daumPostcodeLoading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => { daumPostcodeLoading = null; reject(new Error('주소 검색을 불러오지 못했습니다.')); };
    document.head.appendChild(script);
  });
  return daumPostcodeLoading;
}
function openAddressSearch(onSelect) {
  loadDaumPostcode().then(() => {
    // [중요] .open()은 팝업 창을 띄우는데, 그 창(about:blank)이 우리 페이지의 CSP를
    // 물려받아 카카오 우편번호 콘텐츠가 '콘텐츠 차단'으로 막힌다(빨간 금지 화면).
    // 대신 .embed()로 우리 페이지 안 iframe에 넣으면 frame-src 허용만으로 정상 동작한다.
    const overlay = document.createElement('div');
    overlay.className = 'address-search-overlay';
    const panel = document.createElement('div');
    panel.className = 'address-search-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'address-search-title');
    const bar = document.createElement('div');
    bar.className = 'address-search-bar';
    const heading = document.createElement('div');
    heading.className = 'address-search-heading';
    const title = document.createElement('strong');
    title.id = 'address-search-title';
    title.textContent = '주소 검색';
    const subtitle = document.createElement('small');
    subtitle.textContent = '도로명, 건물명 또는 지번으로 찾아보세요';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', '주소 검색 닫기');
    closeBtn.title = '닫기';
    closeBtn.textContent = '×';
    heading.appendChild(title);
    heading.appendChild(subtitle);
    bar.appendChild(heading);
    bar.appendChild(closeBtn);
    const host = document.createElement('div');
    host.className = 'address-search-embed';
    panel.appendChild(bar);
    panel.appendChild(host);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    let closed = false;
    const handleKeydown = (event) => { if (event.key === 'Escape') cleanup(); };
    const cleanup = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', handleKeydown);
      document.body.style.overflow = previousOverflow;
      try { document.body.removeChild(overlay); } catch {}
    };
    closeBtn.addEventListener('click', cleanup);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(); });
    document.addEventListener('keydown', handleKeydown);
    closeBtn.focus();
    new window.daum.Postcode({
      oncomplete: (data) => {
        const addr = data.roadAddress || data.jibunAddress || data.address || '';
        onSelect(addr);
        cleanup();
      },
      onclose: () => cleanup(),
      width: '100%',
      height: '100%'
    }).embed(host);
  }).catch(() => {
    if (typeof window !== 'undefined') void notifyAction('주소 검색을 열 수 없습니다. 병원 주소란에 직접 입력해주세요.');
  });
}

function SignupField({ fieldId, meta, value, error, onChange, onBlur }) {
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;
  const describedBy = [meta.hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return <div className={`signup-field ${meta.wide ? 'wide' : ''} ${meta.compact ? 'compact-wide' : ''} ${error ? 'has-error' : ''}`}>
    <label htmlFor={fieldId}>{meta.label}{meta.optional ? <small>선택</small> : <b>*(필수)</b>}</label>
    {meta.addressSearch ? <div className="signup-address-row">
      <input
        id={fieldId}
        name={fieldId}
        type="text"
        autoComplete={meta.autoComplete}
        required={!meta.optional}
        aria-required={!meta.optional ? 'true' : undefined}
        placeholder={meta.placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
      />
      <button type="button" className="button outline signup-address-btn" onClick={() => openAddressSearch((addr) => { onChange(addr); onBlur?.(); })}>주소 검색</button>
    </div> : meta.type === 'select' ? <select
      id={fieldId}
      name={fieldId}
      value={value}
      required={!meta.optional}
      aria-required={!meta.optional ? 'true' : undefined}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
    >
      <option value="">{meta.placeholder}</option>
      {meta.optionGroups ? meta.optionGroups.map(group => <optgroup key={group.label} label={group.label}>{group.options.map(option => <option key={option} value={option}>{option}</option>)}</optgroup>) : meta.options.map((option) => <option key={option} value={option}>{option}</option>)}
    </select> : <input
      id={fieldId}
      name={fieldId}
      type={meta.type}
      autoComplete={meta.autoComplete}
      inputMode={meta.inputMode}
      maxLength={meta.maxLength}
      placeholder={meta.placeholder}
      value={value}
      required={!meta.optional}
      aria-required={!meta.optional ? 'true' : undefined}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
    />}
    {meta.hint && !error && <small id={hintId} className="signup-field-hint">{meta.hint}</small>}
    {error && <em id={errorId} className="signup-field-error" role="alert">{error}</em>}
  </div>;
}

// 정식 오픈 전(백엔드 signupEnabled=false)에서 동작하는 프론트엔드 전용 회원가입 신청 폼입니다.


function AgreementItem({ id, checked, onChange, title, children, optional = false }) {
  return <article className="signup-agreement-item">
    <div className="signup-agreement-heading">
      <label htmlFor={id}>
        <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
        <span><b className={optional ? 'is-optional' : ''}>{optional ? '선택' : '필수'}</b><strong>{title}</strong></span>
      </label>
      <details>
        <summary>내용 보기</summary>
        <div className="signup-legal-copy">{children}</div>
      </details>
    </div>
  </article>;
}

function TermsCopy() {
  return <>
    <h4>서비스 이용약관 필수 안내</h4>
    <dl>
      <div><dt>서비스 범위</dt><dd>의사·의료인 채용정보, 인재정보, 비공개 이직상담, 병원 채용의뢰 및 관련 관리 서비스를 제공합니다.</dd></div>
      <div><dt>계정과 확인</dt><dd>계정은 가입자 본인 또는 등록된 병원 담당자만 사용할 수 있습니다. 개인 회원은 선택한 의료 직군으로 구분합니다. 병원 회원가입은 사업자등록증 제출과 함께 즉시 완료됩니다.</dd></div>
      <div><dt>이용자 의무</dt><dd>허위 공고, 타인의 정보 도용, 무단 연락처 수집·판매, 후보자 동의 없는 개인정보 전달을 금지합니다.</dd></div>
      <div><dt>유료 서비스</dt><dd>공고·열람·채용 상품의 금액, 제공기간, 청약철회·환불조건은 결제 전에 별도로 안내하고 확인을 받습니다.</dd></div>
      <div><dt>서비스 제한</dt><dd>약관 위반, 허위 기관·자격 정보, 개인정보 침해가 확인되면 게시물 또는 계정 이용을 제한할 수 있습니다.</dd></div>
      <div><dt>시행일</dt><dd>2026년 7월 18일 (이용약관 v1.0)</dd></div>
    </dl>
    <p className="signup-legal-notice"><b>운영자: 메디헬퍼스 대표 이형석</b> 사업자등록번호 873-92-00515 · 직업정보제공사업 부산북부지청 제2017-1호. 가입 전에 <a href={withBase('/terms')} target="_blank" rel="noreferrer">이용약관 전문</a>을 확인할 수 있습니다.</p>
  </>;
}

function PrivacyCopy({ memberType }) {
  return <>
    <h4>개인정보 수집·이용 안내</h4>
    <dl>
      <div><dt>수집 목적</dt><dd>회원 식별과 본인확인, 계정 보안, 상담·채용 서비스 제공, 문의 처리, 결제·계약 내역 관리</dd></div>
      <div><dt>필수 항목</dt><dd>아이디, 비밀번호 단방향 해시, 이름, 휴대폰 번호, 연락 이메일, 회원 유형, 가입·약관 동의 일시와 버전{memberType === 'hospital' ? ', 병원명, 대표자명, 사업자등록번호, 주소, 사업자등록증 제출 파일' : ', 의료 직군, 활동 지역'}</dd></div>
      <div><dt>보유 기간</dt><dd>회원정보는 탈퇴 시까지, 상담·채용 연결 기록은 상담 종료 후 3년까지 보유합니다. {memberType === 'hospital' ? '사업자등록증은 확인 완료 시 삭제하며 제출 후 최대 30일 보관합니다. 확인 결과·일시는 탈퇴 시까지 보관합니다. ' : ''}계약·결제 기록은 관계 법령에 따라 5년, 소비자 불만·분쟁처리 기록은 3년간 분리 보관합니다.</dd></div>
      <div><dt>처리 근거</dt><dd>계정 생성·관리에 필요한 최소정보는 서비스 계약 이행을 위해 처리합니다. 아래 확인은 처리방침 전체에 대한 포괄 동의가 아닙니다. 상담·이력서 제출과 병원 제공 시에는 별도 안내와 동의를 받습니다.</dd></div>
      <div><dt>처리 위탁·국외 보관</dt><dd>Cloudflare의 호스팅·보관 서비스와 미국 Resend의 계정 안내 메일 발송 서비스를 이용합니다. 이전 항목·시점·기간·거부 방법은 <a href={withBase('/privacy')} target="_blank" rel="noreferrer">개인정보처리방침 04항</a>에서 확인해주세요.</dd></div>
      <div><dt>선택 정보</dt><dd>{memberType === 'hospital' ? '담당자 직책, 부서명, 상세 주소, 홈페이지와 팩스번호는 입력하지 않아도 가입할 수 있습니다.' : '전문 분야, 출생연도와 성별은 입력하지 않아도 가입할 수 있습니다.'} 광고성 정보 수신 동의도 가입 필수 동의와 분리해 별도로 받습니다.</dd></div>
    </dl>
    <p className="signup-legal-notice"><b>개인정보 보호책임자: 이형석</b> hr@medihelpers.co.kr · 051-342-5463. 주민등록번호와 의료인 면허번호는 가입 단계에서 수집하지 않습니다. 사업자등록증은 기관 정보 확인 및 허위·도용 가입 방지에만 사용합니다. <a href={withBase('/privacy')} target="_blank" rel="noreferrer">개인정보처리방침 전문</a>에서 처리위탁, 제3자 제공, 파기와 권리 행사 방법을 확인할 수 있습니다.</p>
  </>;
}

// 가입 정보와 동의는 서버에 함께 저장하며, 작성 중 개인정보는 브라우저 저장소에 남기지 않습니다.
function SignupApplicationForm({ memberType, signedIn, onComplete }) {
  const [optionalPrivacyConsent, setOptionalPrivacyConsent] = useState(false);
  const [hospitalDocumentConsent, setHospitalDocumentConsent] = useState(false);
  const content = roleContent[memberType];
  const RoleIcon = content.icon;
  const fields = useMemo(() => fieldsForRole(memberType), [memberType]);
  const [draft, setDraft] = useState(() => createEmptyDraft(memberType));
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [businessDocument, setBusinessDocument] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const mounted = useRef(false);
  const requestController = useRef(null);
  const [documentDragging, setDocumentDragging] = useState(false);
  const formRef = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; requestController.current?.abort(); };
  }, []);

  const chooseBusinessDocument = (file, input) => {
    if (submitLock.current || !mounted.current) return;
    if (!file) return;
    const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    const error = !allowed.includes(file.type) ? 'PDF, JPG, PNG, WEBP 파일만 등록할 수 있습니다.' : !file.size ? '비어 있는 파일입니다. 원본 사업자등록증을 선택해주세요.' : file.size > 10 * 1024 * 1024 ? '파일은 10MB 이하로 등록해주세요.' : '';
    if (error) {
      setBusinessDocument(null);
      setErrors((current) => ({ ...current, businessDocument:error }));
      if (input) input.value = '';
      return;
    }
    setBusinessDocument(file);
    if (input) input.value = ''; // 동일 파일을 삭제한 뒤 다시 선택할 수 있도록 초기화
    setErrors((current) => ({ ...current, businessDocument:'' }));
  };

  const setField = (field, value) => {
    if (submitLock.current || !mounted.current) return;
    const nextValue = FIELD_META[field]?.phone ? formatKoreanPhone(value) : value;
    setDraft((current) => {
      const next = { ...current, [field]: nextValue };
      if (submittedOnce || touched[field]) {
        setErrors((currentErrors) => {
          const updated = { ...currentErrors, [field]: validateField(field, next) };
          // 비밀번호가 바뀌면 확인 필드 검증도 함께 갱신합니다.
          if (field === 'password' && (submittedOnce || touched.passwordConfirm)) updated.passwordConfirm = validateField('passwordConfirm', next);
          return updated;
        });
      }
      return next;
    });
  };

  const blurField = (field) => {
    setTouched((current) => ({ ...current, [field]: true }));
    setErrors((current) => ({ ...current, [field]: validateField(field, draft) }));
  };

  const toggleConsent = (key, value) => {
    if (submitLock.current) return;
    setDraft((current) => {
      const next = { ...current, [key]: value === true };
      if (submittedOnce) setErrors((currentErrors) => ({ ...currentErrors, [key]: value === true ? '' : currentErrors[key] }));
      return next;
    });
  };

  const toggleAllConsents = (value) => {
    if (submitLock.current) return;
    setDraft((current) => {
      const next = setAllConsents(current, value);
      if (submittedOnce) setErrors((currentErrors) => ({
        ...currentErrors,
        termsAccepted: value ? '' : currentErrors.termsAccepted,
        privacyAccepted: value ? '' : currentErrors.privacyAccepted,
        ageConfirmed: value ? '' : currentErrors.ageConfirmed
      }));
      return next;
    });
  };

  const toggleOptionalPrivacyConsent = (value) => {
    if (!submitLock.current) setOptionalPrivacyConsent(value === true);
  };
  const toggleHospitalDocumentConsent = (value) => {
    if (submitLock.current) return;
    setHospitalDocumentConsent(value === true);
    setErrors(current => ({ ...current, hospitalDocumentConsent:'' }));
  };
  const removeBusinessDocument = () => {
    if (!submitLock.current) setBusinessDocument(null);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (submitLock.current || !mounted.current) return;
    setSubmittedOnce(true);
    const optionalFields = ['specialty','birthYear','gender','institutionType','hospitalRole','department','addressDetail','website','fax'];
    // 미동의 선택정보는 검증·전송 대상에서 제외한다. 필수 정보는 그대로 검증한다.
    const submittedDraft = { ...draft };
    if (!optionalPrivacyConsent) for (const key of optionalFields) submittedDraft[key] = '';
    const validation = validateApplicationDraft(submittedDraft, memberType);
    if (memberType === 'hospital' && !businessDocument) {
      validation.valid = false;
      validation.errors.businessDocument = '사업자등록증 파일을 첨부해주세요.';
    }
    if (memberType === 'hospital' && !hospitalDocumentConsent) {
      validation.valid = false;
      validation.errors.hospitalDocumentConsent = '병원 확인용 서류 수집·이용에 동의해주세요.';
    }
    setErrors(validation.errors);
    if (!validation.valid) {
      const firstInvalid = [...fields, 'businessDocument', 'hospitalDocumentConsent', 'termsAccepted', 'privacyAccepted', 'ageConfirmed'].find((key) => validation.errors[key]);
      // id 는 `signup-<role>-<field>` 형태로 항상 안전한 문자만 사용하므로 CSS.escape 없이 getElementById 로 직접 찾습니다.
      // (일부 구형 브라우저는 CSS.escape 를 지원하지 않습니다.)
      const node = firstInvalid && document.getElementById(`signup-${memberType}-${firstInvalid}`);
      revealAndFocusField(node);
      return;
    }
    submitLock.current = true;
    setSubmitting(true);
    const controller = new AbortController();
    requestController.current = controller;
    const current = () => mounted.current && requestController.current === controller && !controller.signal.aborted;
    const finish = () => {
      if (requestController.current !== controller) return;
      requestController.current = null;
      submitLock.current = false;
      if (mounted.current) setSubmitting(false);
    };
    if (signedIn) {
      try {
        const result = await accountRequest('POST', {
          role: memberType,
          privacyVersion:PRIVACY_FORM_VERSION,
          termsAccepted: true,
          privacyAcknowledged: true,
          ageConfirmed: true
        }, { signal:controller.signal });
        if (!current()) return;
        if (result?.error || result?.account?.role !== memberType) throw new Error('가입 완료 응답을 확인하지 못했습니다. 입력한 아이디로 로그인해 가입 여부를 확인해주세요.');
        onComplete(result.account);
        return;
      } catch (requestError) {
        if (current()) setErrors((current) => ({ ...current, submit: requestError.message }));
        return;
      } finally { finish(); }
    }
    try {
      const payload = {
        role: memberType,
        loginId: submittedDraft.loginId,
        email: submittedDraft.email,
        password: submittedDraft.password,
        displayName: submittedDraft.name,
        phone: submittedDraft.phone,
        hospitalName: submittedDraft.hospitalName,
        institutionType: submittedDraft.institutionType,
        hospitalRole: submittedDraft.hospitalRole,
        representativeName: submittedDraft.representativeName,
        businessNumber: submittedDraft.businessNumber,
        address: submittedDraft.address,
        addressDetail: submittedDraft.addressDetail,
        website: normalizeWebsiteUrl(submittedDraft.website) || String(submittedDraft.website || '').trim(),
        fax: submittedDraft.fax,
        department: submittedDraft.department,
        professionType: submittedDraft.professionType,
        specialty: submittedDraft.specialty,
        region:submittedDraft.region, birthYear:submittedDraft.birthYear, gender:submittedDraft.gender,
        optionalPrivacyConsent, hospitalDocumentConsent, privacyVersion:PRIVACY_FORM_VERSION,
        termsAccepted: true,
        privacyAcknowledged: true,
        ageConfirmed: true
      };
      let requestBody = payload;
      if (memberType === 'hospital') {
        requestBody = new FormData();
        requestBody.append('payload', JSON.stringify(payload));
        requestBody.append('businessDocument', businessDocument);
      }
      const result = await authRequest('register', requestBody, { signal:controller.signal, notifyAuthChange:false });
      if (!current()) return;
      setDraft((current) => clearDraftFields(current));
      // 인증 상태 갱신으로 가입 폼이 사라지기 전에 현재 요청인지 확인한다.
      // 아래 통지와 완료 이동 사이에는 비동기 작업을 두지 않는다.
      publishAuthChange('register', result);
      onComplete(result.account, result.identity);
    } catch (requestError) {
      if (current()) setErrors((current) => ({ ...current, submit: requestError.message }));
    } finally { finish(); }
  };

  const consentError = submittedOnce && (errors.termsAccepted || errors.privacyAccepted || errors.ageConfirmed);
  const renderMeta = (field) => field === 'name' && memberType === 'doctor' ? { ...FIELD_META[field], label: '이름' } : FIELD_META[field];
  const renderField = (field) => <SignupField
    key={field}
    fieldId={`signup-${memberType}-${field}`}
    meta={renderMeta(field)}
    value={draft[field]}
    error={submittedOnce || touched[field] ? errors[field] : ''}
    onChange={(value) => setField(field, value)}
    onBlur={() => blurField(field)}
  />;

  return <section className="signup-card signup-application">
    <div className={`signup-fixed-role ${memberType}`}><span><RoleIcon /></span><div><small>선택한 회원 유형</small><strong>{content.label}</strong></div><CircleCheck /></div>
    <h2>{content.label} 가입</h2>
    <p>{memberType === 'hospital' ? '채용 담당자 정보와 병원 기본정보, 사업자등록증을 함께 제출하면 병원 회원가입과 로그인이 바로 완료됩니다.' : '계정 정보와 의료 직군을 먼저 등록합니다. 경력과 자기소개는 가입 후 이력서에서 작성할 수 있습니다.'}</p>
    <form ref={formRef} onSubmit={submit} noValidate>
      <fieldset disabled={submitting} style={{ border:0, padding:0, margin:0, minWidth:0 }}>
      <legend className="sr-only">가입 정보와 약관 동의</legend>
      {memberType === 'hospital' ? <>
        <section className="signup-form-section">
          <header><span>01</span><div><h3>담당자 계정</h3><p>공고·문의·결제 알림을 실제로 받을 담당자 정보를 입력해주세요.</p></div></header>
          <div className="signup-field-grid">{hospitalAccountFields().filter(field => !FIELD_META[field].optional).map(renderField)}</div>
        </section>
        <section className="signup-form-section hospital-info-section">
          <header><span>02</span><div><h3>병원·기관 정보</h3><p>의사가 신뢰할 수 있는 공고와 기관 인증에 필요한 기본정보입니다.</p></div></header>
          <div className="signup-field-grid">{hospitalInfoFields().filter(field => !FIELD_META[field].optional).map(renderField)}</div>
        </section>
        <section className="signup-form-section hospital-document-section">
          <header><span>03</span><div><h3>사업자등록증 제출</h3><p>기관 정보 확인과 허위·도용 가입 방지에만 사용합니다. 가입과 로그인은 바로 가능합니다.</p></div></header>
          <div
            id={`signup-${memberType}-businessDocument`}
            className={`hospital-document-upload ${documentDragging ? 'is-dragging' : ''} ${errors.businessDocument ? 'has-error' : ''}`}
            tabIndex="0"
            onDragEnter={(event) => { event.preventDefault(); if (!submitLock.current) setDocumentDragging(true); }}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = submitLock.current ? 'none' : 'copy'; if (!submitLock.current) setDocumentDragging(true); }}
            onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDocumentDragging(false); }}
            onDrop={(event) => { event.preventDefault(); setDocumentDragging(false); chooseBusinessDocument(event.dataTransfer.files?.[0]); }}
          >
            <span className="hospital-document-icon">{businessDocument ? <FileCheck2 /> : <Upload />}</span>
            <div><strong>{businessDocument ? businessDocument.name : '사업자등록증 파일을 선택하거나 끌어 놓으세요'}</strong><small>PDF · JPG · PNG · WEBP · 최대 10MB</small>{businessDocument && <em>{(businessDocument.size / 1024 / 1024).toFixed(2)}MB · 비공개 보관</em>}</div>
            <label className="button outline">파일 선택<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => chooseBusinessDocument(event.target.files?.[0], event.target)} /></label>
            {businessDocument && <button type="button" className="hospital-document-remove" aria-label="첨부 파일 삭제" onClick={removeBusinessDocument}><X /></button>}
          </div>
          {errors.businessDocument && <p className="signup-field-error" role="alert">{errors.businessDocument}</p>}
          <p className="hospital-document-privacy"><ShieldCheck /> 비공개 서류입니다. 생년월일·주민등록번호 등 확인에 불필요한 정보는 가려서 제출해주세요.</p>
          <details className="hospital-document-notice"><summary>서류 이용 목적·보관 안내</summary><PrivacyNotice scope="hospitalDocument" /></details>
          <label className="signup-age-confirm">
            <input id={`signup-${memberType}-hospitalDocumentConsent`} type="checkbox" checked={hospitalDocumentConsent} onChange={event => toggleHospitalDocumentConsent(event.target.checked)} aria-invalid={errors.hospitalDocumentConsent ? 'true' : undefined} />
            <span><b>필수</b><strong>병원 확인용 서류 수집·이용에 동의합니다.</strong><small>기관 확인에만 사용 · 확인 완료 시 삭제 · 최대 30일 보관</small></span>
          </label>
          {errors.hospitalDocumentConsent && <p className="signup-field-error" role="alert">{errors.hospitalDocumentConsent}</p>}
        </section>
      </> : <>
        <section className="signup-form-section individual-account-section">
          <header><span>01</span><div><h3>개인 계정</h3><p>로그인과 본인확인, 상담 연락에 사용할 기본정보입니다.</p></div></header>
          <div className="signup-field-grid">{individualAccountFields().map(renderField)}</div>
        </section>
        <section className="signup-form-section individual-profile-section">
          <header><span>02</span><div><h3>의료 직군·활동정보</h3><p>맞춤 채용정보와 상담 연결에 필요한 최소 경력정보만 입력해주세요.</p></div></header>
          <div className="signup-field-grid">{individualProfileFields().filter(field => !FIELD_META[field].optional).map(renderField)}</div>
        </section>
      </>}

      <details className="signup-optional-section">
        <summary>추가 정보 입력 <span>선택 · 나중에 입력할 수 있어요</span></summary>
        <p>동의한 경우에만 아래 정보를 저장합니다. 동의하지 않아도 회원가입할 수 있습니다.</p>
        <AgreementItem id={`signup-${memberType}-optionalPrivacyConsent`} optional checked={optionalPrivacyConsent} onChange={toggleOptionalPrivacyConsent} title="추가 회원정보 수집·이용">
          <PrivacyNotice scope="signupOptional" />
        </AgreementItem>
        <fieldset disabled={!optionalPrivacyConsent} className="signup-optional-fields"><legend className="sr-only">선택 회원정보</legend><div className="signup-field-grid">{fields.filter(field => FIELD_META[field]?.optional).map(renderField)}</div></fieldset>
      </details>
      <div className="signup-consent-block">
        <h3>약관 동의</h3>
        <label className="signup-consent-all">
          <input type="checkbox" checked={allConsentsAccepted(draft)} onChange={(event) => toggleAllConsents(event.target.checked)} />
          <span><b>아래 필수 항목 모두 동의</b></span>
        </label>
        <div className="signup-agreements">
          <AgreementItem id={`signup-${memberType}-termsAccepted`} checked={draft.termsAccepted} onChange={(value) => toggleConsent('termsAccepted', value)} title="서비스 이용약관">
            <TermsCopy />
          </AgreementItem>
          <AgreementItem id={`signup-${memberType}-privacyAccepted`} checked={draft.privacyAccepted} onChange={(value) => toggleConsent('privacyAccepted', value)} title="개인정보 처리 안내 확인">
            <PrivacyCopy memberType={memberType} />
          </AgreementItem>
          <label className="signup-age-confirm">
            <input id={`signup-${memberType}-ageConfirmed`} type="checkbox" checked={draft.ageConfirmed} onChange={(event) => toggleConsent('ageConfirmed', event.target.checked)} aria-invalid={submittedOnce && errors.ageConfirmed ? 'true' : undefined} />
            <span><b>필수</b><strong>만 14세 이상임을 확인합니다.</strong></span>
          </label>
          {consentError && <em role="alert">필수 동의 항목을 모두 확인해주세요.</em>}
        </div>
      </div>
      </fieldset>
      {errors.submit && <p className="signup-error" role="alert">{errors.submit}</p>}
      <button className="button primary full" type="submit" disabled={submitting}>{submitting ? '가입 정보와 첨부 파일을 저장하는 중…' : signedIn ? '회원가입 완료' : '회원가입 신청'} <ArrowRight /></button>
      <a className="signup-switch-type" href={withBase(memberType === 'doctor' ? '/signup/hospital' : '/signup/doctor')}>대신 {memberType === 'doctor' ? '병원 회원' : '의료인 회원'}으로 작성</a>
    </form>
  </section>;
}

function SignedOutCard({ memberType }) {
  const content = roleContent[memberType];
  const RoleIcon = content.icon;
  return <section className="signup-card">
    <span className="signup-card-icon"><RoleIcon /></span>
    <small>{content.eyebrow}</small>
    <h2>{content.label} 로그인</h2>
    <p>{content.description} 기존 회원은 사용하던 아이디로 로그인할 수 있습니다.</p>
    <a className="button primary full signup-provider" href={withBase('/login')}>
      {content.label}으로 계속 <ArrowRight />
    </a>
    <a className="signup-recovery-link" href={withBase('/account/recovery')}>아이디·로그인 정보를 잊으셨나요?</a>
    <a className="signup-switch-type" href={withBase(memberType === 'doctor' ? '/signup/hospital' : '/signup/doctor')}>대신 {memberType === 'doctor' ? '병원 회원' : '의료인 회원'}으로 가입</a>
  </section>;
}

// 테스트용 계정. 관리자 판별은 서버 ADMIN_EMAILS와 일치해야 하므로 admin@medihelpers.co.kr 사용.


function LoginCard({ testAccountsEnabled = false }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const goNext = (role = '') => {
    // 보던 공고·상담 화면에서 로그인했다면 그 화면으로 돌아간다. 직접 로그인 화면을
    // 열었을 때는 관리자는 운영 콘솔, 일반·병원회원은 메인으로 이동한다.
    const target = withBase(resolveLoginDestination({
      search: window.location.search,
      referrer: document.referrer,
      origin: window.location.origin,
      role
    }));
    // sessionStorage 보조 토큰은 새 문서에서도 유지된다. 전체 문서를 다시 읽어
    // 헤더·마이페이지·권한 게이트가 모두 같은 최신 세션을 보게 한다.
    window.location.replace(target);
  };
  const submit = async (event) => {
    event.preventDefault();
    if (submitLock.current) return;
    submitLock.current = true;
    setError('');
    setSubmitting(true);
    try {
      const result = await authRequest('login', { email, password });
      goNext(result?.isAdmin || result?.account?.role === 'admin' ? 'admin' : result?.account?.role || '');
    } catch (requestError) {
      setError(requestError.message);
      submitLock.current = false;
      setSubmitting(false);
    }
  };
  // 테스트 계정은 서버가 계정 상태와 세션을 복구한 뒤 바로 전환한다.
  const loginTest = async (acct) => {
    if (submitLock.current) return;
    submitLock.current = true;
    setError('');
    setSubmitting(true);
    try {
      await authRequest('test-switch', { key: acct.key });
      // 관리자 테스트 계정은 role이 doctor여도 ADMIN_EMAILS로 관리자 인식된다. 콘솔로 보낸다.
      goNext(acct.key === 'admin' ? 'admin' : acct.role);
    } catch (requestError) {
      setError('테스트 계정 로그인에 실패했습니다: ' + requestError.message);
      submitLock.current = false;
      setSubmitting(false);
    }
  };
  return <section className="signup-card signup-login-card">
    <span className="signup-card-icon"><LockKeyhole /></span>
    <small>MEDIHELPERS ACCOUNT</small>
    <h2>메디헬퍼스 로그인</h2>
    <p>메디헬퍼스 아이디와 비밀번호를 입력해주세요. 이메일로 가입한 회원은 기존 이메일도 사용할 수 있습니다.</p>
    <form onSubmit={submit}>
      <label><span>아이디 또는 이메일</span><input type="text" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="아이디 또는 이메일" maxLength={254} required /></label>
      <label><span>비밀번호</span><input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="비밀번호를 입력해주세요" maxLength={128} required /></label>
      {error && <div className="signup-error" role="alert"><p>{error}</p><p>아이디와 비밀번호의 오타, 한/영 입력 및 Caps Lock을 확인해주세요. 비밀번호가 기억나지 않으면 아래 재설정 메뉴를 이용해주세요.</p></div>}
      <button className="button primary full" type="submit" disabled={submitting}>{submitting ? <><LoaderCircle className="spin" /> 로그인 중</> : <>로그인 <ArrowRight /></>}</button>
    </form>
    <div className="signup-login-join">
      <div>
        <small>처음 방문하셨나요?</small>
        <strong>메디헬퍼스 회원가입</strong>
        <span>의료인 회원과 병원 회원 중 나에게 맞는 유형을 선택할 수 있어요.</span>
      </div>
      <a className="signup-login-join-button" href={withBase('/signup')}><UserRound /> 회원가입하기 <ArrowRight /></a>
    </div>
    <a className="signup-recovery-link" href={withBase('/account/recovery')}>아이디·가입 이메일 찾기</a>
    <a className="signup-recovery-link" href={withBase('/account/recovery?mode=password')}>비밀번호 재설정</a>
    {DEMO_MODE && testAccountsEnabled && <div className="login-test-accounts">
      <small>테스트 계정으로 바로 로그인</small>
      <div className="login-test-buttons">
        {TEST_ACCOUNTS.map((acct) => <button key={acct.key} type="button" className="button outline" disabled={submitting} onClick={() => loginTest(acct)}>{acct.loginLabel}</button>)}
      </div>
      <p className="login-test-note">테스트/데모 용도입니다. 계정이 없으면 자동 생성됩니다.</p>
    </div>}
  </section>;
}

// 실제 가입 경로(signupEnabled=true, 인증 완료)에서만 사용합니다.
// 백엔드 /api/account 계약은 회원 유형과 필수 동의만 받으므로, 프론트엔드 신청서의
// 비밀번호 초안 등은 전송하지 않습니다. 라이브 계정 모델을 그대로 유지합니다.
function SignupForm({ identity = {}, memberType, onComplete }) {
  const content = roleContent[memberType];
  const RoleIcon = content.icon;
  const [form, setForm] = useState(() => initialForm(memberType));
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const update = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const submit = async (event) => {
    event.preventDefault();
    const validation = validateSignup(form);
    setErrors(validation.errors);
    setSubmitError('');
    if (!validation.valid) return;
    setSubmitting(true);
    try {
      const result = await accountRequest('POST', { ...form, privacyVersion:PRIVACY_FORM_VERSION });
      onComplete(result.account);
    } catch (error) {
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  };
  return <section className="signup-card signup-form-card">
    <div className="signup-identity"><span><BadgeCheck /></span><div><small>인증된 계정</small><strong>{identity.displayName || identity.email || '인증 완료'}</strong></div></div>
    <h2>{content.label}으로 가입합니다</h2>
    <p>{content.description}</p>
    <form onSubmit={submit} noValidate>
      <div className={`signup-fixed-role ${memberType}`}><span><RoleIcon /></span><div><small>선택한 회원 유형</small><strong>{content.label}</strong></div><CircleCheck /></div>
      <div className="signup-agreements">
        <AgreementItem id={`live-${memberType}-termsAccepted`} checked={form.termsAccepted} onChange={(value) => update('termsAccepted', value)} title="서비스 이용약관">
          <TermsCopy />
        </AgreementItem>
        <AgreementItem id={`live-${memberType}-privacyAcknowledged`} checked={form.privacyAcknowledged} onChange={(value) => update('privacyAcknowledged', value)} title="개인정보 처리 안내 확인" confirmation="안내를 확인했습니다">
          <PrivacyCopy memberType={memberType} />
        </AgreementItem>
        <label className="signup-age-confirm"><input type="checkbox" checked={form.ageConfirmed} onChange={(event) => update('ageConfirmed', event.target.checked)} /><span><b>필수</b><strong>만 14세 이상임을 확인합니다.</strong></span></label>
        {(errors.termsAccepted || errors.ageConfirmed || errors.privacyAcknowledged) && <em>필수 약관과 안내를 확인해주세요.</em>}
      </div>
      {submitError && <p className="signup-error" role="alert">{submitError}</p>}
      <button className="button primary full" type="submit" disabled={submitting}>{submitting ? <><LoaderCircle className="spin" /> 가입 처리 중</> : <>최소 정보로 가입 완료 <ArrowRight /></>}</button>
      <a className="signup-switch-type" href={withBase(memberType === 'doctor' ? '/signup/hospital' : '/signup/doctor')}>회원 유형 다시 선택</a>
    </form>
  </section>;
}

function AccountCard({ account, identity = {} }) {
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);
  const signOut = async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      await authRequest('logout');
      window.location.href = withBase('/');
    } catch (error) {
      void notifyAction(`로그아웃을 완료하지 못했습니다. 다시 시도해 주세요. ${error.message}`);
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };
  return <section className="signup-card account-complete">
    <span className="account-check"><CircleCheck /></span>
    <small>WELCOME TO MEDIHELPERS</small>
    <h2>내 계정</h2>
    <p>{identity.displayName || identity.email || '회원'}님, 필요한 기능을 사용할 때만 추가 정보를 요청하겠습니다.</p>
    <dl><div><dt>회원 유형</dt><dd>{accountRoleLabel(account.role)}</dd></div><div><dt>가입 상태</dt><dd>기본 회원</dd></div><div><dt>마케팅 수신</dt><dd>미동의</dd></div></dl>
    <div className="account-actions"><a className="button primary" href={withBase('/mypage')}>마이페이지 열기 <ArrowRight /></a><button className="button outline" type="button" onClick={signOut} disabled={signingOut}>{signingOut ? '로그아웃 중…' : '로그아웃'}</button></div>
  </section>;
}

function SignedInSignupRouteNotice({ account, requestedRole }) {
  const actualRole = account?.role || '';
  const sameRole = actualRole === requestedRole;
  const actualLabel = accountRoleLabel(actualRole);
  const requestedLabel = accountRoleLabel(requestedRole);
  const goBack = () => {
    try {
      if (document.referrer && new URL(document.referrer).origin === window.location.origin && window.history.length > 1) return window.history.back();
    } catch {}
    window.location.assign(withBase('/'));
  };
  return <section className="signup-card account-role-notice">
    <span className="signup-card-icon"><LockKeyhole /></span>
    <small>MEMBER TYPE NOTICE</small>
    <h2>{sameRole ? `이미 ${actualLabel}으로 로그인되어 있습니다` : `${requestedLabel} 전용 가입 화면입니다`}</h2>
    <p>{sameRole ? '현재 계정의 회원가입은 이미 완료되어 있습니다.' : `현재 ${actualLabel} 계정으로 로그인되어 있어 ${requestedLabel} 가입 화면을 이용할 수 없습니다.`}</p>
    <div className="account-role-notice-actions"><button className="button primary" type="button" onClick={goBack}><ArrowLeft /> 뒤로가기</button><a className="button outline" href={withBase('/')}>홈으로</a></div>
  </section>;
}

function accountStateFromAuth(auth) {
  return {
    loading: auth?.status === 'loading',
    signupEnabled: auth?.signupEnabled !== false,
    signedIn: auth?.status === 'member',
    account: auth?.account || null,
    identity: auth?.identity || {},
    profile: auth?.profile || {},
    registrationProfile: auth?.registrationProfile || {},
    email: auth?.email || '',
    testAccountsEnabled: auth?.testAccountsEnabled,
    welcomeEmailAvailable: Boolean(auth?.welcomeEmailAvailable),
    adminSignupEmailAvailable: Boolean(auth?.adminSignupEmailAvailable),
  };
}

export function SignupWelcomePage({ auth }) {
  const [remoteState, setRemoteState] = useState({ loading:true, signedIn:false, account:null, identity:{}, welcomeEmailAvailable:false });
  const state = auth ? accountStateFromAuth(auth) : remoteState;
  const [error, setError] = useState('');
  useEffect(() => {
    if (auth) return undefined;
    accountRequest().then((data) => setRemoteState({ loading:false, ...data })).catch((loadError) => {
      setError(loadError.message || '가입 정보를 확인하지 못했습니다.');
      setRemoteState((current) => ({ ...current, loading:false }));
    });
    return undefined;
  }, [auth]);
  if (state.loading) return <div className="signup-welcome-page"><section className="signup-welcome-card signup-welcome-loading" role="status"><LoaderCircle className="spin" /><strong>가입 완료 정보를 확인하고 있습니다</strong></section></div>;
  if (!state.signedIn || !state.account) return <div className="signup-welcome-page"><section className="signup-welcome-card signup-welcome-gate"><span><ShieldAlert /></span><small>ACCOUNT CHECK</small><h1>가입 완료 정보를 확인할 수 없습니다</h1><p>{error || '가입을 마친 브라우저에서 다시 확인하거나 가입한 아이디로 로그인해주세요.'}</p><div><a className="button primary" href={withBase('/login')}>로그인하기 <ArrowRight /></a><a className="button outline" href={withBase('/signup')}>회원가입 화면</a></div></section></div>;
  const role = state.account.role === 'hospital' ? 'hospital' : 'doctor';
  const RoleIcon = role === 'hospital' ? Building2 : Stethoscope;
  const professionType = state.registrationProfile?.professionType || '';
  const roleLabel = role === 'doctor' && professionType ? `${professionType} 회원` : accountRoleLabel(role);
  const name = state.profile?.name || state.profile?.displayName || state.identity?.displayName || (role === 'hospital' ? '병원 담당자' : '의료인 회원');
  const email = state.email || state.identity?.email || '';
  const primary = role === 'hospital'
    ? { href:'/advertise', label:'채용공고 등록 시작' }
    : { href:'/resume?new=1', label:'내 이력서 작성 시작' };
  const secondary = role === 'hospital'
    ? { href:'/medical-staff', label:'의료인 인재 살펴보기' }
    : { href:'/jobs', label:'채용공고 살펴보기' };
  return <div className={`signup-welcome-page ${role}`}>
    <div className="signup-confetti" aria-hidden="true">{Array.from({ length:12 }, (_, index) => <i key={index} />)}</div>
    <section className="signup-welcome-card">
      <div className="signup-welcome-mark"><CircleCheck /><Sparkles /></div>
      <small>WELCOME TO MEDIHELPERS</small>
      <h1>{name}님,<br />회원가입을 축하드립니다!</h1>
      <p>메디헬퍼스 <strong>{roleLabel}</strong> 가입이 완료되었습니다.<br />필요한 채용 정보와 상담 기능을 지금부터 편하게 이용해보세요.</p>
      <div className="signup-welcome-summary">
        <span><RoleIcon /></span><div><small>가입 회원 유형</small><strong>{roleLabel}</strong></div>
        <span><UserRound /></span><div><small>{state.identity?.loginId ? '로그인 아이디' : '연락 이메일'}</small><strong>{state.identity?.loginId || email}</strong></div>
      </div>
      <div className={`signup-welcome-mail ${state.welcomeEmailAvailable ? 'is-ready' : 'is-pending'}`}>
        <Mail /><div><strong>{state.welcomeEmailAvailable ? '가입 축하 메일을 전송 요청했습니다' : '가입 정보는 정상적으로 저장되었습니다'}</strong><p>{state.welcomeEmailAvailable ? `${email}에서 메디헬퍼스 환영 인사를 확인해주세요.` : '이메일 발송 설정이 완료되면 환영 메일 안내도 함께 제공됩니다.'}</p></div>
      </div>
      <div className="signup-welcome-actions"><a className="button primary" href={withBase(primary.href)}>{primary.label} <ArrowRight /></a><a className="button outline" href={withBase(secondary.href)}>{secondary.label}</a></div>
      <a className="signup-welcome-home" href={withBase('/')}>메인으로 이동</a>
    </section>
  </div>;
}

// 회원 탈퇴 안내·동의·실행 UI. 마이페이지 회원정보 탭에서 사용(가입 완료 화면과 분리).
export function WithdrawSection({ onDeleted }) {
  const [deleting, setDeleting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const remove = async () => {
    if (!agreed) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await accountRequest('DELETE');
      if (onDeleted) onDeleted();
      else window.location.href = withBase('/');
    } catch (error) {
      setDeleteError(error.message || '계정 삭제를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setDeleting(false);
    }
  };
  return <section className="member-panel member-withdraw">
    <div className="member-panel-head"><div><h3>회원 탈퇴</h3><p>계정과 개인정보를 삭제합니다. 신중히 진행해 주세요.</p></div></div>
    {!confirmOpen
      ? <button className="account-delete" type="button" onClick={() => { setConfirmOpen(true); setAgreed(false); setDeleteError(''); }}>회원 탈퇴 진행</button>
      : <div className="account-withdraw" role="group" aria-label="회원 탈퇴 안내 및 동의">
          <div className="account-withdraw-head"><ShieldAlert /><strong>회원 탈퇴 전 확인해 주세요</strong></div>
          <p className="account-withdraw-lead">탈퇴하면 아래와 같이 처리되며, 개인정보 삭제는 <b>되돌릴 수 없습니다</b>.</p>
          <div className="account-withdraw-grid">
            <div className="account-withdraw-item delete"><small>즉시 삭제</small><p>이름·연락처·이메일·소속 등 회원 개인정보와 동의 기록. 등록한 이력서·프로필은 공개가 중단되고 파기됩니다.</p></div>
            <div className="account-withdraw-item keep"><small>법령상 분리 보관</small><p>결제·거래·계약 및 청약철회에 관한 기록은 「전자상거래 등에서의 소비자보호에 관한 법률」에 따라 <b>5년간</b> 다른 정보와 분리해 보관 후 파기합니다.</p></div>
          </div>
          <p className="account-withdraw-note">보유·파기 기준은 <a href={withBase('/privacy')} target="_blank" rel="noreferrer">개인정보처리방침</a>과 <a href={withBase('/withdrawal')} target="_blank" rel="noreferrer">회원 탈퇴 약관</a>을 따릅니다. 진행 중인 결제·상담·채용 건이 있으면 종료 후 처리될 수 있습니다. 탈퇴 전에 병원에 이미 제출한 지원서(이름·연락처·이력서 사본)는 해당 병원의 채용 검토를 위해 남으며, 삭제를 원하면 탈퇴 전에 고객센터로 요청해 주세요.</p>
          <label className="account-withdraw-consent"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>위 안내를 확인했으며, 회원 탈퇴 및 개인정보 삭제에 동의합니다.</span></label>
          {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
          <div className="account-withdraw-actions">
            <button type="button" className="button outline" onClick={() => setConfirmOpen(false)} disabled={deleting}>취소</button>
            <button type="button" className="button danger" onClick={remove} disabled={!agreed || deleting}>{deleting ? '탈퇴 처리 중…' : '동의하고 탈퇴'}</button>
          </div>
        </div>}
  </section>;
}

function SignupPrinciples({ memberType, previewMode }) {
  const content = roleContent[memberType];
  return <aside className="signup-principles">
    <h3>가입할 때 받지 않는 정보</h3>
    <ul>
      <li><Check /> 주민등록번호</li>
      <li><Check /> 면허·자격 서류</li>
      <li><Check /> 사업자등록증 등 기관 서류</li>
      <li><Check /> 마케팅 수신 동의</li>
    </ul>
    {previewMode && <div className="signup-principles-note">
      <strong>지금 입력하는 정보는 어디에도 저장되지 않습니다</strong>
      <p>정식 서버 연동 전까지 이름·연락처·이메일·비밀번호{memberType === 'hospital' ? '·병원명·담당자 역할' : ''} 같은 신청 항목은 화면에서만 임시로 쓰이고, 브라우저(localStorage 등)에 남기지 않습니다.</p>
    </div>}
    {content ? <div className="signup-after-check"><strong>{content.afterTitle}</strong><p>{content.afterCopy}</p></div> : <p>회원 유형을 먼저 선택하면 각각의 확인 절차를 안내합니다.</p>}
  </aside>;
}

export default function AccountPage({ memberType = '', loginOnly = false, auth }) {
  const [remoteState, setRemoteState] = useState({ loading: true, signupEnabled: false, signedIn: false, account: null, identity: {} });
  const state = auth ? accountStateFromAuth(auth) : remoteState;
  const [error, setError] = useState('');
  const title = useMemo(() => state.account && memberType ? '회원 유형 안내' : state.account ? '내 계정' : loginOnly ? '로그인' : roleContent[memberType]?.title || '회원가입', [memberType, state.account, loginOnly]);
  useEffect(() => {
    if (auth) return undefined;
    accountRequest().then((data) => setRemoteState({ loading: false, ...data })).catch((loadError) => {
      if (loadError.code !== 'STATIC_HOSTING') setError(loadError.message);
      setRemoteState((current) => ({ ...current, loading: false }));
    });
    return undefined;
  }, [auth]);
  useEffect(() => {
    if (loginOnly && !state.loading && state.account) window.location.replace(withBase(resolveLoginDestination({search:window.location.search,referrer:document.referrer,origin:window.location.origin,role:state.isAdmin ? 'admin' : state.account.role})));
  },[loginOnly,state.loading,state.account?.role,state.isAdmin]);
  let content;
  if (state.loading) content = <section className="signup-card signup-loading" role="status" aria-live="polite"><LoaderCircle className="spin" aria-hidden="true" /><strong>안전한 가입 상태를 확인하고 있습니다</strong></section>;
  else if (state.account && memberType) content = <SignedInSignupRouteNotice account={state.account} requestedRole={memberType} />;
  else if (state.account && loginOnly) content = <section className="signup-card signup-loading" role="status"><LoaderCircle className="spin" /><strong>로그인되었습니다. 이동 중입니다.</strong></section>;
  else if (state.account) content = <AccountCard account={state.account} identity={state.identity} />;
  else if (loginOnly) content = <LoginCard testAccountsEnabled={state.testAccountsEnabled !== false} />;
  else if (!memberType) content = <MemberTypeChooser />;
  else content = <SignupApplicationForm key={memberType} memberType={memberType} signedIn={state.signedIn} onComplete={() => window.location.replace(withBase('/signup/welcome'))} />;
  return <div className="signup-page">
    <header className="signup-hero"><span><LockKeyhole /> {roleContent[memberType]?.eyebrow || 'MINIMUM DATA ACCOUNT'}</span><h1>{title}</h1><p>{roleContent[memberType]?.description || '의료인 회원과 병원 회원을 구분해 필요한 기능과 확인 절차만 제공합니다.'}</p></header>
    <div className="signup-shell signup-shell-centered">{error && <p className="signup-environment-note" role="alert">{error}</p>}{!DEMO_MODE && !state.loading && !state.account && !loginOnly && state.signupEnabled === false && <p className="signup-environment-note" role="status"><strong>현재 새 회원가입은 중단되어 있습니다.</strong><br />입력해도 가입이 완료되지 않으므로 개인정보를 작성하지 마세요. 기존 계정은 로그인 화면을 이용해주세요. 이전 보류 계정은 비밀번호를 변경해도 이용이 재개되지 않습니다.</p>}{content}</div>
  </div>;
}
