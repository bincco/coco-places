import { useEffect, useRef, useState } from 'react'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import {
  buildInviteLink,
  createRoom,
  deleteRoom,
  describeRoomError,
  fetchRoomMembers,
  joinRoomByCode,
  leaveRoom,
} from '../lib/roomSync'
import { ROOM_EMOJI_PRESETS, ROOM_NAME_SUGGESTIONS } from '../types'
import type { Room, RoomMember, RoomTab } from '../types'
import { CheckIcon, CloseIcon, CrownIcon, PeopleIcon, UserIcon } from './Icons'

interface RoomModalProps {
  open: boolean
  initialTab: RoomTab
  /** 지금 보고 있는 공유방(있으면 '방 정보 · 초대' 탭에서 초대 링크·멤버를 보여 준다) */
  room: Room | null
  currentUserId: string | null
  onClose: () => void
  onCreated: (room: Room) => void
  onJoined: (room: Room) => void
  onLeft: (roomId: string) => void
  onDeleted: (roomId: string) => void
  suspended?: boolean
}

type BusyKind = 'create' | 'join' | 'leave' | 'delete' | null

interface Notice {
  tone: 'info' | 'error' | 'ok'
  text: string
}

/** 공유방 만들기 · 코드로 참여 · 방 정보 & 초대 모달 */
export function RoomModal({
  open,
  initialTab,
  room,
  currentUserId,
  onClose,
  onCreated,
  onJoined,
  onLeft,
  onDeleted,
  suspended = false,
}: RoomModalProps) {
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)

  const [tab, setTab] = useState<RoomTab>(initialTab)
  const [infoRoom, setInfoRoom] = useState<Room | null>(room)
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState<string>('🧸')
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState<BusyKind>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [members, setMembers] = useState<RoomMember[]>([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [copied, setCopied] = useState<'link' | 'code' | null>(null)
  const [confirming, setConfirming] = useState<'leave' | 'delete' | null>(null)

  // 모달이 닫혀 있다가 다시 열릴 때만 초기화한다
  // (방을 만든 직후 activeRoom prop 이 바뀌어도 지금 보고 있는 '방 정보 · 초대' 탭이 유지되도록)
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setTab(initialTab)
      setInfoRoom(room)
      setName('')
      setEmoji('🧸')
      setJoinCode('')
      setBusy(null)
      setNotice(null)
      setCopied(null)
      setConfirming(null)
      setMembers([])
      setMembersLoading(false)
    }
    wasOpenRef.current = open
  }, [open, initialTab, room])

  // 방 정보 탭: 멤버 목록 불러오기
  const infoRoomId = infoRoom?.id ?? null
  useEffect(() => {
    if (!open || tab !== 'info' || !infoRoomId) return
    let cancelled = false
    setMembersLoading(true)
    setMembers([])
    fetchRoomMembers(infoRoomId)
      .then((list) => {
        if (!cancelled) setMembers(list)
      })
      .catch((err) => {
        console.warn('[코코플레이스] 공유방 멤버 불러오기 실패:', err)
        if (!cancelled) setNotice({ tone: 'error', text: '멤버 목록을 불러오지 못했어요.' })
      })
      .finally(() => {
        if (!cancelled) setMembersLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, tab, infoRoomId])

  // Esc 닫기
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy === null && !suspended) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, suspended, onClose])

  if (!open) return null

  const isOwner = Boolean(infoRoom && currentUserId && infoRoom.owner_id === currentUserId)
  const inviteLink = infoRoom ? buildInviteLink(infoRoom.invite_code) : ''
  const inviteCode = infoRoom?.invite_code ?? ''

  const switchTab = (next: RoomTab) => {
    if (busy) return
    setTab(next)
    setNotice(null)
    setConfirming(null)
  }

  const copyText = async (text: string, kind: 'link' | 'code') => {
    if (!text) return
    let ok = false
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
        ok = true
      }
    } catch {
      ok = false
    }
    if (!ok) {
      try {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.top = '0'
        ta.style.left = '-9999px'
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand('copy')
        document.body.removeChild(ta)
      } catch {
        ok = false
      }
    }
    if (ok) {
      setCopied(kind)
      window.setTimeout(() => setCopied((c) => (c === kind ? null : c)), 1800)
    } else {
      setNotice({ tone: 'error', text: '복사에 실패했어요. 링크를 길게 눌러 직접 복사해 주세요.' })
    }
  }

  const handleCreate = async () => {
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setNotice({ tone: 'error', text: '방 이름을 입력해 주세요.' })
      return
    }
    if (trimmed.length > 40) {
      setNotice({ tone: 'error', text: '방 이름은 40자 이내로 입력해 주세요.' })
      return
    }
    setBusy('create')
    setNotice(null)
    try {
      const created = await createRoom(trimmed, emoji)
      setInfoRoom(created)
      setTab('info')
      setName('')
      onCreated(created)
    } catch (err) {
      setNotice({ tone: 'error', text: describeRoomError(err instanceof Error ? err.message : String(err)) })
    } finally {
      setBusy(null)
    }
  }

  const handleJoin = async () => {
    if (busy) return
    const code = joinCode.trim().toUpperCase()
    if (!code) {
      setNotice({ tone: 'error', text: '초대 코드를 입력해 주세요.' })
      return
    }
    setBusy('join')
    setNotice(null)
    try {
      const joined = await joinRoomByCode(code)
      setInfoRoom(joined)
      setTab('info')
      setJoinCode('')
      onJoined(joined)
    } catch (err) {
      setNotice({ tone: 'error', text: describeRoomError(err instanceof Error ? err.message : String(err)) })
    } finally {
      setBusy(null)
    }
  }

  const handleLeave = async () => {
    if (busy || !infoRoom || !currentUserId) return
    setBusy('leave')
    setNotice(null)
    try {
      await leaveRoom(infoRoom.id, currentUserId)
      const leftId = infoRoom.id
      onLeft(leftId)
      onClose()
    } catch (err) {
      setNotice({ tone: 'error', text: describeRoomError(err instanceof Error ? err.message : String(err)) })
    } finally {
      setBusy(null)
    }
  }

  const handleDelete = async () => {
    if (busy || !infoRoom) return
    setBusy('delete')
    setNotice(null)
    try {
      await deleteRoom(infoRoom.id)
      const deletedId = infoRoom.id
      onDeleted(deletedId)
      onClose()
    } catch (err) {
      setNotice({ tone: 'error', text: describeRoomError(err instanceof Error ? err.message : String(err)) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && busy === null && !suspended && onClose()}
    >
      <div
        className="modal-sheet room-modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="room-modal-title"
        data-testid="room-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="room-modal-title">
            <PeopleIcon size={19} />
            공유방
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기" disabled={busy !== null}>
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="room-tabs" role="tablist" aria-label="공유방 메뉴">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={`room-tab${tab === 'create' ? ' active' : ''}`}
            onClick={() => switchTab('create')}
            disabled={busy !== null}
            data-testid="room-tab-create"
          >
            방 만들기
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            className={`room-tab${tab === 'join' ? ' active' : ''}`}
            onClick={() => switchTab('join')}
            disabled={busy !== null}
            data-testid="room-tab-join"
          >
            코드로 참여
          </button>
          {infoRoom && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'info'}
              className={`room-tab${tab === 'info' ? ' active' : ''}`}
              onClick={() => switchTab('info')}
              disabled={busy !== null}
              data-testid="room-tab-info"
            >
              방 정보 · 초대
            </button>
          )}
        </div>

        <div className="modal-body room-modal-body">
          {notice && (
            <p
              className={`login-notice login-notice--${notice.tone}`}
              role={notice.tone === 'error' ? 'alert' : 'status'}
              aria-live="polite"
              data-testid="room-notice"
            >
              {notice.text}
            </p>
          )}

          {tab === 'create' && (
            <>
              <p className="modal-desc">
                모임별 공유방을 만들면 초대 링크를 받은 친구와 장소를 함께 담고 볼 수 있어요.
              </p>

              <div className="room-section">
                <span className="room-section-label">방 표정</span>
                <div className="room-emoji-row" role="group" aria-label="방 이모지 선택">
                  {ROOM_EMOJI_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`room-emoji-btn${emoji === preset ? ' active' : ''}`}
                      aria-pressed={emoji === preset}
                      onClick={() => setEmoji(preset)}
                      data-testid={`room-emoji-${preset}`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="room-section">
                <span className="room-section-label">추천 이름</span>
                <div className="room-suggest-row" role="group" aria-label="추천 방 이름">
                  {ROOM_NAME_SUGGESTIONS.map((s) => (
                    <button
                      key={s.name}
                      type="button"
                      className={`room-suggest-chip${name === s.name ? ' active' : ''}`}
                      onClick={() => {
                        setName(s.name)
                        setEmoji(s.emoji)
                        setNotice(null)
                      }}
                      data-testid={`room-suggest-${s.name}`}
                    >
                      {s.emoji} {s.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="room-section">
                <label className="room-section-label" htmlFor="room-name-input">
                  방 이름
                </label>
                <input
                  id="room-name-input"
                  className="room-input"
                  type="text"
                  maxLength={40}
                  placeholder="예: 키즈모임"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value)
                    if (notice?.tone === 'error') setNotice(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleCreate()
                    }
                  }}
                  disabled={busy !== null}
                  data-testid="room-name-input"
                />
                <div className="room-preview" aria-live="polite">
                  <span className="room-preview-emoji" aria-hidden="true">
                    {emoji}
                  </span>
                  <span className="room-preview-name">{name.trim() || '우리 모임'}</span>
                </div>
              </div>

              <div className="room-modal-actions">
                <button
                  type="button"
                  className="btn btn-key"
                  onClick={() => void handleCreate()}
                  disabled={busy !== null || !name.trim()}
                  data-testid="room-create-submit"
                >
                  {busy === 'create' ? '만드는 중…' : '방 만들기'}
                </button>
              </div>
            </>
          )}

          {tab === 'join' && (
            <>
              <p className="modal-desc">
                친구에게 받은 초대 코드 8자리 또는 초대 링크로 공유방에 참여하세요.
              </p>
              <div className="room-section">
                <label className="room-section-label" htmlFor="room-code-input">
                  초대 코드
                </label>
                <input
                  id="room-code-input"
                  className="room-input room-input--code"
                  type="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={16}
                  placeholder="예: K7M2QX9P"
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))
                    if (notice?.tone === 'error') setNotice(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleJoin()
                    }
                  }}
                  disabled={busy !== null}
                  data-testid="room-code-input"
                />
              </div>
              <div className="room-modal-actions">
                <button
                  type="button"
                  className="btn btn-key"
                  onClick={() => void handleJoin()}
                  disabled={busy !== null || !joinCode.trim()}
                  data-testid="room-join-submit"
                >
                  {busy === 'join' ? '참여하는 중…' : '참여하기'}
                </button>
              </div>
            </>
          )}

          {tab === 'info' && infoRoom && (
            <>
              <div className="room-info-card">
                <div className="room-info-head">
                  <span className="room-info-emoji" aria-hidden="true">
                    {infoRoom.emoji || <PeopleIcon size={22} />}
                  </span>
                  <div className="room-info-title-wrap">
                    <h3 className="room-info-name" data-testid="room-info-name">
                      {infoRoom.name}
                    </h3>
                    <span className={`room-badge${isOwner ? ' room-badge--owner' : ''}`}>
                      {isOwner ? (
                        <>
                          <CrownIcon size={12} /> 내가 방장
                        </>
                      ) : (
                        <>
                          <UserIcon size={12} /> 멤버
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <div className="room-invite-box">
                  <div className="room-invite-code-row">
                    <span className="room-section-label">초대 코드</span>
                    <code className="room-invite-code" data-testid="room-invite-code">
                      {inviteCode}
                    </code>
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => void copyText(inviteCode, 'code')}
                      data-testid="room-copy-code"
                    >
                      {copied === 'code' ? (
                        <>
                          <CheckIcon size={12} /> 복사됨
                        </>
                      ) : (
                        '코드 복사'
                      )}
                    </button>
                  </div>
                  <span className="room-section-label">초대 링크</span>
                  <div className="room-invite-link-row">
                    <input
                      id="room-invite-link"
                      className="room-input room-input--link"
                      type="text"
                      readOnly
                      value={inviteLink}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="초대 링크"
                      data-testid="room-invite-link"
                    />
                    <button
                      type="button"
                      className="btn btn-key btn-sm"
                      onClick={() => void copyText(inviteLink, 'link')}
                      data-testid="room-copy-link"
                    >
                      {copied === 'link' ? (
                        <>
                          <CheckIcon size={12} /> 복사됨
                        </>
                      ) : (
                        '링크 복사'
                      )}
                    </button>
                  </div>
                  <p className="room-invite-hint">초대 링크를 누르면 로그인 후 바로 이 방에 참여돼요.</p>
                </div>
              </div>

              <div className="room-section">
                <span className="room-section-label" data-testid="room-member-count">
                  참여 멤버 {membersLoading ? '…' : `${members.length}명`}
                </span>
                {membersLoading ? (
                  <p className="room-members-empty">멤버를 불러오는 중…</p>
                ) : members.length === 0 ? (
                  <p className="room-members-empty">아직 표시할 멤버가 없어요.</p>
                ) : (
                  <ul className="room-members" data-testid="room-member-list">
                    {members.map((m) => {
                      const display = (m.display_name || '이름 없음').trim()
                      const isMe = m.user_id === currentUserId
                      return (
                        <li key={m.user_id} className="room-member">
                          <span className="room-member-avatar" aria-hidden="true">
                            {display.slice(0, 1).toUpperCase()}
                          </span>
                          <span className="room-member-name">
                            {display}
                            {isMe && <span className="room-badge room-badge--me">나</span>}
                          </span>
                          {m.role === 'owner' && <span className="room-badge room-badge--owner">방장</span>}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              {confirming === null ? (
                <div className="room-modal-actions room-modal-actions--danger">
                  {isOwner ? (
                    <button
                      type="button"
                      className="btn btn-ghost danger-text"
                      onClick={() => setConfirming('delete')}
                      disabled={busy !== null}
                      data-testid="room-delete-btn"
                    >
                      방 삭제
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirming('leave')}
                      disabled={busy !== null}
                      data-testid="room-leave-btn"
                    >
                      방 나가기
                    </button>
                  )}
                </div>
              ) : confirming === 'leave' ? (
                <div className="room-confirm-box" role="alertdialog" aria-label="방 나가기 확인">
                  <p className="room-confirm-text">이 공유방에서 나갈까요? 방에 남긴 내 장소는 그대로 남아요.</p>
                  <div className="room-confirm-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirming(null)}
                      disabled={busy !== null}
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void handleLeave()}
                      disabled={busy !== null}
                      data-testid="room-leave-confirm"
                    >
                      {busy === 'leave' ? '나가는 중…' : '나가기'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="room-confirm-box" role="alertdialog" aria-label="방 삭제 확인">
                  <p className="room-confirm-text">
                    방을 삭제하면 「{infoRoom.name}」의 장소와 멤버가 모두 사라져요. 되돌릴 수 없어요.
                  </p>
                  <div className="room-confirm-actions">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirming(null)}
                      disabled={busy !== null}
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void handleDelete()}
                      disabled={busy !== null}
                      data-testid="room-delete-confirm"
                    >
                      {busy === 'delete' ? '삭제하는 중…' : '방 삭제'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'info' && !infoRoom && (
            <p className="modal-desc">아직 참여 중인 공유방이 없어요. 먼저 방을 만들거나 초대 코드로 참여해 주세요.</p>
          )}
        </div>
      </div>
    </div>
  )
}
