package axes

import "testing"

func intPtrEqual(want int) func(*int) bool {
	return func(got *int) bool { return got != nil && *got == want }
}

func polePtrEqual(want Pole) func(*Pole) bool {
	return func(got *Pole) bool { return got != nil && *got == want }
}

func TestScoreMiniIPIPOfficialKey(t *testing.T) {
	answers := map[string]int{"ext_1": 5, "ext_2": 4, "ext_3": 1, "ext_4": 2}
	out := scoreMiniIPIP(answers)["extraversion"]
	if out.Answered != 4 {
		t.Fatalf("answered = %d, want 4", out.Answered)
	}
	// 5 + 4 + (6-1) + (6-2) = 18.
	if out.Score != 18 {
		t.Fatalf("score = %d, want 18", out.Score)
	}
}

func TestScoreMiniIPIPPartialAndInvalid(t *testing.T) {
	answers := map[string]int{"ext_1": 5, "ext_2": 4, "ext_3": 0, "ext_4": 9, "other": 5}
	out := scoreMiniIPIP(answers)["extraversion"]
	if out.Answered != 2 {
		t.Fatalf("answered = %d, want 2", out.Answered)
	}
	if out.Score != 9 {
		t.Fatalf("score = %d, want 9", out.Score)
	}
}

func TestTestVoiceUnavailable(t *testing.T) {
	axis, _ := AxisByID("initiative")
	voice := testVoice(axis, nil)
	if voice.State != "unavailable" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want unavailable", voice)
	}
	if voice.TranslationStatus != TestTranslationStatus {
		t.Errorf("translation status = %q", voice.TranslationStatus)
	}
}

func TestTestVoiceIncompleteIsSilent(t *testing.T) {
	axis, _ := AxisByID("initiative")
	voice := testVoice(axis, &TestInput{Answers: map[string]int{"ext_1": 5, "ext_2": 5, "ext_3": 1}})
	if voice.State != "silent" || voice.Pole != nil || voice.Score != nil {
		t.Fatalf("voice = %+v, want silent without score", voice)
	}
	if voice.Answered != 3 {
		t.Errorf("answered = %d, want 3", voice.Answered)
	}
}

func TestTestVoiceMidpointIsSilent(t *testing.T) {
	axis, _ := AxisByID("initiative")
	voice := testVoice(axis, &TestInput{Answers: map[string]int{
		"ext_1": 3, "ext_2": 3, "ext_3": 3, "ext_4": 3,
	}})
	// 3 + 3 + 3 + 3 = 12.
	if voice.State != "mid" || voice.Pole != nil {
		t.Fatalf("voice = %+v, want mid without pole", voice)
	}
	if !intPtrEqual(12)(voice.Score) {
		t.Errorf("score = %v, want 12", voice.Score)
	}
}

func TestTestVoiceThresholds(t *testing.T) {
	axis, _ := AxisByID("initiative")
	cases := []struct {
		name    string
		answers map[string]int
		state   string
		pole    *Pole
	}{
		{"4", map[string]int{"ext_1": 1, "ext_2": 1, "ext_3": 5, "ext_4": 5}, "low", ptrPole(PoleB)},
		{"10", map[string]int{"ext_1": 2, "ext_2": 2, "ext_3": 3, "ext_4": 3}, "low", ptrPole(PoleB)},
		{"11", map[string]int{"ext_1": 2, "ext_2": 2, "ext_3": 3, "ext_4": 2}, "mid", nil},
		{"13", map[string]int{"ext_1": 3, "ext_2": 3, "ext_3": 3, "ext_4": 2}, "mid", nil},
		{"14", map[string]int{"ext_1": 3, "ext_2": 3, "ext_3": 3, "ext_4": 1}, "high", ptrPole(PoleA)},
		{"20", map[string]int{"ext_1": 5, "ext_2": 5, "ext_3": 1, "ext_4": 1}, "high", ptrPole(PoleA)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			voice := testVoice(axis, &TestInput{Answers: tc.answers})
			if voice.State != tc.state {
				t.Fatalf("state = %q, want %q (score %v)", voice.State, tc.state, voice.Score)
			}
			if tc.pole == nil {
				if voice.Pole != nil {
					t.Fatalf("pole = %q, want nil", *voice.Pole)
				}
				return
			}
			if !polePtrEqual(*tc.pole)(voice.Pole) {
				t.Fatalf("pole = %v, want %q", voice.Pole, *tc.pole)
			}
		})
	}
}

func TestTestVoiceBondingDirectionsAreInverted(t *testing.T) {
	axis, _ := AxisByID("bonding")
	high := testVoice(axis, &TestInput{Answers: map[string]int{
		"agr_1": 5, "agr_2": 5, "agr_3": 1, "agr_4": 1,
	}})
	if high.State != "high" || !polePtrEqual(PoleB)(high.Pole) {
		t.Fatalf("bonding high = %+v, want high/b", high)
	}
	low := testVoice(axis, &TestInput{Answers: map[string]int{
		"agr_1": 1, "agr_2": 1, "agr_3": 5, "agr_4": 5,
	}})
	if low.State != "low" || !polePtrEqual(PoleA)(low.Pole) {
		t.Fatalf("bonding low = %+v, want low/a", low)
	}
	if axis.Test.Link != LinkIndirect {
		t.Errorf("bonding link = %q, want indirect", axis.Test.Link)
	}
}

func TestTestVoiceThemeDirections(t *testing.T) {
	sensitivity, _ := AxisByID("sensitivity")
	high := testVoice(sensitivity, &TestInput{Answers: map[string]int{
		"neu_1": 5, "neu_2": 5, "neu_3": 1, "neu_4": 1,
	}})
	if high.State != "high" || !polePtrEqual(PoleA)(high.Pole) {
		t.Fatalf("sensitivity high = %+v, want high/a", high)
	}
	low := testVoice(sensitivity, &TestInput{Answers: map[string]int{
		"neu_1": 1, "neu_2": 1, "neu_3": 5, "neu_4": 5,
	}})
	if low.State != "low" || !polePtrEqual(PoleB)(low.Pole) {
		t.Fatalf("sensitivity low = %+v, want low/b", low)
	}

	curiosity, _ := AxisByID("curiosity")
	high = testVoice(curiosity, &TestInput{Answers: map[string]int{
		"ope_1": 5, "ope_2": 1, "ope_3": 1, "ope_4": 1,
	}})
	if high.State != "high" || !polePtrEqual(PoleA)(high.Pole) {
		t.Fatalf("curiosity high = %+v, want high/a", high)
	}
	low = testVoice(curiosity, &TestInput{Answers: map[string]int{
		"ope_1": 1, "ope_2": 5, "ope_3": 5, "ope_4": 5,
	}})
	if low.State != "low" || !polePtrEqual(PoleB)(low.Pole) {
		t.Fatalf("curiosity low = %+v, want low/b", low)
	}
}

func TestTestVoiceCarriesTranslationStatus(t *testing.T) {
	axis, _ := AxisByID("structure")
	voice := testVoice(axis, &TestInput{Answers: map[string]int{
		"con_1": 5, "con_2": 5, "con_3": 1, "con_4": 1,
	}})
	if voice.TranslationStatus != "not_verified" {
		t.Errorf("translation status = %q, want not_verified", voice.TranslationStatus)
	}
	if voice.Scale != "conscientiousness" || voice.Link != "direct" {
		t.Errorf("scale/link = %q/%q", voice.Scale, voice.Link)
	}
}

func ptrPole(pole Pole) *Pole {
	return &pole
}
