import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CloseIcon, FileIcon, ScrollIcon } from './Icons'

export type LegalTab = 'privacy' | 'terms'

interface LegalModalProps {
  open: boolean
  /** 열릴 때 보여 줄 탭 — 'privacy' 개인정보처리방침 / 'terms' 이용약관 */
  initialTab?: LegalTab
  onClose: () => void
}

export const LEGAL_EFFECTIVE_DATE = '2026년 12월 21일'

export function LegalModal({ open, initialTab = 'privacy', onClose }: LegalModalProps) {
  // iOS Safari 뒷페이지 스크롤 완전 잠금
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 모달이 가려지지 않게 보이는 영역에 맞춘다
  useVisualViewportFit(open, sheetRef)

  const [tab, setTab] = useState<LegalTab>(initialTab)

  // 열릴 때마다 요청한 탭으로 맞춘다 (그리기 전에 동기화해 이전 탭이 번쩍이지 않게)
  useLayoutEffect(() => {
    if (open) setTab(initialTab)
  }, [open, initialTab])

  // Esc 로 닫기
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const isPrivacy = tab === 'privacy'

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="modal-sheet legal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-title"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="legal-title">
            {isPrivacy ? <FileIcon size={18} /> : <ScrollIcon size={18} />}
            {isPrivacy ? '개인정보처리방침' : '이용약관'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="legal-tabs" role="tablist" aria-label="약관 종류">
          <button
            type="button"
            role="tab"
            id="legal-tab-privacy"
            aria-selected={isPrivacy}
            aria-controls="legal-panel"
            className={`legal-tab${isPrivacy ? ' active' : ''}`}
            onClick={() => setTab('privacy')}
          >
            개인정보처리방침
          </button>
          <button
            type="button"
            role="tab"
            id="legal-tab-terms"
            aria-selected={!isPrivacy}
            aria-controls="legal-panel"
            className={`legal-tab${!isPrivacy ? ' active' : ''}`}
            onClick={() => setTab('terms')}
          >
            이용약관
          </button>
        </div>

        <div
          className="modal-body legal-body"
          id="legal-panel"
          role="tabpanel"
          aria-labelledby={isPrivacy ? 'legal-tab-privacy' : 'legal-tab-terms'}
        >
          {isPrivacy ? <PrivacyPolicy /> : <TermsOfService />}
        </div>
      </div>
    </div>
  )
}

