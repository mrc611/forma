package axes

// miniIPIPItem is the official Mini-IPIP key (public domain, ipip.ori.org):
// +1 keyed as-is, -1 reversed (6 - raw); factor score is the sum of 4 items
// in the range 4–20. Only ids and keying are needed for scoring.
type miniIPIPItem struct {
	ID     string
	Factor string
	Key    int
}

var miniIPIPItems = []miniIPIPItem{
	{"ext_1", "extraversion", 1},
	{"ext_2", "extraversion", 1},
	{"ext_3", "extraversion", -1},
	{"ext_4", "extraversion", -1},
	{"agr_1", "agreeableness", 1},
	{"agr_2", "agreeableness", 1},
	{"agr_3", "agreeableness", -1},
	{"agr_4", "agreeableness", -1},
	{"con_1", "conscientiousness", 1},
	{"con_2", "conscientiousness", 1},
	{"con_3", "conscientiousness", -1},
	{"con_4", "conscientiousness", -1},
	{"neu_1", "neuroticism", 1},
	{"neu_2", "neuroticism", 1},
	{"neu_3", "neuroticism", -1},
	{"neu_4", "neuroticism", -1},
	{"ope_1", "openness", 1},
	{"ope_2", "openness", -1},
	{"ope_3", "openness", -1},
	{"ope_4", "openness", -1},
}

type scaleScore struct {
	Score    int
	Answered int
}

func scoreMiniIPIP(answers map[string]int) map[string]scaleScore {
	out := map[string]scaleScore{
		"extraversion":      {},
		"agreeableness":     {},
		"conscientiousness": {},
		"neuroticism":       {},
		"openness":          {},
	}
	for _, item := range miniIPIPItems {
		raw, ok := answers[item.ID]
		if !ok || raw < 1 || raw > 5 {
			continue
		}
		value := raw
		if item.Key < 0 {
			value = 6 - raw
		}
		score := out[item.Factor]
		score.Score += value
		score.Answered++
		out[item.Factor] = score
	}
	return out
}

func testVoice(axis Axis, test *TestInput) Voice {
	voice := Voice{
		Source:            SourceTest,
		State:             "unavailable",
		Scale:             axis.Test.Scale,
		ScaleLabel:        axis.Test.ScaleLabel,
		Link:              string(axis.Test.Link),
		TranslationStatus: TestTranslationStatus,
	}
	if test == nil {
		return voice
	}
	score := scoreMiniIPIP(test.Answers)[axis.Test.Scale]
	voice.Answered = score.Answered
	if score.Answered != 4 {
		// A partial scale is not a voice: all four items are required.
		voice.State = "silent"
		return voice
	}
	total := score.Score
	voice.Score = &total
	switch {
	case total <= TestLowMax:
		voice.State = "low"
		pole := axis.Test.Low
		voice.Pole = &pole
	case total >= TestHighMin:
		voice.State = "high"
		pole := axis.Test.High
		voice.Pole = &pole
	default:
		voice.State = "mid"
	}
	return voice
}
