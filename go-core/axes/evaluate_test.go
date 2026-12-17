package axes

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func structurePortraitA() map[string]any {
	return map[string]any{
		"portrait": map[string]any{
			"themes": []any{
				map[string]any{
					"blocks": []any{
						map[string]any{"key": "sun.a", "system": "astrology", "tags": []string{"структура"}},
						map[string]any{"key": "gate.a", "system": "design", "tags": []string{"организация"}},
					},
				},
			},
		},
	}
}

func structurePortraitB() map[string]any {
	return map[string]any{
		"portrait": map[string]any{
			"themes": []any{
				map[string]any{
					"blocks": []any{
						map[string]any{"key": "num.b", "system": "numerology", "tags": []string{"перемены"}},
						map[string]any{"key": "sun.b", "system": "astrology", "tags": []string{"свобода"}},
					},
				},
			},
		},
	}
}

func TestEvaluateNoDataIsCompleteAndHonest(t *testing.T) {
	result, err := Evaluate(Input{})
	if err != nil {
		t.Fatal(err)
	}
	if result.AIUsed {
		t.Error("AIUsed must be false")
	}
	if result.Version != Version || result.MappingStatus != MappingStatus {
		t.Errorf("version/mapping = %q/%q", result.Version, result.MappingStatus)
	}
	if result.Test.TranslationStatus != "not_verified" {
		t.Errorf("translation status = %q", result.Test.TranslationStatus)
	}
	if len(result.Axes) != 5 {
		t.Fatalf("axes = %d, want 5", len(result.Axes))
	}
	for _, axis := range result.Axes {
		if axis.Status != StatusNoData || axis.StatusLabel != "Пока нет данных" {
			t.Errorf("%s status = %q/%q", axis.ID, axis.Status, axis.StatusLabel)
		}
		if axis.Offer != nil {
			t.Errorf("%s offer = %+v, want nil", axis.ID, axis.Offer)
		}
		if len(axis.Voices) != 3 {
			t.Errorf("%s voices = %d, want 3", axis.ID, len(axis.Voices))
		}
		if axis.Voices[0].Source != SourceExperience ||
			axis.Voices[1].Source != SourceTest ||
			axis.Voices[2].Source != SourceSymbolic {
			t.Errorf("%s voice order = %q/%q/%q", axis.ID,
				axis.Voices[0].Source, axis.Voices[1].Source, axis.Voices[2].Source)
		}
		if axis.Voices[1].State != "unavailable" {
			t.Errorf("%s test state = %q", axis.ID, axis.Voices[1].State)
		}
		if axis.Voices[2].State != "unavailable" {
			t.Errorf("%s symbolic state = %q", axis.ID, axis.Voices[2].State)
		}
	}
	joined := strings.Join(result.Notes, " ")
	if !strings.Contains(joined, "§4.3") {
		t.Errorf("notes do not mention the text blocker: %v", result.Notes)
	}
}

func TestEvaluateConvergeWithAllThreeVoices(t *testing.T) {
	input := Input{
		Test: &TestInput{Answers: map[string]int{
			"con_1": 5, "con_2": 5, "con_3": 1, "con_4": 1,
		}},
		Portrait: rawPortrait(t, structurePortraitA()),
		Cards: []Card{
			hyp("structure", "a", "confirmed"),
			hyp("structure", "a", "partial"),
			hyp("structure", "a", "partial"),
		},
	}
	result, err := Evaluate(input)
	if err != nil {
		t.Fatal(err)
	}
	structure := result.Axes[0]
	if structure.ID != "structure" {
		t.Fatalf("first axis = %q", structure.ID)
	}
	if structure.Status != StatusConverge || structure.StatusLabel != "Сходится" {
		t.Fatalf("status = %q/%q", structure.Status, structure.StatusLabel)
	}
	if !reflect.DeepEqual(structure.Chips, []string{"confirmed_by_you", "symbolic_agrees"}) {
		t.Errorf("chips = %v", structure.Chips)
	}
	if structure.Voices[0].State != "voice" || structure.Voices[0].Votes["a"] != 2 {
		t.Errorf("experience = %+v", structure.Voices[0])
	}
	if structure.Voices[1].State != "high" || !polePtrEqual(PoleA)(structure.Voices[1].Pole) {
		t.Errorf("test = %+v", structure.Voices[1])
	}
	if structure.Voices[2].State != "emphasized" || !polePtrEqual(PoleA)(structure.Voices[2].Pole) {
		t.Errorf("symbolic = %+v", structure.Voices[2])
	}
	if structure.Offer == nil {
		t.Fatal("offer is nil")
	}
	if structure.Offer.Template != "axis.structure.a" || !polePtrEqual(PoleA)(structure.Offer.Pole) {
		t.Errorf("offer = %+v", structure.Offer)
	}
	if len(structure.Offer.Basis) != 3 {
		t.Errorf("offer basis = %+v", structure.Offer.Basis)
	}
	if structure.Offer.TextStatus != "planned" || structure.Offer.BlockedBy != "§4.3" {
		t.Errorf("offer text = %q/%q", structure.Offer.TextStatus, structure.Offer.BlockedBy)
	}
}