function PrivacyPolicy() {
  return (
    <>
      <p className="legal-meta">시행일: {LEGAL_EFFECTIVE_DATE}</p>

      <p className="legal-p">
        코코플레이스(이하 “서비스”)는 이용자의 개인정보를 소중히 다루며, 「개인정보 보호법」 등 관련 법령을
        준수합니다. 이 방침은 서비스가 어떤 정보를 어떤 목적으로 수집·이용하고, 어디에 보관하며, 이용자가 어떤
        권리를 가지는지 안내합니다.
      </p>

      <h3 className="legal-h">1. 수집하는 개인정보 항목</h3>
      <ul className="legal-list">
        <li>
          <strong>계정 정보:</strong> 이메일 주소(로그인 아이디), 비밀번호. 비밀번호는 로그인 인증 서비스(Supabase
          Auth)가 암호화하여 보관하며, 운영자는 그 내용을 볼 수 없습니다.
        </li>
        <li>
          <strong>이용자가 저장한 장소 정보:</strong> 장소 이름, 한 줄 설명, 카테고리, 지역, 방문 상태·방문일, 메모,
          원본 링크, 지도 주소, 사진 URL(이미지 주소), 위도·경도 좌표 등 이용자가 입력하거나 자동 채우기로 담은 장소
          정보 일체.
        </li>
        <li>
          <strong>클라우드 동기화 과정에서 생성되는 정보:</strong> 계정 식별자, 저장·수정 시각 등 동기화에 필요한
          기록.
        </li>
        <li>
          <strong>선택 정보:</strong> 장소 담기 창의 [AI 설정](사진 자동 채우기용)에서 입력한 외부 AI 서비스 API 키. 이 값은 이용자 기기의 브라우저
          저장소(localStorage)에만 저장되며 서비스 서버로 보내지 않습니다.
        </li>
        <li>
          <strong>자동으로 생성될 수 있는 정보:</strong> 웹 호스팅 사업자가 서비스 운영을 위해 남기는 접속 기록(IP
          주소, 접속 시각, 브라우저 정보 등)이 있을 수 있습니다.
        </li>
      </ul>

      <h3 className="legal-h">2. 개인정보의 수집·이용 목적</h3>
      <ul className="legal-list">
        <li>이메일·비밀번호 계정 생성, 로그인 및 본인 확인</li>
        <li>여러 기기에서 장소 목록을 함께 볼 수 있도록 클라우드에 저장·동기화</li>
        <li>회원 탈퇴 처리 및 비정상적인 이용 방지</li>
      </ul>

      <h3 className="legal-h">3. 보관 및 처리 위탁</h3>
      <p className="legal-p">
        서비스는 아래 사업자의 클라우드 인프라를 이용해 정보를 저장·처리합니다. 위탁 사업자는 서비스 제공에 필요한
        범위에서만 정보를 처리하며, 정보가 국외(미국 등)의 데이터 센터에 저장될 수 있습니다.
      </p>
      <ul className="legal-list">
        <li>
          <strong>Supabase Inc.</strong> — 장소 정보(Supabase 데이터베이스) 저장, 이메일·비밀번호 계정 인증 처리
        </li>
        <li>
          <strong>Vercel Inc.</strong> — 웹 페이지 제공, 서버 함수 실행(장소·사진 검색, 회원 탈퇴 처리 등)
        </li>
      </ul>

      <h3 className="legal-h">4. 외부 서비스를 이용하는 자동 채우기 기능</h3>
      <ul className="legal-list">
        <li>
          <strong>카카오·네이버 검색(「카카오로 맵주소·사진 찾기」 등):</strong> 이용자가 입력하거나 자동
          채우기로 만든 검색어(장소명, 주소 등)가 서버 함수를 거쳐 카카오·네이버의 검색 API로 전송되어 장소·주소·사진
          정보를 조회합니다.
        </li>
        <li>
          <strong>AI 자동 채우기(Gemini·OpenAI):</strong> 장소 담기 창의 [AI 설정]에서 키를 입력한 뒤 사진·텍스트 자동 채우기를
          사용하면, 이용자가 선택한 이미지 또는 텍스트가 이용자 본인의 API 키로 해당 외부 AI 서비스(Google Gemini 또는
          OpenAI)에 전송되어 장소 정보를 추출하는 데 이용됩니다. 이 전송은 이용자가 그 기능을 직접 실행할 때만
          일어납니다.
        </li>
        <li>
          위 외부 서비스로 전송된 정보의 처리에는 각 사업자(카카오, 네이버, Google, OpenAI 등)의 개인정보처리방침이
          적용됩니다.
        </li>
      </ul>

      <h3 className="legal-h">5. 개인정보의 보관 기간 및 파기</h3>
      <ul className="legal-list">
        <li>
          <strong>회원 탈퇴 시 즉시 파기:</strong> 클라우드에 저장된 장소 정보와 계정 정보는 계정 메뉴의 「회원
          탈퇴」를 마치는 즉시 삭제되며, 삭제된 정보는 복구할 수 없습니다. 회원 탈퇴 시 계정에 연결된 장소 행과 로그인
          계정이 모두 삭제됩니다.
        </li>
        <li>
          <strong>기기에 남아 있는 자료:</strong> 기기(브라우저)의 localStorage에 저장된 장소 목록은 서비스 서버로
          전송되지 않는 사본으로, 로그아웃만으로는 삭제되지 않습니다. 앱에서 해당 장소를 삭제하거나 브라우저의 저장
          공간을 비우면 함께 삭제됩니다.
        </li>
        <li>
          서비스는 현재 결제·거래 정보를 수집하지 않으며, 관계 법령에 따라 보관해야 하는 정보가 생기는 경우에는 해당
          법령이 정한 기간 동안만 보관합니다.
        </li>
      </ul>

      <h3 className="legal-h">6. 이용자의 권리</h3>
      <ul className="legal-list">
        <li>자신이 저장한 장소 정보를 언제든지 앱에서 조회·수정·삭제할 수 있습니다.</li>
        <li>
          계정 메뉴의 「회원 탈퇴」로 클라우드 장소와 계정을 모두 삭제(회원 탈퇴)할 수 있습니다.
        </li>
        <li>
          계정 메뉴의 「비밀번호 변경」으로 비밀번호를 바꿀 수 있으며, 비밀번호를 잊은 경우 로그인 창의 「비밀번호를
          잊으셨나요?」로 재설정 메일을 받을 수 있습니다.
        </li>
      </ul>

      <h3 className="legal-h">7. 안전성 확보 조치</h3>
      <ul className="legal-list">
        <li>
          클라우드 장소 정보는 계정별 접근 제어(Row Level Security)가 적용되어, 로그인한 본인 계정의 자료만 읽고 쓸
          수 있습니다.
        </li>
        <li>
          회원 탈퇴처럼 관리자 권한이 필요한 기능은 서버에서만 쓰는 비밀 키로 처리하며, 그 키를 앱 화면(브라우저)에
          노출하지 않습니다.
        </li>
      </ul>

      <h3 className="legal-h">8. 문의처</h3>
      <p className="legal-p">앱 내 문의처 추후 등록 예정</p>

      <h3 className="legal-h">9. 방침의 변경</h3>
      <p className="legal-p">
        이 개인정보처리방침이 바뀌면 앱 화면을 통해 안내하며, 변경된 내용은 안내한 날부터 적용됩니다.
      </p>
    </>
  )
}

