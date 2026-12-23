import { ChevronLeftIcon, DownloadIcon } from './Icons'

interface RoomBackHeaderProps {
  /** 지금 보고 있는 공유방 — 이름과 이모지를 배지로 보여 준다 */
  room: { name: string; emoji?: string }
  /** 왼쪽 위 ← 공유방 버튼 — 공유방 목록(RoomsPage)으로 돌아간다 */
  onBack: () => void
  /** 오른쪽 끝 `내 장소 가져오기` — 내 장소를 골라 이 공유방에 한꺼번에 담는다 */
  onImport?: () => void
}

/**
 * 공유방 탭(`/rooms`) 안에서 방을 열었을 때 맨 위에 뜨는 헤더.
 * 모아보기·포토맵의 긴 RoomBar 가로 스크롤 대신, 왼쪽 위 뒤로가기(← 공유방)와
 * 지금 보고 있는 방 배지만 깔끔하게 보여 준다. 오른쪽 끝의 보조 버튼으로 내 장소를 가져온다.
 */
export function RoomBackHeader({ room, onBack, onImport }: RoomBackHeaderProps) {
  return (
    <div className="room-back-header" data-testid="room-back-header">
      <button
        type="button"
        className="room-back-btn"
        onClick={onBack}
        aria-label="공유방 목록으로 돌아가기"
        data-testid="room-back-btn"
      >
        <ChevronLeftIcon size={17} strokeWidth={2.3} />
        <span>공유방</span>
      </button>
      <span className="room-back-current" data-testid="room-back-current" title={`${room.name} 공유방`}>
        <span className="room-back-emoji" aria-hidden="true">
          {room.emoji || '👥'}
        </span>
        <span className="room-back-name">{room.name}</span>
      </span>
      {onImport && (
        <button
          type="button"
          className="room-back-import"
          onClick={onImport}
          data-testid="room-import-open"
          aria-label="내 장소에서 가져오기"
        >
          <DownloadIcon size={14} /> 내 장소 가져오기
        </button>
      )}
    </div>
  )
}
