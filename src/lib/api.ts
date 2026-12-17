import type { ContentItem, Property, PropertyType } from './properties'
import { supabase } from './supabase'

function client() {
  if (!supabase) throw new Error('Supabase가 연결되지 않았습니다.')
  return supabase
}

interface PropertyRow {
  id: string
  owner_id: string
  name: string
  type: PropertyType
  public_slug: string
  contact_guide: string
  cover_image_url: string
  published: boolean
  is_active: boolean
  created_at: string
}

interface ContentRow {
  id: string
  property_id: string
  category: string
  title: string
  body: string
  product_name: string
  link_url: string
  image_url: string
  visibility: 'public' | 'private'
  sort_order: number
  reviewed_at: string | null
}

const PROPERTY_COLUMNS =
  'id,owner_id,name,type,public_slug,contact_guide,cover_image_url,published,is_active,created_at'
const CONTENT_COLUMNS =
  'id,property_id,category,title,body,product_name,link_url,image_url,visibility,sort_order,reviewed_at'

/**
 * 공개(anon) 조회는 컬럼 권한이 제한돼 있다.
 * owner_id, contact_guide를 공개 쿼리에 넣으면 권한 오류가 난다.
 */
export const PUBLIC_PROPERTY_COLUMNS =
  'id,name,type,public_slug,cover_image_url,published,is_active,created_at,updated_at'
export const PUBLIC_CONTENT_COLUMNS =
  'id,property_id,category,title,body,product_name,link_url,image_url,visibility,sort_order,reviewed_at,created_at,updated_at'

function toProperty(row: PropertyRow): Property {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    type: row.type,
    publicSlug: row.public_slug,
    contactGuide: row.contact_guide,
    coverImageUrl: row.cover_image_url,
    published: row.published,
    isActive: row.is_active,
    createdAt: row.created_at,
  }
}

function toContent(row: ContentRow): ContentItem {
  return {
    id: row.id,
    propertyId: row.property_id,
    category: row.category,
    title: row.title,
    body: row.body,
    productName: row.product_name,
    linkUrl: row.link_url,
    imageUrl: row.image_url,
    visibility: row.visibility,
    sortOrder: row.sort_order,
    reviewedAt: row.reviewed_at,
  }
}

function contentPayload(item: ContentItem) {
  return {
    id: item.id,
    property_id: item.propertyId,
    category: item.category,
    title: item.title,
    body: item.body,
    product_name: item.productName,
    link_url: item.linkUrl,
    image_url: item.imageUrl,
    visibility: item.visibility,
    sort_order: item.sortOrder,
    reviewed_at: item.reviewedAt,
  }
}

export async function fetchMyProperties(userId: string): Promise<Property[]> {
  const { data, error } = await client()
    .from('properties')
    .select(PROPERTY_COLUMNS)
    .eq('owner_id', userId)
    .order('created_at', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as PropertyRow[]).map(toProperty)
}

export async function insertProperty(property: Property): Promise<Property> {
  const { data, error } = await client()
    .from('properties')
    .insert({
      id: property.id,
      owner_id: property.ownerId,
      name: property.name,
      type: property.type,
      public_slug: property.publicSlug,
      contact_guide: property.contactGuide,
      cover_image_url: property.coverImageUrl,
      published: property.published,
      is_active: property.isActive,
    })
    .select(PROPERTY_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toProperty(data as PropertyRow)
}

export async function updateProperty(property: Property): Promise<Property> {
  const { data, error } = await client()
    .from('properties')
    .update({
      name: property.name,
      type: property.type,
      contact_guide: property.contactGuide,
      cover_image_url: property.coverImageUrl,
      published: property.published,
      is_active: property.isActive,
    })
    .eq('id', property.id)
    .eq('owner_id', property.ownerId)
    .select(PROPERTY_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toProperty(data as PropertyRow)
}

export async function fetchContents(propertyId: string): Promise<ContentItem[]> {
  const { data, error } = await client()
    .from('content_items')
    .select(CONTENT_COLUMNS)
    .eq('property_id', propertyId)
    .order('sort_order', { ascending: true })
  if (error) throw new Error(error.message)
  return (data as ContentRow[]).map(toContent)
}

export async function insertContents(items: ContentItem[]): Promise<ContentItem[]> {
  if (items.length === 0) return []
  const { data, error } = await client()
    .from('content_items')
    .insert(items.map(contentPayload))
    .select(CONTENT_COLUMNS)
  if (error) throw new Error(error.message)
  return (data as ContentRow[]).map(toContent)
}

export async function saveContent(item: ContentItem): Promise<ContentItem> {
  const { data, error } = await client()
    .from('content_items')
    .upsert(contentPayload(item))
    .select(CONTENT_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  return toContent(data as ContentRow)
}

export async function deleteContent(id: string): Promise<void> {
  const { error } = await client().from('content_items').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export interface PublicGuide {
  property: {
    id: string
    name: string
    type: PropertyType
    publicSlug: string
    coverImageUrl: string
  }
  contents: ContentItem[]
}

/** 로그인 없이 공개 안내 조회. 발행·활성 숙소의 공개+검수 항목만. */
export async function fetchPublicGuide(slug: string): Promise<PublicGuide | null> {
  const db = client()
  const { data: property, error } = await db
    .from('properties')
    .select(PUBLIC_PROPERTY_COLUMNS)
    .eq('public_slug', slug)
    .eq('published', true)
    .eq('is_active', true)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!property) return null

  const row = property as unknown as {
    id: string
    name: string
    type: PropertyType
    public_slug: string
    cover_image_url: string
  }
  const { data: contents, error: contentError } = await db
    .from('content_items')
    .select(PUBLIC_CONTENT_COLUMNS)
    .eq('property_id', row.id)
    .eq('visibility', 'public')
    .not('reviewed_at', 'is', null)
    .order('sort_order', { ascending: true })
  if (contentError) throw new Error(contentError.message)

  return {
    property: {
      id: row.id,
      name: row.name,
      type: row.type,
      publicSlug: row.public_slug,
      coverImageUrl: row.cover_image_url,
    },
    contents: (contents as unknown as ContentRow[]).map(toContent),
  }
}
