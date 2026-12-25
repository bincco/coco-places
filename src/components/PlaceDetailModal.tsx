import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Place, Room, VoteKind } from '../types'
import type { VoteStats } from '../lib/votes'
import { findSamePlace } from '../lib/placeTransfer'
import { hasCoords } from '../lib/geo'
import { getLinkButtonInfo, getPlaceLinkUrl } from '../lib/mapLinks'
import { compressImageFile } from '../lib/imageCompress'
import { normalizeTags } from '../lib/tags'
import { formatVisitDay, todayVisitDate, visitCount, visitTimeline } from '../lib/visits'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CoverFallback } from './CoverFallback'
import { RegionMapButton } from './MapPicker'
import { NaviPicker } from './MapPicker'
import { WeatherBadge } from './WeatherBadge'
import {
  CalendarIcon,
  CameraIcon,
  CheckIcon,
  CloseIcon,
  HomeIcon,
  NaviIcon,
  PencilIcon,
  PeopleIcon,
  PhoneIcon,
  PinIcon,
  PlusIcon,
  RepeatIcon,
  ShareIcon,
  TagIcon,
  TrashIcon,
  UserIcon,
} from './Icons'
import { VisitStamp } from './VisitStamp'

/** 한 번의 방문에 붙일 수 있는 사진 최대 장수 */
const MAX_VISIT_PHOTOS = 6

interface PlaceDetailModalProps {
  /** 상세 보기로 보여 줄 장소. null 이면 닫힘 */
  place: Place | null
  onClose: () => void
  /** 오른쪽 위 `✏️ 수정` 버튼 — 상세 창을 닫고 PlaceModal(수정 모드)로 전환 */
  onEdit: (place: Place) => void
  /** 사진 오른쪽 위 원형 `✓` 체크 — 가볼 곳 ↔ 다녀온 곳 토글 */
  onToggleVisited: (id: string) => void
  /** `또 갈래` 토글 — 다시 가고 싶은 곳 표시 */
  onToggleRevisit: (id: string) => void
  /** `+ 또 다녀왔어요` — 날짜·메모·사진으로 방문 1회 추가 */
  onAddVisit: (id: string, input: { date: string; memo: string; photos: string[] }) => void
  /** 방문 사진 한 장 삭제 */
  onRemoveVisitPhoto: (id: string, logId: string, photoIndex: number) => void
  /** 방문 기록 한 건 삭제(확인 후) — 마지막 기록이면 미방문으로 되돌아간다 */
  onRemoveVisitLog: (id: string, logId: string) => void
  /** 공유하기 — 공유 링크 생성·공유/복사 */
  onShare: (place: Place) => void
  /** 모달 위 잠깐 뜨는 안내 (사진 압축 실패 등) */
  onNotify?: (message: string) => void
  /** 공유방 투표 집계 — null 이면(내 장소·비공유방) 투표 영역을 숨긴다 */
  voteStats?: VoteStats | null
  /** 투표 토글 — 같은 버튼을 다시 누르면 취소 */
  onVote?: (vote: VoteKind) => void
  /** 참여 중인 공유방 목록 — 있으면 내 장소 상세 창에 `공유방에 담기` 버튼을 보여 준다 */
  rooms?: Room[]
  /** 지금 보고 있는 공유방 id — null 이면 내 장소 맥락, 값이 있으면 `내 장소에 담기` 로 동작한다 */
  activeRoomId?: string | null
  /** 방별 기존 장소 조회 — `공유방에 담기` 시트에서 이미 같은 곳이 있는 방을 표시한다 */
  loadRoomPlaces?: (roomId: string) => Promise<Place[]>
  /** 고른 공유방들에 이 장소의 복사본을 담는다 */
  onSendToRooms?: (place: Place, roomIds: string[]) => void
  /** 공유방의 이 장소를 내 장소로 복사한다 */
  onCopyToMyPlaces?: (place: Place) => void
}

type SendCheckStatus = 'loading' | 'done' | 'error'

interface SendRoomCheck {
  status: SendCheckStatus
  /** 이미 같은 장소가 있어 건너뛸 방 */
  duplicate: boolean
}

function formatVisitedDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 방문`
}

/**
 * 🔍 장소 상세 보기 모달 — 입력 폼(검색·캡처 바, URL 입력칸, 파일 선택 등)이 전혀 없는 읽기 전용 창.
 * 카드·리스트·앨범 세 보기에서 장소를 누르면 이 창이 열리고, 오른쪽 위 `✏️ 수정`으로 수정 폼으로 넘어갑니다.
 * 방문 완료 장소에서는 `또 갈래` 토글 · `+ 또 다녀왔어요`(날짜·메모·사진 여러 장) · 방문 기록 타임라인을 보여 줍니다.
 */
export function PlaceDetailModal({
  place,
  onClose,
  onEdit,
  onToggleVisited,
  onToggleRevisit,
  onAddVisit,
  onRemoveVisitPhoto,
  onRemoveVisitLog,
  onShare,
  onNotify,
  voteStats = null,
  onVote,
  rooms = [],
  activeRoomId = null,
  loadRoomPlaces,
  onSendToRooms,
  onCopyToMyPlaces,
}: PlaceDetailModalProps) {
  const open = place !== null
  const [imgError, setImgError] = useState(false)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const visitFileRef = useRef<HTMLInputElement | null>(null)

  // `+ 또 다녀왔어요` 입력 폼 상태
  const [addOpen, setAddOpen] = useState(false)
  const [visitDate, setVisitDate] = useState(() => todayVisitDate())
  const [visitMemo, setVisitMemo] = useState('')
  const [visitPhotos, setVisitPhotos] = useState<string[]>([])
  const [photoBusy, setPhotoBusy] = useState(false)
  const [visitError, setVisitError] = useState('')
  // 방문 사진 크게 보기(라이트박스)
  const [lightbox, setLightbox] = useState<{ logId: string; photoIndex: number } | null>(null)
  // 방문 기록 삭제 확인 중인 기록 id — 휴지통을 누르면 한 번 더 확인한 뒤 지운다
  const [confirmDeleteLogId, setConfirmDeleteLogId] = useState<string | null>(null)
  // `공유방에 담기` 인라인 시트 — 열림 여부, 고른 방 id 들, 방별 중복 확인 상태
  const [sendOpen, setSendOpen] = useState(false)
  const [sendSelected, setSendSelected] = useState<string[]>([])
  const [sendChecks, setSendChecks] = useState<Record<string, SendRoomCheck>>({})
  const sendCheckSeqRef = useRef(0)
  // 🧭 원터치 길찾기 시트 열림
  const [naviOpen, setNaviOpen] = useState(false)

  const inRoom = Boolean(activeRoomId)
  const placeId = place?.id ?? null
  const imageSrc = place?.image_url.trim() ?? ''

  useEffect(() => {
    setImgError(false)
  }, [placeId, imageSrc])

  // 장소가 바뀌면 본문 스크롤을 맨 위로 + 방문 입력 폼·라이트박스·공유방 담기 시트 초기화
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    setAddOpen(false)
    setVisitDate(todayVisitDate())
    setVisitMemo('')
    setVisitPhotos([])
    setPhotoBusy(false)
    setVisitError('')
    setLightbox(null)
    setConfirmDeleteLogId(null)
    sendCheckSeqRef.current += 1
    setSendOpen(false)
    setSendSelected([])
    setSendChecks({})
    setNaviOpen(false)
  }, [placeId])

  // 모달이 닫히면 라이트박스·입력 폼·공유방 담기 시트도 함께 정리
  useEffect(() => {
    if (!open) {
      setLightbox(null)
      setAddOpen(false)
      setConfirmDeleteLogId(null)
      sendCheckSeqRef.current += 1
      setSendOpen(false)
      setSendSelected([])
      setSendChecks({})
      setNaviOpen(false)
    }
  }, [open])

  // iOS Safari 뒷페이지 스크롤 완전 잠금 (참조 카운트 — 모달 전환 시 스크롤 위치 유지)
  useBodyScrollLock(open)
  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 모달이 가려지지 않게 보이는 영역에 맞춘다
  useVisualViewportFit(open, sheetRef)

  // Esc: 라이트박스 → 방문 입력 폼 → 모달 순서로 닫기
  // (지도 선택 팝업이 열려 있으면 팝업이 Esc 를 먼저 처리하므로 상세 창은 닫지 않는다)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (lightbox) {
        setLightbox(null)
        return
      }
      if (addOpen) {
        setAddOpen(false)
        return
      }
      if (sendOpen) {
        setSendOpen(false)
        return
      }
      if (document.querySelector('.map-picker')) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose, lightbox, addOpen, sendOpen])

  if (!place) return null

  const title = place.title.trim() || '장소 정보'
  const summary = place.summary.trim()
  const memo = place.memo.trim()
  const isVisited = place.status === 'visited'
  const visitedLabel = formatVisitedDate(place.visited_at) || '방문함'
  const practicalTags = normalizeTags(place.tags)
  const count = visitCount(place)
  const timeline = isVisited ? visitTimeline(place) : []
  const revisitOn = place.revisit === true
  const linkUrl = getPlaceLinkUrl(place)
  const linkInfo = getLinkButtonInfo(linkUrl)
  const hasLink = Boolean(linkUrl) && !linkInfo.disabled
  const phoneLabel = (place.phone ?? '').trim()
  const phoneHref = `tel:${phoneLabel.replace(/[^\d+]/g, '')}`
  const hasPhone = phoneLabel.length > 0 && phoneHref.length > 4
  const weatherOk = hasCoords(place)

  // 라이트박스에 보여 줄 사진 — 그사이 삭제됐으면 닫힌다
  const lightboxLog = lightbox ? timeline.find((item) => item.log.id === lightbox.logId)?.log ?? null : null
  const lightboxSrc = lightbox && lightboxLog ? (lightboxLog.photos ?? [])[lightbox.photoIndex] ?? null : null

  const handleVisitPhotoPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return
    setVisitError('')
    setPhotoBusy(true)
    const added: string[] = []
    try {
      for (const file of files) {
        if (visitPhotos.length + added.length >= MAX_VISIT_PHOTOS) break
        if (!file.type.startsWith('image/')) continue
        try {
          // 대표 이미지와 같은 720px · WebP 품질 0.72 초경량 압축
          const compressed = await compressImageFile(file, { maxEdge: 720, quality: 0.72 })
          added.push(compressed.dataUrl)
        } catch (err) {
          console.warn('[코코플레이스] 방문 사진 압축 실패:', err)
          setVisitError('사진을 읽지 못했어요. 다른 사진으로 다시 시도해 주세요.')
        }
      }
      if (added.length > 0) {
        setVisitPhotos((prev) => [...prev, ...added].slice(0, MAX_VISIT_PHOTOS))
      } else if (files.length > 0 && visitPhotos.length >= MAX_VISIT_PHOTOS) {
        setVisitError(`방문 사진은 한 번에 ${MAX_VISIT_PHOTOS}장까지 붙일 수 있어요.`)
      }
    } finally {
      setPhotoBusy(false)
    }
  }

  const handleVisitSubmit = () => {
    if (photoBusy) return
    const date = visitDate || todayVisitDate()
    onAddVisit(place.id, { date, memo: visitMemo, photos: visitPhotos })
    setAddOpen(false)
    setVisitMemo('')
    setVisitPhotos([])
    setVisitError('')
    setVisitDate(todayVisitDate())
  }

  /** `공유방에 담기` — 인라인 시트를 열고 방별로 이미 같은 장소가 있는지 확인한다 */
  const toggleSendPanel = () => {
    if (sendOpen) {
      setSendOpen(false)
      return
    }
    setSendOpen(true)
    setSendSelected([])
    const seq = ++sendCheckSeqRef.current
    const initial: Record<string, SendRoomCheck> = {}
    rooms.forEach((room) => {
      initial[room.id] = { status: loadRoomPlaces ? 'loading' : 'done', duplicate: false }
    })
    setSendChecks(initial)
    if (!loadRoomPlaces) return
    rooms.forEach((room) => {
      void loadRoomPlaces(room.id)
        .then((list) => {
          if (sendCheckSeqRef.current !== seq) return
          const duplicate = Boolean(findSamePlace(list ?? [], place))
          setSendChecks((prev) => ({ ...prev, [room.id]: { status: 'done', duplicate } }))
          if (duplicate) setSendSelected((prev) => prev.filter((id) => id !== room.id))
        })
        .catch(() => {
          if (sendCheckSeqRef.current !== seq) return
          setSendChecks((prev) => ({ ...prev, [room.id]: { status: 'error', duplicate: false } }))
        })
    })
  }

  const submitSendToRooms = () => {
    if (sendSelected.length === 0) return
    onSendToRooms?.(place, sendSelected)
    setSendOpen(false)
    setSendSelected([])
  }

  // 방문 사진 크게 보기 — 모달 시트 밖(document.body)에 포털로 띄워 항상 화면 전체를 덮는다
  const lightboxNode =
    lightbox && lightboxSrc ? (
      <div
        className="visit-lightbox"
        role="dialog"
        aria-modal="true"
        aria-label="방문 사진 크게 보기"
        data-testid="visit-lightbox"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setLightbox(null)
        }}
      >
        <img className="visit-lightbox-img" src={lightboxSrc} alt="방문 사진" referrerPolicy="no-referrer" />
        <div className="visit-lightbox-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setLightbox(null)}
            data-testid="visit-lightbox-close"
          >
            닫기
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            data-testid="visit-photo-delete"
            onClick={() => {
              const target = lightbox
              setLightbox(null)
              onRemoveVisitPhoto(place.id, target.logId, target.photoIndex)
              onNotify?.('방문 사진을 삭제했어요')
            }}
          >
            <TrashIcon size={14} /> 사진 삭제
          </button>
        </div>
      </div>
    ) : null

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet place-modal place-detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="place-detail-title"
        data-testid="place-detail-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header detail-header">
          <h2 className="modal-title detail-header-title" id="place-detail-title">
            <span className="detail-header-pin" aria-hidden="true">
              <PinIcon size={20} />
            </span>
            <span className="detail-header-name">{title}</span>
          </h2>
          <div className="detail-header-actions">
            <button
              type="button"
              className="detail-share-btn"
              onClick={() => onShare(place)}
              aria-label="공유"
              title="공유"
              data-testid="detail-share-btn"
            >
              <ShareIcon size={16} />
            </button>
            <button
              type="button"
              className="detail-edit-btn"
              onClick={() => onEdit(place)}
              aria-label={`${title} 수정 · 메모`}
            >
              <PencilIcon size={14} /> 수정
            </button>
            <button type="button" className="icon-btn detail-close-btn" onClick={onClose} aria-label="상세 보기 닫기">
              <CloseIcon size={15} />
            </button>
          </div>
        </div>

        <div className="modal-body detail-body" ref={bodyRef}>
          <div className="detail-media">
            {imageSrc && !imgError ? (
              <img
                className="detail-img"
                src={imageSrc}
                alt={place.title}
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
              />
            ) : (
              <CoverFallback category={place.category} title={place.title} className="detail-img cover-fallback" />
            )}
            <VisitStamp title={title} visited={isVisited} variant="detail" onToggle={() => onToggleVisited(place.id)} />
          </div>

          <div className="tag-row detail-tags">
            <RegionMapButton place={place} />
            {place.category && <span className="tag tag-category">{place.category}</span>}
            {isVisited && <span className="tag tag-visited">{visitedLabel}</span>}
            {revisitOn && isVisited && (
              <span className="tag tag-revisit" data-testid="detail-revisit-tag">
                <RepeatIcon size={11} /> 또 갈래
              </span>
            )}
            {place.room_id && place.author_name && (
              <span className="tag tag-author" data-testid="author-tag">
                <UserIcon size={11} /> {place.author_name} 님이 담음
              </span>
            )}
          </div>

          {/* 🌦️ 무료 날씨 배지 — 좌표가 있으면 오늘 날씨를 /api/weather(기상청 단기예보 → Open-Meteo 폴백)에서 가져와 작게 붙인다 */}
          {weatherOk && (
            <WeatherBadge
              lat={place.lat}
              lng={place.lng}
              className="detail-weather"
              testId="detail-weather"
            />
          )}

          {inRoom ? (
            <div className="detail-send-row">
              <button
                type="button"
                className="detail-send-btn"
                data-testid="detail-copy-to-my-btn"
                onClick={() => onCopyToMyPlaces?.(place)}
              >
                <HomeIcon size={14} /> 내 장소에 담기
              </button>
            </div>
          ) : rooms.length > 0 ? (
            <div className="detail-send-block">
              <div className="detail-send-row">
                <button
                  type="button"
                  className={`detail-send-btn${sendOpen ? ' is-open' : ''}`}
                  aria-expanded={sendOpen}
                  aria-controls="send-room-panel"
                  data-testid="detail-send-btn"
                  onClick={toggleSendPanel}
                >
                  <PeopleIcon size={14} strokeWidth={1.9} /> 공유방에 담기
                </button>
              </div>

              {sendOpen && (
                <div className="send-room-panel" id="send-room-panel" data-testid="send-room-panel">
                  <div className="send-room-head">
                    <span className="send-room-title">어느 공유방에 담을까요?</span>
                    <span className="send-room-hint">이미 담긴 방은 건너뛰어요</span>
                  </div>
                  <div className="send-room-list" role="group" aria-label="공유방 선택">
                    {rooms.map((room) => {
                      const check: SendRoomCheck = sendChecks[room.id] ?? {
                        status: loadRoomPlaces ? 'loading' : 'done',
                        duplicate: false,
                      }
                      const checked = sendSelected.includes(room.id)
                      const disabled = check.status === 'loading' || check.duplicate
                      return (
                        <button
                          key={room.id}
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          className="send-room-row"
                          disabled={disabled}
                          data-testid={`send-room-row-${room.id}`}
                          data-duplicate={check.duplicate ? 'true' : 'false'}
                          onClick={() =>
                            setSendSelected((prev) =>
                              checked ? prev.filter((id) => id !== room.id) : [...prev, room.id],
                            )
                          }
                        >
                          <span className="pick-box" aria-hidden="true">
                            {checked && <CheckIcon size={12} strokeWidth={2.8} />}
                          </span>
                          <span className="send-room-emoji" aria-hidden="true">
                            {room.emoji || '👥'}
                          </span>
                          <span className="send-room-name">{room.name}</span>
                          <span className="send-room-state">
                            {check.status === 'loading'
                              ? '확인 중…'
                              : check.duplicate
                                ? '이미 담김'
                                : check.status === 'error'
                                  ? '확인 불가'
                                  : ''}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <div className="send-room-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-testid="send-room-cancel"
                      onClick={() => setSendOpen(false)}
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="btn btn-key btn-sm"
                      data-testid="send-room-submit"
                      disabled={sendSelected.length === 0}
                      onClick={submitSendToRooms}
                    >
                      {sendSelected.length > 1 ? `${sendSelected.length}곳에 담기` : '담기'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <h3 className="detail-title">{title}</h3>
          {summary && <p className="detail-summary">{summary}</p>}

          {practicalTags.length > 0 && (
            <div className="tag-row detail-practical-tags" role="list" aria-label="실용 태그">
              {practicalTags.map((tag) => (
                <span key={tag} className="tag tag-practical" role="listitem" data-testid="detail-practical-tag">
                  <TagIcon size={11} /> {tag}
                </span>
              ))}
            </div>
          )}

          {voteStats && onVote && (
            <section className="detail-vote" aria-label="여기 갈래? 투표" data-testid="detail-vote">
              <div className="detail-vote-head">
                <span className="detail-vote-title">여기 갈래?</span>
                <span className="detail-vote-hint" data-testid="detail-vote-hint">
                  {voteStats.want + voteStats.pass === 0
                    ? '아직 표가 없어요 — 첫 표를 남겨 보세요'
                    : `모임원 ${voteStats.want + voteStats.pass}표`}
                </span>
              </div>
              <div className="detail-vote-row">
                <button
                  type="button"
                  className={`vote-btn vote-btn--want vote-btn--lg${voteStats.myVote === 'want' ? ' active' : ''}`}
                  data-testid="detail-vote-want"
                  aria-pressed={voteStats.myVote === 'want'}
                  onClick={() => onVote('want')}
                >
                  <span className="vote-emoji" aria-hidden="true">
                    👍
                  </span>
                  <span className="vote-label">가고 싶어요</span>
                  <span className="vote-count">{voteStats.want}</span>
                </button>
                <button
                  type="button"
                  className={`vote-btn vote-btn--pass vote-btn--lg${voteStats.myVote === 'pass' ? ' active' : ''}`}
                  data-testid="detail-vote-pass"
                  aria-pressed={voteStats.myVote === 'pass'}
                  onClick={() => onVote('pass')}
                >
                  <span className="vote-emoji" aria-hidden="true">
                    🤔
                  </span>
                  <span className="vote-label">패스</span>
                  <span className="vote-count">{voteStats.pass}</span>
                </button>
              </div>
              {voteStats.wantNames.length > 0 && (
                <p className="detail-vote-names detail-vote-names--want" data-testid="detail-vote-want-names">
                  <span aria-hidden="true">👍</span> {voteStats.wantNames.join(', ')}
                </p>
              )}
              {voteStats.passNames.length > 0 && (
                <p className="detail-vote-names detail-vote-names--pass" data-testid="detail-vote-pass-names">
                  <span aria-hidden="true">🤔</span> {voteStats.passNames.join(', ')}
                </p>
              )}
            </section>
          )}

          {memo && (
            <div className="detail-memo">
              <span className="detail-memo-label">
                <PencilIcon size={13} /> 내 메모
              </span>
              <p className="detail-memo-text">{memo}</p>
            </div>
          )}

          {isVisited && (
            <section className="detail-visits" aria-label="방문 기록">
              <div className="detail-visits-head">
                <h4 className="detail-visits-title">
                  방문 기록
                  <span className="detail-visits-count" data-testid="detail-visit-count">
                    {count}회
                  </span>
                </h4>
                <button
                  type="button"
                  className={`revisit-chip${revisitOn ? ' active' : ''}`}
                  aria-pressed={revisitOn}
                  data-testid="revisit-toggle"
                  title={revisitOn ? '또 갈래 해제' : '또 가고 싶은 곳으로 표시'}
                  onClick={() => onToggleRevisit(place.id)}
                >
                  <RepeatIcon size={13} /> 또 갈래
                </button>
              </div>

              {!addOpen && (
                <button
                  type="button"
                  className="visit-add-btn"
                  data-testid="visit-add-open"
                  onClick={() => {
                    setVisitDate(todayVisitDate())
                    setVisitMemo('')
                    setVisitPhotos([])
                    setVisitError('')
                    setAddOpen(true)
                  }}
                >
                  <PlusIcon size={14} strokeWidth={2.2} /> 또 다녀왔어요
                </button>
              )}

              {addOpen && (
                <div className="visit-add-form" data-testid="visit-add-form">
                  <div className="visit-add-row">
                    <label className="visit-add-field visit-add-date">
                      <span className="visit-add-label">
                        <CalendarIcon size={13} /> 방문 날짜
                      </span>
                      <input
                        type="date"
                        value={visitDate}
                        onChange={(e) => setVisitDate(e.target.value)}
                        aria-label="방문 날짜"
                        data-testid="visit-date-input"
                      />
                    </label>
                    <label className="visit-add-field visit-add-memo">
                      <span className="visit-add-label">한 줄 메모</span>
                      <input
                        type="text"
                        value={visitMemo}
                        onChange={(e) => setVisitMemo(e.target.value)}
                        placeholder="예: 창가 자리 좋았어요 (선택)"
                        aria-label="방문 메모"
                        data-testid="visit-memo-input"
                      />
                    </label>
                  </div>

                  <div className="visit-photo-picker">
                    <div className="visit-photo-picker-head">
                      <span className="visit-add-label">
                        <CameraIcon size={14} /> 방문 사진
                        <span className="visit-photo-count">
                          {visitPhotos.length}/{MAX_VISIT_PHOTOS}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => visitFileRef.current?.click()}
                        disabled={photoBusy || visitPhotos.length >= MAX_VISIT_PHOTOS}
                        data-testid="visit-photo-add"
                      >
                        {photoBusy ? '압축 중…' : '사진 고르기'}
                      </button>
                      <input
                        ref={visitFileRef}
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => void handleVisitPhotoPick(e)}
                        data-testid="visit-photo-input"
                        hidden
                      />
                    </div>
                    {visitPhotos.length > 0 && (
                      <div className="visit-photo-grid visit-photo-grid--pending">
                        {visitPhotos.map((src, idx) => (
                          <span key={idx} className="visit-photo-pending">
                            <img src={src} alt={`붙인 방문 사진 ${idx + 1}`} referrerPolicy="no-referrer" />
                            <button
                              type="button"
                              className="visit-photo-remove"
                              aria-label={`붙인 방문 사진 ${idx + 1} 빼기`}
                              onClick={() => setVisitPhotos((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <CloseIcon size={10} strokeWidth={2.4} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="visit-add-hint">사진은 긴 변 720px·WebP로 자동 압축돼요.</p>
                    {visitError && (
                      <p className="visit-add-error" role="alert">
                        {visitError}
                      </p>
                    )}
                  </div>

                  <div className="visit-add-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setAddOpen(false)}
                      data-testid="visit-add-cancel"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="btn btn-key btn-sm"
                      onClick={handleVisitSubmit}
                      disabled={photoBusy}
                      data-testid="visit-save-btn"
                    >
                      방문 기록 추가
                    </button>
                  </div>
                </div>
              )}

              <ol className="visit-timeline" data-testid="visit-timeline">
                {timeline.map(({ log, ordinal }) => {
                  const photos = log.photos ?? []
                  return (
                    <li key={log.id} className="visit-item" data-testid="visit-item" data-ordinal={ordinal}>
                      <div className="visit-item-head">
                        <div className="visit-item-meta">
                          <span className="visit-item-ord">{ordinal}회차</span>
                          <span className="visit-item-sep" aria-hidden="true">
                            ·
                          </span>
                          <span className="visit-item-date">{formatVisitDay(log.date)}</span>
                        </div>
                        <button
                          type="button"
                          className="visit-item-delete-btn"
                          aria-label={`${ordinal}회차 방문 기록 삭제`}
                          title="방문 기록 삭제"
                          aria-expanded={confirmDeleteLogId === log.id}
                          data-testid="visit-log-delete"
                          onClick={() =>
                            setConfirmDeleteLogId((prev) => (prev === log.id ? null : log.id))
                          }
                        >
                          <TrashIcon size={14} />
                        </button>
                      </div>
                      {confirmDeleteLogId === log.id && (
                        <div
                          className="visit-item-confirm"
                          role="alertdialog"
                          aria-label={`${ordinal}회차 방문 기록 삭제 확인`}
                          data-testid="visit-log-delete-confirm-box"
                        >
                          <span className="visit-item-confirm-text">이 방문 기록을 삭제할까요?</span>
                          <div className="visit-item-confirm-actions">
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              data-testid="visit-log-delete-cancel"
                              onClick={() => setConfirmDeleteLogId(null)}
                            >
                              취소
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              data-testid="visit-log-delete-confirm"
                              onClick={() => {
                                setConfirmDeleteLogId(null)
                                onRemoveVisitLog(place.id, log.id)
                              }}
                            >
                              삭제
                            </button>
                          </div>
                        </div>
                      )}
                      {log.memo && <p className="visit-item-memo">{log.memo}</p>}
                      {photos.length > 0 && (
                        <div className="visit-photo-grid" role="group" aria-label={`${ordinal}회차 방문 사진`}>
                          {photos.map((src, idx) => (
                            <button
                              key={idx}
                              type="button"
                              className="visit-photo-btn"
                              aria-label={`${ordinal}회차 방문 사진 ${idx + 1} 크게 보기`}
                              data-testid="visit-photo-thumb"
                              onClick={() => setLightbox({ logId: log.id, photoIndex: idx })}
                            >
                              <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" />
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
        </div>

        <div className="modal-footer detail-footer">
          <button
            type="button"
            className="btn btn-key detail-navi-btn"
            data-testid="detail-navi-btn"
            onClick={() => setNaviOpen(true)}
            aria-haspopup="dialog"
          >
            <NaviIcon size={15} /> 길찾기
          </button>
          {hasPhone && (
            <a className="btn detail-phone-btn" href={phoneHref} data-testid="detail-phone-link">
              <PhoneIcon size={15} /> {phoneLabel}
            </a>
          )}
          {hasLink ? (
            <a
              className={`btn detail-link-btn link-btn-${linkInfo.kind}`}
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {linkInfo.label}
            </a>
          ) : !hasPhone ? (
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              닫기
            </button>
          ) : null}
        </div>

        {lightboxNode && createPortal(lightboxNode, document.body)}
        {naviOpen && <NaviPicker target={place} onClose={() => setNaviOpen(false)} />}
      </div>
    </div>
  )
}
