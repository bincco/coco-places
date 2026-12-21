import type { Room, RoomTab } from '../types'
import { HomeIcon, LinkIcon, PeopleIcon, PlusIcon } from './Icons'

interface RoomBarProps {
  rooms: Room[]
  activeRoomId: string | null
  activeRoom: Room | null
  isLoggedIn: boolean
  onSelectRoom: (roomId: string | null) => void
  onOpenRoomModal: (tab: RoomTab) => void
  onRequireLogin: () => void
  /** 모아보기(board) · 포토맵(map) — 스타일 톤만 살짝 다르다 */
  variant?: 'board' | 'map'
}

/**
 * 공유방 전환 바 — 내 장소 + 참여한 공유방 칩들 + 초대·멤버 + 방 만들기 / 참여.
 * 공유방을 보고 있을 때만 보인다(내 장소일 때는 첫 화면 공간을 넓히려 숨긴다).
 */
export function RoomBar({
  rooms,
  activeRoomId,
  activeRoom,
  isLoggedIn,
  onSelectRoom,
  onOpenRoomModal,
  onRequireLogin,
  variant = 'board',
}: RoomBarProps) {
  return (
    <div
      className={`room-bar room-bar--${variant}`}
      role="tablist"
      aria-label="공유방 선택"
      data-testid="room-bar"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeRoomId === null}
        className={`room-chip${activeRoomId === null ? ' active' : ''}`}
        onClick={() => onSelectRoom(null)}
        data-testid="room-chip-home"
      >
        <span className="room-chip-emoji" aria-hidden="true">
          <HomeIcon size={15} />
        </span>
        내 장소
      </button>

      {rooms.map((room) => (
        <button
          key={room.id}
          type="button"
          role="tab"
          aria-selected={activeRoomId === room.id}
          className={`room-chip${activeRoomId === room.id ? ' active' : ''}`}
          onClick={() => onSelectRoom(room.id)}
          data-testid={`room-chip-${room.id}`}
          title={`${room.name} 공유방 보기`}
        >
          <span className="room-chip-emoji" aria-hidden="true">
            {room.emoji ? room.emoji : <PeopleIcon size={15} />}
          </span>
          {room.name}
        </button>
      ))}

      {activeRoom && (
        <button
          type="button"
          className="room-chip room-chip--invite"
          onClick={() => onOpenRoomModal('info')}
          data-testid="room-invite-btn"
          title="초대 링크 · 멤버 보기"
        >
          <LinkIcon size={14} /> 초대·멤버
        </button>
      )}

      {isLoggedIn ? (
        <button
          type="button"
          className="room-chip room-chip--add"
          onClick={() => onOpenRoomModal('create')}
          data-testid="room-add-btn"
        >
          <PlusIcon size={14} strokeWidth={2.2} /> 방 만들기 / 참여
        </button>
      ) : (
        <button
          type="button"
          className="room-chip room-chip--add"
          onClick={onRequireLogin}
          data-testid="room-add-btn"
        >
          <PlusIcon size={14} strokeWidth={2.2} /> 공유방
        </button>
      )}
    </div>
  )
}
