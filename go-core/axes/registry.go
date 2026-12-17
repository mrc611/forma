// Package axes implements the deterministic Forma v2 axis core.
//
// The core is deliberately pure: the same input always produces the same
// result. It knows nothing about HTTP, users, encryption or storage. The
// Python API loads the user's data, sends it here, and returns the result.
//
// The axis table is an editorial convention, not a psychometric fact. It is
// exposed as mapping_status="editorial_draft" until the owner confirms O-2.
package axes

import (
	"maps"
	"slices"
)

const (
	// Version is the calculation contract version, not the product version.
	Version = "1.0.0"

	// MappingStatus marks the axis/test/tag table as an editorial draft.
	// It must not be presented as a validated psychometric mapping.
	MappingStatus = "editorial_draft"

	// TestLowMax and TestHighMin are conventions around the scale midpoint,
	// not population norms or percentiles.
	TestLowMax  = 10
	TestHighMin = 14

	// TestMidpoint is the midpoint of the Mini-IPIP factor range 4–20.
	TestMidpoint = 12

	// MinSystems is the number of symbolic systems that must emphasise a
	// pole before symbolic evidence is counted as a voice.
	MinSystems = 2

	// MinVotes is the minimum weighted experience vote for a voice.
	MinVotes = 2.0

	TestInstrument         = "Mini-IPIP"
	TestSource             = "https://ipip.ori.org/MiniIPIPkey.htm"
	TestLicense            = "public domain (IPIP: copy/edit/translate/use, no permission/fee); https://ipip.ori.org"
	TestTranslationStatus  = "not_verified"
	TestScoringRange       = "4–20"
	TestScoringExplanation = "Шкала 4–20; сравнение с серединой 12, а не с населением."
	OfferTextBlockedBy     = "§4.3"
	OfferTextStatusPlanned = "planned"
)

// AxisType distinguishes a two-pole axis from a single-theme axis.
type AxisType string

const (
	TypePole  AxisType = "pole"
	TypeTheme AxisType = "theme"
)

// Pole is one side of an axis. For a theme axis only PoleA is a symbolic
// pole; PoleB is the test-only direction "менее выражена".
type Pole string

const (
	PoleA Pole = "a"
	PoleB Pole = "b"
)

// Link describes how directly a test scale measures an axis.
type Link string

const (
	LinkDirect   Link = "direct"
	LinkIndirect Link = "indirect"
)

// TestMapping describes the Mini-IPIP scale used by an axis.
type TestMapping struct {
	Scale      string
	ScaleLabel string
	High       Pole
	Low        Pole
	Link       Link
}

// Axis is one entry of the v1 registry.
type Axis struct {
	ID       string
	Title    string
	Type     AxisType
	Poles    map[Pole]string
	LowLabel string
	Test     TestMapping
	Tags     map[Pole][]string
}

var registry = []Axis{
	{
		ID:    "structure",
		Title: "Структура и перемены",
		Type:  TypePole,
		Poles: map[Pole]string{PoleA: "структура", PoleB: "перемены"},
		Test: TestMapping{
			Scale:      "conscientiousness",
			ScaleLabel: "Добросовестность",
			High:       PoleA,
			Low:        PoleB,
			Link:       LinkDirect,
		},
		Tags: map[Pole][]string{
			PoleA: {"структура", "организация", "устойчивость", "настойчивость"},
			PoleB: {"перемены", "свобода", "циклы"},
		},
	},
	{
		ID:    "bonding",
		Title: "Независимость и сотрудничество",
		Type:  TypePole,
		Poles: map[Pole]string{PoleA: "независимость", PoleB: "сотрудничество"},
		Test: TestMapping{
			Scale:      "agreeableness",
			ScaleLabel: "Доброжелательность",
			High:       PoleB,
			Low:        PoleA,
			Link:       LinkIndirect,
		},
		Tags: map[Pole][]string{
			PoleA: {"независимость"},
			PoleB: {"сотрудничество", "забота", "взаимность", "договорённости"},
		},
	},
	{
		ID:    "initiative",
		Title: "Инициатива и ожидание",
		Type:  TypePole,
		Poles: map[Pole]string{PoleA: "инициатива", PoleB: "ожидание"},
		Test: TestMapping{
			Scale:      "extraversion",
			ScaleLabel: "Экстраверсия",
			High:       PoleA,
			Low:        PoleB,
			Link:       LinkIndirect,
		},
		Tags: map[Pole][]string{
			PoleA: {"инициатива", "энергия", "смелость"},
			PoleB: {"ожидание"},
		},
	},
	{
		ID:       "sensitivity",
		Title:    "Эмоциональная реактивность",
		Type:     TypeTheme,
		Poles:    map[Pole]string{PoleA: "выражена"},
		LowLabel: "менее выражена",
		Test: TestMapping{
			Scale:      "neuroticism",
			ScaleLabel: "Нейротизм",
			High:       PoleA,
			Low:        PoleB,
			Link:       LinkDirect,
		},
		Tags: map[Pole][]string{
			PoleA: {"эмоциональность", "чувствительность", "интенсивность", "эмоции", "чувства", "настроение"},
		},
	},
	{
		ID:       "curiosity",
		Title:    "Любопытство и воображение",
		Type:     TypeTheme,
		Poles:    map[Pole]string{PoleA: "выражено"},
		LowLabel: "менее выражено",
		Test: TestMapping{
			Scale:      "openness",
			ScaleLabel: "Открытость новому",
			High:       PoleA,
			Low:        PoleB,
			Link:       LinkDirect,
		},
		Tags: map[Pole][]string{
			PoleA: {"творчество", "любопытство", "воображение", "оригинальность", "открытость"},
		},
	},
}

