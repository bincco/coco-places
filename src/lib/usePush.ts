import { useCallback, useEffect, useRef, useState } from 'react'
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushSupport,
  readPushStatus,
  syncPushSubscriptionForUser,
} from './push'
import type { PushStatus } from './push'

export interface PushController {
  status: PushStatus
  /** 지금 이 기기에서 공유방 알림이 켜져 있는지 (내 정보 스위치·공유방 벨이 이 값을 본다) */
  enabled: boolean
  busy: boolean
  /** 아이폰 일반 Safari 탭 — "홈 화면에 추가한 앱에서 알림을 받을 수 있어요" 한 줄 안내용 */
  iosNeedsInstall: boolean
  /** 이 브라우저가 웹 푸시를 지원하는지 */
  supported: boolean
  toggle: () => void
  refresh: () => void
}

/**
 * 공유방 웹 푸시 알림 상태 훅 — 앱(App)에서 한 번만 만들어 내 정보 시트와 공유방 화면에 내려 준다.
 * · 로그인하면 이미 켜 둔 기기의 구독을 그 계정에 다시 연결한다.
 * · 알림 권한은 사용자가 스위치·벨을 누를 때만 묻는다(자동 팝업 없음).
 */
export function usePushNotifications(params: {
  userId: string | null
  onRequireLogin: () => void
  onNotify: (message: string) => void
}): PushController {
  const { userId, onRequireLogin, onNotify } = params
  const [status, setStatus] = useState<PushStatus>(() => {
    const support = getPushSupport()
    if (support.iosNeedsInstall) return 'ios-install'
    if (!support.supported) return 'unsupported'
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') return 'denied'
    return 'default'
  })
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const statusRef = useRef(status)
  statusRef.current = status
  const userIdRef = useRef(userId)
  userIdRef.current = userId
  const onNotifyRef = useRef(onNotify)
  onNotifyRef.current = onNotify
  const onRequireLoginRef = useRef(onRequireLogin)
  onRequireLoginRef.current = onRequireLogin

  const refresh = useCallback(() => {
    void readPushStatus()
      .then((next) => setStatus(next))
      .catch(() => {
        // 상태를 못 읽어도 앱 동작에는 영향 없음
      })
  }, [])

  // 로그인/로그아웃 또는 화면에 다시 돌아올 때 상태를 다시 읽는다
  useEffect(() => {
    let cancelled = false
    const run = () => {
      if (userId) {
        void syncPushSubscriptionForUser(userId).finally(() => {
          if (!cancelled) refresh()
        })
      } else {
        refresh()
      }
    }
    run()
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [userId, refresh])

  const toggle = useCallback(() => {
    if (busyRef.current) return
    const support = getPushSupport()
    const current = statusRef.current

    // iOS 일반 Safari 탭·미지원 브라우저 — await 없이 바로 안내
    if (support.iosNeedsInstall || current === 'ios-install') {
      onNotifyRef.current('아이폰은 홈 화면에 추가한 앱에서 알림을 받을 수 있어요')
      return
    }
    if (!support.supported || current === 'unsupported') {
      onNotifyRef.current('이 브라우저는 알림을 지원하지 않아요')
      return
    }
    if (current === 'denied') {
      onNotifyRef.current('알림이 차단돼 있어요 — 기기 설정 > 알림에서 코코플레이스를 허용으로 바꿔 주세요')
      return
    }
    const uid = userIdRef.current
    if (!uid) {
      onRequireLoginRef.current()
      onNotifyRef.current('공유방 알림을 받으려면 로그인이 필요해요')
      return
    }

    busyRef.current = true
    setBusy(true)
    // ⚠️ 여기서부터 첫 await 전까지는 동기 코드 — enablePushNotifications 안에서 권한 요청을 바로 호출한다
    const task =
      current === 'subscribed'
        ? disablePushNotifications(uid).then((res) => {
            onNotifyRef.current(res.ok ? '공유방 알림을 껐어요' : res.error || '알림을 끄지 못했어요')
          })
        : enablePushNotifications().then((res) => {
            onNotifyRef.current(
              res.ok
                ? '공유방 알림을 켰어요 — 새 장소·투표·코스가 올라오면 알려 드릴게요'
                : res.error || '알림을 켜지 못했어요',
            )
          })
    void task
      .catch(() => onNotifyRef.current('알림 설정을 바꾸지 못했어요 — 잠시 후 다시 시도해 주세요'))
      .finally(() => {
        busyRef.current = false
        setBusy(false)
        refresh()
      })
  }, [refresh])

  const support = getPushSupport()
  return {
    status,
    enabled: status === 'subscribed',
    busy,
    iosNeedsInstall: support.iosNeedsInstall || status === 'ios-install',
    supported: support.supported && !support.iosNeedsInstall,
    toggle,
    refresh,
  }
}
