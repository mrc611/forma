export type SessionUser = {
  id: string
  email: string
  created_at: string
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
  calc_version: string
  system: string
  zodiac: string
  planets: Planet[]
  angles: Record<string, { formatted: string; sign_name?: string; degree?: number }>
  houses: { system: string; cusps?: number[] }
  aspects: { a: string; b: string; aspect_name: string; orb: number }[]
  warnings: { code: string; body: string }[]
}

export type Design = {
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
  warnings: { code: string; body: string }[]
}

export type PortraitSection = {
  id: string
  title: string
  claims: { text: string }[]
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

export type Portrait = {
  calc_version: string
  content_version: string
  title: string
  intro: string
  level: 'basic' | 'extended'
  missing: string[]
  sections: PortraitSection[]
  themes: Record<string, unknown>
  details: PortraitDetail[]
  method: { text?: string; sources?: string[] }
  word_count: number
  free_preview: Record<string, unknown>
}

export type PortraitResult = {
  portrait: Portrait
  numerology: Numerology
  astrology: Astrology | null
  design: Design | null
  range?: unknown
}

export type PortraitSummary = {
  id: string
  created_at: string
  title: string
  level: string
  name: string | null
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
}

export type BirthInput = {
  name: string
  name_short?: string
  name_latin?: string
  birth_date: string
  birth_time?: string
  tz_id?: string
  latitude?: number
  longitude?: number
  place_label?: string
  time_accuracy: 'exact' | 'approximate' | 'unknown'
  house_system?: 'whole_sign' | 'placidus'
  consent: true
}
