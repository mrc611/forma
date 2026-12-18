export type SessionUser = {
  id: string
  email: string
  phone: string | null
  created_at: string
  entitlement?: string | null
  role?: string | null
  email_verified?: boolean
  linked_providers?: string[] | null
  must_change_password?: boolean
}

export type Passkey = {
  credential_id: string
  name: string
  created_at: string
  last_used_at: string | null
}

export type StaffInvite = {
  id: string
  target: string
  role: string
  created_at: string
  expires_at: string
  used_by: string | null
}

export type StaffOverview = {
  unlimited: string[]
  staff: SessionUser[]
  free_unlimited: SessionUser[]
  invites: StaffInvite[]
  users: SessionUser[]
}

export type Activation = {
  side: 'personality' | 'design'
  body: string
  longitude: number
  gate: number
  line: number
  color: number
  tone: number
  base: number
  boundary_warning: boolean
}

export type Chart = {
  input: {
    birth_date: string
    birth_time: string | null
    tz_id: string
    latitude: number | null
    longitude: number | null
    place_label: string | null
    time_accuracy: string
    fold: number | null
  }
  calc_version: string
  utc_birth: string
  utc_design: string
  activations: Activation[]
  channels: string[]
  channel_details: { gates: string; centers: string[] }[]
  centers: Record<string, 'defined' | 'open'>
  type: string
  authority: string
  authority_label_ru: string
  profile: string
  definition: string
  cross: { angle: string; gates: Record<string, number> }
  warnings: { code: string; body: string; side?: string | null; body_name?: string }[]
}

export type ReadingBlock = {
  key: string
  title: string
  body: string
  personal: string
  practice?: string
}

export type ReadingSection = {
  id: string
  title: string
  lead: string
  blocks: ReadingBlock[]
}

export type Reading = {
  version: string
  title: string
  intro: string
  sections: ReadingSection[]
}

export type ChartResult = {
  chart: Chart
  reading: Reading | null
}

export type NumberValue = {
  value: number
  is_master: boolean
  parts?: Record<string, number>
}

export type NameReading = {
  writing: string
  script: string
  script_label: string
  letters_count: number
  expression: NumberValue
  soul_urge: NumberValue
  personality: NumberValue
}

export type Numerology = {
  calc_version: string
  life_path: NumberValue
  birthday_number: NumberValue
  personal_year: NumberValue & { year?: number }
  names: Record<string, NameReading>
  primary_name: string
  primary_writing: string
  primary_script_label: string
  warnings: { code: string; body: string }[]
}

export type Planet = {
  body: string
  sign: string
  sign_name: string
  element: string
  degree: number
  minute: number
  formatted: string
  longitude: number
}

export type Astrology = {
  calc_version?: string
  system: string
  zodiac: string
  planets: Planet[]
  angles: Record<string, { formatted: string; sign_name?: string; degree?: number }> | null
  houses: { system: string; cusps?: number[] } | null
  aspects: { a: string; b: string; aspect_name: string; orb: number }[]
  warnings: { code: string; body: string }[]
  partial?: boolean
}

export type Design = {
  calc_version?: string
  utc_birth?: string
  utc_design?: string
  activations?: Activation[]
  channels?: string[]
  channel_details?: { gates: string; centers: string[] }[]
  centers?: Record<string, 'defined' | 'open'>
  type?: string
  authority?: string
  authority_label_ru?: string
  profile?: string
  definition?: string
  cross?: { angle: string; gates: Record<string, number> }
  warnings: { code: string; body: string }[]
  partial?: boolean
}

export type PortraitClaim = {
  practice?: string
  text: string
  explanation?: string
  system?: string
  system_label?: string
  key?: string
  field?: string
}

export type PortraitSection = {
  id: string
  title: string
  claims: PortraitClaim[]
  connection?: string
}

export type PortraitTheme = {
  id: string
  title: string
  text: string
  connection?: string
  blocks: {
    key: string
    system: string
    tags: string[]
    text: string
  }[]
}

export type NumerologyReadingBlock = {
  key: string
  role: string
  title: string
  number: number
  summary: string
  strength: string
  growth: string
  experiment: string
  tags: string[]
}

export type NatalReadingBlock = {
  key: string
  body: string
  title: string
  summary: string
  strength: string
  growth: string
  experiment: string
  tags: string[]
}

export type PortraitDetail = {
  key: string
  kind: 'gate' | 'channel'
  title: string
  system: string
  system_label: string
  tags: string[]
  summary: string
  strength: string
  growth: string
  experiment: string
  sides?: string[]
  side_note?: string
}

export type PortraitMethodSystem = {
  title?: string
  text?: string
  calc_version?: string
}

export type PortraitMethod = {
  title?: string
  text?: string
  level?: string
  missing?: string[]
  calc_version?: string
  content_version?: string
  sources?: string[]
  systems?: Partial<Record<'numerology' | 'astrology' | 'design', PortraitMethodSystem>>
}

export type PortraitFreePreview = {
  essence?: PortraitClaim[]
  strengths?: PortraitClaim[]
  growth?: PortraitClaim[]
  week?: PortraitClaim[]
  locked?: {
    strengths?: number
    growth?: number
    week?: number
    themes?: number
  }
}

