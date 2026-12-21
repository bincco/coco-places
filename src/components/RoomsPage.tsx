import { useEffect, useState } from 'react'
import type { Room } from '../types'
import { fetchRoomStats } from '../lib/roomSync'
import type { RoomStats } from '../lib/roomSync'
import { ChevronRightIcon, HomeIcon, PeopleIcon, PlusIcon } from './Icons'

interface RoomsPageProps {
  rooms: Room[]
  activeRoomId: string | null
  activeRoom: Room | null
  isLoggedIn: boolean
  isSupabaseConfigured?: boolean
  /** 공유방을 고르면 그 방으로 전환해 모아보기로 이동 */
  onSelectRoom: (roomId: string) => void
  /** 「내 장소로 돌아가기」 — 개인 장소로 전환해 모아보기로 이동 */
  onGoHome: () => void
  /** 「+ 방 만들기」 · 「초대코드 입력」 — RoomModal 열기 (비로그인이면 로그인 안내) */
  onCreateRoom: () => void
  onJoinRoom: () => void
  onLogin: () => void
}

/**
 * 공유방 목록 — 모임별 공유방을 보고, 새 방을 만들거나 초대 코드로 참여하며,
 * 언제든 「내 장소」로 돌아갈 수 있는 방법을 함께 보여 준다.
 */
export function RoomsPage({
  rooms,
  activeRoomId,
  activeRoom,
  isLoggedIn,
  isSupabaseConfigured = true,
  onSelectRoom,
  onGoHome,
  onCreateRoom,
  onJoinRoom,
  onLogin,
}: RoomsPageProps) {
  const [stats, setStats] = useState<Record<string, RoomStats | 'error'>>({})

  // 방 목록이 바뀌면 방별 멤버 수·장소 수를 불러온다
  useEffect(() => {
    if (!isLoggedIn || rooms.length === 0) {
      setStats({})
      return
    }
    let cancelled = false
    const roomIds = rooms.map((room) => room.id)
    Promise.allSettled(roomIds.map((id) => fetchRoomStats(id))).then((results) => {
      if (cancelled) return
      const next: Record<string, RoomStats | 'error'> = {}
      results.forEach((result, index) => {
        next[roomIds[index]] = result.status === 'fulfilled' ? result.value : 'error'
      })
      setStats(next)
    })
    return () => {
      cancelled = true
    }
  }, [rooms, isLoggedIn])

  return (
    <section className="rooms-page" aria-label="공유방" data-testid="rooms-page">
      <div className="page-hero">
        <h2 className="page-hero-title">공유방</h2>
        <p className="page-hero-sub">모임별로 장소를 함께 담고 봐요</p>
      </div>

      {activeRoomId ? (
        <div className="rooms-current rooms-current--room" data-testid="rooms-current-room">
          <div className="rooms-current-text">
            <strong>지금 「{activeRoom?.emoji || '👥'} {activeRoom?.name || '공유방'}」 공유방을 보고 있어요</strong>
            <span>내 장소로 돌아가면 개인 장소만 따로 볼 수 있어요.</span>
          </div>
          <button
            type="button"
            className="btn btn-key btn-sm rooms-go-home-btn"
            onClick={onGoHome}
            data-testid="rooms-go-home"
          >
            <HomeIcon size={14} />
            내 장소로 돌아가기
          </button>
        </div>
      ) : (
        <div className="rooms-current rooms-current--home" data-testid="rooms-current-home">
          <span className="rooms-current-icon" aria-hidden="true">
            <HomeIcon size={16} />
          </span>
          <div className="rooms-current-text">
            <strong>지금은 내 장소를 보고 있어요</strong>
            <span>공유방에 들어가 있어도 아래 목록이나 「내 장소로 돌아가기」로 언제든 돌아올 수 있어요.</span>
          </div>
        </div>
      )}

      {!isSupabaseConfigured ? (
        <div className="empty-card">
          <h3 className="empty-title">공유방을 쓸 수 없어요</h3>
          <p className="empty-desc">클라우드 연결 설정이 되어 있지 않아요. 이 기기 저장소로 계속 사용할 수 있어요.</p>
        </div>
      ) : !isLoggedIn ? (
        <div className="empty-card">
          <div className="empty-icon" aria-hidden="true">
            <PeopleIcon size={26} />
          </div>
          <h3 className="empty-title">로그인하고 공유방을 만들어 보세요</h3>
          <p className="empty-desc">가족·친구와 초대 링크로 장소를 함께 담고 볼 수 있어요.</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-key" onClick={onLogin} data-testid="rooms-login-btn">
              로그인
            </button>
          </div>
        </div>
      ) : (
        <>
          {rooms.length > 0 ? (
            <ul className="room-list" aria-label="내 공유방 목록" data-testid="room-list">
              {rooms.map((room) => {
                const stat = stats[room.id]
                const isCurrent = room.id === activeRoomId
                let statText = '멤버·장소 불러오는 중…'
                if (stat === 'error') statText = '멤버·장소 수를 불러오지 못했어요'
                else if (stat) statText = `멤버 ${stat.members}명 · 장소 ${stat.places}곳`
                return (
                  <li key={room.id}>
                    <button
                      type="button"
                      className={`room-row${isCurrent ? ' is-current' : ''}`}
                      onClick={() => onSelectRoom(room.id)}
                      data-testid={`room-row-${room.id}`}
                      aria-label={`${room.name} 공유방 모아보기로 보기`}
                    >
                      <span className="room-row-emoji" aria-hidden="true">
                        {room.emoji || '👥'}
                      </span>
                      <span className="room-row-text">
                        <strong className="room-row-name">
                          {room.name}
                          {isCurrent && <span className="room-row-badge">보는 중</span>}
                        </strong>
                        <span className="room-row-meta">{statText}</span>
                      </span>
                      <ChevronRightIcon size={16} className="room-row-arrow" />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="rooms-empty" data-testid="rooms-empty">
              <p className="rooms-empty-title">아직 참여 중인 공유방이 없어요</p>
              <p className="rooms-empty-desc">방을 만들거나 친구에게 받은 초대 코드로 참여해 보세요.</p>
            </div>
          )}

          <div className="rooms-actions">
            <button
              type="button"
              className="rooms-action-btn rooms-action-btn--primary"
              onClick={onCreateRoom}
              data-testid="rooms-create-btn"
            >
              <PlusIcon size={16} strokeWidth={2.2} />
              방 만들기
            </button>
            <button
              type="button"
              className="rooms-action-btn"
              onClick={onJoinRoom}
              data-testid="rooms-join-btn"
            >
              초대코드 입력
            </button>
          </div>

          <p className="rooms-home-hint">
            공유방을 누르면 그 방의 장소를 모아보기로 보여 드려요. 모아보기·포토맵 위쪽의 방 전환 줄이나 이 화면의
            「내 장소로 돌아가기」로 언제든 개인 장소로 돌아올 수 있어요.
          </p>
        </>
      )}
    </section>
  )
}
