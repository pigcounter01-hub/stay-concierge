import { supabase } from './supabase'
import { sortBranches, type Branch } from './branches'

function client() {
  if (!supabase) throw new Error('Supabase가 연결되지 않았습니다.')
  return supabase
}

interface BranchRow {
  id: string
  owner_id: string
  name: string
  sort_order: number
  is_default: boolean
  created_at: string
}

const BRANCH_COLUMNS = 'id,owner_id,name,sort_order,is_default,created_at'

function toBranch(row: BranchRow): Branch {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    sortOrder: row.sort_order,
    isDefault: row.is_default,
    createdAt: row.created_at,
  }
}

export async function fetchMyBranches(userId: string): Promise<Branch[]> {
  const { data, error } = await client()
    .from('branches')
    .select(BRANCH_COLUMNS)
    .eq('owner_id', userId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return sortBranches((data as BranchRow[]).map(toBranch))
}

export async function insertBranch(branch: Branch): Promise<Branch> {
  const { data, error } = await client()
    .from('branches')
    .insert({
      id: branch.id,
      owner_id: branch.ownerId,
      name: branch.name.trim(),
      sort_order: branch.sortOrder,
      is_default: branch.isDefault,
    })
    .select(BRANCH_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toBranch(data as BranchRow)
}

export async function renameBranch(branch: Branch): Promise<Branch> {
  const { data, error } = await client()
    .from('branches')
    .update({ name: branch.name.trim() })
    .eq('id', branch.id)
    .eq('owner_id', branch.ownerId)
    .select(BRANCH_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toBranch(data as BranchRow)
}

/** 순서 변경분만 저장한다. */
export async function saveBranchOrder(changed: Branch[]): Promise<void> {
  for (const branch of changed) {
    const { error } = await client()
      .from('branches')
      .update({ sort_order: branch.sortOrder })
      .eq('id', branch.id)
      .eq('owner_id', branch.ownerId)
    if (error) throw new Error(error.message)
  }
}

/**
 * 지점 삭제. 소속 숙소는 서버(FK set null + 트리거)가 기본 지점으로 옮긴다.
 * 기본 지점 자체는 화면에서 삭제를 막는다.
 */
export async function deleteBranch(branch: Branch): Promise<void> {
  const { error } = await client()
    .from('branches')
    .delete()
    .eq('id', branch.id)
    .eq('owner_id', branch.ownerId)
  if (error) throw new Error(error.message)
}

/** 숙소 지점 배정만 따로 바꾼다(목록에서 바로 이동). */
export async function assignPropertyBranch(
  propertyId: string,
  ownerId: string,
  branchId: string | null,
): Promise<void> {
  const { error } = await client()
    .from('properties')
    .update({ branch_id: branchId })
    .eq('id', propertyId)
    .eq('owner_id', ownerId)
  if (error) throw new Error(error.message)
}
