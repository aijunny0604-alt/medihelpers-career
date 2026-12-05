import { startVisiblePolling } from './visiblePolling.js';
import { decodeRouteId, memberTab } from './routeInput.js';
import TalentCreditUsage from './TalentCreditUsage.jsx';
import RefundHistory from './RefundHistory.jsx';
import { koreanDate } from './koreanTime.js';
import { formatAdminTime } from './adminStorage.js';
import { notifyAction } from './confirmAction.js';
import { paymentAmounts } from './paymentAmounts.js';
import { paymentReturnNotice } from './paymentNotice.js';
import RenewAdButton from './RenewAdButton.jsx';
import PaymentRecoveryPanel from './PaymentRecoveryPanel.jsx';
import PasswordChange from './PasswordChange.jsx';
import { confirmAction } from './confirmAction.js';
import { postStatusLabel, postDeadlineLabel } from './jobPostLifecycle.js';
import { invalidateSiteOperations } from './siteOperations.js';
import { exposureRemainingLabel } from './billingPeriods.js';
import PrivacyNotice from './PrivacyNotice.jsx';
import { PRIVACY_FORM_VERSION } from './privacyConsent.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Bell, BriefcaseBusiness, Building2, CalendarDays, Clock3,
  ChevronRight, CircleCheck, CreditCard, Eye, FileText, Heart, KeyRound,
  LockKeyhole, LogOut, Mail, MapPin, MessageCircle, Phone, Receipt, Settings, ShieldCheck, Stethoscope,
  TriangleAlert, UserRound, X
} from 'lucide-react';
import { withBase } from './basePath.js';
import { loadResumes } from './resumeApi.js';
import { loadMemberCenter } from './memberReadApi.js';
import { authRequest, WithdrawSection } from './AccountPage.jsx';
import { deleteMemberPost, loadMemberPaymentDetails, markMemberNotificationsRead, requestMemberRefund, saveMemberPreferences, setMemberPostVisibility } from './accountWorkflowApi.js';
import { jobs } from './data.js';
import { notify } from './browserStorage.js';
import { cleanInquiryText } from './inquiryText.js';
import { sanitizeDisplayData } from './textIntegrity.js';
import HospitalAdEditPage from './HospitalAdEditPage.jsx';
import ResumeSubmitPicker from './ResumeSubmitPicker.jsx';
import SubmittedResume from './SubmittedResume.jsx';

const hospitalDemo = {
  profile: { displayName: '김혜원', email: 'hospital@medihelpers.co.kr', phone: '010-2435-5463', organization: '메디헬퍼스 협력병원', jobTitle: '채용 담당자' },
  metrics: [
    ['진행 중 공고', '2건', '마감 예정 1건'], ['새 문의', '4건', '확인 필요'], ['누적 결제', '448,000원', '최근 90일'], ['추천 후보', '3명', '동의 확인 2명']
  ],
  ads: [
    { title: '정형외과 전문의 추천 초빙', plan: '메인 광고', status: '게시 중', period: '2026.07.17 ~ 08.15', views: 284, inquiries: 7 },
    { title: '검진센터 가정의학과 원장 초빙', plan: '기본 공고', status: '결제 대기', period: '결제 완료 후 즉시 게시', views: 0, inquiries: 0 }
  ],
  inquiries: [
    { id:'INQ-H-2401', name: '박○○ 의사', subject: '근무시간·토요일 격주 여부 문의', source: '정형외과 추천 초빙', time: '오늘 10:24', status: '답변 대기', message:'공고에 안내된 주 4.5일 근무에서 토요일 근무가 격주인지 확인하고 싶습니다. 평일 진료 종료 시각과 당직 여부도 함께 안내 부탁드립니다.', details:{ 진료과:'정형외과', 희망근무:'주 4.5일', 입사가능:'1개월 내', 문의경로:'채용공고 상세' }, response:'병원 채용담당자가 실제 근무표를 확인하고 있습니다. 확인되는 대로 직접 답변드립니다.', history:[['오늘 10:24','문의 접수'],['오늘 10:27','병원 담당자 확인 중']] },
    { id:'INQ-H-2398', name: '메디헬퍼스 헤드헌터', subject: '후보 2명 조건 확인 요청', source: '비공개 추천', time: '어제 16:40', status: '확인 필요', message:'병원에서 요청한 정형외과 경력과 근무조건에 부합하는 후보 2명을 확인했습니다. 급여 범위와 토요일 근무 조정 가능 범위를 회신해주시면 후보자 동의 후 프로필을 전달하겠습니다.', details:{ 후보수:'2명', 확인항목:'급여·근무표', 공개범위:'후보 동의 후', 담당자:'메디헬퍼스 헤드헌터' }, response:'병원 담당자의 조건 확인을 기다리고 있습니다.', history:[['어제 16:40','후보 조건 확인 요청'],['어제 17:05','병원 담당자 알림 발송']] },
    { id:'INQ-H-2381', name: '이○○ 의사', subject: '급여와 입사 가능 시점 상담 신청', source: '정형외과 추천 초빙', time: '07.15', status: '상담 연결', message:'현재 근무지 일정 때문에 9월 이후 입사가 가능합니다. 공고 급여가 Net 기준인지와 퇴직금 별도 여부를 상담받고 싶습니다.', details:{ 진료과:'정형외과', 입사가능:'2026년 9월', 확인항목:'급여 기준·퇴직금', 상담방식:'전화 상담' }, response:'양측 일정 확인 후 7월 18일 오후에 병원 채용담당자가 연락드릴 예정입니다.', history:[['07.15','상담 신청'],['07.16','병원 조건 확인'],['오늘','직접 상담 연결']] }
  ],
  payments: [
    { id: 'PAY-260717-01', item: '메인 광고 30일', amount: '149,000원', date: '2026.07.17', status: '결제 완료' },
    { id: 'PAY-260603-02', item: '기본 공고 30일', amount: '59,000원', date: '2026.06.03', status: '결제 완료' }
  ],
  activity: [
    ['오늘 10:24', '새 의사 문의가 접수되었습니다.', '정형외과 전문의 추천 초빙'],
    ['어제 16:40', '헤드헌터가 후보 조건 확인을 요청했습니다.', '후보자 동의 확인 후 상세 연결'],
    ['07.17', '메인 광고가 게시되었습니다.', '30일 노출 시작'],
    ['07.16', '공고 결제가 완료되었습니다.', '149,000원 · 카드 결제']
  ]
};

const doctorDemo = {
  profile: { displayName: '김도윤', email: 'doctor@medihelpers.co.kr', phone: '010-0000-0000', organization: '정형외과 전문의', jobTitle: '전문의 8년' },
  metrics: [
    ['이력서 완성도', '82%', '공개 범위 설정 완료'], ['저장 공고', '6건', '신규 2건'], ['상담 진행', '2건', '조건 확인 중'], ['헤드헌터 제안', '1건', '확인 필요']
  ],
  ads: [
    { title: '내 이력서', plan: '비공개 이직 프로필', status: '헤드헌터 공개', period: '최근 수정 2026.07.16', views: 3, inquiries: 2 },
    { title: '관심 공고', plan: '저장한 초빙정보', status: '6건 저장', period: '신규 조건 2건', views: 6, inquiries: 1 }
  ],
  inquiries: [
    { id:'INQ-D-1142', name: '메디헬퍼스 헤드헌터', subject: '부산권 정형외과 조건 확인', source: '비공개 이직 상담', time: '오늘 09:10', status: '답변 대기', message:'상담에서 말씀하신 부산권 주 4.5일 조건과 가까운 포지션이 있습니다. 희망 급여 범위와 입사 가능 시점을 확인해주세요.', details:{ 지역:'부산·경남', 근무형태:'주 4.5일', 공개상태:'병원 비공개', 담당자:'전담 헤드헌터' }, response:'회원님의 회신 전에는 병원에 실명과 연락처를 전달하지 않습니다.', history:[['오늘 09:10','포지션 제안'],['오늘 09:12','비공개 알림 발송']] },
    { id:'INQ-D-1136', name: '해운대바른척추병원', subject: '면접 가능 일정 요청', source: '동의 후 병원 연결', time: '어제 14:20', status: '일정 조율', message:'후보자 동의 범위에서 전달받은 경력 내용을 검토했습니다. 다음 주 중 가능한 면접 일정을 2~3개 알려주세요.', details:{ 면접방식:'병원 대면', 예상시간:'약 40분', 확인항목:'진료 경험·근무조건', 연결상태:'후보 동의 완료' }, response:'담당 헤드헌터가 양측 일정을 조율하고 있습니다.', history:[['07.16','병원 연결 동의'],['어제 14:20','면접 일정 요청'],['어제 15:00','일정 조율 시작']] }
  ],
  payments: [
    { id: 'VIEW-260710-03', item: '공고 1건 열람권', amount: '2,900원', date: '2026.07.10', status: '사용 완료' }
  ],
  activity: [
    ['오늘 09:10', '헤드헌터가 새 포지션을 제안했습니다.', '부산권 정형외과 · 주 4.5일'],
    ['어제 14:20', '병원 연결 동의를 확인했습니다.', '실명과 연락처는 동의 범위 내 전달'],
    ['07.16', '이력서를 수정했습니다.', '희망 지역·입사 가능 시점 변경'],
    ['07.10', '상세조건 열람권을 사용했습니다.', '급여·실제 근무표 확인']
  ]
};

function statusClass(value = '') {
  if (/완료|게시 중|노출 중|이용 중|연결/.test(value)) return 'good';
  if (/대기|확인|조율/.test(value)) return 'wait';
  if (/종료|비공개/.test(value)) return 'ended';
  return '';
}


function MemberGate({ failed = false, alreadySignedIn = false }) {
  // 불러오기 실패와 '로그인 필요'는 다른 상황이다. 예전에는 둘 다 로그인 안내가 떠서,
  // 서버 오류로 못 불러온 회원이 로그인을 반복해도 같은 화면만 보게 됐다.
  if (failed) {
    return <section className="member-gate"><span><TriangleAlert /></span><small>TEMPORARY ERROR</small><h1>회원 정보를 잠시 불러오지 못했습니다</h1><p>{alreadySignedIn ? '로그인은 정상적으로 유지되어 있습니다. 회원 데이터 연결이 지연되고 있으니 잠시 후 다시 시도해 주세요.' : '일시적인 연결 오류입니다. 새로고침 후에도 같은 화면이 보이면 고객센터로 문의해 주세요.'}</p><div><button className="button primary" type="button" onClick={() => window.location.reload()}>다시 연결</button><a className="button outline" href={withBase('/')}>홈으로</a></div></section>;
  }
  const goBack = () => {
    try {
      if (document.referrer && new URL(document.referrer).origin === window.location.origin && window.history.length > 1) return window.history.back();
    } catch {}
    window.location.assign(withBase('/'));
  };
  return <section className="member-gate"><span><LockKeyhole /></span><small>MEMBERS ONLY</small><h1>마이페이지는<br />회원 전용 화면입니다</h1><p>현재 권한에서는 공고·상담·결제·이력서와 회원정보를 확인할 수 없습니다.</p><div><button className="button primary" type="button" onClick={goBack}><ArrowLeft /> 뒤로가기</button><a className="button outline" href={withBase('/')}>홈으로</a></div></section>;
}