func TestEvaluateDivergeHasGeneralOfferWithoutPole(t *testing.T) {
	input := Input{
		Test: &TestInput{Answers: map[string]int{
			"con_1": 5, "con_2": 5, "con_3": 1, "con_4": 1,
		}},
		Portrait: rawPortrait(t, structurePortraitB()),
	}
	result, err := Evaluate(input)
	if err != nil {
		t.Fatal(err)
	}
	structure := result.Axes[0]
	if structure.Status != StatusDiverge || structure.StatusLabel != "Расходится" {
		t.Fatalf("status = %q/%q", structure.Status, structure.StatusLabel)
	}
	if len(structure.Chips) != 0 {
		t.Errorf("chips = %v, want empty", structure.Chips)
	}
	if structure.Offer == nil || structure.Offer.Template != "axis.diverge" || structure.Offer.Pole != nil {
		t.Fatalf("offer = %+v", structure.Offer)
	}
	if len(structure.Offer.Basis) != 2 {
		t.Errorf("basis = %+v", structure.Offer.Basis)
	}
}

func TestEvaluateExperienceSituationalHasPriority(t *testing.T) {
	input := Input{
		Test: &TestInput{Answers: map[string]int{
			"con_1": 5, "con_2": 5, "con_3": 1, "con_4": 1,
		}},
		Portrait: rawPortrait(t, structurePortraitA()),
		Cards: []Card{
			hyp("structure", "a", "confirmed"),
			hyp("structure", "a", "confirmed"),
			hyp("structure", "b", "confirmed"),
			hyp("structure", "b", "confirmed"),
		},
	}
	result, err := Evaluate(input)
	if err != nil {
		t.Fatal(err)
	}
	structure := result.Axes[0]
	if structure.Status != StatusSituational || structure.StatusLabel != "Зависит от ситуации" {
		t.Fatalf("status = %q/%q", structure.Status, structure.StatusLabel)
	}
	if structure.Offer != nil {
		t.Errorf("offer = %+v, want nil", structure.Offer)
	}
	if len(structure.Chips) != 0 {
		t.Errorf("chips = %v, want empty", structure.Chips)
	}
}

func TestEvaluateIsDeterministic(t *testing.T) {
	input := Input{
		Test: &TestInput{Answers: map[string]int{
			"ext_1": 5, "ext_2": 5, "ext_3": 1, "ext_4": 1,
			"con_1": 1, "con_2": 1, "con_3": 5, "con_4": 5,
		}},
		Portrait: rawPortrait(t, map[string]any{
			"a": []any{
				map[string]any{"key": "1", "system": "astrology", "tags": []string{"ожидание"}},
				map[string]any{"key": "2", "system": "design", "tags": []string{"ожидание"}},
				map[string]any{"key": "3", "system": "numerology", "tags": []string{"эмоции"}},
				map[string]any{"key": "4", "system": "astrology", "tags": []string{"чувства"}},
			},
		}),
		Cards: []Card{
			hyp("initiative", "a", "confirmed"),
			hyp("initiative", "a", "confirmed"),
		},
	}
	first, err := Evaluate(input)
	if err != nil {
		t.Fatal(err)
	}
	second, err := Evaluate(input)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(first, second) {
		t.Fatal("Evaluate is not deterministic")
	}
	firstJSON, _ := json.Marshal(first)
	secondJSON, _ := json.Marshal(second)
	if string(firstJSON) != string(secondJSON) {
		t.Fatal("JSON output is not deterministic")
	}
}

func TestEvaluateInvalidPortraitReturnsError(t *testing.T) {
	if _, err := Evaluate(Input{Portrait: json.RawMessage("{")}); err == nil {
		t.Fatal("expected error")
	}
}
