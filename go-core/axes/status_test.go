package axes

import (
	"reflect"
	"testing"
)

func stubVoice(source VoiceSource, state string, pole *Pole) Voice {
	return Voice{Source: source, State: state, Pole: pole}
}

func TestAxisStatusPriorityAndDirections(t *testing.T) {
	a, b := PoleA, PoleB
	silentExp := stubVoice(SourceExperience, "silent", nil)
	silentTest := stubVoice(SourceTest, "unavailable", nil)
	silentSym := stubVoice(SourceSymbolic, "unavailable", nil)

	if got := axisStatus([]Voice{silentExp, silentTest, silentSym}); got != StatusNoData {
		t.Errorf("no data = %q", got)
	}
	if got := axisStatus([]Voice{silentExp, stubVoice(SourceTest, "high", &a), silentSym}); got != StatusSingle {
		t.Errorf("single = %q", got)
	}
	if got := axisStatus([]Voice{
		stubVoice(SourceExperience, "voice", &a),
		stubVoice(SourceTest, "high", &a),
		silentSym,
	}); got != StatusConverge {
		t.Errorf("converge = %q", got)
	}
	if got := axisStatus([]Voice{
		stubVoice(SourceExperience, "voice", &a),
		stubVoice(SourceTest, "high", &b),
		silentSym,
	}); got != StatusDiverge {
		t.Errorf("diverge = %q", got)
	}
	if got := axisStatus([]Voice{
		stubVoice(SourceExperience, "situational", nil),
		stubVoice(SourceTest, "high", &a),
		stubVoice(SourceSymbolic, "emphasized", &b),
	}); got != StatusSituational {
		t.Errorf("situational priority = %q", got)
	}
}

func TestAxisChipsConfirmedByTestAndExperience(t *testing.T) {
	a, b := PoleA, PoleB
	chips := axisChips([]Voice{
		stubVoice(SourceExperience, "voice", &a),
		stubVoice(SourceTest, "high", &a),
		stubVoice(SourceSymbolic, "emphasized", &a),
	})
	if !reflect.DeepEqual(chips, []string{"confirmed_by_you", "symbolic_agrees"}) {
		t.Errorf("chips = %v", chips)
	}
	chips = axisChips([]Voice{
		stubVoice(SourceExperience, "voice", &a),
		stubVoice(SourceTest, "high", &a),
		stubVoice(SourceSymbolic, "emphasized", &b),
	})
	if !reflect.DeepEqual(chips, []string{"confirmed_by_you", "symbolic_differs"}) {
		t.Errorf("chips = %v", chips)
	}
}

func TestAxisChipsNeedBothTestAndExperience(t *testing.T) {
	a := PoleA
	// Symbolic agreement alone never confirms anything.
	chips := axisChips([]Voice{
		stubVoice(SourceExperience, "silent", nil),
		stubVoice(SourceTest, "high", &a),
		stubVoice(SourceSymbolic, "emphasized", &a),
	})
	if len(chips) != 0 {
		t.Errorf("chips = %v, want empty", chips)
	}
	// Test and experience disagree: no confirmation chip.
	chips = axisChips([]Voice{
		stubVoice(SourceExperience, "voice", &a),
		stubVoice(SourceTest, "low", ptrPole(PoleB)),
		stubVoice(SourceSymbolic, "emphasized", &a),
	})
	if len(chips) != 0 {
		t.Errorf("chips = %v, want empty", chips)
	}
}

func TestBuildOfferStatuses(t *testing.T) {
	axis, _ := AxisByID("structure")
	a := PoleA
	exp := stubVoice(SourceExperience, "voice", &a)
	test := stubVoice(SourceTest, "high", &a)
	sym := stubVoice(SourceSymbolic, "unavailable", nil)
	voices := []Voice{exp, test, sym}

	if offer := buildOffer(axis, StatusNoData, voices); offer != nil {
		t.Errorf("no_data offer = %+v, want nil", offer)
	}
	if offer := buildOffer(axis, StatusSituational, voices); offer != nil {
		t.Errorf("situational offer = %+v, want nil", offer)
	}

	single := buildOffer(axis, StatusSingle, []Voice{
		stubVoice(SourceExperience, "silent", nil),
		test,
		sym,
	})
	if single == nil {
		t.Fatal("single offer is nil")
	}
	if single.Template != "axis.structure.a" || !polePtrEqual(PoleA)(single.Pole) {
		t.Errorf("single offer = %+v", single)
	}
	if single.TextStatus != "planned" || single.BlockedBy != "§4.3" {
		t.Errorf("single offer text = %q/%q", single.TextStatus, single.BlockedBy)
	}
	if len(single.Basis) != 1 || single.Basis[0].Source != SourceTest {
		t.Errorf("single basis = %+v", single.Basis)
	}

	converge := buildOffer(axis, StatusConverge, voices)
	if converge == nil || len(converge.Basis) != 2 {
		t.Fatalf("converge offer = %+v", converge)
	}
	if converge.Basis[0].Source != SourceExperience || converge.Basis[1].Source != SourceTest {
		t.Errorf("converge basis order = %+v", converge.Basis)
	}

	b := PoleB
	diverge := buildOffer(axis, StatusDiverge, []Voice{
		stubVoice(SourceExperience, "silent", nil),
		test,
		stubVoice(SourceSymbolic, "emphasized", &b),
	})
	if diverge == nil {
		t.Fatal("diverge offer is nil")
	}
	if diverge.Template != "axis.diverge" || diverge.Pole != nil {
		t.Errorf("diverge offer = %+v", diverge)
	}
	if len(diverge.Basis) != 2 || *diverge.Basis[1].Pole != PoleB {
		t.Errorf("diverge basis = %+v", diverge.Basis)
	}
}

func TestOfferBasisOrderIsExperienceTestSymbolic(t *testing.T) {
	axis, _ := AxisByID("bonding")
	b := PoleB
	offer := buildOffer(axis, StatusConverge, []Voice{
		stubVoice(SourceExperience, "voice", &b),
		stubVoice(SourceTest, "high", &b),
		stubVoice(SourceSymbolic, "emphasized", &b),
	})
	if offer == nil {
		t.Fatal("offer is nil")
	}
	want := []VoiceSource{SourceExperience, SourceTest, SourceSymbolic}
	for i, voice := range offer.Basis {
		if voice.Source != want[i] {
			t.Errorf("basis[%d] = %q, want %q", i, voice.Source, want[i])
		}
	}
}