function HeadhunterMessagePanel({ role, profile, professionType = '', specialty = '', qa = false }) {
  const doctorEligible = role === 'doctor' && String(professionType).trim() === '의사';
  const allowed = role === 'hospital' || doctorEligible;
  const [subject, setSubject] = useState(role === 'hospital' ? '의사 채용 상담' : '구직 상담');
  const [fieldSpecialty, setFieldSpecialty] = useState(specialty || (role === 'doctor' ? profile.organization : '') || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [message, setMessage] = useState('');
  const [resumeId, setResumeId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submittedId, setSubmittedId] = useState('');

  if (!allowed) return <section className="member-panel headhunter-message-panel is-restricted">
    <div className="headhunter-message-title"><span><LockKeyhole /></span><div><small>DOCTOR HEADHUNTING</small><h3>의사 회원만 구직 상담을 이용할 수 있습니다</h3><p>헤드헌터 구직 상담은 회원가입 직군이 ‘의사’로 등록된 의료인에게만 제공됩니다.</p></div></div>
  </section>;

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    if (role === 'doctor' && !resumeId) { setError('헤드헌터에게 전달할 이력서를 선택해 주세요.'); return; }
    if (!fieldSpecialty.trim() || !phone.trim() || !message.trim()) { setError('전문과목·연락처·문의 내용을 모두 입력해 주세요.'); return; }
    setBusy(true);
    try {
      if (qa) {
        setSubmittedId('QA-CONSULTATION');
        return;
      }
      const payload = {
        submissionChannel:'mypage_headhunter',
        subject:subject.trim(),
        specialty:fieldSpecialty.trim(),
        phone:phone.trim(),
        message:message.trim(),
        contactTime:'마이페이지 메시지',
        ...(role === 'hospital'
          ? { hospital:profile.organization || profile.displayName }
          : { name:profile.displayName, resumeId })
      };
      const response = await fetch(withBase('/api/consultations'), { method:'POST', credentials:'same-origin', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ requestType:role, payload, privacyConsent:new FormData(event.currentTarget).get('privacy') === 'agreed', privacyVersion:PRIVACY_FORM_VERSION }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || '메시지를 보내지 못했습니다.');
      setSubmittedId(result.id);
      window.dispatchEvent(new CustomEvent('medihelpers:notifications-changed'));
    } catch (reason) {
      setError(reason.message || '메시지를 보내지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  if (submittedId) return <section className="member-panel headhunter-message-panel is-success">
    <CircleCheck /><div><small>MESSAGE SENT</small><h3>헤드헌터에게 문의를 보냈습니다</h3><p>{role === 'doctor' ? '선택한 이력서와 구직 문의가 접수 당시 내용으로 함께 보관됩니다.' : '병원 채용 문의가 관리자 상담함에 접수되었습니다.'}</p><a className="button outline" href={withBase(`/mypage/inquiries/${encodeURIComponent(submittedId)}`)}>접수 내용 보기 <ArrowRight /></a></div>
  </section>;

  return <section className="member-panel headhunter-message-panel">
    <div className="headhunter-message-title"><span><MessageCircle /></span><div><small>1:1 HEADHUNTER MESSAGE</small><h3>헤드헌터에게 메시지 보내기</h3><p>{role === 'hospital' ? '필요한 의사와 채용 조건을 관리자에게 바로 문의하세요.' : '저장한 이력서를 선택하고 구직 희망 조건을 관리자에게 안전하게 전달하세요.'}</p></div></div>
    <form onSubmit={submit}>
      <div className="headhunter-message-fields"><label><span>문의 제목 <em>필수</em></span><input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength="120" /></label><label><span>{role === 'hospital' ? '채용 진료과' : '전문과목'} <em>필수</em></span><input value={fieldSpecialty} onChange={(event) => setFieldSpecialty(event.target.value)} placeholder="예: 소화기내과" maxLength="200" /></label><label><span>연락처 <em>필수</em></span><input value={phone} onChange={(event) => setPhone(event.target.value)} type="tel" placeholder="010-0000-0000" maxLength="40" /></label></div>
      <label className="headhunter-message-body"><span>문의 내용 <em>필수</em></span><textarea value={message} onChange={(event) => setMessage(event.target.value)} rows="5" maxLength="3000" placeholder={role === 'hospital' ? '채용하려는 진료과, 시기와 꼭 필요한 조건을 적어주세요.' : '희망 지역, 근무형태, 입사 가능 시기와 상담받고 싶은 내용을 적어주세요.'} /></label>
      {role === 'doctor' && <ResumeSubmitPicker selectedId={resumeId} onSelect={setResumeId} optional={false} />}
      <PrivacyNotice scope="consultation" /><label className="consent"><input required type="checkbox" name="privacy" value="agreed" /><span>[필수] 위 상담 개인정보 수집·이용에 동의합니다.</span></label>
      {error && <p className="headhunter-message-error" role="alert"><TriangleAlert /> {error}</p>}
      <div className="headhunter-message-submit"><p><ShieldCheck /> 문의와 이력서는 메디헬퍼스 헤드헌터 상담 목적으로만 전달됩니다.</p><button className="button primary" type="submit" disabled={busy}>{busy ? '전송 중…' : role === 'hospital' ? '채용 문의 보내기' : '이력서와 구직 문의 보내기'} <ArrowRight /></button></div>
    </form>
  </section>;
}

export default function MemberCenterPage({ route, qa, auth, onNavigate = (path) => window.location.assign(withBase(path)) }) {
  const params = new URLSearchParams(route.split('?')[1] || '');
  const routePath = route.split('?')[0].replace(/\/$/, '');
  const requestedTab = params.get('tab');
  const requestedInquiryId = routePath.startsWith('/mypage/inquiries/')
    ? decodeRouteId(routePath.slice('/mypage/inquiries/'.length))
    : params.get('inquiry') || '';
  const requestedAdEditId = routePath.startsWith('/mypage/ads/') && routePath.endsWith('/edit')
    ? decodeRouteId(routePath.slice('/mypage/ads/'.length, -'/edit'.length))
    : '';
  // URL은 결제창 복귀의 표시만 맡고, 완료 여부는 본인 주문의 서버 상태로 확인한다.
  const paymentResult = params.get('payment') || '';
  const paymentOrder = params.get('order') || '';
  const [paymentNoticeClosed, setPaymentNoticeClosed] = useState(false);
  const [tab, setTab] = useState(requestedAdEditId ? 'ads' : memberTab(requestedTab));
  const [accountState, setAccountState] = useState({ loading: !qa.active, signedIn: qa.active && qa.info.capabilities.signedIn, role: qa.info.capabilities.hospital ? 'hospital' : qa.info.capabilities.doctor || qa.info.capabilities.membership ? 'doctor' : qa.info.capabilities.admin ? 'admin' : '', identity: {} });
  const [profile, setProfile] = useState(null);
  const [serverData, setServerData] = useState({ consultations: [], alerts: [], unreadCount: 0, activity: [], orders: [], refunds: [], migratedAds: [], resume: null, jobSeekerPosts: [], recommendedCandidates: [], unlockedTalents: [], talentCredits: { total:0, used:0, remaining:0 } });
  const paymentNotice = paymentReturnNotice(paymentOrder, serverData.orders);
  const [saved, setSaved] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const saveLock = useRef(false);
  // 저장 결과가 성공인지 실패인지 화면에서 구분하기 위한 판단(문구 기준).
  const saveFailed = Boolean(saved) && !saved.startsWith('저장되었습니다');
  const [notifications, setNotifications] = useState({ email: true, sms: true, service: true, marketing: false });
  const [receipt, setReceipt] = useState(null); // 영수증 모달 대상 결제
  const [paymentRecovery, setPaymentRecovery] = useState(null);
  const [refundFor, setRefundFor] = useState(null); // 환불 요청 중인 주문번호
  const [refundReason, setRefundReason] = useState('');
  const [refundMsg, setRefundMsg] = useState('');
  const [refundBusy, setRefundBusy] = useState(false);
  const refundLock = useRef(false);
  const [signingOut, setSigningOut] = useState(false);
  const signOutLock = useRef(false);
  const [signOutError, setSignOutError] = useState('');
  const signOut = async () => {
    if (signOutLock.current) return;
    signOutLock.current = true;
    setSigningOut(true);
    setSignOutError('');
    try {
      await authRequest('logout');
      window.location.href = withBase('/');
    } catch (error) {
      setSignOutError(error.message || '로그아웃하지 못했습니다. 다시 시도해주세요.');
    } finally {
      signOutLock.current = false;
      setSigningOut(false);
    }
  };
  const [paymentRefreshing,setPaymentRefreshing]=useState(false);
  const paymentSession = useMemo(() => ({ active:true, request:null }), [qa.active, auth?.status, auth?.role, auth?.email, auth?.account?.id, auth?.identity?.accountId, auth?.identity?.loginId]);
  useEffect(() => {
    paymentSession.active=true;
    setPaymentRefreshing(false); setRefundBusy(false); setRefundMsg(''); setRefundFor(null); setRefundReason('');
    refundLock.current=false;
    return () => { paymentSession.active=false; paymentSession.request?.controller.abort(); paymentSession.request=null; };
  }, [paymentSession]);
  const refreshPaymentDetails=async({replace=false}={})=>{
    if (!paymentSession.active || (paymentSession.request && !replace)) return false;
    paymentSession.request?.controller.abort();
    const request={controller:new AbortController()};
    paymentSession.request=request;
    const current=()=>paymentSession.active && paymentSession.request===request;
    setPaymentRefreshing(true);
    try {
      const data=await loadMemberPaymentDetails({signal:request.controller.signal});
      if (!current()) return false;
      setServerData(current=>({...current,...sanitizeDisplayData(data)}));
      setRefundMsg('최신 환불 처리 결과를 확인했습니다.');
      return true;
    }catch(error){if(current())setRefundMsg(error.message);return false;}
    finally{if(current()){paymentSession.request=null;setPaymentRefreshing(false);}}
  };
  const submitRefund = async (orderNumber) => {
    if (refundLock.current) return;
    if (!refundReason.trim()) { setRefundMsg('환불 사유를 입력해 주세요.'); return; }
    const refundRequest={};
    refundLock.current = refundRequest;
    const submittedReason = refundReason.trim();
    setRefundBusy(true); setRefundMsg('');
    try {
      const data = await requestMemberRefund(orderNumber, submittedReason);
      if (!paymentSession.active) return;
      // 접수 전에 시작된 조회는 접수 후의 로컬 확인 결과를 덮을 수 없다.
      paymentSession.request?.controller.abort();
      paymentSession.request=null;
      setRefundMsg('환불(청약철회) 요청이 접수되었습니다. 담당자 확인 후 처리 결과를 안내드립니다.');
      setServerData(current=>({...current,orders:current.orders.map(item=>item.orderNumber===orderNumber?{...item,refundPending:1}:item),refunds:[{id:data.refundId,orderNumber,amount:0,reason:submittedReason,status:'requested',createdAt:new Date().toISOString()},...(current.refunds||[])]}));
      setRefundFor(null); setRefundReason('');
      const refreshed = await refreshPaymentDetails({replace:true});
      if (!paymentSession.active) return;
      setRefundMsg(refreshed ? '환불 요청이 접수되었습니다. 해당 주문의 미사용 열람권은 검토가 끝날 때까지 보류됩니다.' : '환불 요청은 접수되었지만 최신 내역을 불러오지 못했습니다. 다시 신청하지 말고 처리 결과를 새로고침해주세요.');
    } catch (error) {
      if(paymentSession.active)setRefundMsg(error.message);
    } finally {
      if(refundLock.current===refundRequest){refundLock.current = false;if(paymentSession.active)setRefundBusy(false);}
    }
  };

  useEffect(() => {
    if (qa.active) return;
    if (auth?.status === 'loading') {
      setAccountState((current) => ({ ...current, loading:true }));
      return;
    }
    if (auth?.status === 'guest') {
      setAccountState({ loading:false, signedIn:false, role:'', identity:{} });
      setProfile(null);
      setServerData({ consultations: [], alerts: [], unreadCount: 0, activity: [], orders: [], refunds: [], migratedAds: [], resume: null, jobSeekerPosts: [], recommendedCandidates: [], unlockedTalents: [], talentCredits: { total:0, used:0, remaining:0 } });
      return;
    }
    // 상단 테스트 계정 전환 직후 이전 역할의 대시보드·프로필을 남기지 않는다.
    setAccountState({
      loading:true,
      signedIn:auth?.status === 'member',
      role:auth?.role || '',
      identity:auth?.identity || {},
      isAdmin:Boolean(auth?.isAdmin)
    });
    setProfile(auth?.profile || null);
    setServerData({ consultations: [], alerts: [], unreadCount: 0, activity: [], orders: [], refunds: [], migratedAds: [], resume: null, jobSeekerPosts: [], recommendedCandidates: [], unlockedTalents: [], talentCredits: { total:0, used:0, remaining:0 } });
    let cancelled = false;
    const controller = new AbortController();
    // 요청과 본문 모두 12초 안에 끝내고 실패하면 사용자가 다시 연결한다.
    const load = async () => {
        try {
            const data = sanitizeDisplayData(await loadMemberCenter({signal:controller.signal}));
            if (cancelled) return;
            setAccountState({ loading: false, signedIn: data.signedIn, role: data.account?.role || '', identity: data.identity || {}, isAdmin: Boolean(data.isAdmin) });
            if (data.profile) setProfile(data.profile);
            // A new test/account session must never inherit the previous member's consent.
            setNotifications(data.notifications || { email:true, sms:true, service:true, marketing:false });
            setServerData({ consultations: data.consultations || [], alerts: data.alerts || [], unreadCount: Number(data.unreadCount) || 0, activity: data.activity || [], orders: data.orders || [], refunds: data.refunds || [], migratedAds: Array.isArray(data.migratedAds) ? data.migratedAds : [], resume: data.resume || null, jobSeekerPosts: data.jobSeekerPosts || [], recommendedCandidates: data.recommendedCandidates || [], unlockedTalents:data.unlockedTalents || [], talentCredits:data.talentCredits || { total:0, used:0, remaining:0 } });
            return;
        } catch {}
      if (!cancelled) setAccountState({ loading: false, signedIn: auth?.status === 'member', role: auth?.role || '', identity: auth?.identity || {}, isAdmin:Boolean(auth?.isAdmin), failed: true });
    };
    load();
    return () => { cancelled = true; controller.abort(); };
  }, [qa.active, auth?.status, auth?.role, auth?.isAdmin, auth?.email, auth?.account?.id, auth?.identity?.accountId, auth?.identity?.loginId]);

  useEffect(() => {
    if (qa.active || accountState.loading || accountState.failed || !accountState.signedIn) return undefined;
    let active = true;
    let previousUnread = Number(serverData.unreadCount) || 0;
    const refresh = async () => {
      try {
        const response = await fetch('/api/member-center?notificationsOnly=1', { credentials:'same-origin', headers:{ accept:'application/json' } });
        if (!response.ok) return;
        const data = sanitizeDisplayData(await response.json());
        if (!active) return;
        const nextUnread = Number(data.unreadCount) || 0;
        if (nextUnread > previousUnread) notify(`새 알림 ${nextUnread - previousUnread}건이 도착했습니다.`, 'ok');
        previousUnread = nextUnread;
        setServerData((current) => ({ ...current, alerts:data.alerts || [], unreadCount:nextUnread }));
        window.dispatchEvent(new CustomEvent('medihelpers:notifications-changed', { detail:{ unreadCount:nextUnread } }));
      } catch {}
    };
    const polling = startVisiblePolling(refresh, { immediate:false });
    return () => { active = false; polling.stop(); };
  }, [qa.active, accountState.loading, accountState.failed, accountState.signedIn, auth?.email, auth?.role]);

  useEffect(() => {
    if (!qa.active && !accountState.loading && accountState.signedIn) {
      window.dispatchEvent(new CustomEvent('medihelpers:notifications-changed', { detail:{ unreadCount:Number(serverData.unreadCount) || 0 } }));
    }
  }, [qa.active, accountState.loading, accountState.signedIn, serverData.unreadCount]);

  // 관심공고(저장한 공고). 서버 API는 있었지만 화면에서 한 번도 호출하지 않아 마이페이지에 보이지 않았다.
  // 서버는 saved를 jobId '문자열 배열'로 준다(saved_jobs 테이블에 제목·과·지역 컬럼이 없음).
  // 그대로 객체처럼 렌더하면 제목이 빈칸이 되고 링크가 /jobs?open=undefined로 깨지므로,
  // 여기서 문자열 jobId를 data.js의 공고와 매칭해 제목·과·지역을 붙인다.
  const [savedJobIds, setSavedJobIds] = useState([]);
  const [savedJobItems, setSavedJobItems] = useState([]);
  useEffect(() => {
    if (qa.active) return;
    setSavedJobIds([]);
    setSavedJobItems([]);
    if (auth?.status !== 'member') return;
    fetch('/api/saved-jobs', { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!data?.saved) return;
        setSavedJobItems(Array.isArray(data.items) ? data.items : []);
        // 문자열 배열/객체 배열 어느 쪽이 와도 jobId 문자열 목록으로 정규화.
        setSavedJobIds(data.saved.map((s) => (typeof s === 'string' ? s : (s?.jobId || s?.id))).filter(Boolean));
      })
      .catch(() => {});
  }, [qa.active, auth?.status, auth?.role, auth?.email]);
  const savedJobs = useMemo(() => savedJobIds.map((id) => {
    const found = jobs.find((j) => String(j.id) === String(id));
    return found
      ? { jobId: String(found.id), title: found.title, dept: found.dept, region: found.region }
      : (() => {
        // 병원이 결제해 올린 공고는 서버가 내려준 제목을 쓴다.
        const live = savedJobItems.find((j) => String(j.jobId) === String(id));
        return { jobId: String(id), title: live?.title || '', dept: live?.subtitle || '', region: '' };
      })();
  }), [savedJobIds, savedJobItems]);

  const role = accountState.isAdmin ? (tab === 'resume' ? 'doctor' : 'hospital') : accountState.role;
  const demo = role === 'hospital' ? hospitalDemo : doctorDemo;
  // QA 프리뷰에서만 데모 프로필을 바탕값으로 쓴다. 실제 로그인 사용자에게 데모 값을 섞으면
  // 아직 회원정보를 저장하지 않은 신규 회원의 화면·입력폼에 남의 병원명·전화번호가 뜨고,
  // 그대로 저장하면 가짜 데모 값이 실제 프로필로 저장된다.
  const profileBase = qa.active ? demo.profile : {};
  const currentProfile = {
    ...profileBase,
    ...(profile || {}),
    email: accountState.identity.email || profile?.email || profileBase.email || '',
    displayName: profile?.displayName || profile?.name || auth?.profile?.name || accountState.identity.displayName || profileBase.displayName || ''
  };
  const professionType = auth?.registrationProfile?.professionType || '';
  const roleLabel = accountState.isAdmin ? '관리자' : role === 'hospital' ? '병원 회원' : professionType ? `${professionType} 회원` : '의료인 회원';
  const inquiries = qa.active ? demo.inquiries : serverData.consultations.map((item) => {
    const payload = item.payload || {};
    const directApplication = payload.submissionChannel === 'paid_job_direct' || Boolean(payload.jobId);
    const headhuntInquiry = payload.submissionChannel === 'headhunt_board' || Boolean(payload.headhuntPostId);
    return {
      id: item.id,
      name: directApplication && role === 'doctor' ? (payload.jobHospital || '병원 채용담당자') : item.requesterName || '메디헬퍼스 상담',
      subject: directApplication ? `${payload.jobTitle || item.specialty || '채용공고'} 지원` : headhuntInquiry ? `${payload.headhuntPostTitle || item.specialty || '맞춤 공고'} 헤드헌터 문의` : payload.subject || `${item.specialty || payload.professionalType || '채용'} 상담 신청`,
      source: item.id,
      relatedLabel: payload.jobTitle || payload.headhuntPostTitle || (directApplication ? '병원 채용공고' : headhuntInquiry ? '맞춤 헤드헌팅' : '상담 접수'),
      time: koreanDate(item.createdAt),
      status: ({ new:'답변 대기', contacted:'연락 완료', in_progress:'상담 연결', closed:'종료' })[item.status] || item.status,
      message: payload.message || payload.note || (directApplication ? '지원 내용이 공고를 등록한 병원에 전달되었습니다.' : '접수한 상담 내용을 담당 헤드헌터가 확인하고 있습니다.'),
      details: {
        접수유형: directApplication ? '병원 유료광고 직접 지원' : headhuntInquiry ? '맞춤 헤드헌팅 공고 문의' : item.requestType === 'hospital' ? '병원 구인희망' : '의사 구직희망',
        대상공고: payload.jobTitle || payload.headhuntPostTitle || '-',
        전문과목: item.specialty || payload.specialty || payload.professionalType || '-',
        희망지역: payload.region || payload.address || '-',
        연락희망: payload.contactTime || payload.preferredContactTime || '-'
      },
      response: item.adminNote || (directApplication ? '공고를 등록한 병원 채용담당자가 지원 내용을 확인 중입니다.' : '담당 헤드헌터가 내용을 확인 중입니다. 답변이 등록되면 이 화면에서 확인할 수 있습니다.'),
      directApplication,
      resumeSnapshot: payload.resumeSnapshot || {},
      applicationContact: directApplication ? { name:payload.name, phone:payload.phone, email:payload.email } : {},
      history: [
        [formatAdminTime(item.createdAt), directApplication ? '병원 직접 지원' : '상담 접수'],
        ...(item.updatedAt && item.updatedAt !== item.createdAt ? [[formatAdminTime(item.updatedAt), '처리 상태 변경']] : [])
      ]
    };
  });
  const activities = qa.active ? demo.activity : serverData.activity.map((item) => [String(item.occurredAt || '').slice(0, 10), item.title, item.detail]);
  // 병원 '내 공고'(이용현황) = 광고 상품 결제 주문. 결제 완료 건은 노출기간(exposure)을 함께 표시.
  const ads = qa.active ? demo.ads : serverData.orders
    .filter((item) => item.productType === 'doctor_ad' || item.productType === 'medical_staff_ad')
    .filter((item,index,items) => !item.contentRecordId || items.findIndex(candidate=>candidate.contentRecordId===item.contentRecordId)===index)
    .map((item) => {
      const adStatus = item.adStatus || '';
      const terminalStatus = ({refunded:'환불',cancelled:'취소',failed:'결제 실패',pending_review:'결제 대기',awaiting_payment:'결제 대기'})[item.status];
      // 부분 환불은 결제가 유지된 상태이므로 결제 완료와 같은 기준으로 노출 상태를 보여준다.
      const paidLike = item.status === 'paid' || item.status === 'partially_refunded';
      const status = terminalStatus || (adStatus === 'published' && paidLike
        ? (exposureRemainingLabel(item.exposure?.end, '노출 중') === '노출 종료' ? '노출 종료' : '노출 중')
        : adStatus === 'draft'
          ? (paidLike ? '게시 준비 중' : '결제 대기')
          : adStatus === 'hidden'
            ? '노출 종료'
            : adStatus === 'closed'
              ? '노출 종료'
              : ({ pending_review:'결제 대기', awaiting_payment:'결제 대기', failed:'결제 실패', cancelled:'취소', refunded:'환불', partially_refunded:'부분 환불' })[item.status] || '공고 확인 필요');
      return {
        id: item.orderNumber,
        productId:item.productId,
        isRenewal:item.isRenewal,
        contentRecordId: item.contentRecordId || '',
        title: item.adTitle || item.productName,
        subtitle: item.adSubtitle || '',
        contentType: item.adContentType || '',
        payload: item.adPayload || {},
        updatedAt: item.adUpdatedAt || '',
        plan: `${item.productName} · ${Number(item.totalAmount || 0).toLocaleString('ko-KR')}원`,
        status,
        period: adStatus === 'published' && item.exposure ? `${item.exposure.start} ~ ${item.exposure.end}` : '결제 완료 후 즉시 게시',
        remainingLabel: exposureRemainingLabel(item.exposure?.end, status),
        views: '-',
        inquiries: '-'
      };
    });
  // 의사 '이력서·구직활동' 카드. 예전에는 병원용 ads(광고 주문)를 그대로 써서
  // 의사는 이력서를 등록해도 항상 '등록한 이력서가 없습니다'만 보였다(serverData.resume를 안 읽음).
  const [savedResumes,setSavedResumes] = useState([]);
  const [resumesLoading,setResumesLoading] = useState(true);
  const [resumesError,setResumesError] = useState('');
  const [resumesAttempt,setResumesAttempt] = useState(0);
  useEffect(() => {
    if (role !== 'doctor' || qa.active) return;
    let active=true;
    const controller=new AbortController();
    setSavedResumes([]); setResumesLoading(true); setResumesError('');
    loadResumes({endpoint:withBase('/api/resumes'),signal:controller.signal})
      .then(result=>{if(active)setSavedResumes(result.resumes);})
      .catch(error=>{if(active)setResumesError(error.message);})
      .finally(()=>{if(active)setResumesLoading(false);});
    return ()=>{active=false;controller.abort();};
  },[role,qa.active,auth?.email,resumesAttempt]);
  const resumeCards = qa.active ? demo.ads : (savedResumes.length ? savedResumes : serverData.resume ? [serverData.resume] : []).map(resume => ({
    id:resume.id,title:resume.title,plan:`완성도 ${Number(resume.completion)||0}% · 개인 보관`,status:'비공개',period:`최근 수정 ${String(resume.updatedAt||'').slice(0,10)}`,views:'-',inquiries:'-'
  }));
  // 역할에 맞는 카드 목록(병원=광고 주문, 의사=이력서).
  const recordCards = role === 'hospital' ? ads : resumeCards;
  const jobSeekerPosts = role === 'doctor' ? (serverData.jobSeekerPosts || []) : [];
  const [postBusy, setPostBusy] = useState('');
  const postLock = useRef(false);
  const toggleJobSeekerPost = async (post) => {
    if (!post?.id || postLock.current) return;
    postLock.current = true;
    const status = post.status === 'active' ? 'closed' : 'active';
    setPostBusy(post.id);
    try {
      const data = await setMemberPostVisibility(post.id, status, PRIVACY_FORM_VERSION);
      setServerData(current => ({...current,jobSeekerPosts:current.jobSeekerPosts.map(item => item.id === post.id ? {...item,...data.post} : item)}));
      invalidateSiteOperations();
      notify(status === 'active' ? '구직글을 다시 공개했습니다.' : '구직글이 비공개되었습니다.', 'ok');
    } catch(error) {notify(error.message);} finally {postLock.current = false;setPostBusy('');}
  };
  const deleteJobSeekerPost = async (post) => {
    if (!post?.id || postLock.current) return;
    postLock.current = true;
    setPostBusy(post.id);
    try {
      if (!await confirmAction('이 구직글을 삭제할까요? 연결된 이력서는 삭제되지 않습니다.')) return;
      await deleteMemberPost(post.id);
      setServerData((current) => ({ ...current, jobSeekerPosts:current.jobSeekerPosts.filter((item) => item.id !== post.id) }));
      invalidateSiteOperations();
      notify('구직글을 삭제했습니다.', 'ok');
    } catch (error) { notify(error.message); } finally {postLock.current = false;setPostBusy('');}
  };
  const payments = qa.active ? demo.payments : serverData.orders.map((item) => {
    const {total, supply, tax} = paymentAmounts(item);
    const refundPending = Number(item.refundPending || 0) > 0;
    // 환불 요청 접수 후에는 상태를 '환불 요청 중'으로 보여주고 재요청 버튼을 숨긴다(중복 요청 방지).
    const label = refundPending ? '환불 요청 중' : (({ paid:'결제 완료', pending:'결제 대기', pending_review:'결제 대기', awaiting_payment:'결제 대기', failed:'결제 실패', canceled:'취소', cancelled:'취소', refunded:'환불 완료', partially_refunded:'부분 환불' })[item.status] || '상태 확인 필요');
    return { creditUsage:item.creditUsage, id:item.orderNumber, item:item.productName, amount:total === null ? '확인 필요' : `${total.toLocaleString('ko-KR')}원`, date:koreanDate(item.paidAt || item.createdAt), status:label, rawStatus:item.status, refundable:['paid','partially_refunded'].includes(item.status) && !refundPending, refundedAmount:Number(item.refundedAmount||0), total, supply, tax, method:item.paymentMethod || '카드', customerName:item.customerName || '' };
  });
  const paidTotal = serverData.orders.filter((item) => item.status === 'paid').reduce((sum, item) => sum + Number(item.totalAmount || 0), 0);
  const resumeCompletion = serverData.resume ? `${Number(serverData.resume.completion) || 0}%` : '미등록';
  const activeAds = ads.filter((item) => item.status === '노출 중').length;
  const recommendedCount = (serverData.recommendedCandidates || []).length;
  const unlockedTalents = role === 'hospital' ? (serverData.unlockedTalents || []) : [];
  const recommendedCandidates = qa.active && role === 'hospital' ? [
    { code:'CAND-2401', specialty:'정형외과', positionTitle:'전문의', stage:'조건 확인', updatedAt:'오늘' },
    { code:'CAND-2398', specialty:'가정의학과', positionTitle:'검진센터 원장', stage:'동의 완료', updatedAt:'어제' },
    { code:'CAND-2381', specialty:'내과', positionTitle:'소화기내과 전문의', stage:'면접 조율', updatedAt:'07.15' }
  ] : (serverData.recommendedCandidates || []);
  const metrics = qa.active ? demo.metrics : role === 'hospital'
    ? [['진행 중 공고', `${activeAds}건`, '노출 중 공고'], ['새 문의', `${inquiries.filter((item) => item.status === '답변 대기').length}건`, '확인 필요'], ['잔여 열람권', `${Number(serverData.talentCredits?.remaining || 0)}건`, `열람 완료 ${unlockedTalents.length}명`], ['추천 후보', `${recommendedCount}명`, '동의 후 연결']]
    : [['이력서 완성도', resumeCompletion, serverData.resume ? '등록 완료' : '등록 후 표시'], ['상담 진행', `${inquiries.length}건`, '전체 상담'], ['관심 공고', `${savedJobs.length}건`, '저장한 공고'], ['누적 결제', `${paidTotal.toLocaleString('ko-KR')}원`, '결제 내역']];
  const nav = useMemo(() => accountState.isAdmin ? [
    ['overview', '홈', ShieldCheck], ['notifications', '알림', Bell], ['ads', '내 공고', BriefcaseBusiness], ['resume', '내 이력서·구직글', FileText], ['inquiries', '내 상담·문의', MessageCircle], ['payments', '내 결제·사용이력', Receipt], ['profile', '내 회원정보', Settings]
  ] : role === 'hospital' ? [
    ['overview', '홈', Building2], ['notifications', '알림', Bell], ['ads', '내 공고', BriefcaseBusiness], ['inquiries', '문의·후보', MessageCircle], ['payments', '결제·사용이력', Receipt], ['profile', '회원정보', Settings]
  ] : [
    ['overview', '홈', UserRound], ['notifications', '알림', Bell], ['resume', '이력서·구직활동', FileText], ['inquiries', '상담·제안', MessageCircle], ['payments', '결제 내역', CreditCard], ['profile', '회원정보', Settings]
  ], [role, accountState.isAdmin]);

  const selectedInquiry = requestedInquiryId ? inquiries.find((item) => item.id === requestedInquiryId) : null;
  const selectedOwnedAd = requestedAdEditId ? ads.find((item) => item.contentRecordId === requestedAdEditId) : null;
  const openInquiry = (inquiry) => {
    const id = inquiry?.id;
    if (!id) return;
    onNavigate(`/mypage/inquiries/${encodeURIComponent(id)}`);
  };
  const selectMemberTab = (id) => {
    if (requestedInquiryId || requestedAdEditId) {
      onNavigate(`/mypage?tab=${encodeURIComponent(id)}`);
      return;
    }
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', id);
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  };

  const alertReadLock = useRef(false);
  const [alertReadBusy, setAlertReadBusy] = useState(false);
  const markAlertRead = async (alert, all = false) => {
    if ((!all && !alert?.id) || alertReadLock.current) return;
    alertReadLock.current = true;
    setAlertReadBusy(true);
    try {
      if (!qa.active) await markMemberNotificationsRead(alert?.id, all);
      setServerData((current) => {
        const newlyRead = current.alerts.filter(item => !item.readAt && (all || item.id === alert?.id)).length;
        return {
          ...current,
          alerts:current.alerts.map(item => all || item.id === alert?.id ? { ...item, readAt:item.readAt || new Date().toISOString() } : item),
          unreadCount:all ? 0 : Math.max(0, current.unreadCount - newlyRead)
        };
      });
      window.dispatchEvent(new CustomEvent('medihelpers:notifications-changed'));
      if (!all && alert.actionUrl) window.location.href = withBase(alert.actionUrl);
    } catch (error) { notify(error.message); }
    finally { alertReadLock.current = false;setAlertReadBusy(false); }
  };

  const openMetricDetail = (label) => {
    const target = /진행 중 공고/.test(label) ? { tab:'ads' }
      : /누적 결제/.test(label) ? { tab:'payments' }
        : /잔여 열람권|열람 완료/.test(label) ? { tab:'payments', anchor:'member-unlocked-talents' }
        : /추천 후보/.test(label) ? { tab:'inquiries', anchor:'member-recommended-candidates' }
          : /저장 공고|관심 공고/.test(label) ? { tab:'resume', anchor:'member-saved-jobs' }
            : /이력서 완성도/.test(label) ? { tab:'resume' }
              : { tab:'inquiries' };
    if (!target) return;
    selectMemberTab(target.tab);
    if (target.anchor) window.setTimeout(() => document.getElementById(target.anchor)?.scrollIntoView({ behavior:'auto', block:'start' }), 60);
    else window.setTimeout(() => document.querySelector('.member-workspace')?.scrollIntoView({ behavior:'auto', block:'start' }), 30);
  };

  if (accountState.loading) return <section className="member-loading"><ShieldCheck /><strong>내 회원 정보를 불러오고 있습니다</strong></section>;
  if (accountState.failed) return <MemberGate failed alreadySignedIn={auth?.status === 'member'} />;
  if (!accountState.signedIn || !role) return <MemberGate />;

  const saveProfile = async (event) => {
    event.preventDefault();
    if (saveLock.current) return;
    const next = Object.fromEntries(new FormData(event.currentTarget).entries());
    if (qa.active) {
      setProfile({ ...currentProfile, ...next });
      setSaved('저장되었습니다.');
      window.setTimeout(() => setSaved(''), 2500);
      return;
    }
    saveLock.current = true;
    setSaveBusy(true);
    setSaved('');
    try {
      const result = await saveMemberPreferences({ profile:next, notifications, privacyVersion:PRIVACY_FORM_VERSION });
      setProfile({ ...currentProfile, ...result.profile });
      setNotifications(result.notifications);
      window.dispatchEvent(new CustomEvent('medihelpers:auth-changed'));
      setSaved('저장되었습니다.');
    } catch (error) {
      setSaved(error.message || '저장 결과를 확인하지 못했습니다. 입력 내용은 유지됩니다.');
    } finally {
      saveLock.current = false;
      setSaveBusy(false);
    }
  };

  return <div className={`member-center role-${role}`}>
    {accountState.isAdmin && <section className="member-admin-tools"><div><strong>관리자 · 내 활동</strong><p>이 화면에는 관리자 본인의 공고·이력서·결제 내역이 표시됩니다. 전체 회원 기록은 관리자 콘솔에서 확인하세요.</p></div><a className="button outline" href={withBase("/admin/console")}>전체 운영 관리 <ArrowRight /></a></section>}
    {paymentResult && !paymentNoticeClosed && (
      <div className={`payment-result-notice ${paymentNotice.tone}`} role="status">
        <div>
          <strong>{paymentNotice.title}</strong>
          <p>
            {paymentNotice.message}
            {paymentOrder ? ` (주문번호 ${paymentOrder})` : ''}
          </p>
        </div>
        <button type="button" onClick={() => {
          setPaymentNoticeClosed(true);
          // URL에서 결제 결과 파라미터를 지운다. 안 지우면 뒤로가기·북마크로 다시 들어올 때마다
          // 예전 결제 결과 배너가 계속 떠서 방금 결제한 것처럼 보인다.
          try {
            const url = new URL(window.location.href);
            ['payment', 'order', 'message'].forEach((k) => url.searchParams.delete(k));
            window.history.replaceState({}, '', url.pathname + (url.search || '') + url.hash);
          } catch {}
        }} aria-label="알림 닫기">확인</button>
      </div>
    )}
    <header className="member-center-hero"><div><small>MY MEDIHELPERS</small><h1>{role === 'hospital' ? currentProfile.organization || currentProfile.displayName : currentProfile.displayName}님, 반갑습니다</h1><p>{role === 'hospital' ? '공고 반응부터 후보 문의와 결제 내역까지 병원 채용 업무를 한곳에서 관리하세요.' : '이력서와 상담 제안, 관심 공고와 활동 내역을 한곳에서 관리하세요.'}</p></div><div className="member-identity"><span>{role === 'hospital' ? <Building2 /> : <Stethoscope />}</span><div><small>현재 로그인</small><strong>{roleLabel}</strong><em><BadgeCheck /> 로그인됨</em></div></div></header>
    <div className="member-center-shell">
      <aside className="member-side"><div className="member-mini-profile"><span>{role === 'hospital' ? <Building2 /> : <UserRound />}</span><div><strong>{role === 'hospital' ? currentProfile.organization : `${currentProfile.displayName || '회원'} 님`}</strong><small>{currentProfile.jobTitle}</small></div></div><nav>{nav.map(([id, label, Icon]) => <button key={id} type="button" className={(requestedInquiryId ? id === 'inquiries' : requestedAdEditId ? id === 'ads' : tab === id) ? 'active' : ''} onClick={() => selectMemberTab(id)}><Icon />{label}{id === 'notifications' && serverData.unreadCount > 0 && <b className="member-nav-badge">{serverData.unreadCount > 99 ? '99+' : serverData.unreadCount}</b>}<ChevronRight /></button>)}</nav><button type="button" className="member-side-logout" onClick={signOut} disabled={signingOut}><LogOut /> {signingOut ? '로그아웃 중…' : '로그아웃'}</button>{signOutError && <p className="form-error" role="alert">{signOutError}</p>}</aside>
      <main className="member-workspace">
        {requestedAdEditId ? (selectedOwnedAd
          ? <HospitalAdEditPage ad={selectedOwnedAd} />
          : <section className="member-empty member-empty-large"><BriefcaseBusiness /><strong>수정할 공고를 찾을 수 없습니다</strong><p>삭제되었거나 현재 병원 계정에서 소유한 공고가 아닙니다.</p><a className="button primary" href={withBase('/mypage?tab=ads')}>내 공고 목록으로 돌아가기</a></section>) : requestedInquiryId ? (selectedInquiry
          ? <InquiryDetailPage inquiry={selectedInquiry} role={role} canAdmin={qa.info.capabilities.admin} />
          : <section className="member-empty member-empty-large"><MessageCircle /><strong>문의 내역을 찾을 수 없습니다</strong><p>삭제되었거나 이 계정에서 볼 수 없는 문의입니다.</p><a className="button primary" href={withBase('/mypage?tab=inquiries')}>문의 목록으로 돌아가기</a></section>) : <>
        {tab === 'overview' && <>
          <div className="member-page-head"><div><small>{role === 'hospital' ? 'HOSPITAL DASHBOARD' : 'PERSONAL DASHBOARD'}</small><h2>내 활동 요약</h2><p>확인이 필요한 항목을 먼저 모았습니다.</p></div><a className="button primary" href={withBase(role === 'hospital' ? '/advertise' : serverData.resume ? '/resume' : `/resume?new=1&next=${encodeURIComponent('/mypage?tab=resume')}`)}>{role === 'hospital' ? '새 공고 등록' : serverData.resume ? '이력서 관리' : '이력서 만들기'} <ArrowRight /></a></div>
          <div className="member-metrics">{metrics.map(([label, value, note]) => { const Icon = /결제/.test(label) ? CreditCard : /저장|관심|후보/.test(label) ? Heart : /문의|상담|제안/.test(label) ? MessageCircle : BriefcaseBusiness; return <button type="button" className="member-metric-card" key={label} onClick={() => openMetricDetail(label)} aria-label={`${label} ${value} 상세보기`}><span><Icon /></span><small>{label}</small><strong>{value}</strong><em>{note}</em><ChevronRight className="member-metric-arrow" /></button>; })}</div>
          {serverData.unreadCount > 0 && <button type="button" className="member-unread-banner" onClick={() => selectMemberTab('notifications')}><span><Bell /></span><div><strong>새 알림 {serverData.unreadCount}건이 도착했습니다</strong><p>병원 지원서, 헤드헌터 업데이트와 상대방 메시지를 확인해 주세요.</p></div><em>알림 확인 <ArrowRight /></em></button>}
          <section className="member-panel"><div className="member-panel-head"><div><h3>지금 확인할 항목</h3><p>새로운 문의와 진행 상태를 놓치지 마세요.</p></div><button onClick={() => selectMemberTab('inquiries')}>전체 보기 <ArrowRight /></button></div>{inquiries.length ? <div className="member-inquiry-list">{inquiries.slice(0, 3).map((item) => <button type="button" className="member-inquiry-item" key={item.id || item.subject} onClick={() => openInquiry(item)}><span><MessageCircle /></span><div><small>{item.name} · {item.time}</small><strong>{item.subject}</strong><p>{memberFacingInquiryLabel(item)}</p></div><em className={statusClass(item.status)}>{item.status}</em><ChevronRight /></button>)}</div> : <div className="member-empty"><MessageCircle /><strong>아직 접수된 문의가 없습니다</strong><p>새 문의가 들어오면 이곳에 바로 표시됩니다.</p></div>}</section>
          <section className="member-panel"><div className="member-panel-head"><div><h3>최근 활동</h3><p>계정에서 발생한 주요 사용 기록입니다.</p></div><button onClick={() => selectMemberTab(role === 'hospital' ? 'ads' : 'resume')}>관리하기 <ArrowRight /></button></div>{activities.length ? <div className="member-timeline">{activities.slice(0, 3).map(([date, title, detail]) => <div key={`${date}-${title}`}><time>{date}</time><span /><div><strong>{title}</strong><p>{detail}</p></div></div>)}</div> : <div className="member-empty"><CalendarDays /><strong>아직 사용 기록이 없습니다</strong><p>회원정보 수정, 상담, 결제 등의 활동이 기록됩니다.</p></div>}</section>
        </>}

        {tab === 'notifications' && <><div className="member-page-head"><div><small>NOTIFICATIONS</small><h2>알림함</h2><p>지원서, 상담 진행과 상대방 메시지를 놓치지 않도록 모았습니다.</p></div>{serverData.unreadCount > 0 && <button type="button" className="button outline" disabled={alertReadBusy} onClick={() => markAlertRead(null, true)}>모두 읽음 처리</button>}</div>{serverData.alerts.length ? <section className="member-panel member-alert-list">{serverData.alerts.map((alert) => <button type="button" key={alert.id} className={alert.readAt ? 'read' : 'unread'} disabled={alertReadBusy} onClick={() => markAlertRead(alert)}><span><Bell /></span><div><small>{formatAdminTime(alert.createdAt)}</small><strong>{alert.title}</strong><p>{alert.body}</p></div>{!alert.readAt && <em>NEW</em>}<ChevronRight /></button>)}</section> : <div className="member-empty member-empty-large"><Bell /><strong>아직 도착한 알림이 없습니다</strong><p>새 지원서나 상담 메시지가 오면 이곳과 상단 알림 버튼에 표시됩니다.</p></div>}</>}

        {(tab === 'ads' || tab === 'resume') && <>
          <div className="member-page-head"><div><small>{role === 'hospital' ? 'MY RECRUITMENT ADS' : 'MY CAREER PROFILE'}</small><h2>{role === 'hospital' ? '내 공고 관리' : '이력서·구직활동'}</h2><p>{role === 'hospital' ? '공고 내용과 노출 기간을 관리하고, 종료된 공고는 재구매해 다시 노출할 수 있습니다.' : '먼저 이력서를 만들고, 필요한 경우 이력서를 연결한 구직글을 게시합니다.'}</p></div><div className="member-page-head-actions"><a className="button primary" href={withBase(role === 'hospital' ? '/advertise' : serverData.resume ? '/resume' : `/resume?new=1&next=${encodeURIComponent('/mypage?tab=resume')}`)}>{role === 'hospital' ? '공고 등록' : serverData.resume ? '이력서 수정' : '이력서 만들기'} <ArrowRight /></a>{role === 'doctor' && serverData.resume && <a className="button outline" href={withBase('/job-seeker-posts/new')}>구직글 등록</a>}</div></div>
          {role === 'doctor' && <section className="member-panel member-job-seeker-posts"><div className="member-panel-head"><div><h3>내 구직글</h3><p>내용 확인·수정, 비공개·재공개·삭제를 관리합니다. 마지막 등록·수정·재공개 후 5개월간 관리하지 않으면 자동 비공개됩니다.</p></div></div>{jobSeekerPosts.length ? <div className="member-job-seeker-grid">{jobSeekerPosts.map((post) => <article key={post.id}><div><span><BriefcaseBusiness /></span><em className={post.status === 'active' ? 'good' : ''}>{postStatusLabel(post)}</em></div><small>연동 이력서 · {post.resumeTitle || post.resumeId}</small><p className="member-post-deadline">{post.status === 'active' ? `자동 비공개 예정: ${postDeadlineLabel(post.publicUntil)}` : '외부 게시판에 노출되지 않습니다. 내 글은 계속 확인·수정할 수 있습니다.'}</p><h3>{post.title}</h3><p>{[post.specialty, post.desiredRegion, post.availableFrom].filter(Boolean).join(' · ') || '조건 협의'}</p><p className={`member-post-privacy ${post.contactVisibility === 'ticket' ? '' : 'is-private'}`}>{post.contactVisibility === 'ticket' ? <><Eye /> 열람권 구매 병원에 연락처 공개</> : <><LockKeyhole /> 전화번호 비공개 · 열람권으로도 미공개</>}</p><div className="member-post-actions"><a className="button outline" href={withBase(`/job-seeker-posts/${encodeURIComponent(post.id)}/edit`)}>내용 확인·수정</a><button type="button" className="button primary" disabled={Boolean(postBusy)} onClick={() => toggleJobSeekerPost(post)}>{postBusy === post.id ? '처리 중…' : post.status === 'active' ? '비공개로 전환' : '다시 공개'}</button><button type="button" className="button danger" disabled={Boolean(postBusy)} onClick={() => deleteJobSeekerPost(post)}>삭제</button></div></article>)}</div> : <div className="member-empty"><BriefcaseBusiness /><strong>등록한 구직글이 없습니다</strong><p>새 구직글에서 저장된 이력서를 선택해 게시할 수 있습니다.</p></div>}</section>}
          {role === 'hospital' && Boolean(serverData.migratedAds?.length) && <section className="member-panel" aria-label="기존 홈페이지 공고"><div className="member-panel-head"><div><h3>기존 홈페이지에서 옮긴 공고</h3><p>기존 광고 기간과 이용 내역을 확인하고 있습니다. 확인이 끝나면 공개 상태와 수정 기능을 안내합니다.</p></div></div><div className="member-record-grid">{serverData.migratedAds.map(ad => <article key={ad.id}><div><span><Building2 /></span><em>이전 확인 중</em></div><small>{ad.subtitle}</small><h3>{ad.title}</h3>{ad.originalCreated && <p><CalendarDays /> 기존 등록일 · {ad.originalCreated}</p>}{ad.services.length > 0 && <ul>{ad.services.map((service,index)=><li key={index}>{service}</li>)}</ul>}<p>표시된 기간은 기존 기록이며, 현재 노출 여부는 확인 중입니다.</p></article>)}</div></section>}
          {role === 'doctor' && !qa.active && resumesLoading && <p role="status">내 이력서 목록을 불러오고 있습니다.</p>}
          {role === 'doctor' && !qa.active && resumesError && <div className="form-error" role="alert"><p>{resumesError} 일부 이력서가 표시되지 않을 수 있습니다.</p><button type="button" className="button outline" onClick={() => setResumesAttempt(value=>value+1)}>이력서 목록 다시 불러오기</button></div>}
          {recordCards.length ? <div className="member-record-grid">{recordCards.map((item) => <article key={item.contentRecordId || item.id || item.title}><div><span>{role === 'hospital' ? <Building2 /> : <FileText />}</span><em className={statusClass(item.status)}>{item.status}</em></div><small>{item.plan}</small><h3>{item.title}</h3><p><CalendarDays /> {item.period}</p>{role === 'hospital' && item.remainingLabel && <strong className="member-ad-remaining"><Clock3 /> {item.remainingLabel}</strong>}<dl><div><dt>{role === 'hospital' ? '조회' : '병원 확인'}</dt><dd>{item.views}</dd></div><div><dt>{role === 'hospital' ? '문의' : '제안·상담'}</dt><dd>{item.inquiries}</dd></div></dl><a className="button outline" href={withBase(role === 'hospital' && item.contentRecordId ? `/mypage/ads/${encodeURIComponent(item.contentRecordId)}/edit` : role === 'hospital' ? '/request/hiring' : `/resume?id=${encodeURIComponent(item.id)}`)}>{role === 'hospital' && item.contentRecordId ? '공고 내용 수정' : role === 'hospital' ? '담당자에게 문의' : '저장된 이력서 수정'} <ArrowRight /></a>{role === 'hospital' && (item.status === '노출 종료' || (item.isRenewal && item.status === '결제 대기')) && <RenewAdButton ad={item} auth={auth} />}</article>)}</div> : role === 'doctor' && !qa.active && (resumesLoading || resumesError) ? null : <div className="member-empty member-empty-large"><FileText /><strong>{role === 'hospital' ? (serverData.migratedAds?.length ? '새 사이트에서 등록한 공고가 없습니다' : '등록한 공고가 없습니다') : '등록한 이력서가 없습니다'}</strong><p>{role === 'hospital' ? '첫 공고를 등록하면 게시 상태와 반응을 이곳에서 확인할 수 있습니다.' : '이력서를 먼저 만들면 구직글에 연결해 사용할 수 있습니다.'}</p>{role === 'doctor' && <a className="button primary" href={withBase(`/resume?new=1&next=${encodeURIComponent('/mypage?tab=resume')}`)}>이력서 만들기 <ArrowRight /></a>}</div>}
          <section className="member-panel" id="member-saved-jobs"><div className="member-panel-head"><div><h3>관심 공고</h3><p>하트로 저장한 공고입니다. 로그인하면 다른 기기에서도 동일하게 보입니다.</p></div><a className="button outline" href={withBase('/jobs')}>공고 더 보기 <ArrowRight /></a></div>{savedJobs.length ? <div className="member-saved-jobs">{savedJobs.map((item) => <a key={item.jobId || item.id} href={withBase(`/jobs?open=${encodeURIComponent(item.jobId || item.id)}`)}><span><Heart /></span><div><strong>{item.title || item.jobId || item.id}</strong><small>{[item.dept, item.region].filter(Boolean).join(' · ') || '저장한 공고'}</small></div><ChevronRight /></a>)}</div> : <div className="member-empty"><Heart /><strong>저장한 공고가 없습니다</strong><p>채용 공고에서 하트를 누르면 이곳에 모입니다.</p></div>}</section>
        </>}

        {tab === 'inquiries' && <><div className="member-page-head"><div><small>MESSAGES & MATCHING</small><h2>{role === 'hospital' ? '문의·후보 연결' : '상담·제안 내역'}</h2><p>{role === 'hospital' ? '채용 지원과 접수한 문의 내역을 확인합니다.' : '지원한 공고와 접수한 문의의 진행 상태를 확인합니다.'}</p></div></div>{inquiries.length ? <section className="member-panel member-table-panel"><div className="member-table-head"><span>보낸 사람</span><span>문의 내용</span><span>접수일</span><span>상태</span></div>{inquiries.map((item) => <button type="button" className="member-inquiry-row" key={`${item.source}-${item.subject}`} onClick={() => openInquiry(item)}><strong>{item.name}</strong><div><b>{item.subject}</b><small>{memberFacingInquiryLabel(item)}</small></div><time>{item.time}</time><span className="member-inquiry-state"><em className={statusClass(item.status)}>{item.status}</em><ChevronRight /></span></button>)}</section> : <div className="member-empty member-empty-large"><MessageCircle /><strong>아직 상담·문의 내역이 없습니다</strong><p>새로운 상담이나 문의가 접수되면 진행 상태와 함께 표시됩니다.</p></div>}<div className="member-privacy-note"><ShieldCheck /><div><strong>{role === 'hospital' ? '의사 실명과 연락처는 동의 후 공개됩니다' : '내 실명과 연락처는 동의한 병원에만 전달됩니다'}</strong><p>메디헬퍼스 헤드헌터가 연결 범위를 확인한 뒤 필요한 정보만 안전하게 전달합니다.</p></div></div></>}

        {tab === 'payments' && <><div className="member-page-head"><div><small>BILLING & USAGE</small><h2>{role === 'hospital' ? '결제·사용이력' : '결제·이용 내역'}</h2><p>상품 결제와 실제 사용 상태를 같은 기준으로 확인합니다. 환불 처리 결과와 반려 사유는 아래 내역 및 홈페이지 알림에서 확인하세요.</p></div><button type="button" className="button outline" disabled={paymentRefreshing} onClick={refreshPaymentDetails}>{paymentRefreshing?'확인 중…':'처리 결과 새로고침'}</button></div>{role === 'hospital' && <section className="member-panel member-unlocked-talents" id="member-unlocked-talents"><div className="member-panel-head"><div><h3>열람 완료 인재</h3><p>같은 이력서는 추가 차감 없이 다시 볼 수 있습니다. 작성자가 비공개·삭제하면 열람이 제한되며, 전액 환불한 권한은 회수됩니다.</p></div><strong>{unlockedTalents.length}명</strong></div>{unlockedTalents.length ? <div className="member-unlocked-list">{unlockedTalents.map((talent) => <a key={talent.talentId} href={withBase(`/medical-staff/talents/${encodeURIComponent(talent.talentId)}`)}><span><BadgeCheck /></span><div><small>{String(talent.unlockedAt || '').slice(0,10) || '열람 완료'}</small><strong>{talent.title || '열람한 인재'}</strong><p>{talent.specialty || '상세 이력 확인'} · 공개 유지 시 추가 차감 없이 재열람</p></div><em>바로 보기 <ArrowRight /></em></a>)}</div> : <div className="member-empty"><Eye /><strong>아직 열람한 인재가 없습니다</strong><p>이력서 열람권을 사용하면 이곳에 기록됩니다. 재열람은 작성자의 공개 설정을 따릅니다.</p></div>}</section>}{payments.length ? <section className="member-panel member-payment-list">{payments.map((item) => <div key={item.id} className="member-payment-row"><article><span><Receipt /></span><div><small>{item.id}</small><strong>{item.item}</strong><p>{item.date}</p></div><b>{item.amount}</b><em className={statusClass(item.status)}>{item.status}</em><div className="member-payment-buttons">{!qa.active && ["pending_review","awaiting_payment"].includes(item.rawStatus) && <button type="button" aria-expanded={paymentRecovery === item.id} onClick={() => setPaymentRecovery(paymentRecovery === item.id ? null : item.id)}>결제 이어하기</button>}{!qa.active && item.refundable && <button type="button" className="member-refund-btn" disabled={refundBusy} onClick={() => { setRefundFor(refundFor === item.id ? null : item.id); setRefundReason(''); setRefundMsg(''); }}>환불 요청</button>}{!qa.active && <button type="button" onClick={() => setReceipt(item)}>영수증</button>}</div></article>{paymentRecovery === item.id && <PaymentRecoveryPanel key={item.id} order={{orderNumber:item.id}} onRecovered={async () => { setPaymentRecovery(null); await refreshPaymentDetails(); }} />}<TalentCreditUsage usage={item.creditUsage} />{item.refundedAmount>0&&<p className="member-refund-total">누적 환불 {item.refundedAmount.toLocaleString()}원 · 남은 결제 금액 {Math.max(0,item.total-item.refundedAmount).toLocaleString()}원</p>}<RefundHistory refunds={(serverData.refunds||[]).filter(refund=>refund.orderNumber===item.id)} />{refundFor === item.id && <div className="member-refund-form"><p className="member-refund-note">접수만으로 자동 환불되지 않습니다. 검토 중에는 해당 주문의 새 열람권 사용이 보류되며 기존 열람은 유지됩니다. 미사용분 부분 환불 시 남은 서비스는 종료되며, 이미 제공된 이용분은 공제될 수 있습니다. 처리 기준은 <a href={withBase('/refund')} target="_blank" rel="noreferrer">환불 정책</a>을 따릅니다.</p><textarea disabled={refundBusy} rows="3" maxLength={500} aria-label="환불 사유" placeholder="환불 사유를 입력해 주세요 (예: 단순 변심, 중복 결제, 서비스 미이용 등)" value={refundReason} onChange={(e) => setRefundReason(e.target.value)} /><div className="member-refund-actions"><button type="button" className="button outline" onClick={() => setRefundFor(null)} disabled={refundBusy}>취소</button><button type="button" className="button primary" onClick={() => submitRefund(item.id)} disabled={refundBusy}>{refundBusy ? '접수 중…' : '환불 요청 접수'}</button></div></div>}</div>)}</section> : <div className="member-empty member-empty-large"><Receipt /><strong>아직 결제 내역이 없습니다</strong><p>공고 광고·인재 열람권 결제가 완료되면 영수증과 사용 상태가 표시됩니다.</p></div>}{refundMsg && <p className="member-refund-msg" role="status">{refundMsg}</p>}<section className="member-panel"><div className="member-panel-head"><div><h3>전체 사용 기록</h3><p>조회·상담·결제 등 계정 활동을 시간순으로 표시합니다.</p></div></div>{activities.length ? <div className="member-timeline">{activities.map(([date, title, detail]) => <div key={`${date}-${title}`}><time>{date}</time><span /><div><strong>{title}</strong><p>{detail}</p></div></div>)}</div> : <div className="member-empty"><CalendarDays /><strong>기록된 사용 이력이 없습니다</strong><p>계정 활동이 발생하면 시간순으로 안전하게 기록됩니다.</p></div>}</section></>}

        {tab === 'profile' && <><div className="member-page-head"><div><small>ACCOUNT & SECURITY</small><h2>회원정보·알림·보안</h2><p>모든 회원에게 공통으로 필요한 정보를 관리합니다.</p></div>{saved && <span className={saveFailed ? 'member-saved is-error' : 'member-saved'} role="status">{saveFailed ? <TriangleAlert /> : <CircleCheck />} {saved}</span>}</div><form className="member-profile-form" onSubmit={saveProfile}><section className="member-panel"><div className="member-panel-head"><div><h3>기본 회원정보</h3><p>{accountState.isAdmin ? '관리자 본인의 결제자 정보를 수정할 수 있습니다. 이메일과 권한은 변경되지 않습니다.' : '회원가입 때 등록한 정보입니다. 정보 정정은 고객센터를 통해 본인 확인 후 진행합니다.'}</p></div></div><div className="member-profile-grid"><label><span>이름·담당자명</span><input disabled={saveBusy} readOnly={!accountState.isAdmin} name="displayName" value={currentProfile.displayName} onChange={event => setProfile({...currentProfile,displayName:event.target.value})} /></label><label><span>연락 이메일</span><input name="email" type="email" value={currentProfile.email} readOnly /></label><label><span>휴대전화</span><input disabled={saveBusy} readOnly={!accountState.isAdmin} name="phone" value={currentProfile.phone} onChange={event => setProfile({...currentProfile,phone:event.target.value})} /></label><label><span>{role === 'hospital' ? '병원명' : '전문과목·직군'}</span><input disabled={saveBusy} readOnly={!accountState.isAdmin} name="organization" value={currentProfile.organization} onChange={event => setProfile({...currentProfile,organization:event.target.value})} /></label><label><span>{role === 'hospital' ? '담당자 직함' : '경력 표시'}</span><input disabled={saveBusy} readOnly={!accountState.isAdmin} name="jobTitle" value={currentProfile.jobTitle} onChange={event => setProfile({...currentProfile,jobTitle:event.target.value})} /></label></div></section><section className="member-panel"><div className="member-panel-head"><div><h3>알림 설정</h3><p>중요한 진행 상태만 선택해서 받아보세요.</p></div></div><PrivacyNotice scope="marketing" /><div className="member-toggle-list">{[['email','이메일 알림','상담·결제·계정 보안 안내'],['sms','문자 알림','새 문의와 헤드헌터 연락'],['service','서비스 알림','공고 마감·이력서 상태·멤버십'],['marketing','[선택] 이메일 혜택·이벤트','미동의해도 서비스 이용 가능 · 해제 후 저장하면 철회']].map(([key, title, copy]) => <label key={key}><div><strong>{title}</strong><small>{copy}</small></div><input type="checkbox" disabled={saveBusy} checked={notifications[key]} onChange={(event) => setNotifications((current) => ({ ...current, [key]: event.target.checked }))} /><span /></label>)}</div></section><section className="member-panel member-security"><div className="member-panel-head"><div><h3>로그인·보안</h3><p>아이디와 계정 접근 문제를 관리합니다.</p></div></div><div><span><KeyRound /></span><div><strong>로그인 정보</strong><p>{accountState.identity?.loginId || currentProfile.email}</p><small>비밀번호를 잊었거나 이메일 접근이 어렵다면 로그인 도움에서 본인 확인 절차를 진행하세요.</small></div><a className="button outline" href={withBase('/account/recovery')}>아이디·비밀번호 도움</a></div><div><span><ShieldCheck /></span><div><strong>개인정보처리방침·약관</strong><p>수집 항목과 보관 기간, 회원 탈퇴 처리 기준을 확인할 수 있습니다.</p></div><a className="button outline" href={withBase('/privacy')}>처리방침 보기</a></div></section><button className="button primary member-save" type="submit" disabled={saveBusy}>{saveBusy ? '저장 중…' : '변경사항 저장'}</button></form><PasswordChange /><WithdrawSection /></>}
        {tab === 'inquiries' && role === 'hospital' && <section className="member-panel member-candidate-panel" id="member-recommended-candidates"><div className="member-panel-head"><div><h3>추천 후보 상세</h3><p>후보자의 동의가 확인된 추천 건만 표시됩니다.</p></div></div>{recommendedCandidates.length ? <div className="member-candidate-grid">{recommendedCandidates.map((candidate) => <article key={candidate.code}><span><UserRound /></span><div><small>{candidate.updatedAt ? String(candidate.updatedAt).slice(0,10) : '최근 업데이트'}</small><strong>{[candidate.specialty, candidate.positionTitle].filter(Boolean).join(' · ') || '추천 의료인'}</strong><p>현재 단계 · {candidate.stage || candidate.submissionStatus || '조건 확인'}</p></div><em className={statusClass(candidate.stage || '')}>{candidate.stage || '추천'}</em></article>)}</div> : <div className="member-empty"><UserRound /><strong>아직 추천 후보가 없습니다</strong><p>동의가 완료된 후보가 연결되면 이곳에 상세 진행 단계가 표시됩니다.</p></div>}</section>}
        </>}
      </main>
    </div>
    {receipt && <ReceiptModal payment={receipt} buyerName={currentProfile.organization || currentProfile.displayName || receipt.customerName} onClose={() => setReceipt(null)} />}
  </div>;
}

function isInternalReference(value) {
  return /^(?:SEEK|INQ|CON|CASE|CAND|SUB|REQ|APP)-[A-Z0-9-]+$/i.test(String(value || '').trim());
}

function memberFacingInquiryLabel(inquiry) {
  const relatedLabel = cleanInquiryText(inquiry?.relatedLabel);
  if (relatedLabel) return relatedLabel;
  const source = cleanInquiryText(inquiry?.source);
  if (source && !isInternalReference(source)) return source;
  return cleanInquiryText(inquiry?.subject, '문의 접수');
}

function InquiryDetailPage({ inquiry, role, canAdmin }) {
  const details = Object.entries(inquiry.details || {})
    .map(([label, value]) => [cleanInquiryText(label), cleanInquiryText(value)])
    .filter(([label, value]) => label && value && value !== '-');
  const history = (inquiry.history || [[inquiry.time, '문의 접수']])
    .map(([time, label]) => [cleanInquiryText(time, inquiry.time), cleanInquiryText(label, '처리 상태 확인')]);
  const isDirectApplication = Boolean(inquiry.directApplication);
  const safeMessage = cleanInquiryText(
    inquiry.message,
    isDirectApplication ? '지원 내용이 병원 채용담당자에게 전달되었습니다.' : '접수한 문의 내용을 담당 헤드헌터가 확인하고 있습니다.'
  );
  const safeResponse = cleanInquiryText(
    inquiry.response,
    isDirectApplication ? '상대방이 지원 내용을 확인 중입니다.' : '담당 헤드헌터가 내용을 확인 중입니다.'
  );
  const safeSubject = cleanInquiryText(inquiry.subject, '문의·지원 상세');
  const safeName = cleanInquiryText(inquiry.name, role === 'hospital' ? '지원 의료인' : '병원 채용담당자');
  const safeSource = cleanInquiryText(inquiry.source, inquiry.id || '문의 접수');
  const safeRelatedLabel = memberFacingInquiryLabel(inquiry);
  const safeTime = cleanInquiryText(inquiry.time, '접수일 확인 중');
  const safeStatus = cleanInquiryText(inquiry.status, '접수');
  return <article className="inquiry-detail-dialog inquiry-detail-page" aria-labelledby="inquiry-detail-title">
      <header>
        <div className="inquiry-detail-heading"><span><MessageCircle /></span><div><small>문의·후보 연결 상세</small><h2 id="inquiry-detail-title">{safeSubject}</h2>{canAdmin && <p>{inquiry.id || safeSource}</p>}</div></div>
        <a className="button outline inquiry-detail-back" href={withBase('/mypage?tab=inquiries')}>문의 목록으로 <ArrowRight /></a>
      </header>

      <div className="inquiry-detail-summary">
        <div><UserRound /><span><small>보낸 사람</small><strong>{safeName}</strong></span></div>
        <div><FileText /><span><small>{canAdmin ? '내부 접수번호' : '관련 내용'}</small><strong>{canAdmin ? safeSource : safeRelatedLabel}</strong></span></div>
        <div><Clock3 /><span><small>접수일</small><strong>{safeTime}</strong></span></div>
        <div><BadgeCheck /><span><small>진행 상태</small><strong>{safeStatus}</strong></span></div>
      </div>

      <div className="inquiry-detail-body">
        <div className="inquiry-detail-main">
          <section className="inquiry-detail-section">
            <small>ORIGINAL MESSAGE</small>
            <h3>문의 내용</h3>
            <p>{safeMessage}</p>
          </section>

          {details.length > 0 && <section className="inquiry-detail-section">
            <small>REQUEST DETAILS</small>
            <h3>접수 정보</h3>
            <dl>{details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          </section>}

          {isDirectApplication && <SubmittedResume snapshot={inquiry.resumeSnapshot} contact={inquiry.applicationContact} />}

          <section className="inquiry-detail-response">
            <span><ShieldCheck /></span>
            <div><small>{isDirectApplication ? 'APPLICATION STATUS' : 'HEADHUNTER RESPONSE'}</small><h3>{isDirectApplication ? '현재 진행 안내' : '담당자 답변'}</h3><p>{safeResponse}</p></div>
          </section>

        </div>

        <aside className="inquiry-detail-aside">
          <h3>처리 이력</h3>
          <div className="inquiry-detail-history">{history.map(([time, label], index) => <div key={`${time}-${label}`}><i className={index === history.length - 1 ? 'active' : ''} /><span><strong>{label}</strong><small>{time}</small></span></div>)}</div>
          {!isDirectApplication && <div className="inquiry-detail-contact"><Phone /><div><strong>담당 헤드헌터 문의</strong><a href="tel:0513425463">051-342-5463</a><small>평일 09:00~18:00</small></div></div>}
        </aside>
      </div>

      <footer>
        <a className="button outline" href={withBase('/mypage?tab=inquiries')}>문의 목록으로</a>
        {canAdmin ? <a className="button primary" href={withBase('/admin/console')}>DB 상담 기록 보기 <ArrowRight /></a> : !isDirectApplication && <a className="button primary" href="tel:0513425463">담당 헤드헌터에게 문의 <Phone /></a>}
      </footer>
      <p className="inquiry-detail-privacy"><LockKeyhole /> {role === 'hospital' ? '후보자의 실명과 연락처는 동의된 범위에서만 공개됩니다.' : '회원님의 개인정보는 동의한 병원과 담당 헤드헌터에게만 전달됩니다.'}</p>
  </article>;
}

// Stored payment statement. Not a tax invoice or a PG-issued payment slip.
const RECEIPT_OPERATOR = {
  name: '메디헬퍼스', representative: '이형석', businessNumber: '873-92-00515',
  address: '부산광역시 북구 만덕대로116번길 28', phone: '051-342-5463', email: 'hr@medihelpers.co.kr',
};
export function ReceiptModal({ payment, buyerName, onClose }) {
  const won = (n) => n === null || n === undefined ? '확인 필요' : `${Number(n).toLocaleString('ko-KR')}원`;
  const receiptRef = React.useRef(null);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const buildDocHtml = () => {
    const node = receiptRef.current;
    if (!node) return '';
    return `<!doctype html><html><head><meta charset="utf-8"><title>영수증 ${payment.id}</title>` +
      `<style>body{font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;margin:0;padding:24px;color:#1a2233}` +
      `.rc{max-width:560px;margin:0 auto;border:1px solid #d6deea;border-radius:10px;padding:28px}` +
      `.rc h1{font-size:20px;margin:0 0 4px}.rc .sub{color:#6a7688;font-size:12px;margin-bottom:18px}` +
      `.rc dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0 0 16px;font-size:13px}` +
      `.rc dt{color:#6a7688}.rc dd{margin:0;text-align:right;font-weight:600}` +
      `.rc .amt{border-top:2px solid #1a2233;margin-top:8px;padding-top:12px}` +
      `.rc .amt div{display:flex;justify-content:space-between;padding:4px 0;font-size:14px}` +
      `.rc .amt .total{font-size:17px;font-weight:800;border-top:1px solid #d6deea;margin-top:6px;padding-top:10px}` +
      `.rc .biz{margin-top:18px;padding-top:14px;border-top:1px dashed #cdd6e2;font-size:11.5px;color:#6a7688;line-height:1.7}</style>` +
      `</head><body>${node.innerHTML}</body></html>`;
  };
  const printReceipt = () => {
    const w = window.open('', '_blank', 'width=640,height=800');
    if (!w) { notifyAction('팝업이 차단되었습니다. 팝업 허용 후 다시 시도해 주세요.'); return; }
    w.document.write(buildDocHtml());
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); }, 300);
  };
  const saveImage = async () => {
    const node = receiptRef.current;
    if (!node) return;
    const w = node.offsetWidth || 560, h = node.offsetHeight || 700;
    const html = `<div xmlns="http://www.w3.org/1999/xhtml" style="font-family:'Malgun Gothic',sans-serif;background:#fff;padding:8px;box-sizing:border-box;width:${w}px">${node.innerHTML}</div>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`;
    const img = new Image();
    img.onload = () => {
      const scale = 2, canvas = document.createElement('canvas');
      canvas.width = w * scale; canvas.height = h * scale;
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png'); a.download = `영수증_${payment.id}.png`; a.click();
    };
    img.onerror = () => notifyAction('이미지 저장에 실패했습니다. 인쇄 → PDF로 저장을 이용해 주세요.');
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  };
  return <div className="inquiry-detail-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="receipt-modal" role="dialog" aria-modal="true">
      <button className="inquiry-detail-close" onClick={onClose} aria-label="닫기"><X /></button>
      <div className="receipt-doc" ref={receiptRef}>
        <div className="rc">
          <h1>결제 내역 확인서</h1>
          <div className="sub">주문번호 {payment.id} · {payment.date}</div>
          <dl>
            <dt>상품명</dt><dd>{payment.item}</dd>
            <dt>구매자</dt><dd>{buyerName || '-'}</dd>
            <dt>결제수단</dt><dd>{payment.method || '카드'}</dd>
            <dt>결제상태</dt><dd>{payment.status}</dd>
          </dl>
          <div className="amt">
            <div><span>공급가액</span><span>{won(payment.supply)}</span></div>
            <div><span>부가세</span><span>{won(payment.tax)}</span></div>
            <div className="total"><span>주문 합계</span><span>{won(payment.total)}</span></div>
          </div>
          <div className="biz">
            이 문서는 사이트에 기록된 결제 내역입니다. 세금계산서·현금영수증·카드 매출전표를 대신하지 않습니다.<br />
            {RECEIPT_OPERATOR.name} · 대표 {RECEIPT_OPERATOR.representative}<br />
            사업자등록번호 {RECEIPT_OPERATOR.businessNumber}<br />
            {RECEIPT_OPERATOR.address}<br />
            {RECEIPT_OPERATOR.phone} · {RECEIPT_OPERATOR.email}
          </div>
        </div>
      </div>
      <div className="receipt-actions">
        <button type="button" className="button outline" onClick={printReceipt}>인쇄 / PDF 저장</button>
        <button type="button" className="button primary" onClick={saveImage}>이미지(PNG) 저장</button>
      </div>
    </div>
  </div>;
}
