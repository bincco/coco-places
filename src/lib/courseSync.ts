import { supabase } from './supabase'
import { normalizeCourse } from './courses'
import type { Course } from '../types'

/**
 * 코코플레이스 — `나들이 코스` Supabase 동기화 (public.courses)
 *
 * · 개인 코스(room_id null): 본인만 조회·생성·수정·삭제
 * · 공유방 코스(room_id 있음): 방 멤버 모두 조회·생성·수정, 삭제는 작성자 또는 방장
 * · 비로그인 사용자는 App 이 localStorage(coco_place_courses_v1)에만 저장한다
 */

interface RemoteCourseRow {
  id?: unknown
  user_id?: unknown
  room_id?: unknown
  title?: unknown
  course_date?: unknown
  stops?: unknown
  created_at?: unknown
  updated_at?: unknown
}

function rowToCourse(raw: RemoteCourseRow | null | undefined): Course | null {
  if (!raw || typeof raw !== 'object') return null
  return normalizeCourse({
    id: raw.id,
    user_id: raw.user_id,
    room_id: raw.room_id,
    title: raw.title,
    course_date: raw.course_date,
    stops: Array.isArray(raw.stops) ? raw.stops : [],
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  })
}

/** 내가 볼 수 있는 코스 전체 (RLS 가 본인 개인 코스 + 참여 중인 공유방 코스만 돌려준다) */
export async function fetchRemoteCourses(): Promise<Course[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('courses')
    .select('id, user_id, room_id, title, course_date, stops, created_at, updated_at')
    .order('updated_at', { ascending: false })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as RemoteCourseRow[]
  return rows.map((row) => rowToCourse(row)).filter((c): c is Course => c !== null)
}

/** 새 코스 저장 — 작성자(user_id) = 나 */
export async function insertRemoteCourse(course: Course, userId: string): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase.from('courses').insert({
    id: course.id,
    user_id: userId,
    room_id: course.room_id ?? null,
    title: course.title,
    course_date: course.course_date ?? null,
    stops: course.stops,
    created_at: course.created_at,
    updated_at: course.updated_at,
  })
  if (error) throw new Error(error.message)
}

/** 기존 코스 수정 — 제목·날짜·순서(stops)·updated_at 만 바꾼다 (user_id·room_id 유지) */
export async function updateRemoteCourse(course: Course): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase
    .from('courses')
    .update({
      title: course.title,
      course_date: course.course_date ?? null,
      stops: course.stops,
      updated_at: course.updated_at,
    })
    .eq('id', course.id)
  if (error) throw new Error(error.message)
}

export async function deleteRemoteCourse(courseId: string): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { error } = await supabase.from('courses').delete().eq('id', courseId)
  if (error) throw new Error(error.message)
}
