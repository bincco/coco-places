import { useMemo, useState } from 'react'
import type { Place, PlaceStatus } from '../types'
import { PlaceCard } from './PlaceCard'

interface BoardPageProps {
  places: Place[]
  onToggleVisited: (id: string) => void
  onEdit: (place: Place) => void
  onAdd: () => void
}

type StatusFilter = 'all' | PlaceStatus

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko'))
}

export function BoardPage({ places, onToggleVisited, onEdit, onAdd }: BoardPageProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [regionFilter, setRegionFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [search, setSearch] = useState('')

  const regions = useMemo(() => uniqueSorted(places.map((p) => p.region)), [places])
  const categories = useMemo(() => uniqueSorted(places.map((p) => p.category)), [places])

  const counts = useMemo(
    () => ({
      all: places.length,
      visited: places.filter((p) => p.status === 'visited').length,
      wish: places.filter((p) => p.status === 'wish').length,
    }),
    [places],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return places.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (regionFilter !== 'all' && p.region !== regionFilter) return false
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false
      if (q) {
        const haystack = [p.title, p.summary, p.memo, p.region, p.category].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [places, statusFilter, regionFilter, categoryFilter, search])

  const resetFilters = () => {
    setStatusFilter('all')
    setRegionFilter('all')
    setCategoryFilter('all')
    setSearch('')
  }

  return (
    <section className="board-page" aria-label="모아보기">
      <div className="filter-panel">
        <div className="status-tabs" role="tablist" aria-label="방문 상태 필터">
          {(
            [
              ['all', '전체', counts.all],
              ['wish', '가볼 곳', counts.wish],
              ['visited', '다녀온 곳', counts.visited],
            ] as [StatusFilter, string, number][]
          ).map(([value, label, n]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={statusFilter === value}
              className={`status-tab${statusFilter === value ? ' active' : ''}`}
              onClick={() => setStatusFilter(value)}
            >
              {label}
              <span className="status-tab-count">{n}</span>
            </button>
          ))}
        </div>

        <div className="filter-row">
          <label className="select-wrap">
            <span className="sr-only">지역 필터</span>
            <select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} aria-label="지역 필터">
              <option value="all">전체 지역</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="select-wrap">
            <span className="sr-only">카테고리 필터</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="카테고리 필터"
            >
              <option value="all">전체 카테고리</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <div className="search-wrap">
            <span className="search-icon" aria-hidden="true">
              🔍
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="장소명·메모 검색"
              aria-label="장소 검색"
            />
          </div>
        </div>
      </div>

      <div className="board-summary">
        <span>
          {filtered.length}곳 표시 중 <span className="quiet">· 전체 {places.length}곳</span>
        </span>
        {(statusFilter !== 'all' || regionFilter !== 'all' || categoryFilter !== 'all' || search.trim() !== '') && (
          <button type="button" className="text-btn" onClick={resetFilters}>
            필터 초기화
          </button>
        )}
      </div>

      {filtered.length > 0 ? (
        <div className="places-grid">
          {filtered.map((place) => (
            <PlaceCard key={place.id} place={place} onToggleVisited={onToggleVisited} onEdit={onEdit} />
          ))}
        </div>
      ) : (
        <div className="empty-card">
          <div className="empty-emoji" aria-hidden="true">
            📭
          </div>
          <h3 className="empty-title">{places.length === 0 ? '아직 수집한 장소가 없어요' : '조건에 맞는 장소가 없어요'}</h3>
          <p className="empty-desc">
            {places.length === 0
              ? '캡처 이미지나 링크로 가고 싶은 곳, 다녀온 곳을 모아 보세요.'
              : '필터를 바꾸거나 검색어를 지워 보세요.'}
          </p>
          <div className="empty-actions">
            {places.length > 0 && (
              <button type="button" className="btn btn-ghost" onClick={resetFilters}>
                필터 초기화
              </button>
            )}
            <button type="button" className="btn btn-key" onClick={onAdd}>
              + 장소 담기
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
