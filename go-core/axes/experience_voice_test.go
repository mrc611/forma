package axes

import (
	"reflect"
	"testing"
)

func hyp(axis, pole, outcome string) Card {
	return Card{Kind: "hypothesis", Axis: axis, Pole: pole, Outcome: outcome}
}

func TestExperienceNoCardsIsSilent(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, nil)
	if voice.State != "silent" || voice.Pole != nil || voice.Votes != nil || voice.Counts != nil {
		t.Fatalf("voice = %+v, want silent without votes", voice)
	}
}

func TestExperienceTwoConfirmedVotes(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, []Card{
		hyp("structure", "a", "confirmed"),
		hyp("structure", "a", "confirmed"),
	})
	if voice.State != "voice" || !polePtrEqual(PoleA)(voice.Pole) {
		t.Fatalf("voice = %+v, want voice/a", voice)
	}
	if voice.Votes["a"] != 2 || voice.Votes["b"] != 0 {
		t.Errorf("votes = %v", voice.Votes)
	}
	if voice.Counts["confirmed"] != 2 {
		t.Errorf("counts = %v", voice.Counts)
	}
}

func TestExperiencePartialCountsHalf(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, []Card{
		hyp("structure", "a", "partial"),
		hyp("structure", "a", "partial"),
		hyp("structure", "a", "partial"),
		hyp("structure", "a", "partial"),
	})
	if voice.State != "voice" || !polePtrEqual(PoleA)(voice.Pole) {
		t.Fatalf("voice = %+v, want voice/a", voice)
	}
	if voice.Votes["a"] != 2 {
		t.Errorf("votes = %v, want a=2", voice.Votes)
	}
	if voice.Counts["partial"] != 4 {
		t.Errorf("counts = %v", voice.Counts)
	}
}

func TestExperienceRejectedAndUnknownDoNotVote(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, []Card{
		hyp("structure", "a", "rejected"),
		hyp("structure", "a", "rejected"),
		hyp("structure", "a", "unknown"),
	})
	if voice.State != "silent" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want silent", voice)
	}
	if voice.Votes["a"] != 0 {
		t.Errorf("votes = %v, want a=0", voice.Votes)
	}
	if voice.Counts["rejected"] != 2 || voice.Counts["unknown"] != 1 {
		t.Errorf("counts = %v", voice.Counts)
	}
}

func TestExperienceBothPolesIsSituational(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, []Card{
		hyp("structure", "a", "confirmed"),
		hyp("structure", "a", "confirmed"),
		hyp("structure", "b", "confirmed"),
		hyp("structure", "b", "confirmed"),
	})
	if voice.State != "situational" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want situational", voice)
	}
}

func TestExperienceDominanceNeedsTwiceAsManyVotes(t *testing.T) {
	axis, _ := AxisByID("structure")
	dominates := experienceVoice(axis, []Card{
		hyp("structure", "a", "confirmed"),
		hyp("structure", "a", "confirmed"),
		hyp("structure", "a", "confirmed"),
		hyp("structure", "b", "partial"),
	})
	if dominates.State != "voice" || !polePtrEqual(PoleA)(dominates.Pole) {
		t.Fatalf("dominant voice = %+v, want voice/a", dominates)
	}
	notEnough := experienceVoice(axis, []Card{
		hyp("structure", "a", "confirmed"),
		hyp("structure", "a", "confirmed"),
		hyp("structure", "b", "partial"),
		hyp("structure", "b", "partial"),
		hyp("structure", "b", "partial"),
	})
	if notEnough.State != "silent" || notEnough.Pole != nil {
		t.Fatalf("balanced voice = %+v, want silent", notEnough)
	}
}

func TestExperienceThemeOnlyCountsPoleA(t *testing.T) {
	axis, _ := AxisByID("sensitivity")
	voiceA := experienceVoice(axis, []Card{
		hyp("sensitivity", "a", "confirmed"),
		hyp("sensitivity", "a", "confirmed"),
	})
	if voiceA.State != "voice" || !polePtrEqual(PoleA)(voiceA.Pole) {
		t.Fatalf("theme a = %+v, want voice/a", voiceA)
	}
	voiceB := experienceVoice(axis, []Card{
		hyp("sensitivity", "b", "confirmed"),
		hyp("sensitivity", "b", "confirmed"),
	})
	if voiceB.State != "silent" || voiceB.Pole != nil {
		t.Fatalf("theme b = %+v, want silent", voiceB)
	}
	if voiceB.Counts["ignored"] != 2 {
		t.Errorf("counts = %v, want ignored=2", voiceB.Counts)
	}
}

func TestExperienceIgnoresOtherKindsAxesAndPoles(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, []Card{
		{Kind: "thought", Axis: "structure", Pole: "a", Outcome: "confirmed"},
		{Kind: "hypothesis", Axis: "bonding", Pole: "a", Outcome: "confirmed"},
		{Kind: "hypothesis", Axis: "structure", Pole: "", Outcome: "confirmed"},
		{Kind: "hypothesis", Axis: "structure", Pole: "c", Outcome: "confirmed"},
	})
	if voice.State != "silent" || voice.Votes != nil {
		t.Fatalf("voice = %+v, want silent", voice)
	}
}

func TestExperiencePendingOutcomeIsShownButDoesNotVote(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := experienceVoice(axis, []Card{
		hyp("structure", "a", ""),
	})
	if voice.State != "silent" {
		t.Fatalf("state = %q, want silent", voice.State)
	}
	if !reflect.DeepEqual(voice.Counts, map[string]int{"pending": 1}) {
		t.Errorf("counts = %v, want pending=1", voice.Counts)
	}
}
