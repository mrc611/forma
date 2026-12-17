package axes

import "encoding/json"

// VoiceSource is one of the three independent evidence sources.
type VoiceSource string

const (
	SourceExperience VoiceSource = "experience"
	SourceTest       VoiceSource = "test"
	SourceSymbolic   VoiceSource = "symbolic"
)

// Status is the axis status, a function of the voices. There is no total score.
type Status string

const (
	StatusNoData      Status = "no_data"
	StatusSingle      Status = "single"
	StatusConverge    Status = "converge"
	StatusDiverge     Status = "diverge"
	StatusSituational Status = "situational"
)

var statusLabels = map[Status]string{
	StatusNoData:      "Пока нет данных",
	StatusSingle:      "Один источник",
	StatusConverge:    "Сходится",
	StatusDiverge:     "Расходится",
	StatusSituational: "Зависит от ситуации",
}

// TestInput is the latest Mini-IPIP run. Unknown or invalid answers are
// ignored by the scorer; a scale is counted only when all four items are
// answered.
type TestInput struct {
	Answers map[string]int `json:"answers"`
}

// Card is the part of a board card that the experience voice needs.
type Card struct {
	Kind    string `json:"kind"`
	Axis    string `json:"axis"`
	Pole    string `json:"pole"`
	Outcome string `json:"outcome"`
}

// Input is the complete, user-scoped input to the deterministic core.
type Input struct {
	Test     *TestInput      `json:"test"`
	Portrait json.RawMessage `json:"portrait"`
	Cards    []Card          `json:"cards"`
}

// Voice is one source's direction, or its silence. The pole is null when the
// voice does not speak (unavailable, silent, mid, single_system).
type Voice struct {
	Source VoiceSource `json:"source"`
	State  string      `json:"state"`
	Pole   *Pole       `json:"pole"`

	// Test voice details.
	Score             *int   `json:"score,omitempty"`
	Answered          int    `json:"answered,omitempty"`
	Scale             string `json:"scale,omitempty"`
	ScaleLabel        string `json:"scale_label,omitempty"`
	Link              string `json:"link,omitempty"`
	TranslationStatus string `json:"translation_status,omitempty"`

	// Experience voice details.
	Votes  map[string]float64 `json:"votes,omitempty"`
	Counts map[string]int     `json:"counts,omitempty"`

	// Symbolic voice details.
	Systems      map[string][]string `json:"systems,omitempty"`
	Emphasized   []string            `json:"emphasized,omitempty"`
	SingleSystem []string            `json:"single_system,omitempty"`
}

// BasisVoice is one speaking voice listed in an offer's basis.
type BasisVoice struct {
	Source VoiceSource `json:"source"`
	Pole   *Pole       `json:"pole"`
}

// Offer is the structured "Проверить" suggestion. The user-facing text is
// intentionally absent until §4.3 is available: TextStatus stays "planned"
// and BlockedBy names the missing section.
type Offer struct {
	Template   string       `json:"template"`
	Axis       string       `json:"axis"`
	Pole       *Pole        `json:"pole"`
	Basis      []BasisVoice `json:"basis"`
	TextStatus string       `json:"text_status"`
	BlockedBy  string       `json:"blocked_by,omitempty"`
}

// TestMeta is the honest metadata attached to every test voice.
type TestMeta struct {
	Instrument        string `json:"instrument"`
	Source            string `json:"source"`
	License           string `json:"license"`
	TranslationStatus string `json:"translation_status"`
	Midpoint          int    `json:"midpoint"`
	Range             string `json:"range"`
	Note              string `json:"note"`
}

// AxisResult is one axis with its three voices and derived status.
type AxisResult struct {
	ID          string            `json:"id"`
	Title       string            `json:"title"`
	Type        AxisType          `json:"type"`
	Poles       map[string]string `json:"poles"`
	LowLabel    string            `json:"low_label,omitempty"`
	Status      Status            `json:"status"`
	StatusLabel string            `json:"status_label"`
	Chips       []string          `json:"chips"`
	Voices      []Voice           `json:"voices"`
	Offer       *Offer            `json:"offer"`
}

// Result is the complete deterministic answer. AIUsed is always false: the
// AI never participates in axes, voices or statuses.
type Result struct {
	Version       string       `json:"version"`
	MappingStatus string       `json:"mapping_status"`
	AIUsed        bool         `json:"ai_used"`
	Test          TestMeta     `json:"test"`
	Axes          []AxisResult `json:"axes"`
	Notes         []string     `json:"notes"`
}

var resultNotes = []string{
	"Сравнение с серединой шкалы 12, а не с нормами и не с процентилями.",
	"Символика — не измерение; она говорит, только когда тема подчёркнута минимум двумя системами.",
	"Таблица осей — редакторское соглашение (editorial_draft), не научный факт.",
	"Тексты предложений §4.3 ещё не получены: offer.text_status = planned.",
}