export type Portrait = {
  calc_version: string
  content_version: string
  title: string
  intro: string
  level: 'basic' | 'extended'
  missing: string[]
  sections: PortraitSection[]
  themes: PortraitTheme[]
  details: PortraitDetail[]
  numerology_reading: NumerologyReadingBlock[]
  natal_reading: NatalReadingBlock[]
  method: PortraitMethod
  word_count: number
  free_preview: PortraitFreePreview
}

export type PortraitAccuracy = 'exact' | 'approximate' | 'unknown'

export type PortraitPlan = 'free' | 'full' | 'extended'

export type PortraitSubject = {
  name: string
  name_latin?: string | null
  birth_date: string
  birth_time?: string | null
  time_accuracy: PortraitAccuracy
  place_label?: string | null
  tz_id?: string | null
  latitude?: number | null
  longitude?: number | null
  approximate_hours?: number
  house_system?: string
}

export type PortraitOrder = {
  plan: PortraitPlan
  created_at?: string
}

export type RangeAnalysis = {
  kind?: 'exact' | 'approximate_time' | 'unknown_time'
  level?: string
  window?: {
    start_utc?: string
    end_utc?: string
    step_minutes?: number | null
    samples?: number
  }
  hint?: string
  missing?: string[]
  unstable?: string[]
}

export type AiSystemReading = {
  system: string
  title: string
  text: string
}

export type AiSummary = {
  lead: string
  systems: AiSystemReading[]
  synthesis: string
  experiments: string[]
  prompt_version?: string
}

export type PortraitResult = {
  portrait: Portrait
  numerology: Numerology
  astrology: Astrology | null
  design: Design | null
  reading?: Reading | null
  range?: RangeAnalysis | null
  subject?: PortraitSubject
  order?: PortraitOrder
  ai_summary?: AiSummary | null
}

export type PortraitSummary = {
  id: string
  created_at: string
  title: string
  level: string
  name: string | null
  birth_date: string | null
  life_path: number | null
  design_type: string | null
  sun_sign: string | null
}

export type Providers = {
  email: boolean
  yandex: boolean
  vk: boolean
  telegram: boolean
  telegram_bot: string | null
  origin_configured: boolean
}

export type Place = {
  label: string
  lat: number
  lon: number
  tz_id: string
  place_id: string
  kind?: string
}

export type PortraitDraft = {
  name: string
  nameShort: string
  nameLatin: string
  namePrimary: 'full' | 'short' | 'latin'
  birthDate: string
  birthTime: string
  place: Place | null
  timeAccuracy: PortraitAccuracy
  consent: boolean
}

export type BirthInput = {
  name: string
  name_short?: string
  name_latin?: string
  name_primary?: 'full' | 'short' | 'latin'
  birth_date: string
  birth_time?: string
  tz_id?: string
  latitude?: number
  longitude?: number
  place_label?: string
  time_accuracy: 'exact' | 'approximate' | 'unknown'
  approximate_hours?: number
  fold?: number
  house_system?: 'whole_sign' | 'placidus'
  consent: true
}

export type BoardKind =
  | 'thought'
  | 'task'
  | 'plan'
  | 'experiment'
  | 'list'
  | 'result'
  | 'counter'
  | 'hypothesis'
  | 'habit'
export type BoardStatus = 'new' | 'in_progress' | 'done'
export type BoardSource = 'portrait' | 'ai' | 'tarot' | 'explore' | 'manual'
export type BoardDirection =
  | ''
  | 'self'
  | 'energy'
  | 'relationships'
  | 'career'
  | 'creativity'
  | 'habits'
  | 'emotions'
export type BoardEvidence = 'explore' | 'experience' | 'practice' | 'connections'
export type BoardOutcome = '' | 'confirmed' | 'partial' | 'rejected' | 'unknown'
export type AxisID = 'structure' | 'bonding' | 'initiative' | 'sensitivity' | 'curiosity'
export type AxisPole = '' | 'a' | 'b'
export type BoardCheckinReaction = 'similar' | 'different' | 'unknown'
export type BoardCheckin = {
  date: string
  reaction: BoardCheckinReaction
  note: string
}

export type BoardPosition = {
  x: number
  y: number
}

export type BoardItemInput = {
  kind: BoardKind
  title: string
  note: string
  status: BoardStatus
  source: BoardSource
  source_section: string
  quote: string
  position: BoardPosition
  parent_id?: string | null
  counter_started_at?: string | null
  direction: BoardDirection
  evidence: BoardEvidence
  outcome: BoardOutcome
  axis?: AxisID | ''
  pole?: AxisPole
  outcome_at: string
  due_on: string
  checkins: string[]
  checkin_log: BoardCheckin[]
}

export type BoardItemPatch = Partial<BoardItemInput>

export type LifecycleSuggestionType = 'hypothesis' | 'experiment' | 'observation' | 'link'

export type LifecycleSuggestion = {
  id: string
  type: LifecycleSuggestionType
  title: string
  hypothesis: string
  experiment: string
  basis: string
  direction: BoardDirection
  card_id: string
  card_title: string
}

export type LifecycleSuggestions = {
  engine: 'ai' | 'rules'
  suggestions: LifecycleSuggestion[]
}

export type BoardItem = BoardItemInput & {
  id: string
  created_at: string
  updated_at: string
}

export type BoardSelectionMeta = {
  source: BoardSource
  source_section: string
}
