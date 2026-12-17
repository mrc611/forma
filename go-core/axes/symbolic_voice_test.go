package axes

import (
	"encoding/json"
	"reflect"
	"testing"
)

func rawPortrait(t *testing.T, value any) json.RawMessage {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestSymbolicUnavailableWithoutPortrait(t *testing.T) {
	axis, _ := AxisByID("structure")
	for _, raw := range []json.RawMessage{nil, json.RawMessage("null")} {
		blocks, available, err := parsePortrait(raw)
		if err != nil {
			t.Fatal(err)
		}
		voice := symbolicVoice(axis, blocks, available)
		if voice.State != "unavailable" || voice.Pole != nil {
			t.Fatalf("voice = %+v, want unavailable", voice)
		}
	}
}

func TestSymbolicEmptyPortraitIsSilent(t *testing.T) {
	axis, _ := AxisByID("structure")
	blocks, available, err := parsePortrait(json.RawMessage("{}"))
	if err != nil {
		t.Fatal(err)
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "silent" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want silent", voice)
	}
}

func TestSymbolicFindsNestedRecordsAndCountsTwoSystems(t *testing.T) {
	portrait := map[string]any{
		"portrait": map[string]any{
			"sections": []any{
				map[string]any{
					"claims": []any{
						map[string]any{
							"key":    "sun.aries",
							"system": "astrology",
							"tags":   []string{"структура"},
						},
					},
				},
			},
			"themes": []any{
				map[string]any{
					"blocks": []any{
						map[string]any{
							"key":    "gate.1",
							"system": "design",
							"tags":   []string{"структура", "организация"},
						},
					},
				},
			},
		},
	}
	axis, _ := AxisByID("structure")
	blocks, available, err := parsePortrait(rawPortrait(t, portrait))
	if err != nil {
		t.Fatal(err)
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "emphasized" || !polePtrEqual(PoleA)(voice.Pole) {
		t.Fatalf("voice = %+v, want emphasized/a", voice)
	}
	if !reflect.DeepEqual(voice.Systems["a"], []string{"astrology", "design"}) {
		t.Errorf("systems = %v", voice.Systems)
	}
	if !reflect.DeepEqual(voice.Emphasized, []string{"a"}) {
		t.Errorf("emphasized = %v", voice.Emphasized)
	}
}

func TestSymbolicSingleSystemDoesNotVote(t *testing.T) {
	portrait := map[string]any{
		"themes": []any{
			map[string]any{
				"blocks": []any{
					map[string]any{"key": "sun.aries", "system": "astrology", "tags": []string{"структура"}},
				},
			},
		},
	}
	axis, _ := AxisByID("structure")
	blocks, available, err := parsePortrait(rawPortrait(t, portrait))
	if err != nil {
		t.Fatal(err)
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "single_system" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want single_system", voice)
	}
	if !reflect.DeepEqual(voice.SingleSystem, []string{"a"}) {
		t.Errorf("single_system = %v", voice.SingleSystem)
	}
}

func TestSymbolicBothPolesEmphasizedIsSilent(t *testing.T) {
	portrait := map[string]any{
		"blocks": []any{
			map[string]any{"key": "a1", "system": "astrology", "tags": []string{"структура"}},
			map[string]any{"key": "a2", "system": "design", "tags": []string{"структура"}},
			map[string]any{"key": "b1", "system": "numerology", "tags": []string{"перемены"}},
			map[string]any{"key": "b2", "system": "astrology", "tags": []string{"перемены"}},
		},
	}
	axis, _ := AxisByID("structure")
	blocks, available, err := parsePortrait(rawPortrait(t, portrait))
	if err != nil {
		t.Fatal(err)
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "silent" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want silent", voice)
	}
	if !reflect.DeepEqual(voice.Emphasized, []string{"a", "b"}) {
		t.Errorf("emphasized = %v, want [a b]", voice.Emphasized)
	}
}

func TestSymbolicDedupesByKey(t *testing.T) {
	portrait := map[string]any{
		"blocks": []any{
			map[string]any{"key": "same", "system": "astrology", "tags": []string{"структура"}},
			map[string]any{"key": "same", "system": "design", "tags": []string{"структура"}},
		},
	}
	axis, _ := AxisByID("structure")
	blocks, available, err := parsePortrait(rawPortrait(t, portrait))
	if err != nil {
		t.Fatal(err)
	}
	if len(blocks) != 1 {
		t.Fatalf("blocks = %d, want 1 after dedupe", len(blocks))
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "single_system" {
		t.Fatalf("voice = %+v, want single_system after dedupe", voice)
	}
}

func TestSymbolicThemeAndUnknownSystems(t *testing.T) {
	portrait := map[string]any{
		"blocks": []any{
			map[string]any{"key": "n1", "system": "numerology", "tags": []string{"эмоции"}},
			map[string]any{"key": "d1", "system": "design", "tags": []string{"чувства"}},
			map[string]any{"key": "x1", "system": "tarot", "tags": []string{"эмоции"}},
			map[string]any{"key": "x2", "system": "tarot", "tags": []string{"эмоции"}},
		},
	}
	axis, _ := AxisByID("sensitivity")
	blocks, available, err := parsePortrait(rawPortrait(t, portrait))
	if err != nil {
		t.Fatal(err)
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "emphasized" || !polePtrEqual(PoleA)(voice.Pole) {
		t.Fatalf("voice = %+v, want emphasized/a", voice)
	}
	if !reflect.DeepEqual(voice.Systems, map[string][]string{"a": {"design", "numerology"}}) {
		t.Errorf("systems = %v", voice.Systems)
	}
}

func TestSymbolicNoMatchingTagsIsSilent(t *testing.T) {
	portrait := map[string]any{
		"blocks": []any{
			map[string]any{"key": "a1", "system": "astrology", "tags": []string{"общение"}},
			map[string]any{"key": "a2", "system": "design", "tags": []string{"анализ"}},
		},
	}
	axis, _ := AxisByID("structure")
	blocks, available, err := parsePortrait(rawPortrait(t, portrait))
	if err != nil {
		t.Fatal(err)
	}
	voice := symbolicVoice(axis, blocks, available)
	if voice.State != "silent" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want silent", voice)
	}
}

func TestParsePortraitRejectsInvalidJSON(t *testing.T) {
	if _, _, err := parsePortrait(json.RawMessage("{")); err == nil {
		t.Fatal("expected error for invalid JSON")
	}
}