function TermsOfService() {
  return (
    <>
      <p className="legal-meta">시행일: {LEGAL_EFFECTIVE_DATE}</p>

      <h3 className="legal-h">제1조 (목적)</h3>
      <p className="legal-p">
        이 약관은 코코플레이스(이하 “서비스”)가 제공하는 장소 수집·정리 서비스의 이용 조건과 절차, 이용자와 서비스의
        권리·의무를 정하는 것을 목적으로 합니다.
      </p>

      <h3 className="legal-h">제2조 (서비스의 내용)</h3>
      <ul className="legal-list">
        <li>
          서비스는 이용자가 가본 곳과 가볼 곳을 모아 보기(수집 보드)와 폴라로이드 지도(포토맵)로 정리·관리하는
          도구입니다.
        </li>
        <li>
          이메일과 비밀번호로 계정을 만들면 장소 목록을 클라우드에 저장하고 여러 기기에서 함께 볼 수 있습니다.
        </li>
        <li>
          사진·텍스트에서 장소 정보를 자동으로 채우는 기능(카카오·네이버 검색, Gemini·OpenAI 등 외부 AI)은 이용자가
          제공한 정보와 외부 서비스의 응답을 바탕으로 하며, 그 정확성을 보장하지 않습니다.
        </li>
      </ul>

      <h3 className="legal-h">제3조 (계정 관리)</h3>
      <ul className="legal-list">
        <li>계정은 이메일 주소와 비밀번호로 만들며, 비밀번호는 이용자 본인이 안전하게 관리합니다.</li>
        <li>계정 정보의 관리 소홀이나 타인에게 계정을 넘긴 데서 생긴 손해는 이용자의 책임입니다.</li>
        <li>
          이용자는 계정 메뉴에서 비밀번호를 변경하거나 회원 탈퇴할 수 있습니다. 회원 탈퇴 시 클라우드에 저장된
          장소와 계정이 즉시 삭제되며 복구할 수 없습니다.
        </li>
      </ul>

      <h3 className="legal-h">제4조 (게시물·데이터의 책임)</h3>
      <ul className="legal-list">
        <li>
          이용자가 저장한 장소, 메모, 사진 URL, 링크 등은 이용자 자신의 책임 아래 등록하는 것이며, 그 내용에 대한
          권리는 이용자에게 있습니다.
        </li>
        <li>타인의 권리를 침해하거나 법령에 어긋나는 내용을 저장해서는 안 됩니다.</li>
        <li>
          중요한 자료는 이용자가 따로 보관해 주세요. 서비스는 데이터의 유실·손상에 대비한 별도의 백업을 보장하지
          않습니다.
        </li>
      </ul>

      <h3 className="legal-h">제5조 (서비스의 변경·중단)</h3>
      <ul className="legal-list">
        <li>서비스는 무료로 제공되며, 기능이 예고 없이 바뀌거나 일시적으로 중단될 수 있습니다.</li>
        <li>
          Supabase, Vercel, 카카오, 네이버, Google, OpenAI 등 외부 서비스의 장애·정책 변경으로 일부 기능이 멈추거나
          이용할 수 없게 될 수 있습니다.
        </li>
        <li>서비스는 설정·점검·장애 복구 등을 위해 서비스의 전부 또는 일부를 일시 중단할 수 있습니다.</li>
      </ul>

      <h3 className="legal-h">제6조 (책임의 한계)</h3>
      <ul className="legal-list">
        <li>
          서비스는 이용자가 저장한 장소 정보의 정확성이나, 외부 지도·검색·AI가 돌려주는 결과의 정확성을 보장하지
          않습니다.
        </li>
        <li>
          서비스는 무료로 제공되는 도구로서, 서비스 이용과 관련해 이용자에게 발생한 간접적·부수적 손해에 대해 책임을
          지지 않습니다.
        </li>
      </ul>

      <h3 className="legal-h">제7조 (약관의 변경)</h3>
      <p className="legal-p">
        이 약관이 바뀌면 앱 화면을 통해 안내하며, 변경된 약관은 안내한 날부터 적용됩니다. 변경된 약관에 동의하지
        않는 이용자는 서비스 이용을 중단하고 회원 탈퇴할 수 있습니다.
      </p>

      <h3 className="legal-h">제8조 (문의)</h3>
      <p className="legal-p">앱 내 문의처 추후 등록 예정</p>

      <h3 className="legal-h">부칙</h3>
      <p className="legal-p">이 약관은 {LEGAL_EFFECTIVE_DATE}부터 적용됩니다.</p>
    </>
  )
}