func cloneAxis(axis Axis) Axis {
	out := axis
	out.Poles = maps.Clone(axis.Poles)
	out.Tags = make(map[Pole][]string, len(axis.Tags))
	for pole, tags := range axis.Tags {
		out.Tags[pole] = slices.Clone(tags)
	}
	return out
}

// Registry returns a deep copy of the axis registry in display order.
func Registry() []Axis {
	out := make([]Axis, len(registry))
	for i, axis := range registry {
		out[i] = cloneAxis(axis)
	}
	return out
}

// AxisByID returns a deep copy of an axis by its stable id.
func AxisByID(id string) (Axis, bool) {
	for _, axis := range registry {
		if axis.ID == id {
			return cloneAxis(axis), true
		}
	}
	return Axis{}, false
}

// PoleLabel returns the human label for a pole. For a theme axis, pole b is
// the test-only direction "менее выражена/менее выражено".
func PoleLabel(axis Axis, pole Pole) string {
	if label, ok := axis.Poles[pole]; ok {
		return label
	}
	if axis.Type == TypeTheme && pole == PoleB {
		return axis.LowLabel
	}
	return ""
}

// TestMappingJSON is the public, JSON-safe view of TestMapping.
type TestMappingJSON struct {
	Scale      string `json:"scale"`
	ScaleLabel string `json:"scale_label"`
	High       string `json:"high"`
	Low        string `json:"low"`
	Link       string `json:"link"`
}

// RegistryAxis is the public, JSON-safe view of an axis.
type RegistryAxis struct {
	ID            string              `json:"id"`
	Title         string              `json:"title"`
	Type          AxisType            `json:"type"`
	Poles         map[string]string   `json:"poles"`
	LowLabel      string              `json:"low_label,omitempty"`
	Test          TestMappingJSON     `json:"test"`
	Symbolic      map[string][]string `json:"symbolic"`
	MappingStatus string              `json:"mapping_status"`
}

// RegistryJSON returns the public registry in display order.
func RegistryJSON() []RegistryAxis {
	out := make([]RegistryAxis, 0, len(registry))
	for _, axis := range registry {
		out = append(out, axisJSON(axis))
	}
	return out
}

func axisJSON(axis Axis) RegistryAxis {
	poles := make(map[string]string, len(axis.Poles))
	for pole, label := range axis.Poles {
		poles[string(pole)] = label
	}
	tags := make(map[string][]string, len(axis.Tags))
	for pole, values := range axis.Tags {
		tags[string(pole)] = slices.Clone(values)
	}
	return RegistryAxis{
		ID:       axis.ID,
		Title:    axis.Title,
		Type:     axis.Type,
		Poles:    poles,
		LowLabel: axis.LowLabel,
		Test: TestMappingJSON{
			Scale:      axis.Test.Scale,
			ScaleLabel: axis.Test.ScaleLabel,
			High:       string(axis.Test.High),
			Low:        string(axis.Test.Low),
			Link:       string(axis.Test.Link),
		},
		Symbolic:      tags,
		MappingStatus: MappingStatus,
	}
}

func poleOrder(axis Axis) []Pole {
	if axis.Type == TypeTheme {
		return []Pole{PoleA}
	}
	return []Pole{PoleA, PoleB}
}
