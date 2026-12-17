package axes

import "strings"

func experienceVoice(axis Axis, cards []Card) Voice {
	voice := Voice{Source: SourceExperience, State: "silent"}

	poles := poleOrder(axis)
	votes := make(map[string]float64, len(poles))
	for _, pole := range poles {
		votes[string(pole)] = 0
	}
	counts := make(map[string]int)
	relevant := 0
	ignored := 0

	for _, card := range cards {
		if strings.ToLower(strings.TrimSpace(card.Kind)) != "hypothesis" {
			continue
		}
		if card.Axis != axis.ID {
			continue
		}
		pole := Pole(strings.ToLower(strings.TrimSpace(card.Pole)))
		if pole != PoleA && pole != PoleB {
			continue
		}
		// A theme axis only counts pole a; a b card is shown as ignored.
		if axis.Type == TypeTheme && pole == PoleB {
			ignored++
			continue
		}
		if _, known := votes[string(pole)]; !known {
			continue
		}
		relevant++
		switch strings.ToLower(strings.TrimSpace(card.Outcome)) {
		case "confirmed":
			votes[string(pole)] += 1
			counts["confirmed"]++
		case "partial":
			votes[string(pole)] += 0.5
			counts["partial"]++
		case "rejected":
			counts["rejected"]++
		case "unknown":
			counts["unknown"]++
		default:
			counts["pending"]++
		}
	}

	if relevant == 0 && ignored == 0 {
		return voice
	}
	if relevant > 0 {
		voice.Votes = votes
		voice.Counts = counts
	}
	if ignored > 0 {
		if voice.Counts == nil {
			voice.Counts = make(map[string]int)
		}
		voice.Counts["ignored"] = ignored
	}

	if axis.Type == TypePole {
		a, b := votes[string(PoleA)], votes[string(PoleB)]
		switch {
		case a >= MinVotes && b >= MinVotes:
			// Both poles are present: the person already shows that it
			// depends on the situation.
			voice.State = "situational"
		case a >= MinVotes && a >= 2*b:
			voice.State = "voice"
			pole := PoleA
			voice.Pole = &pole
		case b >= MinVotes && b >= 2*a:
			voice.State = "voice"
			pole := PoleB
			voice.Pole = &pole
		default:
			voice.State = "silent"
		}
		return voice
	}

	if votes[string(PoleA)] >= MinVotes {
		voice.State = "voice"
		pole := PoleA
		voice.Pole = &pole
	}
	return voice
}
