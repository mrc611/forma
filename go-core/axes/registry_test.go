package axes

import (
	"reflect"
	"testing"
)

func TestRegistryHasFiveAxesInOrder(t *testing.T) {
	want := []string{"structure", "bonding", "initiative", "sensitivity", "curiosity"}
	got := Registry()
	if len(got) != len(want) {
		t.Fatalf("got %d axes, want %d", len(got), len(want))
	}
	for i, axis := range got {
		if axis.ID != want[i] {
			t.Errorf("axis %d id = %q, want %q", i, axis.ID, want[i])
		}
	}
}

func TestRegistryMappingStatusAndTypes(t *testing.T) {
	types := map[string]AxisType{
		"structure":   TypePole,
		"bonding":     TypePole,
		"initiative":  TypePole,
		"sensitivity": TypeTheme,
		"curiosity":   TypeTheme,
	}
	for _, axis := range Registry() {
		if types[axis.ID] != axis.Type {
			t.Errorf("%s type = %q, want %q", axis.ID, axis.Type, types[axis.ID])
		}
		if axis.Test.Scale == "" || axis.Test.ScaleLabel == "" {
			t.Errorf("%s has empty test mapping", axis.ID)
		}
	}
	if MappingStatus != "editorial_draft" {
		t.Errorf("mapping status = %q, want editorial_draft", MappingStatus)
	}
}

func TestRegistryIsDeepCopy(t *testing.T) {
	first := Registry()
	first[0].Poles[PoleA] = "изменено"
	first[0].Tags[PoleA][0] = "изменено"
	second := Registry()
	if second[0].Poles[PoleA] != "структура" {
		t.Errorf("poles leaked mutation: %q", second[0].Poles[PoleA])
	}
	if second[0].Tags[PoleA][0] != "структура" {
		t.Errorf("tags leaked mutation: %q", second[0].Tags[PoleA][0])
	}
}

func TestAxisByID(t *testing.T) {
	axis, ok := AxisByID("bonding")
	if !ok {
		t.Fatal("bonding not found")
	}
	if axis.Test.High != PoleB || axis.Test.Low != PoleA {
		t.Errorf("bonding directions = high %q low %q, want b/a", axis.Test.High, axis.Test.Low)
	}
	if axis.Test.Link != LinkIndirect {
		t.Errorf("bonding link = %q, want indirect", axis.Test.Link)
	}
	if _, ok := AxisByID("unknown"); ok {
		t.Error("unknown axis found")
	}
}

func TestThemePoleLabels(t *testing.T) {
	sensitivity, _ := AxisByID("sensitivity")
	if got := PoleLabel(sensitivity, PoleA); got != "выражена" {
		t.Errorf("sensitivity a = %q", got)
	}
	if got := PoleLabel(sensitivity, PoleB); got != "менее выражена" {
		t.Errorf("sensitivity b = %q", got)
	}
	curiosity, _ := AxisByID("curiosity")
	if got := PoleLabel(curiosity, PoleB); got != "менее выражено" {
		t.Errorf("curiosity b = %q", got)
	}
}

func TestRegistryJSONShape(t *testing.T) {
	axesJSON := RegistryJSON()
	if len(axesJSON) != 5 {
		t.Fatalf("registry JSON has %d axes", len(axesJSON))
	}
	for _, axis := range axesJSON {
		if axis.MappingStatus != MappingStatus {
			t.Errorf("%s mapping_status = %q", axis.ID, axis.MappingStatus)
		}
		if len(axis.Symbolic) == 0 {
			t.Errorf("%s has no symbolic tags", axis.ID)
		}
	}
	if !reflect.DeepEqual(axesJSON, RegistryJSON()) {
		t.Error("RegistryJSON is not deterministic")
	}
}
